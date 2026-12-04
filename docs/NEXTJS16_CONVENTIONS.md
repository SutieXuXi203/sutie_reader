# 📘 Quy Chuẩn Next.js 16.4.6 & React 19.2.3 (`NEXTJS16_CONVENTIONS.md`)

Tài liệu này mô tả chính xác các quy ước và API của **Next.js `16.4.6`**, **React `19.2.3`** và **Turbopack** đang được áp dụng thực tế trong repo `sutie_reader`.

---

## 1. Quy Ước `src/proxy.ts` (TUYỆT ĐỐI KHÔNG Dùng `middleware.ts`)

Trong Next.js 16, file `middleware.ts` đã được thay thế bằng **`src/proxy.ts`**. Dự án quy định **bắt buộc dùng `src/proxy.ts`** và **tuyệt đối không** tạo lại `src/middleware.ts`.

### Đặc tả triển khai trong `src/proxy.ts`:
- **Hàm export**: `export async function proxy(request: NextRequest)`
- **Matcher cấu hình**:
  ```ts
export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon\\.ico$|.*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|map|txt|xml|json|webmanifest|woff2?|ttf|otf|eot|mp4|webm|mp3)$).*)',
  ],
};
  ```
- **Bỏ qua tài nguyên tĩnh có chọn lọc**: Bỏ qua `/_next`, `/api` và đường dẫn khớp `STATIC_FILE_PATTERN` (chỉ các đuôi tệp tĩnh thực sự như `.png`, `.jpg`, `.webp`, `.avif`, `.svg`, `.ico`, `.css`, `.js`, `.woff2`, `.json`, `.webmanifest`...) — **không** bỏ qua bừa bãi mọi URL có dấu chấm.
- **Bảo vệ `/admin/*`**:
  - Kiểm tra cookie `token` bằng `verifySessionToken(token)` (`jose` `jwtVerify` với `JWT_SECRET`).
  - **Tách biệt scope JWT**: Từ chối mọi token có `payload.scope !== undefined` (chỉ chấp nhận session JWT, chặn token `upload` hoặc `site_unlock`).
  - Nếu thiếu hoặc token không hợp lệ -> redirect về `/`.
  - Nếu `payload.role !== 'admin'` -> redirect qua `/api/auth/refresh?callbackUrl=...` để đồng bộ role mới nhất từ MongoDB vào cookie (tránh kẹt cookie cũ khi vừa được nâng quyền).
- **Nhóm đường dẫn công khai (`isPublicPath`)**:
  - Bao gồm `/`, `/unlock*`, `/posts*`, `/contact*`, `/donate*` — không bị chặn bởi cổng PIN toàn site (`UNLOCK_PIN`) để hỗ trợ chia sẻ link và xem trước OG.
  - Quyền xem truyện/chương vẫn được kiểm tra chặt ở tầng server (`src/lib/permissions.ts`).
- **Bảo vệ `/products/*`**:
  - Yêu cầu cookie `token` là session JWT hợp lệ (`payload.scope === undefined`), nếu không -> redirect về `/`.
- **Cổng PIN toàn site (`UNLOCK_PIN`)**:
  - Khi `process.env.UNLOCK_PIN?.trim()` được cấu hình, các route không thuộc `isPublicPath` phải có cookie `site_access_token` xác thực qua `verifySiteAccessTokenValue` (`src/lib/siteAccessToken.ts`): **JWT ký bằng `SITE_UNLOCK_SECRET` (fallback `JWT_SECRET`), `payload.scope === 'site_unlock'`, hạn `7d` và claim `pv` (HMAC-SHA256 của `UNLOCK_PIN`)** (tuyệt đối không lưu hay so sánh raw PIN trong cookie).
  - Nếu thiếu, sai hoặc đổi `UNLOCK_PIN` -> redirect về `/unlock?callbackUrl=<pathname>`.

---

## 2. Dynamic APIs Bất Đồng Bộ (`await` Bắt Buộc)

Next.js 16 yêu cầu `await` toàn bộ Dynamic Request APIs và route props:

| API / Props | Kiểu & Cách dùng bắt buộc | Ví dụ trong repo |
| :--- | :--- | :--- |
| `params` (Page / Metadata / Route Handler) | `params: Promise<{ id: string }>` -> `const { id } = await params;` | `src/app/posts/[id]/page.tsx`, `src/app/api/posts/[id]/route.ts`, `src/app/api/posts/[id]/chapters/[chapterNumber]/route.ts` |
| `searchParams` (Page) | `searchParams?: Promise<{ chapter?: string }>` -> `await searchParams` | `src/app/posts/[id]/page.tsx` |
| `cookies()` | `const cookieStore = await cookies();` | `src/lib/server-auth.ts`, `src/actions/authActions.ts` |
| `headers()` | `const headerStore = await headers();` | `src/actions/authActions.ts`, `src/actions/postActions.ts` |

> **Lưu ý khi dùng `useSearchParams()` ở Client Component**: Phải bọc trong `<React.Suspense>` (ví dụ `src/app/unlock/page.tsx`, `src/app/HomeClient.tsx`) để tránh lỗi prerender/hydration khi build.

---

## 3. Phân Định Server Components vs Client Components (`'use client'`)

### Quy tắc kiến trúc đang áp dụng:
1. **Server Component mặc định cho Page & Root Layout**:
   - `src/app/layout.tsx` là `async function RootLayout`: gọi `await getCurrentUser()` trên server và truyền `initialUser` vào `<Providers initialUser={initialUser}>`.
   - Các trang có dữ liệu khởi tạo hoặc yêu cầu bảo vệ trên server (`src/app/page.tsx`, `src/app/admin/page.tsx`, `src/app/products/page.tsx`, `src/app/posts/[id]/page.tsx`, `src/app/donate/page.tsx`) kiểm tra quyền/lấy dữ liệu trực tiếp trên server, **serialize toàn bộ `ObjectId` / `Date` sang plain JSON** rồi truyền xuống `*Client.tsx` (`HomeClient`, `AdminClient`, `ProductsClient`, `PostDetailClient`, `DonateClient`). Cụ thể, `src/app/products/page.tsx` (`force-dynamic`) kiểm tra `verifySiteAccessToken` (khi có `UNLOCK_PIN`) và `user.role === 'admin'` trên server (redirect `/unlock?callbackUrl=/products` hoặc `/`) rồi mới render `ProductsClient.tsx`; `src/app/admin/page.tsx` cũng kiểm tra `verifySiteAccessToken` trước khi lấy dữ liệu admin.
2. **Đẩy `'use client'` xuống ranh giới tương tác**:
   - Chỉ gắn `'use client'` cho các component dùng React state/hooks, event handlers, browser APIs (`Canvas`, `IntersectionObserver`, `localStorage`, `document`).
   - Các trang thuần tương tác client hiện dùng `'use client'`: `src/app/contact/page.tsx`, `src/app/unlock/page.tsx`, `src/app/error.tsx`, `src/app/global-error.tsx`.
3. **Code-splitting các component nặng bằng `next/dynamic(..., { ssr: false })`**:
   - Áp dụng cho `ScrambledCanvas`, `AuthDialog`, `ProfileDialog`, `EditPostForm`, `CreatePostForm`, `DeleteConfirmDialog`, `ShareDialog` trong `PostCard.tsx`, `PostDetailClient.tsx`, `SiteNav.tsx`, `HomeClient.tsx`, `ProductsClient.tsx` nhằm giữ bundle khởi tạo nhẹ.
4. **Ranh giới bảo mật `import 'server-only'`**:
   - `src/lib/server-auth.ts` khai báo `import 'server-only';` ở dòng đầu để ngăn tuyệt đối việc import nhầm logic bí mật JWT/Redis/DB vào Client bundle.
   - Khi chạy integration test qua Node/tsx (`npm run test:integration`), `package.json` truyền cờ `--conditions=react-server` để `server-only` hoạt động đúng.

---

## 4. Server Actions, Route Handlers & `after()`

### Server Actions (`src/actions/`)
Toàn bộ Server Actions dùng `'use server'` ở đầu file và đặt tập trung trong `src/actions/`:
- `src/actions/authActions.ts`: `unlockSiteAction` (đặt cookie `site_access_token` hạn 7 ngày), `getCurrentUserAction`, `logoutAction` (thu hồi cả `token` và `site_access_token` vào blacklist trước khi xóa cookie).
- `src/actions/bookmarkActions.ts`: `saveBookmarkAction`, `getBookmarkAction`, `deleteBookmarkAction`.
- `src/actions/postActions.ts`: `trackPostAccessAction` (lấy IP từ `await headers()`, ghi nhận truy cập và báo cáo Telegram).

**Quy tắc bắt buộc đối với Server Actions**:
- Luôn gọi `await getCurrentUser()` và kiểm tra lại quyền (`canViewPost`, `canViewChapter`) ở phía server — không bao giờ tin dữ liệu truyền từ client.
- Giới hạn kích thước payload Server Actions được cấu hình trong `next.config.ts`:
  ```ts
  experimental: {
    serverActions: {
      bodySizeLimit: '5mb',
    },
  }
  ```

### Tác vụ nền sau phản hồi với `after()` (`next/server`)
- Dùng `after(async () => { ... })` cho các tác vụ dọn dẹp/đồng bộ không nên làm chậm HTTP response:
  - `src/app/api/admin/users/route.ts`: dọn tài khoản chưa xác thực quá hạn (`cleanupExpiredUnverifiedUsers('login')`).
  - `src/app/api/posts/[id]/route.ts`: đổi tên thư mục truyện/chương (`renameDriveFolder`, `renameDriveChapterFolder`) và xóa thư mục (`deleteDriveFolder`) trên Google Drive.
- Khi dùng `after()` trong route có thể được gọi trực tiếp trong test (ngoài request context của Next), bọc `try { after(...) } catch {}` để tránh crash test runner.

### Route Segment Config
- Các trang/API làm việc với MongoDB hoặc Google Drive/Cloudflare Worker khai báo:
  - `export const maxDuration = 60;` (khớp giới hạn thời gian serverless)
  - `export const dynamic = 'force-dynamic';` (cho các route nhạy quyền/dữ liệu thay đổi liên tục như `posts/[id]/page.tsx`, `/api/image/[id]`, `/api/admin/users`)
  - `export const runtime = 'nodejs';` (cho các route cần `sharp`, `crypto`, `googleapis`, `mongoose`, ví dụ `/api/image/[id]`).

---

## 5. Cấu Hình `next.config.ts`: Tối Ưu Ảnh & Security Headers / CSP

### Tối ưu hóa ảnh (`images`)
- **Định dạng & Cache**: `formats: ['image/avif', 'image/webp']`, `minimumCacheTTL: 2592000` (30 ngày), `deviceSizes: [640, 750, 828, 1080, 1200, 1920]`, `imageSizes: [16, 32, 48, 64, 96, 128, 256, 384]`.
- **`remotePatterns` giới hạn chặt**:
  - `https://api.dicebear.com` (avatar mặc định)
  - `https://lh3.googleusercontent.com` (ảnh Google)
  - `https://img.vietqr.io` (QR động VietQR)
  - Đúng 1 hostname Worker trích xuất từ `NEXT_PUBLIC_CLOUDFLARE_WORKER_URL` hoặc `CLOUDFLARE_WORKER_URL` (hàm `getWorkerUrlInfo()` trong `next.config.ts` — **không mở wildcard `*.workers.dev`**).
- **`localPatterns`**:
  - `{ pathname: '/api/image/**' }` (cho phép query parameters như `?v=2&thumb=1&pid=...`).
  - `{ pathname: '/**', search: '' }` (tài nguyên nội bộ trong `public/`).
- **Quy ước `unoptimized` trên `<Image>`**:
  - Các ảnh đi qua proxy nội bộ (`/api/image/...`, `/api/og-image/...`), ảnh QR động VietQR, avatar người dùng hoặc ảnh preloader/blur dùng `unoptimized` để tránh Next.js Image Optimizer gọi ngược lại API bảo mật (không có cookie phiên) hoặc làm sai lệch kích thước/pixel khi giải mã.

### Security Headers & Content-Security-Policy (`headers()`)
Áp dụng cho mọi route `/(.*)` trong `next.config.ts`:
- `X-Frame-Options: DENY` & CSP `frame-ancestors 'none'` (chống clickjacking)
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), browsing-topics=()`
- `Content-Security-Policy`:
  - `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`
  - `script-src`: `'self' 'unsafe-inline'` (+ `'unsafe-eval'` chỉ khi `NODE_ENV !== 'production'`) và `https://va.vercel-scripts.com`
  - `img-src`: `'self' blob: data: https://api.dicebear.com https://lh3.googleusercontent.com https://img.vietqr.io` (+ `workerInfo.origin`)
  - `connect-src`: `'self' https://vitals.vercel-insights.com https://va.vercel-scripts.com` (+ `workerInfo.origin`)
  - `worker-src`: `'self' blob:` (phục vụ Service Worker `public/sw.js`).
