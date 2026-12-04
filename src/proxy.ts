import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { verifySiteAccessTokenValue } from '@/lib/siteAccessToken';

const STATIC_FILE_PATTERN =
  /\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|map|txt|xml|json|webmanifest|woff2?|ttf|otf|eot|mp4|webm|mp3)$/i;

/**
 * Các trang CÔNG KHAI có chủ đích, không bị chặn bởi mã PIN toàn site:
 * trang chủ, trang đọc truyện (/posts, cần để chia sẻ link và xem trước OG), trang liên hệ, trang donate và trang nhập PIN.
 * Quyền đọc từng truyện/chương vẫn được kiểm tra ở tầng server (permissions.ts).
 */
function isPublicPath(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname.startsWith('/unlock') ||
    pathname.startsWith('/posts') ||
    pathname.startsWith('/contact') ||
    pathname.startsWith('/donate')
  );
}

async function verifySessionToken(token: string) {
  const rawSecret = process.env.JWT_SECRET;
  if (!rawSecret) return null;

  try {
    const secret = new TextEncoder().encode(rawSecret);
    const { payload } = await jwtVerify(token, secret);
    // Chỉ chấp nhận session JWT (không mang claim scope như 'upload' hay 'site_unlock')
    if (payload.scope !== undefined) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Bỏ qua tài nguyên hệ thống Next.js, API routes và các tệp tĩnh thật sự (không bỏ qua mọi đường dẫn có dấu chấm)
  if (pathname.startsWith('/_next') || pathname.startsWith('/api') || STATIC_FILE_PATTERN.test(pathname)) {
    return NextResponse.next();
  }

  // Chặn truy cập trang quản trị nếu không có vai trò Quản trị viên (admin)
  if (pathname.startsWith('/admin')) {
    const token = request.cookies.get('token')?.value;
    if (!token) {
      return NextResponse.redirect(new URL('/', request.url));
    }
    const payload = await verifySessionToken(token);
    if (!payload) {
      return NextResponse.redirect(new URL('/', request.url));
    }
    if (payload.role !== 'admin') {
      // Token trong cookie có thể bị cũ (vừa được cấp quyền admin trong DB nhưng cookie chưa cập nhật).
      // Điều hướng qua /api/auth/refresh để đồng bộ token từ DB trong tích tắc, tránh bị kẹt hoặc đá ra trang chủ.
      const refreshUrl = new URL('/api/auth/refresh', request.url);
      refreshUrl.searchParams.set('callbackUrl', request.nextUrl.pathname);
      return NextResponse.redirect(refreshUrl);
    }
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  // Chặn truy cập các trang nội bộ nếu chưa đăng nhập (từ chối token sai chữ ký hoặc token sai scope)
  if (pathname.startsWith('/products')) {
    const token = request.cookies.get('token')?.value;
    if (!token || !(await verifySessionToken(token))) {
      return NextResponse.redirect(new URL('/', request.url));
    }
  }

  // Kiểm tra mã PIN bảo vệ toàn trang (nếu có cấu hình UNLOCK_PIN)
  const ACCESS_COOKIE_NAME = 'site_access_token';
  const SECRET_TOKEN = process.env.UNLOCK_PIN?.trim();

  if (!SECRET_TOKEN) {
    return NextResponse.next();
  }

  // Chỉ chấp nhận JWT có chữ ký hợp lệ, scope `site_unlock` và khớp phiên bản UNLOCK_PIN hiện tại.
  // Tuyệt đối không so sánh cookie với chính mã PIN (tránh dò PIN không đi qua bộ đếm khóa brute-force).
  const cookie = request.cookies.get(ACCESS_COOKIE_NAME);
  if (cookie?.value && (await verifySiteAccessTokenValue(cookie.value, { pin: SECRET_TOKEN }))) {
    return NextResponse.next();
  }

  const unlockUrl = new URL('/unlock', request.url);
  unlockUrl.searchParams.set('callbackUrl', request.nextUrl.pathname);

  return NextResponse.redirect(unlockUrl);
}

export const config = {
  matcher: [
    /*
     * Khớp tất cả các đường dẫn trừ:
     * - api (API routes)
     * - _next/static (tệp tĩnh)
     * - _next/image (tối ưu hóa ảnh)
     * - favicon.ico & các tệp tĩnh thực sự trong public/ theo đúng đuôi mở rộng
     */
    '/((?!api|_next/static|_next/image|favicon\\.ico$|.*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|map|txt|xml|json|webmanifest|woff2?|ttf|otf|eot|mp4|webm|mp3)$).*)',
  ],
};
