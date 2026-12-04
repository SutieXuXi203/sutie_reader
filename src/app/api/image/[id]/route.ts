import { NextRequest, NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import sharp from 'sharp';
import { createSignedWorkerImageUrl } from '@/lib/image-signing';
import { getCurrentUserFromToken } from '@/lib/server-auth';
import { scrambleImageBuffer } from '@/lib/scramble-server';
import { deriveScrambleSeed, DEFAULT_SCRAMBLE_ROWS, DEFAULT_SCRAMBLE_COLS } from '@/lib/scramble';
import { getApiCache, setApiCache } from '@/lib/api-cache';
import { checkRateLimit } from '@/lib/memoryRateLimit';
import { getClientIp } from '@/lib/clientIp';
import { authorizeReaderImage, locateImageInPost, type ImageOwnerPost } from '@/lib/imageAccess';
import { connectDB } from '@/lib/db';
import { Post } from '@/models/Post';
import { logApiError } from '@/lib/telegramLogger';
import { getCachedScrambled, getOrCreateScrambled } from '@/lib/scrambledImageCache';
import { getImageIndexStatus } from '@/lib/imageIndex';
import { isRetryableUpstreamStatus, isTransientNetworkError, withRetry } from '@/lib/upstreamRetry';
import { fetchDirectDriveImageBuffer } from '@/lib/driveDirect';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const DRIVE_FILE_ID_PATTERN = /^[a-zA-Z0-9_-]{10,}$/;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_RATE_LIMIT_MAX = 800;
const MAX_UPSTREAM_BYTES = 25 * 1024 * 1024;
// Quyền được cache ngắn: instance khác (serverless) không nhận được lệnh invalidate khi admin đổi quyền chia sẻ
const ACCESS_CACHE_TTL_MS = 60_000;
const MAX_OWNER_POSTS = 5;
// Tối đa 2 lần thử (15s + 18s + 500ms backoff ≈ 33.5s), nếu vẫn lỗi sẽ kích hoạt cứu cánh Google Drive trực tiếp (15s), tổng < 50s nằm trong maxDuration = 60s
const UPSTREAM_ATTEMPT_TIMEOUT_MS = getPositiveIntegerEnv('UPSTREAM_ATTEMPT_TIMEOUT_MS', 15_000);
const UPSTREAM_RETRY_TIMEOUT_MS = getPositiveIntegerEnv('UPSTREAM_RETRY_TIMEOUT_MS', 18_000);
const UPSTREAM_MAX_ATTEMPTS = getPositiveIntegerEnv('UPSTREAM_MAX_ATTEMPTS', 2);
const UPSTREAM_RETRY_BASE_MS = getPositiveIntegerEnv('UPSTREAM_RETRY_BASE_MS', 500);

function getWorkerBaseUrl(): string {
  return (
    process.env.CLOUDFLARE_WORKER_URL ||
    process.env.NEXT_PUBLIC_CLOUDFLARE_WORKER_URL ||
    ''
  ).replace(/\/+$/, '');
}

function getPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;

  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.floor(value);
}

function imageError(message: string, status: number, headers?: HeadersInit) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('Cache-Control', 'no-store');
  responseHeaders.set('X-Content-Type-Options', 'nosniff');

  return NextResponse.json(
    { error: message },
    {
      status,
      headers: responseHeaders,
    }
  );
}

/** Ảnh phụ thuộc người dùng: cache cục bộ ngắn (60s khớp TTL cache quyền) để tránh gọi lại server khi cuộn/đổi trang,
 * tuyệt đối không cho cache dùng chung (CDN/proxy) lưu lại (`private` + `Vary: Cookie`) và bắt buộc tái xác thực sau 60s. */
function privateImageHeaders(etag?: string): Headers {
  const headers = new Headers();
  headers.set('Content-Type', 'image/webp');
  headers.set('Cache-Control', 'private, max-age=60, must-revalidate');
  headers.set('Vary', 'Cookie');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (etag) {
    headers.set('ETag', etag);
  }
  return headers;
}

function matchesIfNoneMatch(headerValue: string | null, etag: string): boolean {
  if (!headerValue) return false;
  return headerValue
    .split(',')
    .map((part) => part.trim())
    .some((part) => part === '*' || part === etag);
}

/**
 * Tìm các bài viết thực sự chứa ảnh. `pid` chỉ là gợi ý để tra cứu nhanh (O(1) theo _id): nếu ảnh không thuộc bài `pid`
 * thì bỏ qua, nên không thể dùng `pid` của một bài công khai để đọc ảnh của bài bị hạn chế.
 *
 * Tra cứu theo multikey index `Post.imageIds` (không quét collection). `$regex` quét toàn bộ chỉ còn là đường dự phòng trong lúc
 * `imageIds` chưa được điền đủ cho dữ liệu cũ (`getImageIndexStatus() !== 'ready'`), nên khách không thể dùng id ngẫu nhiên để
 * bắt DB quét collection nhiều lần. Một ảnh có thể nằm trong nhiều bài: trả về tất cả (tối đa MAX_OWNER_POSTS), được phép nếu BẤT KỲ bài nào cho phép.
 */
async function findOwnerPosts(imageId: string, postIdHint: string | null): Promise<ImageOwnerPost[]> {
  const projection = 'accessType sharedWith images chapters';

  if (postIdHint && ObjectId.isValid(postIdHint)) {
    const hinted = (await Post.findById(postIdHint).select(projection).lean()) as ImageOwnerPost | null;
    if (hinted && locateImageInPost(hinted, imageId).found) {
      return [hinted];
    }
  }

  const indexed = (await Post.find({ imageIds: imageId })
    .select(projection)
    .limit(MAX_OWNER_POSTS)
    .lean()) as ImageOwnerPost[];
  if (indexed.length > 0 || getImageIndexStatus() === 'ready') {
    return indexed;
  }

  // Dự phòng (chỉ khi index chưa sẵn sàng): imageId đã được kiểm tra bởi DRIVE_FILE_ID_PATTERN nên chỉ gồm [a-zA-Z0-9_-], an toàn khi dùng trong regex
  return (await Post.find({
    $or: [{ images: { $regex: imageId } }, { 'chapters.images': { $regex: imageId } }],
  })
    .select(projection)
    .limit(MAX_OWNER_POSTS)
    .lean()) as ImageOwnerPost[];
}

/** Lỗi có mã trạng thái HTTP rõ ràng, được chia sẻ giữa các request cùng chờ một lần xáo trộn */
class ImageRouteError extends Error {
  status: number;
  /** Lỗi tạm thời phía upstream (429/5xx): đáng thử lại */
  retryable: boolean;
  /** Lỗi mạng gốc khi đã hết lượt thử: dùng để báo về Telegram */
  originalError?: unknown;

  constructor(message: string, status: number, options: { retryable?: boolean; originalError?: unknown } = {}) {
    super(message);
    this.name = 'ImageRouteError';
    this.status = status;
    this.retryable = options.retryable ?? false;
    this.originalError = options.originalError;
  }
}

/** Tải ảnh gốc từ Worker bằng URL ký số (chỉ server-to-server) và kiểm tra loại/kích thước */
async function fetchUpstreamImage(fileId: string, subject: string, signal: AbortSignal) {
  const signedWorkerUrl = createSignedWorkerImageUrl({
    workerBaseUrl: getWorkerBaseUrl(),
    fileId,
    subject,
  });

  const upstreamHeaders = new Headers();
  upstreamHeaders.set('X-Sutie-Image-Proxy', 'next-api');

  const upstream = await fetch(signedWorkerUrl, {
    headers: upstreamHeaders,
    cache: 'no-store',
    signal,
  });

  if (!upstream.ok || !upstream.body) {
    const upstreamStatus = upstream.status === 404 || upstream.status === 403 ? upstream.status : 502;
    // Hủy body để giải phóng socket trước khi thử lại
    void upstream.body?.cancel().catch(() => {});
    throw new ImageRouteError('Image unavailable', upstreamStatus, {
      retryable: isRetryableUpstreamStatus(upstream.status),
    });
  }

  const upstreamType = (upstream.headers.get('content-type') || '').toLowerCase();
  if (!upstreamType.startsWith('image/') || upstreamType.includes('svg')) {
    throw new ImageRouteError('Unsupported media type', 415);
  }

  const declaredLength = Number(upstream.headers.get('content-length') || 0);
  if (declaredLength > MAX_UPSTREAM_BYTES) {
    throw new ImageRouteError('Image too large', 413);
  }

  return { upstream, upstreamType };
}

/** Đọc body theo stream và dừng ngay khi vượt `maxBytes` (tránh cấp phát RAM lớn nếu thiếu Content-Length). */
async function readResponseBufferWithLimit(response: Response, maxBytes: number): Promise<Buffer> {
  if (!response.body) {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > maxBytes) {
      throw new ImageRouteError('Image too large', 413);
    }
    return buf;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ImageRouteError('Image too large', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, total);
}

/**
 * Tải trọn ảnh gốc về RAM, tự thử lại khi gặp lỗi mạng thoáng qua (`fetch failed`, `terminated`, timeout, 429/5xx).
 * Mỗi lần thử có timeout riêng bao cả bước kết nối lẫn bước đọc body, nên socket treo cũng không giữ request quá lâu.
 * Lỗi có chủ đích (404/403/415/413) trả ngay, không retry. Hết lượt thử vì lỗi mạng -> kích hoạt fallback trực tiếp từ Google Drive.
 * Nếu fallback cũng không thành công -> trả 502 (không phải 500).
 */
async function fetchUpstreamBuffer(fileId: string, subject: string) {
  try {
    return await withRetry(
      async (attempt) => {
        const timeoutMs = attempt === 1 ? UPSTREAM_ATTEMPT_TIMEOUT_MS : UPSTREAM_RETRY_TIMEOUT_MS;
        const signal = AbortSignal.timeout(timeoutMs);
        const { upstream, upstreamType } = await fetchUpstreamImage(fileId, subject, signal);

        const rawBuffer = await readResponseBufferWithLimit(upstream, MAX_UPSTREAM_BYTES);
        return { rawBuffer, upstreamType };
      },
      {
        attempts: UPSTREAM_MAX_ATTEMPTS,
        baseDelayMs: UPSTREAM_RETRY_BASE_MS,
        isRetryable: (error) => (error instanceof ImageRouteError ? error.retryable : isTransientNetworkError(error)),
      }
    );
  } catch (error) {
    // Lỗi có chủ đích từ phía Worker (404 Not Found, 403 Forbidden, 415 Unsupported, 413 Too large)
    // thì tôn trọng và ném lỗi ngay (không dùng fallback để tránh bypass phân quyền/kiểm tra file)
    if (error instanceof ImageRouteError && !error.retryable && error.status !== 502) {
      throw error;
    }

    // Cứu cánh (Fallback): Nếu Worker bị timeout, 502 hoặc lỗi kết nối sau các lần thử,
    // tự động tải trực tiếp từ Google Drive API nếu có cấu hình OAuth2.
    // Đảm bảo độc giả KHÔNG BAO GIỜ bị lỗi 502 hay TimeoutError.
    try {
      const direct = await fetchDirectDriveImageBuffer(fileId);
      if (direct) {
        console.warn(`[Image Route] Worker upstream timed out/failed for ${fileId}, successfully recovered via direct Google Drive`);
        return direct;
      }
    } catch (fallbackError: unknown) {
      const err = fallbackError as { status?: number; message?: string } | null;
      if (err?.status === 403 || err?.status === 404 || err?.status === 413 || err?.status === 415) {
        throw new ImageRouteError(err.message || 'Image unavailable', err.status);
      }
      console.error(`[Image Route] Direct Google Drive fallback also failed for ${fileId}:`, fallbackError);
    }

    if (error instanceof ImageRouteError) throw error;
    if (isTransientNetworkError(error)) {
      throw new ImageRouteError('Image unavailable', 502, { originalError: error });
    }
    throw error;
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: rawId } = await context.params;
  const id = (rawId || '').replace(/\.(webp|jpg|jpeg|png)$/i, '');
  if (!DRIVE_FILE_ID_PATTERN.test(id)) {
    return imageError('Invalid image id', 400);
  }

  const sessionToken = request.cookies.get('token')?.value;
  const user = await getCurrentUserFromToken(sessionToken);
  if (!user) {
    return imageError('Unauthorized', 401);
  }

  const rateLimit = await checkRateLimit(
    `img:${user.id}:${getClientIp(request.headers)}`,
    getPositiveIntegerEnv('IMAGE_RATE_LIMIT_MAX', DEFAULT_RATE_LIMIT_MAX),
    getPositiveIntegerEnv('IMAGE_RATE_LIMIT_WINDOW_MS', DEFAULT_RATE_LIMIT_WINDOW_MS)
  );
  if (!rateLimit.allowed) {
    return imageError('Too many image requests', 429, {
      'Retry-After': String(rateLimit.retryAfter),
    });
  }

  const isAdmin = user.role === 'admin';
  const isThumb =
    request.nextUrl.searchParams.get('thumb') === '1' || request.nextUrl.searchParams.get('type') === 'thumb';

  // Chống IDOR/BOLA và chống vượt DRM qua ?thumb=1 cho mọi tài khoản không phải admin (cả `user` lẫn `guest`):
  // - Không phải admin luôn phải chứng minh ảnh thuộc bài/chương mà họ có quyền xem (`canViewChapter` chặn chương `restricted` với cả `user`).
  // - Khi xin `?thumb=1`: chỉ phục vụ thumbnail không xáo trộn nếu đó đúng là ảnh bìa của truyện/chương hợp lệ.
  if (!isAdmin) {
    const accessCacheKey = `img_access:${user.id}:${user.role}:${id}:${isThumb ? 't' : 'f'}`;

    let isAllowed = await getApiCache<boolean>(accessCacheKey);
    if (isAllowed === null) {
      try {
        await connectDB();
        const posts = await findOwnerPosts(id, request.nextUrl.searchParams.get('pid'));
        isAllowed = posts.some((post) =>
          authorizeReaderImage(user, post, id, { thumb: isThumb })
        );
        await setApiCache(accessCacheKey, isAllowed, ACCESS_CACHE_TTL_MS);
      } catch (err) {
        // Fail-closed: không kiểm tra được quyền thì từ chối, tuyệt đối không mặc định cho phép
        console.error('Lỗi kiểm tra quyền xem ảnh:', err);
        void logApiError({
          module: '[GET] /api/image/[id] (access check)',
          error: err,
          request,
          metadata: { imageId: id },
          statusCode: 503,
        });
        return imageError('Không thể kiểm tra quyền truy cập ảnh', 503);
      }
    }

    if (!isAllowed) {
      return imageError('Forbidden: Bạn không có quyền truy cập ảnh này', 403);
    }
  }

  const isPreScrambled = request.nextUrl.searchParams.get('pre_scrambled') === '1' && isAdmin;
  const isRaw = request.nextUrl.searchParams.get('raw') === '1' && isAdmin;
  // Chế độ đọc truyện thông thường (xáo trộn trên server): đúng nhánh cuối của hàm này
  const isScrambledRead = !isRaw && !isPreScrambled && !isThumb;
  const thumbCacheKey = `thumb:${id}`;
  const versionTag = (request.nextUrl.searchParams.get('v') || '1').replace(/[^a-zA-Z0-9._-]/g, '') || '1';
  const etag = !isRaw && !isPreScrambled ? `W/"${id}-${isScrambledRead ? 's' : 't'}-${versionTag}"` : undefined;

  if (etag && matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
    return new NextResponse(null, { status: 304, headers: privateImageHeaders(etag) });
  }

  // Quyền truy cập đã được kiểm tra ở trên. Kết quả xáo trộn / thumbnail giống nhau cho mọi người dùng hợp lệ nên dùng chung cache RAM:
  // tránh giải mã + nén lại ~1 giây CPU cho mỗi lần xem hoặc mở màn hình quản trị.
  if (isScrambledRead) {
    const cached = getCachedScrambled(id);
    if (cached) {
      return new NextResponse(new Uint8Array(cached), { status: 200, headers: privateImageHeaders(etag) });
    }
  } else if (!isRaw && !isPreScrambled) {
    const cachedThumb = getCachedScrambled(thumbCacheKey);
    if (cachedThumb) {
      return new NextResponse(new Uint8Array(cachedThumb), { status: 200, headers: privateImageHeaders(etag) });
    }
  }

  try {
    if (isScrambledRead) {
      const scrambledBuffer = await getOrCreateScrambled(id, async () => {
        const { rawBuffer } = await fetchUpstreamBuffer(id, user.id);

        // Chế độ đọc truyện: xáo trộn ảnh trên server (seed do server suy ra, không nhận tham số từ client)
        try {
          return await scrambleImageBuffer(rawBuffer, {
            seed: deriveScrambleSeed(id),
            rows: DEFAULT_SCRAMBLE_ROWS,
            cols: DEFAULT_SCRAMBLE_COLS,
            quality: 90,
          });
        } catch (scrambleErr) {
          // Fail-closed: lỗi xáo trộn không bao giờ được phép trả ảnh gốc cho người dùng
          console.error('Lỗi khi xáo trộn ảnh trên server:', scrambleErr);
          void logApiError({
            module: '[GET] /api/image/[id] (scramble)',
            error: scrambleErr,
            request,
            metadata: { imageId: id },
            statusCode: 500,
          });
          throw new ImageRouteError('Image unavailable', 500);
        }
      });

      return new NextResponse(new Uint8Array(scrambledBuffer), { status: 200, headers: privateImageHeaders(etag) });
    }

    // Admin xem ảnh gốc / ảnh đã xáo trộn sẵn: chuyển tiếp nguyên trạng
    if (isRaw || isPreScrambled) {
      const { rawBuffer, upstreamType } = await fetchUpstreamBuffer(id, user.id);
      const responseHeaders = new Headers();
      responseHeaders.set('Content-Type', upstreamType);
      responseHeaders.set('Cache-Control', 'private, no-store');
      responseHeaders.set('X-Content-Type-Options', 'nosniff');
      return new NextResponse(new Uint8Array(rawBuffer), { status: 200, headers: responseHeaders });
    }

    // Thumbnail: WebP thu nhỏ (tối đa 480px), không xáo trộn; cache & gộp request song song sau bước kiểm quyền.
    const thumbBuffer = await getOrCreateScrambled(thumbCacheKey, async () => {
      const { rawBuffer } = await fetchUpstreamBuffer(id, user.id);
      try {
        return await sharp(rawBuffer)
          .resize({ width: 480, withoutEnlargement: true })
          .webp({ quality: 85 })
          .toBuffer();
      } catch (thumbErr) {
        console.error('Error generating thumbnail in image route:', thumbErr);
        throw new ImageRouteError('Image unavailable', 500);
      }
    });

    return new NextResponse(new Uint8Array(thumbBuffer), { status: 200, headers: privateImageHeaders(etag) });
  } catch (error) {
    if (error instanceof ImageRouteError) {
      if (error.originalError) {
        // Đã thử lại hết lượt mà upstream vẫn lỗi mạng: báo Telegram (kèm lỗi gốc) nhưng trả 502 cho client
        console.error('Upstream image unreachable after retries:', error.originalError);
        void logApiError({
          module: '[GET] /api/image/[id] (upstream)',
          error: error.originalError,
          request,
          metadata: { imageId: id, attempts: UPSTREAM_MAX_ATTEMPTS },
          statusCode: error.status,
        });
      }
      return imageError(error.message, error.status);
    }

    console.error('Error serving signed image:', error);
    void logApiError({
      module: '[GET] /api/image/[id]',
      error,
      request,
      metadata: { imageId: id },
      statusCode: 500,
    });
    return imageError('Image unavailable', 500);
  }
}
