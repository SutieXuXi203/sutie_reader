/**
 * Kiểm thử tích hợp cho các bản vá P0 (DB-01, DB-02, DB-03, BE-01/SEC-08):
 * - DB-01: GET /api/bookmarks hỗ trợ chia sẻ theo chương ($$c) và ưu tiên coverImage đồng bộ với /api/posts.
 * - DB-02: Tách thời hạn OTP (otpExpiresAt, 15 phút) khỏi TTL tài khoản chưa xác thực (verificationExpiresAt, 24 giờ).
 * - DB-03: TTL index & cleanup loại trừ role 'admin'; PATCH /api/admin/users/[id] không ghi đè verificationExpiresAt.
 * - BE-01/SEC-08: PUT /api/posts/[id] khớp chương theo _id trước, giữ nguyên ACL cho legacy payload, và kiểm tra Zod.
 *
 * Chạy: MONGODB_TEST_URI=mongodb://127.0.0.1:27017/sutie_dbposts_tmp npx tsx --conditions=react-server --test tests/integration/p0-fixes.test.ts
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
import type { Types } from 'mongoose';

const BASE_URI = process.env.MONGODB_TEST_URI;
const skip = BASE_URI ? false : 'MONGODB_TEST_URI chưa được đặt';
const JWT_SECRET = 'p0-fixes-secret-p0-fixes-secret-123456';
const WORKER = 'https://worker.test';

function withDbSuffix(uri: string, suffix: string): string {
  const url = new URL(uri);
  const name = url.pathname.replace(/^\//, '') || 'sutie_test';
  url.pathname = `/${name}${suffix}`;
  return url.toString();
}

let ipCounter = 1;
const nextIp = () => `10.99.${Math.floor(ipCounter++ / 250)}.${ipCounter % 250}`;

function makeReq(
  method: string,
  path: string,
  opts: { cookie?: string; body?: unknown; rawBody?: string; ip?: string } = {}
) {
  const bodyContent = opts.rawBody !== undefined
    ? opts.rawBody
    : opts.body !== undefined
      ? JSON.stringify(opts.body)
      : undefined;

  return new NextRequest(`http://localhost:3000${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': opts.ip ?? nextIp(),
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
    },
    ...(bodyContent !== undefined ? { body: bodyContent } : {}),
  });
}

describe('Tích hợp P0 Fixes: DB-01, DB-02, DB-03, BE-01/SEC-08', { skip }, () => {
  let mongoose: typeof import('mongoose').default;
  let mailProtos: Array<{ proto: { sendMail: (opts: { to?: string; html?: string }) => Promise<unknown> }; orig: (opts: { to?: string; html?: string }) => Promise<unknown> }> = [];
  const sentEmails: Array<{ to?: string; html?: string }> = [];

  let signToken: (u: { _id: unknown; email: string; name: string; role: string }) => Promise<string>;
  let adminCookie = '';
  let guestCookie = '';
  let guestUser: { _id: Types.ObjectId; email: string };
  let aliceUser: { _id: Types.ObjectId; email: string };
  let bobUser: { _id: Types.ObjectId; email: string };

  before(async () => {
    process.env.MONGODB_URI = withDbSuffix(BASE_URI!, '_p0fixes');
    process.env.JWT_SECRET = JWT_SECRET;
    process.env.CLOUDFLARE_WORKER_URL = WORKER;
    process.env.IMAGE_SIGNING_SECRET = 'p0-fixes-signing-secret';
    delete process.env.REDIS_URL;
    delete process.env.UNLOCK_PIN;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.ADMIN_USERNAME;
    delete process.env.TEST_USERNAME;

    const require = createRequire(import.meta.url);
    const cjsNodemailer = require('nodemailer') as typeof import('nodemailer').default;
    const esmNodemailer = (await import('nodemailer')).default;
    for (const nm of [cjsNodemailer, esmNodemailer]) {
      const proto = Object.getPrototypeOf(nm.createTransport({ service: 'gmail' })) as {
        sendMail: (opts: { to?: string; html?: string }) => Promise<unknown>;
      };
      if (!mailProtos.some((entry) => entry.proto === proto)) {
        const orig = proto.sendMail;
        proto.sendMail = async (opts: { to?: string; html?: string }) => {
          sentEmails.push(opts);
          return { messageId: 'mock-msg-id' };
        };
        mailProtos.push({ proto, orig });
      }
    }

    mongoose = (await import('mongoose')).default;
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    await mongoose.connection.dropDatabase();

    const { User } = await import('@/models/User');
    const { Post } = await import('@/models/Post');
    const { Bookmark } = await import('@/models/Bookmark');
    const { RateLimit } = await import('@/models/RateLimit');
    const { DeletedAccount } = await import('@/models/DeletedAccount');
    await Promise.all([
      User.init(),
      Post.init(),
      Bookmark.init(),
      RateLimit.init(),
      DeletedAccount.init(),
    ]);

    const secret = new TextEncoder().encode(JWT_SECRET);
    signToken = (u) =>
      new SignJWT({ id: String(u._id), email: u.email, name: u.name, role: u.role })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(secret);

    const admin = await User.create({
      email: 'p0-admin@gmail.com',
      password: 'x'.repeat(12),
      name: 'P0 Admin',
      role: 'admin',
      isVerified: true,
    });
    const guest = await User.create({
      email: 'p0-guest@gmail.com',
      password: 'x'.repeat(12),
      name: 'P0 Guest',
      role: 'guest',
      isVerified: true,
    });
    const alice = await User.create({
      email: 'alice@gmail.com',
      password: 'x'.repeat(12),
      name: 'Alice',
      role: 'guest',
      isVerified: true,
    });
    const bob = await User.create({
      email: 'bob@gmail.com',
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
  });

  after(async () => {
    for (const entry of mailProtos) {
      entry.proto.sendMail = entry.orig;
    }
    mailProtos = [];
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('DB-01: GET /api/bookmarks với chapter-level shares & coverImage', () => {
    it('trả về bookmark cho guest khi chỉ có chương cụ thể được chia sẻ ($$c) và ưu tiên coverImage từ images[0]', async () => {
      const { Post } = await import('@/models/Post');
      const { POST, GET } = await import('@/app/api/bookmarks/route');

      const postChapShared = await Post.create({
        title: 'Truyện Chia Sẻ Chương 2',
        accessType: 'restricted',
        sharedWith: [],
        images: [`${WORKER}/image/COVERTOPIMAGE01`],
        chapters: [
          {
            title: 'Chương 1 (Khóa)',
            chapterNumber: 1,
            accessType: 'inherit',
            images: [`${WORKER}/image/CH1LOCKEDIMAGE1`],
          },
          {
            title: 'Chương 2 (Share cho Guest)',
            chapterNumber: 2,
            accessType: 'restricted',
            sharedWith: [{ email: guestUser.email, userId: guestUser._id }],
            images: [`${WORKER}/image/CH2SHAREDIMAGE1`],
          },
        ],
      });

      const postChapPublic = await Post.create({
        title: 'Truyện Có Chương 1 Public',
        accessType: 'restricted',
        sharedWith: [],
        images: [],
        chapters: [
          {
            title: 'Chương 1 Public',
            chapterNumber: 1,
            accessType: 'public',
            images: [`${WORKER}/image/CH1PUBLICIMAGE1`],
          },
        ],
      });

      const postNoAccess = await Post.create({
        title: 'Truyện Không Có Quyền',
        accessType: 'restricted',
        sharedWith: [],
        chapters: [
          {
            title: 'Chương 1',
            chapterNumber: 1,
            accessType: 'inherit',
            images: [`${WORKER}/image/NOACCESSIMAGE01`],
          },
        ],
      });

      // Guest bookmark bài được share chương 2 và bài có chương 1 public
      const save1 = await POST(
        makeReq('POST', '/api/bookmarks', {
          cookie: guestCookie,
          body: { postId: String(postChapShared._id), chapterIndex: 1, currentPage: 1, totalPages: 10 },
        })
      );
      assert.equal(save1.status, 200);

      const save2 = await POST(
        makeReq('POST', '/api/bookmarks', {
          cookie: guestCookie,
          body: { postId: String(postChapPublic._id), chapterIndex: 0, currentPage: 1, totalPages: 5 },
        })
      );
      assert.equal(save2.status, 200);

      // Tạo bookmark trực tiếp cho postNoAccess (mô phỏng trường hợp bị thu hồi quyền sau khi bookmark)
      const { Bookmark } = await import('@/models/Bookmark');
      await Bookmark.create({
        userId: String(guestUser._id),
        postId: postNoAccess._id,
        chapterIndex: 0,
        currentPage: 1,
        totalPages: 5,
      });

      const res = await GET(makeReq('GET', '/api/bookmarks', { cookie: guestCookie }));
      assert.equal(res.status, 200);
      const list = (await res.json()) as Array<{ postId: string; post: { images: string[] } }>;

      const returnedIds = list.map((item) => item.postId);
      assert.ok(returnedIds.includes(String(postChapShared._id)), 'Phải trả về bài được share ở cấp chương');
      assert.ok(returnedIds.includes(String(postChapPublic._id)), 'Phải trả về bài có chương public');
      assert.ok(!returnedIds.includes(String(postNoAccess._id)), 'Phải lọc bỏ bài không có quyền');

      const sharedItem = list.find((item) => item.postId === String(postChapShared._id));
      assert.match(sharedItem!.post.images[0], /COVERTOPIMAGE01/, 'Ưu tiên images[0] trước chapters[0].images[0]');

      const publicItem = list.find((item) => item.postId === String(postChapPublic._id));
      assert.match(publicItem!.post.images[0], /CH1PUBLICIMAGE1/, 'Fallback sang chapters[0].images[0] khi images rỗng');
    });
  });

  describe('DB-02: Tách otpExpiresAt (15m) và verificationExpiresAt (24h)', () => {
    it('register đặt otpExpiresAt=15m và verificationExpiresAt=24h; hết hạn OTP KHÔNG xóa tài khoản', async () => {
      const { User } = await import('@/models/User');
      const { DeletedAccount } = await import('@/models/DeletedAccount');
      const { POST: registerPOST } = await import('@/app/api/auth/register/route');
      const { POST: verifyPOST } = await import('@/app/api/auth/verify/route');
      const { POST: loginPOST } = await import('@/app/api/auth/login/route');

      const email = 'otp.ttl.user@gmail.com';
      const beforeReg = Date.now();
      const regRes = await registerPOST(
        makeReq('POST', '/api/auth/register', {
          body: { email, password: 'Password123', name: 'OTP User' },
        })
      );
      assert.equal(regRes.status, 200);

      const created = await User.findOne({ email }).select('+verificationCode').lean<{
        _id: unknown;
        otpExpiresAt?: Date;
        verificationExpiresAt?: Date;
        verificationCode?: string;
        isVerified: boolean;
      }>();
      assert.ok(created);
      assert.equal(created.isVerified, false);
      assert.ok(created.otpExpiresAt instanceof Date);
      assert.ok(created.verificationExpiresAt instanceof Date);

      const otpDeltaMin = (created.otpExpiresAt!.getTime() - beforeReg) / 60_000;
      const acctDeltaHrs = (created.verificationExpiresAt!.getTime() - beforeReg) / 3_600_000;
      assert.ok(otpDeltaMin > 14 && otpDeltaMin <= 15.5, `otpExpiresAt phải ~15m, thực tế ${otpDeltaMin}m`);
      assert.ok(acctDeltaHrs > 23.9 && acctDeltaHrs <= 24.1, `verificationExpiresAt phải ~24h, thực tế ${acctDeltaHrs}h`);

      // Mô phỏng qua phút thứ 20: OTP đã hết hạn, nhưng tài khoản (24h) chưa hết hạn
      await User.updateOne(
        { _id: created._id },
        { $set: { otpExpiresAt: new Date(Date.now() - 5 * 60 * 1000) } }
      );

      const expiredOtpRes = await verifyPOST(
        makeReq('POST', '/api/auth/verify', {
          body: { email, code: created.verificationCode },
        })
      );
      assert.equal(expiredOtpRes.status, 400, 'OTP hết hạn trả về 400');

      const stillExistsAfterVerify = await User.findById(created._id).lean();
      assert.ok(stillExistsAfterVerify, 'Tài khoản KHÔNG được bị xóa khi mới hết hạn OTP 15 phút');
      assert.equal(await DeletedAccount.countDocuments({ email }), 0);

      // Login ở phút thứ 20 cũng chỉ báo 403 chưa xác thực, KHÔNG xóa tài khoản
      const loginRes = await loginPOST(
        makeReq('POST', '/api/auth/login', {
          body: { email, password: 'Password123' },
        })
      );
      assert.equal(loginRes.status, 403);
      assert.ok(await User.findById(created._id).lean(), 'Login không được xóa tài khoản khi chưa quá 24h');

      // Đăng ký lại để nhận OTP mới trong thời hạn 24h -> cấp otpExpiresAt mới và xác thực thành công
      const reRegRes = await registerPOST(
        makeReq('POST', '/api/auth/register', {
          body: { email, password: 'Password123', name: 'OTP User' },
        })
      );
      assert.equal(reRegRes.status, 200);

      const refreshed = await User.findById(created._id).select('+verificationCode').lean<{
        verificationCode?: string;
        otpExpiresAt?: Date;
        verificationExpiresAt?: Date;
      }>();
      assert.ok(refreshed?.otpExpiresAt && refreshed.otpExpiresAt.getTime() > Date.now());
      assert.equal(
        refreshed?.verificationExpiresAt?.getTime(),
        created.verificationExpiresAt!.getTime(),
        'Đăng ký lại giữ nguyên mốc TTL 24h ban đầu khi chưa hết hạn'
      );

      const okVerify = await verifyPOST(
        makeReq('POST', '/api/auth/verify', {
          body: { email, code: refreshed!.verificationCode },
        })
      );
      assert.equal(okVerify.status, 200);

      const verifiedUser = await User.findById(created._id).select('+verificationCode').lean<{
        isVerified: boolean;
        verificationCode?: string;
        otpExpiresAt?: Date;
        verificationExpiresAt?: Date;
      }>();
      assert.equal(verifiedUser?.isVerified, true);
      assert.equal(verifiedUser?.verificationCode, undefined);
      assert.equal(verifiedUser?.otpExpiresAt, undefined);
      assert.equal(verifiedUser?.verificationExpiresAt, undefined);
    });

    it('hỗ trợ tài khoản legacy chỉ có verificationExpiresAt và xóa tài khoản sau 24h', async () => {
      const { User } = await import('@/models/User');
      const { DeletedAccount } = await import('@/models/DeletedAccount');
      const { POST: verifyPOST } = await import('@/app/api/auth/verify/route');

      const legacyOk = await User.create({
        email: 'legacy.ok@gmail.com',
        password: 'x'.repeat(12),
        name: 'Legacy OK',
        role: 'guest',
        isVerified: false,
        verificationCode: '112233',
        verificationExpiresAt: new Date(Date.now() + 300_000),
      });
      const resOk = await verifyPOST(
        makeReq('POST', '/api/auth/verify', { body: { email: legacyOk.email, code: '112233' } })
      );
      assert.equal(resOk.status, 200);

      const legacyExpired = await User.create({
        email: 'legacy.expired@gmail.com',
        password: 'x'.repeat(12),
        name: 'Legacy Expired',
        role: 'guest',
        isVerified: false,
        verificationCode: '445566',
        verificationExpiresAt: new Date(Date.now() - 10_000),
      });
      const resExpired = await verifyPOST(
        makeReq('POST', '/api/auth/verify', { body: { email: legacyExpired.email, code: '445566' } })
      );
      assert.equal(resExpired.status, 410);
      assert.equal(await User.findById(legacyExpired._id), null);
      assert.equal(await DeletedAccount.countDocuments({ email: legacyExpired.email }), 1);
    });
  });

  describe('DB-03: Loại trừ admin khỏi TTL/cleanup và không làm hỏng verificationExpiresAt khi PATCH role', () => {
    it('TTL index unverified_user_ttl_24h chỉ áp dụng cho guest/user (loại trừ admin)', async () => {
      const { User } = await import('@/models/User');
      const indexes = await User.collection.indexes();
      const ttlIndex = indexes.find((idx) => idx.name === 'unverified_user_ttl_24h');
      assert.ok(ttlIndex, 'Phải có index unverified_user_ttl_24h');
      assert.equal(ttlIndex.expireAfterSeconds, 0);
      assert.deepEqual(ttlIndex.partialFilterExpression, {
        isVerified: false,
        verificationExpiresAt: { $exists: true },
        role: { $in: ['guest', 'user'] },
      });
    });

    it('cleanupExpiredUnverifiedUsers bỏ qua admin chưa xác thực nhưng xóa guest/user quá hạn', async () => {
      const { User } = await import('@/models/User');
      const { cleanupExpiredUnverifiedUsers } = await import('@/lib/unverifiedUserCleanup');

      const unverifiedAdmin = await User.create({
        email: 'unverified.admin@gmail.com',
        password: 'x'.repeat(12),
        name: 'Unverified Admin',
        role: 'admin',
        isVerified: false,
        createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
      });
      assert.equal(unverifiedAdmin.verificationExpiresAt, undefined, 'pre(save) không gán TTL cho admin');

      // Ép verificationExpiresAt quá hạn bằng updateOne trực tiếp để kiểm tra tầng cleanup
      await User.collection.updateOne(
        { _id: unverifiedAdmin._id },
        { $set: { verificationExpiresAt: new Date(Date.now() - 3600_000) } }
      );

      const expiredGuest = await User.create({
        email: 'expired.guest.cleanup@gmail.com',
        password: 'x'.repeat(12),
        name: 'Expired Guest',
        role: 'guest',
        isVerified: false,
        verificationExpiresAt: new Date(Date.now() - 3600_000),
      });

      const stats = await cleanupExpiredUnverifiedUsers('system');
      assert.ok(stats.deletedCount >= 1);

      assert.ok(await User.findById(unverifiedAdmin._id).lean(), 'Admin không bao giờ bị cleanup xóa');
      assert.equal(await User.findById(expiredGuest._id).lean(), null, 'Guest quá hạn phải bị cleanup xóa');
    });

    it('PATCH /api/admin/users/[id] giữ nguyên verified user không gắn verificationExpiresAt, và gỡ TTL nếu thăng cấp admin', async () => {
      const { User } = await import('@/models/User');
      const { PATCH } = await import('@/app/api/admin/users/[id]/route');

      const verifiedUser = await User.create({
        email: 'patch.verified@gmail.com',
        password: 'x'.repeat(12),
        name: 'Patch Verified',
        role: 'guest',
        isVerified: true,
      });
      assert.equal(verifiedUser.verificationExpiresAt, undefined);

      const patchRes = await PATCH(
        makeReq('PATCH', `/api/admin/users/${verifiedUser._id}`, {
          cookie: adminCookie,
          body: { role: 'user' },
        }),
        { params: Promise.resolve({ id: String(verifiedUser._id) }) }
      );
      assert.equal(patchRes.status, 200);

      const afterPatch = await User.findById(verifiedUser._id).lean<{
        role: string;
        isVerified: boolean;
        verificationExpiresAt?: Date;
      }>();
      assert.equal(afterPatch?.role, 'user');
      assert.equal(afterPatch?.isVerified, true);
      assert.equal(afterPatch?.verificationExpiresAt, undefined, 'Không được gắn verificationExpiresAt lên user đã xác thực');

      // Thăng cấp tài khoản chưa xác thực lên admin -> xóa verificationExpiresAt
      const unverifiedUser = await User.create({
        email: 'patch.promote.admin@gmail.com',
        password: 'x'.repeat(12),
        name: 'Promote Admin',
        role: 'guest',
        isVerified: false,
        verificationExpiresAt: new Date(Date.now() + 24 * 3600_000),
      });
      const promoteRes = await PATCH(
        makeReq('PATCH', `/api/admin/users/${unverifiedUser._id}`, {
          cookie: adminCookie,
          body: { role: 'admin' },
        }),
        { params: Promise.resolve({ id: String(unverifiedUser._id) }) }
      );
      assert.equal(promoteRes.status, 200);
      const promoted = await User.findById(unverifiedUser._id).lean<{
        role: string;
        verificationExpiresAt?: Date;
      }>();
      assert.equal(promoted?.role, 'admin');
      assert.equal(promoted?.verificationExpiresAt, undefined, 'Thăng cấp admin phải gỡ bỏ verificationExpiresAt');

      // Body JSON không phải object -> 400 (không 500)
      const nullBodyRes = await PATCH(
        makeReq('PATCH', `/api/admin/users/${verifiedUser._id}`, {
          cookie: adminCookie,
          rawBody: 'null',
        }),
        { params: Promise.resolve({ id: String(verifiedUser._id) }) }
      );
      assert.equal(nullBodyRes.status, 400);
    });
  });

  describe('BE-01 / SEC-08: PUT /api/posts/[id] chapter matching, legacy ACL & Zod validation', () => {
    it('đảo thứ tự chương hoặc xóa chương đầu vẫn giữ đúng sharedWith gắn theo _id chương', async () => {
      const { Post } = await import('@/models/Post');
      const { PUT } = await import('@/app/api/posts/[id]/route');

      const post = await Post.create({
        title: 'Reorder ACL Story',
        accessType: 'restricted',
        chapters: [
          {
            title: 'Ch 1 Alice',
            chapterNumber: 1,
            content: 'c1',
            images: [`${WORKER}/image/REORDERIMG0001`],
            accessType: 'restricted',
            sharedWith: [{ email: aliceUser.email, userId: aliceUser._id, role: 'viewer' }],
          },
          {
            title: 'Ch 2 Bob',
            chapterNumber: 2,
            content: 'c2',
            images: [`${WORKER}/image/REORDERIMG0002`],
            accessType: 'restricted',
            sharedWith: [{ email: bobUser.email, userId: bobUser._id, role: 'viewer' }],
          },
        ],
      });

      const ch1Id = String(post.chapters[0]._id);
      const ch2Id = String(post.chapters[1]._id);

      // Đảo Ch2 lên chapterNumber 1 và Ch1 xuống chapterNumber 2, cố tình không gửi sharedWith để kiểm tra server merge theo _id
      const reorderRes = await PUT(
        makeReq('PUT', `/api/posts/${post._id}`, {
          cookie: adminCookie,
          body: {
            title: 'Reorder ACL Story',
            chapters: [
              {
                _id: ch2Id,
                title: 'Ch 2 Bob',
                chapterNumber: 1,
                content: 'c2',
                images: [`${WORKER}/image/REORDERIMG0002`],
                accessType: 'restricted',
              },
              {
                _id: ch1Id,
                title: 'Ch 1 Alice',
                chapterNumber: 2,
                content: 'c1',
                images: [`${WORKER}/image/REORDERIMG0001`],
                accessType: 'restricted',
              },
            ],
          },
        }),
        { params: Promise.resolve({ id: String(post._id) }) }
      );
      assert.equal(reorderRes.status, 200);

      const afterReorder = await Post.findById(post._id).lean<{
        chapters: Array<{ _id: unknown; chapterNumber: number; sharedWith?: Array<{ email: string }> }>;
      }>();
      const nowChap1 = afterReorder!.chapters.find((c) => String(c._id) === ch2Id)!;
      const nowChap2 = afterReorder!.chapters.find((c) => String(c._id) === ch1Id)!;
      assert.equal(nowChap1.chapterNumber, 1);
      assert.deepEqual(nowChap1.sharedWith?.map((s) => s.email), [bobUser.email], 'Ch2 (Bob) lên số 1 vẫn chỉ có Bob');
      assert.equal(nowChap2.chapterNumber, 2);
      assert.deepEqual(nowChap2.sharedWith?.map((s) => s.email), [aliceUser.email], 'Ch1 (Alice) xuống số 2 vẫn chỉ có Alice');

      // Xóa Ch2 (Bob, đang ở số 1) và giữ Ch1 (Alice, đổi thành số 1) -> không rò Bob sang Alice
      const deleteFirstRes = await PUT(
        makeReq('PUT', `/api/posts/${post._id}`, {
          cookie: adminCookie,
          body: {
            title: 'Reorder ACL Story',
            chapters: [
              {
                _id: ch1Id,
                title: 'Ch 1 Alice Only',
                chapterNumber: 1,
                content: 'c1-updated',
                images: [`${WORKER}/image/REORDERIMG0001`],
                accessType: 'restricted',
              },
            ],
          },
        }),
        { params: Promise.resolve({ id: String(post._id) }) }
      );
      assert.equal(deleteFirstRes.status, 200);
      const afterDelete = await Post.findById(post._id).lean<{
        chapters: Array<{ _id: unknown; sharedWith?: Array<{ email: string }> }>;
      }>();
      assert.equal(afterDelete!.chapters.length, 1);
      assert.deepEqual(afterDelete!.chapters[0].sharedWith?.map((s) => s.email), [aliceUser.email]);
    });

    it('legacy payload (không gửi chapters) giữ nguyên accessType và sharedWith của chương đầu', async () => {
      const { Post } = await import('@/models/Post');
      const { PUT } = await import('@/app/api/posts/[id]/route');

      const post = await Post.create({
        title: 'Legacy ACL Post',
        accessType: 'restricted',
        content: 'old text',
        images: [`${WORKER}/image/LEGACYACLIMG01`],
        chapters: [
          {
            title: 'Oneshot',
            chapterNumber: 1,
            content: 'old text',
            images: [`${WORKER}/image/LEGACYACLIMG01`],
            accessType: 'restricted',
            sharedWith: [{ email: aliceUser.email, userId: aliceUser._id, role: 'viewer' }],
          },
        ],
      });

      const res = await PUT(
        makeReq('PUT', `/api/posts/${post._id}`, {
          cookie: adminCookie,
          body: {
            title: 'Legacy ACL Post Updated',
            content: 'new text',
            images: [`${WORKER}/image/LEGACYACLIMG02`],
          },
        }),
        { params: Promise.resolve({ id: String(post._id) }) }
      );
      assert.equal(res.status, 200);

      const updated = await Post.findById(post._id).lean<{
        chapters: Array<{ accessType?: string; sharedWith?: Array<{ email: string }> }>;
      }>();
      assert.equal(updated!.chapters[0].accessType, 'restricted', 'Không được reset về inherit');
      assert.deepEqual(updated!.chapters[0].sharedWith?.map((s) => s.email), [aliceUser.email], 'Không được xóa sharedWith');
    });

    it('Zod validation: trim title, chặn payload lỗi/NoSQL/mass-assignment bằng 400, tương thích payload EditPostForm', async () => {
      const { Post } = await import('@/models/Post');
      const { PUT } = await import('@/app/api/posts/[id]/route');

      const post = await Post.create({
        title: 'Validated Story',
        accessType: 'restricted',
        chapters: [
          {
            title: 'Chương 1',
            chapterNumber: 1,
            content: 'hello',
            images: [`${WORKER}/image/VALIDIMG00001`],
            accessType: 'inherit',
            sharedWith: [],
          },
        ],
      });
      const chId = String(post.chapters[0]._id);

      // Các payload không hợp lệ phải trả 400 (không phải 500)
      const invalidPayloads: unknown[] = [
        { title: '   ' },
        { title: 'A'.repeat(101) },
        { title: { $ne: '' } },
        { title: 'OK', chapters: 'not-an-array' },
        { title: 'OK', chapters: [{ _id: 'not-an-objectid', content: 'x', images: [] }] },
        { title: 'OK', chapters: [{ content: 'x', accessType: 'superadmin' }] },
        { title: 'OK', chapters: [{ content: 'x', sharedWith: [{ email: 'bad-email' }] }] },
        { title: 'OK', chapters: [{ content: 'x', sharedWith: [{ email: 'a@gmail.com', role: 'admin' }] }] },
        { title: 'OK', chapters: [{ content: 'x', chapterNumber: 0 }] },
      ];

      for (const bad of invalidPayloads) {
        const res = await PUT(
          makeReq('PUT', `/api/posts/${post._id}`, { cookie: adminCookie, body: bad }),
          { params: Promise.resolve({ id: String(post._id) }) }
        );
        assert.equal(res.status, 400, `Payload phải trả 400: ${JSON.stringify(bad)}`);
      }

      // Payload chuẩn giống EditPostForm + cố tình chèn trường lạ (mass-assignment) -> 200 nhưng trường lạ bị loại bỏ
      const editFormPayload = {
        title: '   Validated Story Trimmed   ',
        tags: ['Action', 'Drama'],
        author: 'Tác giả A',
        translator: 'Nhóm dịch B',
        chapters: [
          {
            _id: chId,
            title: 'Chương 1 mới',
            chapterNumber: 1,
            content: 'updated content',
            images: [`${WORKER}/image/VALIDIMG00001`],
            translator: '',
            accessType: 'inherit',
            sharedWith: [
              {
                email: aliceUser.email,
                userId: String(aliceUser._id),
                role: 'viewer',
                addedAt: new Date().toISOString(),
              },
            ],
          },
        ],
        content: 'updated content',
        images: [`${WORKER}/image/VALIDIMG00001`],
        hasUploadTask: false,
        expectedUpdatedAt: post.updatedAt.toISOString(),
        // Cố tình chèn mass-assignment
        accessType: 'public',
        accessedUsers: [{ email: 'attacker@gmail.com', name: 'Attacker' }],
      };

      const okRes = await PUT(
        makeReq('PUT', `/api/posts/${post._id}`, { cookie: adminCookie, body: editFormPayload }),
        { params: Promise.resolve({ id: String(post._id) }) }
      );
      assert.equal(okRes.status, 200);

      const saved = await Post.findById(post._id).lean<{
        title: string;
        accessType: string;
        accessedUsers: unknown[];
        chapters: Array<{ sharedWith?: Array<{ email: string }> }>;
      }>();
      assert.equal(saved?.title, 'Validated Story Trimmed');
      assert.equal(saved?.accessType, 'restricted', 'Mass assignment accessType cấp post không được ghi đè');
      assert.equal(saved?.accessedUsers.length, 0, 'Mass assignment accessedUsers không được ghi đè');
      assert.deepEqual(saved?.chapters[0].sharedWith?.map((s) => s.email), [aliceUser.email]);
    });
  });
});
