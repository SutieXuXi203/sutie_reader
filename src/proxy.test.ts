import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
import { proxy } from './proxy';
import { createSiteAccessTokenValue } from './lib/siteAccessToken';

const SECRET = 'proxy-test-secret-proxy-test-secret-1234';
const PIN = '123456';
const originalEnv = { UNLOCK_PIN: process.env.UNLOCK_PIN, JWT_SECRET: process.env.JWT_SECRET };

function request(path: string, cookie?: string) {
  return new NextRequest(`http://localhost:3000${path}`, { headers: cookie ? { cookie } : {} });
}

function sign(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(SECRET));
}

const isRedirectTo = (res: Response, path: string) =>
  res.status === 307 && new URL(res.headers.get('location') || '').pathname === path;

describe('proxy.ts (cổng PIN và trang quản trị) — chạy mã thật', () => {
  before(() => {
    process.env.UNLOCK_PIN = PIN;
    process.env.JWT_SECRET = SECRET;
  });

  after(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key as keyof typeof originalEnv];
      else process.env[key as keyof typeof originalEnv] = value;
    }
  });

  it('KHÔNG chấp nhận cookie site_access_token là mã PIN plaintext (chống dò PIN không giới hạn)', async () => {
    const res = await proxy(request('/anything', `site_access_token=${PIN}`));
    assert.ok(isRedirectTo(res, '/unlock'), 'PIN plaintext phải bị chuyển về /unlock');
  });

  it('chấp nhận site_access_token là JWT hợp lệ có scope site_unlock và khớp UNLOCK_PIN', async () => {
    const token = await createSiteAccessTokenValue({ pin: PIN, secret: SECRET });
    const res = await proxy(request('/anything', `site_access_token=${token}`));
    assert.equal(res.status, 200);
  });

  it('từ chối site_access_token cũ khi UNLOCK_PIN đổi hoặc thiếu claim pv', async () => {
    const oldPinToken = await createSiteAccessTokenValue({ pin: '999999', secret: SECRET });
    const noPinVerToken = await sign({ scope: 'site_unlock' });

    assert.ok(isRedirectTo(await proxy(request('/anything', `site_access_token=${oldPinToken}`)), '/unlock'));
    assert.ok(isRedirectTo(await proxy(request('/anything', `site_access_token=${noPinVerToken}`)), '/unlock'));
  });

  it('khi tách SITE_UNLOCK_SECRET, token ký bằng JWT_SECRET không thể dùng làm site_access_token', async () => {
    const separateSecret = 'separate-site-unlock-secret-32-chars-minimum!';
    process.env.SITE_UNLOCK_SECRET = separateSecret;
    try {
      const forgedWithJwtSecret = await createSiteAccessTokenValue({ pin: PIN, secret: SECRET });
      assert.ok(isRedirectTo(await proxy(request('/anything', `site_access_token=${forgedWithJwtSecret}`)), '/unlock'));

      const validWithSiteSecret = await createSiteAccessTokenValue({ pin: PIN, secret: separateSecret });
      const ok = await proxy(request('/anything', `site_access_token=${validWithSiteSecret}`));
      assert.equal(ok.status, 200);
    } finally {
      delete process.env.SITE_UNLOCK_SECRET;
    }
  });

  it('từ chối JWT sai scope (token phiên đăng nhập không dùng làm site token)', async () => {
    const token = await sign({ id: 'u1', email: 'a@gmail.com', role: 'admin' });
    const res = await proxy(request('/anything', `site_access_token=${token}`));
    assert.ok(isRedirectTo(res, '/unlock'));
  });

  it('/posts/*, /, /contact, /donate là trang công khai có chủ đích (không bị cổng PIN)', async () => {
    for (const path of ['/', '/posts/abc', '/contact', '/donate']) {
      const res = await proxy(request(path));
      assert.equal(res.status, 200, `${path} phải đi qua`);
    }
  });

  it('đường dẫn có dấu chấm KHÔNG còn được miễn kiểm tra: /admin/x.y vẫn bị chặn nếu chưa đăng nhập', async () => {
    const res = await proxy(request('/admin/x.y'));
    assert.ok(isRedirectTo(res, '/'));
  });

  it('tệp tĩnh thật sự (png, css...) đi qua', async () => {
    for (const path of ['/logo.png', '/robots.txt', '/fonts/a.woff2']) {
      const res = await proxy(request(path));
      assert.equal(res.status, 200, `${path} phải đi qua`);
    }
  });

  it('/admin: token không phải admin được chuyển qua /api/auth/refresh, token hỏng về trang chủ', async () => {
    const userToken = await sign({ id: 'u1', role: 'user' });
    const refresh = await proxy(request('/admin', `token=${userToken}`));
    assert.ok(isRedirectTo(refresh, '/api/auth/refresh'));

    const broken = await proxy(request('/admin', 'token=not-a-jwt'));
    assert.ok(isRedirectTo(broken, '/'));

    const adminToken = await sign({ id: 'a1', role: 'admin' });
    const siteToken = await createSiteAccessTokenValue({ pin: PIN, secret: SECRET });
    const ok = await proxy(request('/admin', `token=${adminToken}; site_access_token=${siteToken}`));
    assert.equal(ok.status, 200);
  });

  it('SEC-03: từ chối JWT mang scope (upload, site_unlock...) khi dùng làm cookie phiên cho /admin và /products', async () => {
    const siteToken = await createSiteAccessTokenValue({ pin: PIN, secret: SECRET });
    const uploadToken = await sign({ id: 'a1', email: 'admin@gmail.com', role: 'admin', scope: 'upload' });
    const emptyScopeToken = await sign({ id: 'a1', role: 'admin', scope: '' });
    const nullScopeToken = await sign({ id: 'a1', role: 'admin', scope: null });

    for (const badToken of [uploadToken, siteToken, emptyScopeToken, nullScopeToken]) {
      const adminRes = await proxy(request('/admin', `token=${badToken}; site_access_token=${siteToken}`));
      assert.ok(isRedirectTo(adminRes, '/'), 'Token có scope phải bị chuyển về /, không được vào /admin hay /api/auth/refresh');

      const productsRes = await proxy(request('/products', `token=${badToken}; site_access_token=${siteToken}`));
      assert.ok(isRedirectTo(productsRes, '/'), 'Token có scope phải bị chặn khỏi /products');
    }

    const brokenProducts = await proxy(request('/products', `token=not-a-jwt; site_access_token=${siteToken}`));
    assert.ok(isRedirectTo(brokenProducts, '/'));

    const expiredProductsToken = await new SignJWT({ id: 'u1', role: 'user' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(new TextEncoder().encode(SECRET));
    const expiredProducts = await proxy(
      request('/products', `token=${expiredProductsToken}; site_access_token=${siteToken}`)
    );
    assert.ok(isRedirectTo(expiredProducts, '/'), 'Token hết hạn phải bị chặn khỏi /products');

    const validSession = await sign({ id: 'u1', role: 'user' });
    const okProducts = await proxy(request('/products', `token=${validSession}; site_access_token=${siteToken}`));
    assert.equal(okProducts.status, 200);
  });

  it('khi không cấu hình UNLOCK_PIN thì không chặn', async () => {
    delete process.env.UNLOCK_PIN;
    try {
      const res = await proxy(request('/anything'));
      assert.equal(res.status, 200);
    } finally {
      process.env.UNLOCK_PIN = PIN;
    }
  });
});
