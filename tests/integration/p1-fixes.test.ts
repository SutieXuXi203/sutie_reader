/**
 * Kiểm thử tích hợp cho các bản vá P1 Backend/DB/Validation:
 * - BE-02 / BE-13 / SEC-09: DELETE /share validate chapterNumber & email nghiêm ngặt, trả 404 khi matchedCount=0;
 *   GET /share lọc bỏ chương bị khóa với non-admin; POST /share (add_user) nguyên tử và xóa cache.
 * - BE-06 / INT-06: GET /api/posts/[id]/chapters/1 hỗ trợ legacy Oneshot (chapters: []).
 * - BE-03: PUT & DELETE /api/posts/[id] xóa cache img_access: và admin:shares.
 * - INT-10(1): POST /api/posts và POST/PUT /api/tags chặn chuỗi chỉ có khoảng trắng -> 400 (không 500),
 *   và PUT /api/tags đổi tên trùng -> 409.
 *
 * Chạy: MONGODB_TEST_URI=mongodb://127.0.0.1:27017/sutie_p1_tmp npx tsx --conditions=react-server --test tests/integration/p1-fixes.test.ts
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
import type { Types } from 'mongoose';

const BASE_URI = process.env.MONGODB_TEST_URI;
const skip = BASE_URI ? false : 'MONGODB_TEST_URI chưa được đặt';
const JWT_SECRET = 'p1-fixes-secret-p1-fixes-secret-123456';
const WORKER = 'https://worker.test';

function withDbSuffix(uri: string, suffix: string): string {
  const url = new URL(uri);
  const name = url.pathname.replace(/^\//, '') || 'sutie_test';
  url.pathname = `/${name}${suffix}`;
  return url.toString();
}

let ipCounter = 1;
const nextIp = () => `10.88.${Math.floor(ipCounter++ / 250)}.${ipCounter % 250}`;

function makeReq(
  method: string,
  path: string,
  opts: { cookie?: string; body?: unknown; ip?: string } = {}
) {
  return new NextRequest(`http://localhost:3000${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': opts.ip ?? nextIp(),
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
}

describe('Tích hợp P1 Fixes: Share ACL, Oneshot chapters/1, Cache invalidation & Trim validation', { skip }, () => {
  let mongoose: typeof import('mongoose').default;
  let adminCookie = '';
  let guestCookie = '';
  let userCookie = '';
  let guestUser: { _id: Types.ObjectId; email: string };
  let aliceUser: { _id: Types.ObjectId; email: string };
  let bobUser: { _id: Types.ObjectId; email: string };

  before(async () => {
    process.env.MONGODB_URI = withDbSuffix(BASE_URI!, '_p1fixes');
    process.env.JWT_SECRET = JWT_SECRET;
    process.env.CLOUDFLARE_WORKER_URL = WORKER;
    process.env.IMAGE_SIGNING_SECRET = 'p1-fixes-signing-secret';
    delete process.env.REDIS_URL;
    delete process.env.UNLOCK_PIN;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.ADMIN_USERNAME;
    delete process.env.TEST_USERNAME;

    mongoose = (await import('mongoose')).default;
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    await mongoose.connection.dropDatabase();

    const { User } = await import('@/models/User');
    const { Post } = await import('@/models/Post');
    const { Tag } = await import('@/models/Tag');
    const { Bookmark } = await import('@/models/Bookmark');
    await Promise.all([User.init(), Post.init(), Tag.init(), Bookmark.init()]);

    const secret = new TextEncoder().encode(JWT_SECRET);
    const signToken = (u: { _id: unknown; email: string; name: string; role: string }) =>
      new SignJWT({ id: String(u._id), email: u.email, name: u.name, role: u.role })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(secret);

    const admin = await User.create({
      email: 'p1-admin@gmail.com',
      password: 'x'.repeat(12),
      name: 'P1 Admin',
      role: 'admin',
      isVerified: true,
    });
    const guest = await User.create({
      email: 'p1-guest@gmail.com',
      password: 'x'.repeat(12),
      name: 'P1 Guest',
      role: 'guest',
      isVerified: true,
    });
    const member = await User.create({
      email: 'p1-member@gmail.com',
      password: 'x'.repeat(12),
      name: 'P1 Member',
      role: 'user',
      isVerified: true,
    });
    const alice = await User.create({
      email: 'p1-alice@gmail.com',
      password: 'x'.repeat(12),
      name: 'Alice',
      role: 'guest',
      isVerified: true,
    });
    const bob = await User.create({
      email: 'p1-bob@gmail.com',
      password: 'x'.repeat(12),
      name: 'Bob',
      role: 'guest',
      isVerified: true,
    });

    guestUser = { _id: guest._id as Types.ObjectId, email: guest.email };
    aliceUser = { _id: alice._id as Types.ObjectId, email: alice.email };
    bobUser = { _id: bob._id as Types.ObjectId, email: bob.email };
    adminCookie = `token=${await signToken(admin)}`;
    guestCookie = `token=${await signToken(guest)}`;
    userCookie = `token=${await signToken(member)}`;
  });

  after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('BE-02 / BE-13 / SEC-09: /api/posts/[id]/share', () => {
    it('DELETE /share từ chối chapterNumber/email không hợp lệ (400), không xóa toàn bộ truyện, trả 404 khi matchedCount=0 và xóa cache', async () => {
      const { Post } = await import('@/models/Post');
      const { DELETE } = await import('@/app/api/posts/[id]/share/route');
      const { setApiCache, getApiCache } = await import('@/lib/api-cache');

      const post = await Post.create({
        title: 'Share Delete Validation',
        accessType: 'restricted',
        sharedWith: [{ email: guestUser.email, userId: guestUser._id, role: 'viewer' }],
        accessedUsers: [{ email: guestUser.email, userId: guestUser._id, name: 'Guest', role: 'guest' }],
        chapters: [
          {
            title: 'Ch 1',
            chapterNumber: 1,
            images: [`${WORKER}/image/SHAREIMG0001`],
            accessType: 'restricted',
            sharedWith: [{ email: guestUser.email, userId: guestUser._id, role: 'viewer' }],
          },
        ],
      });

      const invalidQueries = [
        `/api/posts/${post._id}/share?email=${guestUser.email}&chapterNumber=abc`,
        `/api/posts/${post._id}/share?email=${guestUser.email}&chapterNumber=0`,
        `/api/posts/${post._id}/share?email=${guestUser.email}&chapterNumber=-1`,
        `/api/posts/${post._id}/share?email=${guestUser.email}&chapterNumber=1.5`,
        `/api/posts/${post._id}/share?email=${guestUser.email}&chapterNumber=`,
        `/api/posts/${post._id}/share?email=not-an-email`,
        `/api/posts/${post._id}/share?email=`,
      ];

      for (const path of invalidQueries) {
        const res = await DELETE(makeReq('DELETE', path, { cookie: adminCookie }), {
          params: Promise.resolve({ id: String(post._id) }),
        });
        assert.equal(res.status, 400, `Phải trả 400 cho ${path}`);
      }

      // Invalid chapterNumber trong body JSON cũng phải trả 400
      const badBodyRes = await DELETE(
        makeReq('DELETE', `/api/posts/${post._id}/share`, {
          cookie: adminCookie,
          body: { email: guestUser.email, chapterNumber: 'abc' },
        }),
        { params: Promise.resolve({ id: String(post._id) }) }
      );
      assert.equal(badBodyRes.status, 400);

      // Xác nhận không bị xóa nhầm sau các request 400
      const intact = await Post.findById(post._id).lean<{
        sharedWith: Array<{ email: string }>;
        accessedUsers: Array<{ email: string }>;
        chapters: Array<{ sharedWith: Array<{ email: string }> }>;
      }>();
      assert.equal(intact?.sharedWith.length, 1);
      assert.equal(intact?.accessedUsers.length, 1);
      assert.equal(intact?.chapters[0].sharedWith.length, 1);

      // Chapter không tồn tại -> 404
      const missingChapRes = await DELETE(
        makeReq('DELETE', `/api/posts/${post._id}/share?email=${guestUser.email}&chapterNumber=99`, {
          cookie: adminCookie,
        }),
        { params: Promise.resolve({ id: String(post._id) }) }
      );
      assert.equal(missingChapRes.status, 404);

      // Post không tồn tại -> 404
      const missingPostId = String(new mongoose.Types.ObjectId());
      const missingPostRes = await DELETE(
        makeReq('DELETE', `/api/posts/${missingPostId}/share?email=${guestUser.email}`, {
          cookie: adminCookie,
        }),
        { params: Promise.resolve({ id: missingPostId }) }
      );
      assert.equal(missingPostRes.status, 404);

      // Xóa hợp lệ ở cấp post và kiểm tra cache invalidation
      await setApiCache('posts:list', ['stale'], 60_000);
      await setApiCache('img_access:test', { allowed: true }, 60_000);
      await setApiCache('admin:shares', { posts: [] }, 60_000);

      const okDelete = await DELETE(
        makeReq('DELETE', `/api/posts/${post._id}/share?email=${guestUser.email}`, {
          cookie: adminCookie,
        }),
        { params: Promise.resolve({ id: String(post._id) }) }
      );
      assert.equal(okDelete.status, 200);
      assert.equal(await getApiCache('posts:list'), null);
      assert.equal(await getApiCache('img_access:test'), null);
      assert.equal(await getApiCache('admin:shares'), null);
    });

    it('GET /share lọc bỏ các chương bị khóa mà non-admin không có quyền xem trên truyện public', async () => {
      const { Post } = await import('@/models/Post');
      const { GET } = await import('@/app/api/posts/[id]/share/route');

      const post = await Post.create({
        title: 'Public With Locked Chapter',
        accessType: 'public',
        chapters: [
          {
            title: 'Ch 1 Public Inherit',
            chapterNumber: 1,
            accessType: 'inherit',
            images: [`${WORKER}/image/PUBCH10001`],
          },
          {
            title: 'Ch 2 Secret Restricted',
            chapterNumber: 2,
            accessType: 'restricted',
            translator: 'Secret Translator',
            sharedWith: [{ email: aliceUser.email, userId: aliceUser._id, role: 'viewer' }],
            images: [`${WORKER}/image/LOCKEDCH201`],
          },
          {
            title: 'Ch 3 Shared To Guest',
            chapterNumber: 3,
            accessType: 'restricted',
            sharedWith: [{ email: guestUser.email, userId: guestUser._id, role: 'viewer' }],
            images: [`${WORKER}/image/SHAREDCH301`],
          },
        ],
      });

      const guestRes = await GET(makeReq('GET', `/api/posts/${post._id}/share`, { cookie: guestCookie }), {
        params: Promise.resolve({ id: String(post._id) }),
      });
      assert.equal(guestRes.status, 200);
      const guestJson = (await guestRes.json()) as {
        chapters: Array<{ chapterNumber: number; title: string }>;
      };
      assert.deepEqual(
        guestJson.chapters.map((c) => c.chapterNumber),
        [1, 3],
        'Guest không được thấy thông tin Chương 2 bị khóa'
      );

      const userRes = await GET(makeReq('GET', `/api/posts/${post._id}/share`, { cookie: userCookie }), {
        params: Promise.resolve({ id: String(post._id) }),
      });
      assert.equal(userRes.status, 200);
      const userJson = (await userRes.json()) as {
        chapters: Array<{ chapterNumber: number }>;
      };
      assert.deepEqual(
        userJson.chapters.map((c) => c.chapterNumber),
        [1],
        'Member thường không được thấy Chương 2/3 restricted không share cho mình'
      );

      const adminRes = await GET(makeReq('GET', `/api/posts/${post._id}/share`, { cookie: adminCookie }), {
        params: Promise.resolve({ id: String(post._id) }),
      });
      assert.equal(adminRes.status, 200);
      const adminJson = (await adminRes.json()) as {
        chapters: Array<{ chapterNumber: number }>;
      };
      assert.deepEqual(adminJson.chapters.map((c) => c.chapterNumber), [1, 2, 3]);
    });

    it('POST /share (add_user) cập nhật nguyên tử đồng thời không ghi đè mất quyền và xóa cache', async () => {
      const { Post } = await import('@/models/Post');
      const { POST } = await import('@/app/api/posts/[id]/share/route');
      const { setApiCache, getApiCache } = await import('@/lib/api-cache');

      const post = await Post.create({
        title: 'Concurrent Share',
        accessType: 'restricted',
        chapters: [
          { title: 'Ch 1', chapterNumber: 1, accessType: 'restricted', images: [`${WORKER}/image/CONC1`] },
          { title: 'Ch 2', chapterNumber: 2, accessType: 'restricted', images: [`${WORKER}/image/CONC2`] },
        ],
      });

      await setApiCache('img_access:conc', { allowed: false }, 60_000);
      await setApiCache('admin:shares', { posts: [] }, 60_000);

      // Hai request đồng thời thêm Alice và Bob vào cấp truyện
      const [rAlice, rBob] = await Promise.all([
        POST(
          makeReq('POST', `/api/posts/${post._id}/share`, {
            cookie: adminCookie,
            body: { action: 'add_user', email: aliceUser.email },
          }),
          { params: Promise.resolve({ id: String(post._id) }) }
        ),
        POST(
          makeReq('POST', `/api/posts/${post._id}/share`, {
            cookie: adminCookie,
            body: { action: 'add_user', email: bobUser.email },
          }),
          { params: Promise.resolve({ id: String(post._id) }) }
        ),
      ]);
      assert.equal(rAlice.status, 200);
      assert.equal(rBob.status, 200);
      assert.equal(await getApiCache('img_access:conc'), null);
      assert.equal(await getApiCache('admin:shares'), null);

      // Hai request đồng thời thêm cùng một email vào Chương 1 -> chỉ 1 thành công, 1 bị từ chối 400
      const dupResults = await Promise.all([
        POST(
          makeReq('POST', `/api/posts/${post._id}/share`, {
            cookie: adminCookie,
            body: { action: 'add_user', email: aliceUser.email, chapterNumber: 1 },
          }),
          { params: Promise.resolve({ id: String(post._id) }) }
        ),
        POST(
          makeReq('POST', `/api/posts/${post._id}/share`, {
            cookie: adminCookie,
            body: { action: 'add_user', email: aliceUser.email, chapterNumber: 1 },
          }),
          { params: Promise.resolve({ id: String(post._id) }) }
        ),
      ]);
      const dupStatuses = dupResults.map((r) => r.status).sort();
      assert.deepEqual(dupStatuses, [200, 400]);

      // Thêm Alice vào Chương 2 dù Alice đã có trong Chương 1 -> phải thành công 200 ($elemMatch)
      const ch2Res = await POST(
        makeReq('POST', `/api/posts/${post._id}/share`, {
          cookie: adminCookie,
          body: { action: 'add_user', email: aliceUser.email, chapterNumber: 2 },
        }),
        { params: Promise.resolve({ id: String(post._id) }) }
      );
      assert.equal(ch2Res.status, 200);

      const saved = await Post.findById(post._id).lean<{
        sharedWith: Array<{ email: string }>;
        chapters: Array<{ chapterNumber: number; sharedWith: Array<{ email: string }> }>;
      }>();
      assert.deepEqual(saved?.sharedWith.map((s) => s.email).sort(), [aliceUser.email, bobUser.email]);
      assert.equal(saved?.chapters[0].sharedWith.length, 1);
      assert.equal(saved?.chapters[1].sharedWith.length, 1);
    });
  });

  describe('BE-06 / INT-06: Legacy Oneshot GET /api/posts/[id]/chapters/1', () => {
    it('tổng hợp chương 1 ảo cho truyện Oneshot cũ (chapters: []) và kiểm tra canViewPost', async () => {
      const { Post } = await import('@/models/Post');
      const { GET } = await import('@/app/api/posts/[id]/chapters/[chapterNumber]/route');

      const publicOneshot = await Post.create({
        title: 'Legacy Public Oneshot',
        accessType: 'public',
        chapters: [],
        content: 'Legacy story content',
        images: [`${WORKER}/image/ONESHOTPUB01`],
      });

      const restrictedOneshot = await Post.create({
        title: 'Legacy Restricted Oneshot',
        accessType: 'restricted',
        sharedWith: [{ email: aliceUser.email, userId: aliceUser._id, role: 'viewer' }],
        chapters: [],
        images: [`${WORKER}/image/ONESHOTRES01`],
      });

      const okRes = await GET(
        makeReq('GET', `/api/posts/${publicOneshot._id}/chapters/1`, { cookie: guestCookie }),
        { params: Promise.resolve({ id: String(publicOneshot._id), chapterNumber: '1' }) }
      );
      assert.equal(okRes.status, 200);
      const okJson = (await okRes.json()) as { chapterNumber: number; imageCount: number; images: string[] };
      assert.equal(okJson.chapterNumber, 1);
      assert.equal(okJson.imageCount, 1);
      assert.match(okJson.images[0], /^\/api\/image\/ONESHOTPUB01\.webp/);

      const ch2Res = await GET(
        makeReq('GET', `/api/posts/${publicOneshot._id}/chapters/2`, { cookie: guestCookie }),
        { params: Promise.resolve({ id: String(publicOneshot._id), chapterNumber: '2' }) }
      );
      assert.equal(ch2Res.status, 404);

      const unauthRes = await GET(
        makeReq('GET', `/api/posts/${restrictedOneshot._id}/chapters/1`),
        { params: Promise.resolve({ id: String(restrictedOneshot._id), chapterNumber: '1' }) }
      );
      assert.equal(unauthRes.status, 401);

      const deniedRes = await GET(
        makeReq('GET', `/api/posts/${restrictedOneshot._id}/chapters/1`, { cookie: guestCookie }),
        { params: Promise.resolve({ id: String(restrictedOneshot._id), chapterNumber: '1' }) }
      );
      assert.equal(deniedRes.status, 403);

      const sharedRes = await GET(
        makeReq('GET', `/api/posts/${restrictedOneshot._id}/chapters/1`, { cookie: `token=${await (async () => {
          const secret = new TextEncoder().encode(JWT_SECRET);
          return new SignJWT({ id: String(aliceUser._id), email: aliceUser.email, name: 'Alice', role: 'guest' })
            .setProtectedHeader({ alg: 'HS256' })
            .setIssuedAt()
            .setExpirationTime('1h')
            .sign(secret);
        })()}` }),
        { params: Promise.resolve({ id: String(restrictedOneshot._id), chapterNumber: '1' }) }
      );
      assert.equal(sharedRes.status, 200);
    });
  });

  describe('BE-03 & INT-10(1): Cache invalidation trên PUT/DELETE /posts/[id] & Trim validation cho Posts/Tags', () => {
    it('PUT và DELETE /api/posts/[id] xóa đủ cache posts:, img_access:, admin:shares', async () => {
      const { Post } = await import('@/models/Post');
      const { PUT, DELETE } = await import('@/app/api/posts/[id]/route');
      const { setApiCache, getApiCache } = await import('@/lib/api-cache');

      const post = await Post.create({
        title: 'Cache Invalidation Post',
        accessType: 'public',
        chapters: [{ title: 'C1', chapterNumber: 1, content: 'text', images: [`${WORKER}/image/CACHEIMG001`] }],
      });

      await setApiCache('posts:list', ['stale'], 60_000);
      await setApiCache('img_access:k1', { allowed: true }, 60_000);
      await setApiCache('admin:shares', { posts: [] }, 60_000);

      const putRes = await PUT(
        makeReq('PUT', `/api/posts/${post._id}`, {
          cookie: adminCookie,
          body: {
            title: 'Cache Invalidation Post Updated',
            chapters: [{ title: 'C1', chapterNumber: 1, content: 'updated', images: [`${WORKER}/image/CACHEIMG001`] }],
          },
        }),
        { params: Promise.resolve({ id: String(post._id) }) }
      );
      assert.equal(putRes.status, 200);
      assert.equal(await getApiCache('posts:list'), null);
      assert.equal(await getApiCache('img_access:k1'), null);
      assert.equal(await getApiCache('admin:shares'), null);

      await setApiCache('posts:list', ['stale'], 60_000);
      await setApiCache('img_access:k2', { allowed: true }, 60_000);
      await setApiCache('admin:shares', { posts: [] }, 60_000);

      const delRes = await DELETE(
        makeReq('DELETE', `/api/posts/${post._id}?isDraft=true`, { cookie: adminCookie }),
        { params: Promise.resolve({ id: String(post._id) }) }
      );
      assert.equal(delRes.status, 200);
      assert.equal(await getApiCache('posts:list'), null);
      assert.equal(await getApiCache('img_access:k2'), null);
      assert.equal(await getApiCache('admin:shares'), null);
    });

    it('POST /api/posts và POST/PUT /api/tags trả 400 với chuỗi khoảng trắng và 409 khi đổi tên tag trùng', async () => {
      const { POST: postCreate } = await import('@/app/api/posts/route');
      const { POST: tagCreate, PUT: tagUpdate } = await import('@/app/api/tags/route');

      const whitespacePost = await postCreate(
        makeReq('POST', '/api/posts', {
          cookie: adminCookie,
          body: { title: '   ', content: 'hello' },
        })
      );
      assert.equal(whitespacePost.status, 400);

      const whitespaceTag = await tagCreate(
        makeReq('POST', '/api/tags', {
          cookie: adminCookie,
          body: { name: '   ' },
        })
      );
      assert.equal(whitespaceTag.status, 400);

      const whitespaceRenameOld = await tagUpdate(
        makeReq('PUT', '/api/tags', {
          cookie: adminCookie,
          body: { oldTag: '   ', newTag: 'fantasy' },
        })
      );
      assert.equal(whitespaceRenameOld.status, 400);

      const whitespaceRenameNew = await tagUpdate(
        makeReq('PUT', '/api/tags', {
          cookie: adminCookie,
          body: { oldTag: 'fantasy', newTag: '   ' },
        })
      );
      assert.equal(whitespaceRenameNew.status, 400);

      const sameAfterTrim = await tagUpdate(
        makeReq('PUT', '/api/tags', {
          cookie: adminCookie,
          body: { oldTag: 'fantasy', newTag: '  fantasy  ' },
        })
      );
      assert.equal(sameAfterTrim.status, 400);

      // Tạo 2 tag rồi thử đổi tên tag-a thành tag-b (đã tồn tại) -> phải trả 409 (không 500)
      const createA = await tagCreate(
        makeReq('POST', '/api/tags', { cookie: adminCookie, body: { name: 'p1-tag-a' } })
      );
      assert.equal(createA.status, 201);
      const createB = await tagCreate(
        makeReq('POST', '/api/tags', { cookie: adminCookie, body: { name: 'p1-tag-b' } })
      );
      assert.equal(createB.status, 201);

      const dupRename = await tagUpdate(
        makeReq('PUT', '/api/tags', {
          cookie: adminCookie,
          body: { oldTag: 'p1-tag-a', newTag: 'p1-tag-b' },
        })
      );
      assert.equal(dupRename.status, 409);
    });
  });
});
