import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify, SignJWT } from 'jose';
import { connectDB } from '@/lib/db';
import { User } from '@/models/User';
import {
  getJwtSecret,
  clearUserCache,
  isTokenRevoked,
  revokeToken,
  resolveSessionLifetime,
} from '@/lib/server-auth';
import { getSafeCallbackUrl } from '@/lib/safeRedirect';

export async function GET(request: NextRequest) {
  const rawCallbackUrl = request.nextUrl.searchParams.get('callbackUrl');
  const callbackUrl = getSafeCallbackUrl(rawCallbackUrl, '/admin');
  const fallbackUrl = new URL('/', request.url);

  try {
    const token = request.cookies.get('token')?.value;
    if (!token) {
      return NextResponse.redirect(fallbackUrl);
    }

    const { payload } = await jwtVerify(token, getJwtSecret());
    if (!payload || typeof payload.id !== 'string' || !payload.id || payload.scope !== undefined) {
      return NextResponse.redirect(fallbackUrl);
    }

    const lifetime = resolveSessionLifetime(payload);
    if (!lifetime) {
      return NextResponse.redirect(fallbackUrl);
    }

    // Token đã đăng xuất/bị thu hồi không được đổi lấy token mới
    if (await isTokenRevoked(token, { durable: true })) {
      return NextResponse.redirect(fallbackUrl);
    }

    await connectDB();
    const user = await User.findById(payload.id).select('email name avatar role isVerified');
    if (!user || (user.role !== 'admin' && user.isVerified !== true)) {
      return NextResponse.redirect(fallbackUrl);
    }

    // Nếu người dùng thực sự có vai trò 'admin' trong Database:
    if (user.role === 'admin') {
      const newToken = await new SignJWT({
        id: user._id.toString(),
        email: user.email,
        name: user.name,
        role: user.role,
        rm: lifetime.rememberMe,
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime(lifetime.expirationTime)
        .sign(getJwtSecret());

      await Promise.all([
        revokeToken(token, lifetime.remainingSeconds),
        clearUserCache(user._id.toString()),
      ]);

      const destination = new URL(callbackUrl, request.url);
      const response = NextResponse.redirect(destination);

      const cookieOptions: {
        httpOnly: true;
        secure: boolean;
        sameSite: 'lax';
        path: '/';
        maxAge?: number;
      } = {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
      };
      if (lifetime.cookieMaxAge !== undefined) {
        cookieOptions.maxAge = lifetime.cookieMaxAge;
      }

      response.cookies.set('token', newToken, cookieOptions);

      // Không cấp site_access_token ở đây: người vừa được nâng quyền phải tự nhập mã PIN, tránh vượt qua cổng PIN.

      return response;
    }

    // Nếu trong Database người này không phải là admin, đưa về trang chủ
    return NextResponse.redirect(fallbackUrl);
  } catch (error) {
    console.error('Lỗi khi tự động làm mới token phiên quản trị:', error);
    return NextResponse.redirect(fallbackUrl);
  }
}
