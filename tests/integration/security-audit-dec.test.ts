/**
 * Kiểm thử tích hợp — đợt kiểm tra bảo mật 2026-12: các tính năng thêm sau đợt kiểm toán lần 2
 * (phiên đọc báo Telegram, parse body JSON ở route xác thực).
 * Telegram được giả lập bằng cách thay `https.request` cho host api.telegram.org (không gửi tin thật).
 *
 * Chạy:  MONGODB_TEST_URI=mongodb://127.0.0.1:27017/sutie_test npm run test:integration
 * Dùng database riêng `<tên>_secdec` và xóa sau khi chạy.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';

const BASE_URI = process.env.MONGODB_TEST_URI;
const skip = BASE_URI ? false : 'MONGODB_TEST_URI chưa được đặt';
const JWT_SECRET = 'integration-secret-integration-secret-1234';

function withDbSuffix(uri: string, suffix: string): string {
  const url = new URL(uri);
  const name = url.pathname.replace(/^\//, '') || 'sutie_test';
  url.pathname = `/${name}${suffix}`;
  return url.toString();
}

let ipCounter = 0;
const nextIp = () => `10.88.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

describe('Tích hợp: kiểm tra bảo mật 2026-12', { skip }, () => {
  const realRequest = https.request;
  let telegramCalls = 0;
  let mongoose: typeof import('mongoose').default;
  let guestCookie = '';
  let publicPostId = '';
  let Post: typeof import('@/models/Post').Post;

  before(async () => {
    process.env.MONGODB_URI = withDbSuffix(BASE_URI!, '_secdec');
    process.env.JWT_SECRET = JWT_SECRET;
    process.env.TELEGRAM_BOT_TOKEN = '123456:FAKE-TOKEN-FOR-TESTS';
    process.env.TELEGRAM_CHAT_ID = '-1000000000';

    // Giả lập Telegram: đếm số tin, trả {ok:true} ngay, không ra mạng
    (https as unknown as { request: unknown }).request = ((url: unknown, ...rest: unknown[]) => {
      if (String(url).includes('api.telegram.org')) {
        telegramCalls++;
        const callback = rest.find((a) => typeof a === 'function') as ((res: PassThrough) => void) | undefined;
        const req = new EventEmitter() as EventEmitter & Record<string, unknown>;
        req.write = () => true;
        req.destroy = () => {};
        req.end = () => {
          const res = new PassThrough();
          callback?.(res);
          res.end(JSON.stringify({ ok: true, result: { message_id: telegramCalls } }));
        };
        return req;
      }
      return (realRequest as (...a: unknown[]) => unknown)(url, ...rest);
    }) as typeof https.request;

    mongoose = (await import('mongoose')).default;
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    await mongoose.connection.dropDatabase();
    ({ Post } = await import('@/models/Post'));
    const { User } = await import('@/models/User');
    const { RateLimit } = await import('@/models/RateLimit');
    await Promise.all([Post.init(), User.init(), RateLimit.init()]);

    const guest = await User.create({
      email: 'sd-guest@gmail.com',
      password: 'x'.repeat(10),
      name: 'SD Guest',
      role: 'guest',
      isVerified: true,
    });
    const token = await new SignJWT({ id: String(guest._id), email: guest.email, name: guest.name, role: guest.role })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(JWT_SECRET));
    guestCookie = `token=${token}`;

    const post = await Post.create({
      title: 'Truyện công khai',
      accessType: 'public',
      chapters: [{ title: 'Chương 1', chapterNumber: 1, content: 'text', images: [] }],
    });
    publicPostId = String(post._id);
  });

  after(async () => {
    (https as unknown as { request: unknown }).request = realRequest;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const flushAsync = () => new Promise((r) => setTimeout(r, 50));

  it('phiên đọc: 30 request liên tiếp không spam Telegram và không thổi phồng thời gian đọc', async () => {
    const { POST } = await import('@/app/api/posts/[id]/reading-session/route');
    const ip = nextIp();
    const before = telegramCalls;
    const statuses: number[] = [];
    for (let i = 0; i < 30; i++) {
      const res = await POST(
        new NextRequest(`http://localhost:3000/api/posts/${publicPostId}/reading-session`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: guestCookie, 'x-forwarded-for': ip },
          body: JSON.stringify({ durationSeconds: 86_400, lastChapter: 'Chương 1', page: 0 }),
        }),
        { params: Promise.resolve({ id: publicPostId }) }
      );
      statuses.push(res.status);
    }
    await flushAsync();

    const sent = telegramCalls - before;
    const doc = await Post.findById(publicPostId).lean();
    const entry = doc!.accessedUsers.find((u) => u.email === 'sd-guest@gmail.com');
    const totalSeconds = entry?.readingTime ?? 0;

    assert.ok(statuses.every((s) => s === 200 || s === 429), `statuses: ${statuses.join(',')}`);
    assert.ok(sent <= 3, `Telegram bị gửi ${sent} tin cho 30 request trong vài giây`);
    // Chỉ vài giây trôi qua trong test: thời gian đọc cộng dồn không thể là 30 ngày
    assert.ok(totalSeconds <= 86_400, `readingTime bị thổi phồng tới ${totalSeconds}s`);
  });

  it('đăng nhập: body JSON hỏng → 400, không phải 500, và không báo lỗi hệ thống về Telegram', async () => {
    const { POST } = await import('@/app/api/auth/login/route');
    const before = telegramCalls;
    const res = await POST(
      new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp() },
        body: '{bad json',
      })
    );
    await flushAsync();
    assert.equal(res.status, 400);
    assert.equal(telegramCalls - before, 0, 'lỗi do client gửi sai không được báo về Telegram');
  });

  it('các route đã đăng nhập: body JSON hỏng → 400 (bookmarks)', async () => {
    const { POST } = await import('@/app/api/bookmarks/route');
    const res = await POST(
      new NextRequest('http://localhost:3000/api/bookmarks', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: guestCookie, 'x-forwarded-for': nextIp() },
        body: '{bad json',
      })
    );
    assert.equal(res.status, 400);
  });
});
