import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isDirectDriveConfigured, fetchDirectDriveImageBuffer, type DirectDriveError } from './driveDirect';

function hasStatus(err: unknown, status: number): boolean {
  return typeof err === 'object' && err !== null && (err as DirectDriveError).status === status;
}

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const VALID_PNG = Buffer.concat([PNG_HEADER, Buffer.alloc(20, 1)]);
const ROOT = 'ROOT_FOLDER_ID';
const FOLDER = 'application/vnd.google-apps.folder';

type Meta = { mimeType?: string; parents?: string[]; trashed?: boolean };

/** Drive giả lập: lời gọi có `fields` trả metadata, lời gọi `alt: 'media'` trả nội dung */
function makeDrive(media: () => Promise<{ data: unknown }>, metas: Record<string, Meta> = {}) {
  return {
    files: {
      get: async (params: { fileId: string; alt?: 'media'; fields?: string }) => {
        if (params.alt === 'media') return media();
        return { data: metas[params.fileId] ?? { mimeType: 'image/png', parents: [ROOT] } };
      },
    },
  };
}

describe('isDirectDriveConfigured', () => {
  it('kiểm tra đúng trạng thái cấu hình biến môi trường', () => {
    const originalEnv = { ...process.env };
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_REFRESH_TOKEN;
    assert.equal(isDirectDriveConfigured(), false);

    process.env.GOOGLE_CLIENT_ID = 'id';
    process.env.GOOGLE_CLIENT_SECRET = 'secret';
    process.env.GOOGLE_REFRESH_TOKEN = 'refresh';
    assert.equal(isDirectDriveConfigured(), true);

    process.env = originalEnv;
  });
});

describe('fetchDirectDriveImageBuffer', () => {
  it('trả null khi không có drive instance hoặc cấu hình', async () => {
    const originalEnv = { ...process.env };
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_REFRESH_TOKEN;

    const res = await fetchDirectDriveImageBuffer('anyId');
    assert.equal(res, null);

    process.env = originalEnv;
  });

  it('lấy thành công và nhận diện đúng định dạng ảnh từ drive giả lập', async () => {
    const result = await fetchDirectDriveImageBuffer('VALID_FILE', {
      driveInstance: makeDrive(async () => ({ data: VALID_PNG })),
      rootFolderId: ROOT,
    });
    assert.ok(result);
    assert.equal(result.upstreamType, 'image/png');
    assert.equal(result.rawBuffer.length, VALID_PNG.length);
  });

  it('từ chối khi file không phải ảnh hợp lệ (415)', async () => {
    await assert.rejects(
      fetchDirectDriveImageBuffer('SVG_FILE', {
        driveInstance: makeDrive(async () => ({ data: Buffer.from('<svg></svg>') })),
        rootFolderId: ROOT,
      }),
      (err: unknown) => hasStatus(err, 415)
    );
  });

  it('từ chối khi file vượt quá kích thước cho phép (413)', async () => {
    await assert.rejects(
      fetchDirectDriveImageBuffer('BIG_FILE', {
        driveInstance: makeDrive(async () => ({ data: Buffer.concat([PNG_HEADER, Buffer.alloc(100)]) })),
        maxBytes: 50,
        rootFolderId: ROOT,
      }),
      (err: unknown) => hasStatus(err, 413)
    );
  });

  it('báo lỗi 404 khi file không tồn tại trên Drive', async () => {
    const mockDrive = {
      files: {
        get: async () => {
          const err: DirectDriveError = new Error('File not found');
          err.status = 404;
          throw err;
        },
      },
    };

    await assert.rejects(
      fetchDirectDriveImageBuffer('NONEXISTENT_FILE', { driveInstance: mockDrive, rootFolderId: ROOT }),
      (err: unknown) => hasStatus(err, 404)
    );
  });

  it('trả null khi lỗi mạng hoặc lỗi không xác định để route tiếp tục xử lý', async () => {
    const mockDrive = {
      files: {
        get: async () => {
          throw new Error('Connection reset');
        },
      },
    };

    const res = await fetchDirectDriveImageBuffer('ERROR_FILE', { driveInstance: mockDrive, rootFolderId: ROOT });
    assert.equal(res, null);
  });

  it('phạm vi thư mục: ảnh NGOÀI thư mục truyện bị từ chối 403 và không tải nội dung', async () => {
    let mediaCalls = 0;
    const drive = makeDrive(
      async () => {
        mediaCalls++;
        return { data: VALID_PNG };
      },
      { FILE_PRIVATE: { parents: ['PERSONAL_PHOTOS'] }, PERSONAL_PHOTOS: { mimeType: FOLDER, parents: ['MY_DRIVE'] } }
    );
    await assert.rejects(
      fetchDirectDriveImageBuffer('FILE_PRIVATE', { driveInstance: drive, rootFolderId: ROOT }),
      (err: unknown) => hasStatus(err, 403)
    );
    assert.equal(mediaCalls, 0, 'không được tải nội dung file ngoài phạm vi');
  });

  it('phạm vi thư mục: ảnh trong thư mục con (truyện/chương) của thư mục gốc được phép', async () => {
    const drive = makeDrive(async () => ({ data: VALID_PNG }), {
      FILE_NESTED: { parents: ['CHAPTER_DIR'] },
      CHAPTER_DIR: { mimeType: FOLDER, parents: ['POST_DIR'] },
      POST_DIR: { mimeType: FOLDER, parents: [ROOT] },
    });
    const res = await fetchDirectDriveImageBuffer('FILE_NESTED', { driveInstance: drive, rootFolderId: ROOT });
    assert.ok(res);
  });

  it('phạm vi thư mục: file trong thùng rác → 404; chưa cấu hình thư mục gốc → không dùng cứu cánh', async () => {
    const trashed = makeDrive(async () => ({ data: VALID_PNG }), { FILE_TRASH: { parents: [ROOT], trashed: true } });
    await assert.rejects(
      fetchDirectDriveImageBuffer('FILE_TRASH', { driveInstance: trashed, rootFolderId: ROOT }),
      (err: unknown) => hasStatus(err, 404)
    );
    const ok = makeDrive(async () => ({ data: VALID_PNG }));
    assert.equal(await fetchDirectDriveImageBuffer('ANY', { driveInstance: ok, rootFolderId: null }), null);
  });
});
