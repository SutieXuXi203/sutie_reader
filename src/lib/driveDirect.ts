import type { drive_v3 } from 'googleapis';
import { detectImageType, IMAGE_MIME_BY_TYPE } from './imageMagic';

export interface DirectDriveClient {
  files: {
    get(
      params: { fileId: string; alt?: 'media'; fields?: string; supportsAllDrives: boolean },
      options?: { responseType?: 'arraybuffer'; signal?: AbortSignal }
    ): Promise<{ data: unknown }>;
  };
}

const DRIVE_FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';
const MAX_FOLDER_DEPTH = 3;
/** Thư mục cha đã xác minh nằm trong thư mục gốc truyện (giảm số lần gọi Drive API) */
const allowedFolderCache = new Set<string>();

type DriveFileMeta = { id?: string; mimeType?: string; parents?: string[]; trashed?: boolean };

/** Thư mục gốc chứa ảnh truyện, cùng quy tắc với Cloudflare Worker (chấp nhận cả URL thư mục Drive) */
export function getDriveRootFolderId(): string | null {
  const raw = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim();
  if (!raw) return null;
  const match = raw.match(/(?:folders\/|id=)([a-zA-Z0-9_-]+)/);
  return match ? match[1] : raw;
}

async function getFileMeta(drive: DirectDriveClient, fileId: string, signal: AbortSignal): Promise<DriveFileMeta> {
  const res = await drive.files.get(
    { fileId, fields: 'id,mimeType,parents,trashed', supportsAllDrives: true },
    { signal }
  );
  return (res.data || {}) as DriveFileMeta;
}

/**
 * Giống `fileIsInAllowedFolder` của Worker: file phải nằm trong thư mục gốc truyện (tối đa 3 cấp thư mục con).
 * Không có bước này, nhánh cứu cánh sẽ đọc được BẤT KỲ ảnh nào trong tài khoản Google Drive.
 */
async function isInAllowedFolder(
  drive: DirectDriveClient,
  rootFolderId: string,
  meta: DriveFileMeta,
  signal: AbortSignal,
  depth = 1
): Promise<boolean> {
  const parents = Array.isArray(meta.parents) ? meta.parents : [];
  if (parents.some((id) => id === rootFolderId || allowedFolderCache.has(id))) return true;
  if (depth >= MAX_FOLDER_DEPTH) return false;

  for (const parentId of parents) {
    const parent = await getFileMeta(drive, parentId, signal).catch(() => null);
    if (parent && !parent.trashed && parent.mimeType === DRIVE_FOLDER_MIME_TYPE) {
      if (await isInAllowedFolder(drive, rootFolderId, parent, signal, depth + 1)) {
        allowedFolderCache.add(parentId);
        if (allowedFolderCache.size > 2000) {
          const oldest = allowedFolderCache.values().next().value;
          if (oldest !== undefined) allowedFolderCache.delete(oldest);
        }
        return true;
      }
    }
  }
  return false;
}

export interface DirectDriveError extends Error {
  status?: number;
  code?: number;
}

function createDirectDriveError(message: string, status: number): DirectDriveError {
  const err: DirectDriveError = new Error(message);
  err.status = status;
  return err;
}

let cachedDriveService: drive_v3.Drive | null = null;

export function isDirectDriveConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_SECRET &&
    process.env.GOOGLE_REFRESH_TOKEN
  );
}

export async function getDirectDriveService() {
  if (cachedDriveService) return cachedDriveService;

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) return null;

  const { google } = await import('googleapis');
  const oAuth2Client = new google.auth.OAuth2(
    clientId,
    clientSecret,
    'https://developers.google.com/oauthplayground'
  );
  oAuth2Client.setCredentials({ refresh_token: refreshToken });

  cachedDriveService = google.drive({ version: 'v3', auth: oAuth2Client });
  return cachedDriveService;
}

export type DirectDriveImageResult = {
  rawBuffer: Buffer;
  upstreamType: string;
};

/**
 * Tải trực tiếp file ảnh từ Google Drive API qua OAuth2.
 * Dùng làm lớp cứu cánh (fallback) tin cậy cao khi Cloudflare Worker gặp sự cố mạng hoặc timeout.
 */
export async function fetchDirectDriveImageBuffer(
  fileId: string,
  options: { timeoutMs?: number; maxBytes?: number; driveInstance?: DirectDriveClient; rootFolderId?: string | null } = {}
): Promise<DirectDriveImageResult | null> {
  const drive: DirectDriveClient | null = options.driveInstance || (await getDirectDriveService());
  if (!drive) return null;
  // Fail-closed: không biết thư mục gốc thì không thể kiểm tra phạm vi -> không dùng nhánh cứu cánh
  const rootFolderId = options.rootFolderId === undefined ? getDriveRootFolderId() : options.rootFolderId;
  if (!rootFolderId) return null;

  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxBytes = options.maxBytes ?? 25 * 1024 * 1024;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const meta = await getFileMeta(drive, fileId, controller.signal);
    if (meta.trashed) {
      throw createDirectDriveError('Image not found', 404);
    }
    if (!(await isInAllowedFolder(drive, rootFolderId, meta, controller.signal))) {
      throw createDirectDriveError('Forbidden', 403);
    }

    const res = await drive.files.get(
      { fileId, alt: 'media', supportsAllDrives: true },
      { responseType: 'arraybuffer', signal: controller.signal }
    );

    const rawBuffer = Buffer.isBuffer(res.data)
      ? res.data
      : Buffer.from(res.data as ArrayBuffer);
    if (rawBuffer.length > maxBytes) {
      throw createDirectDriveError('Image too large', 413);
    }

    const detected = detectImageType(rawBuffer);
    if (!detected) {
      throw createDirectDriveError('Unsupported media type', 415);
    }

    return {
      rawBuffer,
      upstreamType: IMAGE_MIME_BY_TYPE[detected] || 'image/webp',
    };
  } catch (error: unknown) {
    const driveErr = error as { status?: number; code?: number; message?: string } | null;
    if (driveErr?.status === 404 || driveErr?.code === 404) {
      throw createDirectDriveError('Image not found', 404);
    }
    if (driveErr?.status === 403 || driveErr?.status === 413 || driveErr?.status === 415) {
      throw error;
    }
    console.warn(`[DirectDrive] Direct fetch failed for ${fileId}:`, driveErr?.message || error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
