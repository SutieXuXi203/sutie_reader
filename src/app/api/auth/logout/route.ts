import { NextRequest, NextResponse } from 'next/server';
import { logApiError } from '@/lib/telegramLogger';
import { revokeToken } from '@/lib/server-auth';

export async function POST(request: NextRequest) {
  try {
    const token = request.cookies.get('token')?.value;
    const siteAccessToken = request.cookies.get('site_access_token')?.value;
    await Promise.all([
      token ? revokeToken(token) : Promise.resolve(),
      siteAccessToken ? revokeToken(siteAccessToken, 7 * 24 * 60 * 60) : Promise.resolve(),
    ]);

    const response = NextResponse.json({ message: 'Đăng xuất thành công' });
    const clearOptions = {
      path: '/',
      maxAge: 0,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
    };
    response.cookies.set('token', '', clearOptions);
    response.cookies.set('site_access_token', '', clearOptions);
    return response;
  } catch (error) {
    console.error('Lỗi khi đăng xuất:', error);
    void logApiError({
      module: '[POST] /api/auth/logout',
      error,
      request,
      statusCode: 500,
    });
    return NextResponse.json({ error: 'Đăng xuất không thành công' }, { status: 500 });
  }
}
