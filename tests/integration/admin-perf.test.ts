/**
 * Kiểm thử tích hợp cho tối ưu trang quản trị & cache thumbnail:
 * - GET /api/image/[id]?thumb=1: cache RAM theo khóa thumb:<id>, gộp request song song, vẫn kiểm quyền guest (RBAC/IDOR)
 * - getInitialAdminData: truy vấn MongoDB + cache cho SSR /admin
 *
 *   MONGODB_TEST_URI=mongodb://127.0.0.1:27017/sutie_test npm run test:integration
 * CẢNH BÁO: database `<MONGODB_TEST_URI>_adminperf` bị xóa sau khi chạy.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
import sharp from 'sharp';

const [baseUri, uriQuery] = (process.env.MONGODB_TEST_URI || '').split('?');
const MONGO_URI = baseUri ? `${baseUri}_adminperf${uriQuery ? `?${uriQuery}` : ''}` : undefined;
const skip = MONGO_URI ? false : 'MONGODB_TEST_URI chưa được đặt';

const JWT_SECRET = 'admin-perf-secret-admin-perf-secret-1234';
const WORKER = 'https://worker.test';
const img = (id: string) => `${WORKER}/image/${id}`;

type RouteContext<T> = { params: Promise<T> };

async function makeSampleImage() {
  const width = 800;
  const height = 1200;
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      raw[i] = Math.floor((x / width) * 255);
      raw[i + 1] = Math.floor((y / height) * 255);
      raw[i + 2] = 180;
    }
  }
  return sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

describe('Tích hợp: cache thumbnail & dữ liệu SSR trang quản trị', { skip }, () => {
  const realFetch = globalThis.fetch;
  let mongoose: typeof import('mongoose').default;
  let original: Buffer;
  let upstreamCalls = 0;
  let adminId = '';
  let adminCookie = '';
  let guestCookie = '';
  let pubPostId = '';
  let resPostId = '';

  const clearCaches = async () => {
    const { clearScrambledImageCache } = await import('@/lib/scrambledImageCache');
    clearScrambledImageCache();
    (globalThis as { sutieApiCache?: Map<string, unknown> }).sutieApiCache?.clear();
  };

  async function requestImage(id: string, query: string, cookie: string) {
    const { GET } = await import('@/app/api/image/[id]/route');
    const request = new NextRequest(`http://localhost:3000/api/image/${id}.webp${query}`, {
      headers: { cookie, 'x-forwarded-for': '203.0.113.88' },
    });
    const response = await GET(request, {
      params: Promise.resolve({ id: `${id}.webp` }),
    } as RouteContext<{ id: string }>);
    return {
      status: response.status,
      headers: response.headers,
      body: Buffer.from(await response.arrayBuffer()),
    };
  }

  before(async () => {
    process.env.MONGODB_URI = MONGO_URI;
    process.env.JWT_SECRET = JWT_SECRET;
    process.env.CLOUDFLARE_WORKER_URL = WORKER;
    process.env.IMAGE_SIGNING_SECRET = 'admin-perf-signing-secret';
    process.env.IMAGE_RATE_LIMIT_MAX = '100000';
    delete process.env.REDIS_URL;

    original = await makeSampleImage();
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith(`${WORKER}/image/`)) {
        upstreamCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 15));
        return new Response(new Uint8Array(original), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    mongoose = (await import('mongoose')).default;
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    const { User } = await import('@/models/User');
    const { Post } = await import('@/models/Post');
    const { Tag } = await import('@/models/Tag');
    await Promise.all([User.init(), Post.init(), Tag.init()]);

    const [admin, guest] = await Promise.all([
      User.create({ email: 'admin-perf@gmail.com', password: 'xxxxxx', name: 'Admin', role: 'admin', isVerified: true }),
      User.create({ email: 'guest-perf@gmail.com', password: 'xxxxxx', name: 'Guest', role: 'guest', isVerified: true }),
    ]);

    adminId = String(admin._id);
    const secret = new TextEncoder().encode(JWT_SECRET);
    const sign = (u: { _id: unknown; email: string; name: string; role: string }) =>
      new SignJWT({ id: String(u._id), email: u.email, name: u.name, role: u.role })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(secret);

    adminCookie = `token=${await sign(admin)}`;
    guestCookie = `token=${await sign(guest)}`;

    const pub = await Post.create({
      title: 'Public Story',
      author: 'Tac gia 1',
      tags: ['ongoing'],
      accessType: 'public',
      chapters: [{ title: 'Chương 1', chapterNumber: 1, content: 'text', images: [img('THUMBIMG0001')] }],
    });
    const res = await Post.create({
      title: 'Restricted Story',
      author: 'Tac gia 2',
      tags: ['complete'],
      accessType: 'restricted',
      chapters: [{ title: 'Chương 1', chapterNumber: 1, content: 'secret', images: [img('RESTHUMB0001')] }],
    });
    await Tag.create([{ name: 'ongoing' }, { name: 'complete' }, { name: 'action' }]);

    pubPostId = String(pub._id);
    resPostId = String(res._id);
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await clearCaches();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('thumbnail ?thumb=1 gộp request song song và dùng cache RAM cho lần tải sau', async () => {
    await clearCaches();
    upstreamCalls = 0;

    const results = await Promise.all(
      Array.from({ length: 10 }, () => requestImage('THUMBIMG0001', `?thumb=1&pid=${pubPostId}`, adminCookie))
    );

    assert.ok(results.every((r) => r.status === 200));
    assert.equal(upstreamCalls, 1, '10 request thumbnail song song chỉ gọi upstream đúng 1 lần');

    const meta = await sharp(results[0].body).metadata();
    assert.equal(meta.format, 'webp');
    assert.ok((meta.width || 0) <= 480, `width phải <= 480, thực tế ${meta.width}`);

    // Guest truy cập ảnh bìa truyện công khai: dùng lại thumbnail trong cache RAM
    const guestRes = await requestImage('THUMBIMG0001', `?thumb=1&pid=${pubPostId}`, guestCookie);
    assert.equal(guestRes.status, 200);
    assert.equal(upstreamCalls, 1, 'lần tải sau lấy từ RAM cache, không gọi upstream');
  });

  it('cache thumbnail KHÔNG làm rò rỉ quyền đọc ảnh restricted cho guest (vẫn trả 403)', async () => {
    await clearCaches();
    upstreamCalls = 0;

    // Admin làm nóng cache thumbnail của truyện restricted
    const adminRes = await requestImage('RESTHUMB0001', `?thumb=1&pid=${resPostId}`, adminCookie);
    assert.equal(adminRes.status, 200);
    assert.equal(upstreamCalls, 1);

    // Guest không có quyền vẫn bị chặn 403 dù thumbnail đang nằm trong RAM cache
    const guestRes = await requestImage('RESTHUMB0001', `?thumb=1&pid=${resPostId}`, guestCookie);
    assert.equal(guestRes.status, 403);
  });

  it('cache thumb:<id> tách biệt hoàn toàn với ảnh đọc chương đã xáo trộn <id>', async () => {
    await clearCaches();
    upstreamCalls = 0;

    const thumbRes = await requestImage('THUMBIMG0001', `?thumb=1&pid=${pubPostId}`, adminCookie);
    assert.equal(thumbRes.status, 200);
    assert.equal(upstreamCalls, 1);

    // Yêu cầu đọc chương (không có thumb=1) không được trả nhầm buffer thumbnail
    const readRes = await requestImage('THUMBIMG0001', `?pid=${pubPostId}`, adminCookie);
    assert.equal(readRes.status, 200);
    assert.equal(upstreamCalls, 2);

    const readMeta = await sharp(readRes.body).metadata();
    assert.equal(readMeta.width, 800);
    assert.ok(!readRes.body.equals(thumbRes.body));
  });

  it('getInitialAdminData trả danh sách bài viết & tag gọn cho SSR /admin, dùng cache ở lần gọi sau', async () => {
    await clearCaches();
    const { getInitialAdminData } = await import('@/lib/adminCatalog');
    const { Post } = await import('@/models/Post');

    const first = await getInitialAdminData(adminId);
    assert.equal(first.initialPosts.length, 2);
    assert.equal(first.initialTags.length, 3);
    assert.deepEqual(
      first.initialTags.map((t) => t.name),
      ['action', 'complete', 'ongoing']
    );

    const pubItem = first.initialPosts.find((p) => p._id === pubPostId);
    assert.ok(pubItem);
    assert.equal(pubItem.content, '');
    assert.ok(pubItem.images[0].startsWith('/api/image/THUMBIMG0001'));
    assert.ok(pubItem.images[0].includes(`pid=${pubPostId}`));
    assert.ok(!pubItem.images[0].includes('worker.test'));

    // Xác nhận sử dụng tags:list cache và posts:catalog cache khi có sẵn
    const { Tag } = await import('@/models/Tag');
    const { setApiCache } = await import('@/lib/api-cache');
    await Tag.deleteMany({});
    await setApiCache(
      'posts:catalog',
      {
        posts: [
          {
            _id: pubPostId,
            title: 'Cached Story',
            tags: ['ongoing'],
            author: 'Cached Author',
            accessType: 'public',
            coverImage: img('CACHEDCOVER1'),
          },
        ],
        tags: [],
      },
      60_000
    );

    const second = await getInitialAdminData(adminId);
    assert.equal(second.initialTags.length, 3);
    assert.equal(second.initialPosts.length, 1);
    assert.equal(second.initialPosts[0].title, 'Cached Story');
    assert.ok(second.initialPosts[0].images[0].startsWith('/api/image/CACHEDCOVER1'));
  });
});
