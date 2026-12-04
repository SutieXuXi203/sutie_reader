# Tài liệu Tham chiếu API & Server Actions (API Reference)

Tài liệu chi tiết toàn bộ **32 API Route Handlers** (`src/app/api/**/route.ts`), **3 tệp Server Actions** (`src/actions/*.ts`) và các endpoint của **Cloudflare Worker** (`cloudflare-worker/index.js`).

> **Quy ước chung:**
> - **Cookie phiên đăng nhập:** `token` (`httpOnly`, `sameSite: 'lax'`, `secure` ở production). JWT phải có chữ ký `HS256` bằng `JWT_SECRET` và **không chứa claim `scope`** (`payload.scope === undefined`).
> - **Cookie mở khóa site:** `site_access_token` (`httpOnly`, JWT `scope: 'site_unlock'`, `jti`, `pv` khớp `UNLOCK_PIN`, ký bằng `SITE_UNLOCK_SECRET` hoặc `JWT_SECRET`, hạn 7 ngày).
> - **Xác định IP client:** Qua [`getClientIp`](../src/lib/clientIp.ts) (tôn trọng `TRUSTED_PROXY_COUNT`).

---

## 1. Xác thực & Tài khoản — Auth (7 routes)

### 1.1. `POST /api/auth/login`
- **Source:** [`src/app/api/auth/login/route.ts`](../src/app/api/auth/login/route.ts)
- **Auth / Role:** Public.
- **Rate-Limit:** Nguyên tử 2 lớp trước khi kiểm tra mật khẩu: `pwd:login:<ip>:<email>` (5 lần / 15 phút) và `pwd-acct:<email>` (5 lần / 15 phút). Nếu yêu cầu mã PIN: thêm `pin:login:<ip>:<email>` (5 lần / 15 phút).
- **Body JSON (`loginSchema`):**
  - `email`: `string` (1–254 ký tự). Phải là `@gmail.com` trừ khi khớp `ADMIN_USERNAME` hoặc `TEST_USERNAME`.
  - `password`: `string` (1–128 ký tự).
  - `rememberMe` *(optional)*: `boolean`.
  - `pin` *(optional)*: `string` (<= 32 ký tự).
- **Response & Status Codes:**
  - `200`: `{ message, user: { id, email, name, avatar, role } }` + Set cookie `token` (hạn `7d` nếu `rememberMe`, ngược lại `24h` session cookie) + Set cookie `site_access_token` (nếu `UNLOCK_PIN` bật và là `admin`/`user`/`TEST_USERNAME`). Nếu thiếu `pin` khi bắt buộc: `{ requirePin: true, message }`.
  - `400`: JSON lỗi hoặc email không phải `@gmail.com`.
  - `401`: Sai email/mật khẩu (kèm số lần thử còn lại) hoặc sai mã PIN.
  - `403`: Tài khoản chưa xác thực email.
  - `410`: Tài khoản chưa xác thực đã quá hạn 24h và bị dọn dẹp vào `deleted_users`.
  - `429`: Vượt giới hạn thử mật khẩu hoặc mã PIN.
  - `500`: Lỗi máy chủ.
- **Lưu ý:** Chống timing attack bằng `DUMMY_PASSWORD_HASH` và `safeEqual`; chỉ `resetAttempts` khi cả mật khẩu lẫn PIN (nếu có) đều đúng.

### 1.2. `POST /api/auth/register`
- **Source:** [`src/app/api/auth/register/route.ts`](../src/app/api/auth/register/route.ts)
- **Auth / Role:** Public.
- **Rate-Limit:** `register:<ip>` (5 lần / 15 phút) và `register-email:<email>` (3 lần / 15 phút).
- **Body JSON (`registerSchema`):**
  - `email`: `string` email hợp lệ (<= 254, bắt buộc `@gmail.com`, cấm trùng `ADMIN_USERNAME`/`TEST_USERNAME`).
  - `password`: `string` (6–72 ký tự).
  - `name`: `string` (1–50 ký tự).
  - `avatar` *(optional)*: URL hợp lệ theo `isAllowedAvatarUrl` (hoặc `""`; mặc định sinh DiceBear SVG).
- **Response & Status Codes:**
  - `200`: `{ message, requireVerification: true, email }`.
  - `400`: Dữ liệu không hợp lệ hoặc email đã được xác thực/dùng bởi admin.
  - `409`: Tranh chấp tạo trùng (`E11000`).
  - `429`: Spam đăng ký theo IP hoặc theo email.
  - `500`: Lỗi gửi email xác thực (tự rollback trạng thái DB) hoặc lỗi máy chủ.
- **Lưu ý:** Sinh OTP 6 số (`randomInt`), hạn OTP `15 phút` (`otpExpiresAt`), hạn tài khoản chưa xác thực `24 giờ` (`verificationExpiresAt`). Xóa cache `admin:users`.

### 1.3. `POST /api/auth/verify`
- **Source:** [`src/app/api/auth/verify/route.ts`](../src/app/api/auth/verify/route.ts)
- **Auth / Role:** Public.
- **Rate-Limit:** `verify:<ip>` (tối đa 20 lượt / 15 phút, không reset khi thành công) + tối đa **5 lần nhập sai** nguyên tử trên bản ghi User (`verificationAttempts < 5`).
- **Body JSON (`verifySchema`):** `email` (email hợp lệ), `code` (1–10 ký tự).
- **Response & Status Codes:**
  - `200`: `{ message: 'Xác thực thành công. Bạn có thể đăng nhập.' }` (đặt `isVerified: true`, xóa `verificationCode`, `otpExpiresAt`, `verificationExpiresAt`).
  - `400`: Thiếu/sai định dạng, đã xác thực trước đó, OTP không tồn tại/hết hạn 15 phút (vô hiệu hóa OTP nhưng không xóa tài khoản), hoặc sai mã OTP.
  - `404`: Không tìm thấy tài khoản.
  - `410`: Tài khoản quá hạn 24h đã bị dọn dẹp.
  - `429`: Vượt quá 20 lần/IP hoặc 5 lần sai OTP/tài khoản (vô hiệu hóa mã OTP).
  - `500`: Lỗi máy chủ.
- **Lưu ý:** So khớp OTP bằng `crypto.timingSafeEqual`.

### 1.4. `POST /api/auth/logout`
- **Source:** [`src/app/api/auth/logout/route.ts`](../src/app/api/auth/logout/route.ts)
- **Auth / Role:** Public / Session bất kỳ.
- **Rate-Limit:** Không.
- **Query / Body Params:** Không.
- **Response & Status Codes:** `200` `{ message: 'Đăng xuất thành công' }` (thu hồi cả `token` và `site_access_token` vào Blacklist Redis + MongoDB, xóa cookie với `maxAge: 0`), `500` lỗi máy chủ.

### 1.5. `GET /api/auth/me` & `PUT /api/auth/me`
- **Source:** [`src/app/api/auth/me/route.ts`](../src/app/api/auth/me/route.ts)
- **GET:**
  - **Auth / Role:** Trả `{ user: null }` nếu chưa đăng nhập hoặc token không hợp lệ.
  - **Response:** `200` `{ user }`. Nếu `payload.role` hoặc `payload.name` lệch với DB (ví dụ vừa được admin nâng/hạ quyền), tự thu hồi token cũ và cấp lại cookie `token` mới giữ nguyên `rememberMe` (`resolveSessionLifetime`).
- **PUT:**
  - **Auth / Role:** Bắt buộc đã đăng nhập (`token` hợp lệ, không bị thu hồi trong DB/Redis, tài khoản đã xác thực trừ `admin`).
  - **Rate-Limit:** `profile-update:<userId>` (10 lần / 10 phút).
  - **Body JSON:** `name` (`string`, bắt buộc, 1–50 ký tự), `avatar` *(optional)* (`string`: `""`, giữ nguyên URL cũ, URL hợp lệ theo `isAllowedAvatarUrl`, hoặc `data:image/(png|jpeg|webp);base64,...` <= 2MB đã kiểm magic bytes).
  - **Response & Status Codes:** `200` `{ message, user }` (upload avatar lên Cloudflare Worker `/upload` với `isAvatar=true` nếu là `data:`, thu hồi token cũ, cấp token mới giữ nguyên `rememberMe`), `400`, `401`, `403`, `404`, `413` (> 2MB), `429`, `500`.

### 1.6. `GET /api/auth/refresh`
- **Source:** [`src/app/api/auth/refresh/route.ts`](../src/app/api/auth/refresh/route.ts)
- **Auth / Role:** Yêu cầu cookie `token` hợp lệ, chưa hết hạn và chưa bị thu hồi (`durable: true`).
- **Rate-Limit:** Không.
- **Query Params:** `callbackUrl` *(optional, qua `getSafeCallbackUrl(..., '/admin')`)*.
- **Response & Status Codes:**
  - `307/302 Redirect`: Nếu user trong DB có `role === 'admin'`, thu hồi token cũ, cấp token mới giữ nguyên `rememberMe`, redirect tới `callbackUrl`. Nếu không hợp lệ hoặc không phải `admin`, redirect về `/`.
- **Lưu ý:** **Không** cấp `site_access_token` tại đây để tránh người vừa lên admin vượt qua cổng PIN.

### 1.7. `GET /api/auth/token`
- **Source:** [`src/app/api/auth/token/route.ts`](../src/app/api/auth/token/route.ts)
- **Auth / Role:** Chỉ `admin` (`isAdmin`).
- **Rate-Limit:** Không.
- **Query / Body Params:** Không.
- **Response & Status Codes:**
  - `200`: `{ token }` — JWT ngắn hạn (`exp: 10m`) chứa `role: 'admin'`, **`scope: 'upload'`**, ký bằng `UPLOAD_JWT_SECRET` (fallback `JWT_SECRET`).
  - `401` / `403` / `500`.
- **Lưu ý:** Không bao giờ lộ session token 7 ngày của admin ra Cloudflare Worker; token `scope: 'upload'` bị từ chối ở mọi API/page yêu cầu session cookie.

---

## 2. Quản trị — Admin (5 routes)

> Tất cả 5 route dưới đây đều bắt buộc `isAdmin(request)` -> trả `403` nếu không phải `admin`.

### 2.1. `GET /api/admin/users`
- **Source:** [`src/app/api/admin/users/route.ts`](../src/app/api/admin/users/route.ts)
- **Cache:** RAM/Redis key `admin:users` (TTL 30s, header `X-Sutie-Cache: HIT|MISS`).
- **Response & Status Codes:** `200` danh sách user (`-password -verificationCode`, sort `createdAt: -1`), đồng thời chạy nền dọn tài khoản chưa xác thực quá hạn 24h qua `after()`; `403`, `500`.

### 2.2. `PATCH /api/admin/users/[id]` & `DELETE /api/admin/users/[id]`
- **Source:** [`src/app/api/admin/users/[id]/route.ts`](../src/app/api/admin/users/%5Bid%5D/route.ts)
- **Params:** `id` (Mongo ObjectId hợp lệ).
- **`PATCH` Body JSON:** `{ role: 'guest' | 'user' | 'admin' }`. Kiểm tra qua [`canModifyTargetUser`](../src/lib/permissions.ts) (cấm tự hạ quyền, cấm hạ quyền root admin `ADMIN_USERNAME`).
- **`DELETE`:** Kiểm tra `canModifyTargetUser(..., 'delete')` (cấm tự xóa mình, cấm xóa root admin), xóa user và xóa mọi `Bookmark` liên quan.
- **Response & Status Codes:** `200`, `400` (ID sai / JSON sai / vi phạm quy tắc `canModifyTargetUser`), `403`, `404`, `500`. Cả hai đều gọi `await clearUserCache(id)` và `invalidateApiCache('admin:users')`.

### 2.3. `GET /api/admin/shares`
- **Source:** [`src/app/api/admin/shares/route.ts`](../src/app/api/admin/shares/route.ts)
- **Cache:** `admin:shares` (TTL 60s, header `X-Sutie-Cache: HIT|MISS`).
- **Response & Status Codes:** `200` `{ posts, stats: { totalStoriesWithGuests, totalUniqueGuests, totalGuestVisits } }` — chỉ thống kê các truyện có độc giả hiện tại có vai trò `guest` trong `accessedUsers`, kèm `readingTime` và `lastAccessedAt`; `403`, `500`.

### 2.4. `GET /api/admin/deleted-accounts`
- **Source:** [`src/app/api/admin/deleted-accounts/route.ts`](../src/app/api/admin/deleted-accounts/route.ts)
- **Query Params:** `limit` *(optional, mặc định `200`, giới hạn `1..1000`)*.
- **Cache:** `admin:deleted-accounts:<limit>` (TTL 60s).
- **Response & Status Codes:** `200` mảng `DeletedAccount` sort `deletedAt: -1`; `403`, `500`.

### 2.5. `GET /api/admin/donations`
- **Source:** [`src/app/api/admin/donations/route.ts`](../src/app/api/admin/donations/route.ts)
- **Query Params:** `limit` *(optional, mặc định `50`, giới hạn `1..500`)*.
- **Response & Status Codes:** `200` `{ donations, summary: { totalCount, totalAmount, donateCount, donateAmount } }` (ẩn trường `dedupeHash`, sort `receivedAt: -1, createdAt: -1`); `403`, `500`.

---

## 3. Truyện, Chương, Chia sẻ & Theo dõi đọc (7 routes)

### 3.1. `GET /api/posts` & `POST /api/posts`
- **Source:** [`src/app/api/posts/route.ts`](../src/app/api/posts/route.ts)
- **`GET`:**
  - **Auth:** Public (lọc theo quyền user qua `filterPostsForUser`).
  - **Cache:** `posts:list` (TTL 30s, `X-Sutie-Cache: HIT|MISS`).
  - **Response:** `200` mảng truyện kèm `chapterCount`, `accessibleChapterNumbers`, `accessibleChapterLabel`, `isPartialAccess`. Ẩn `sharedWith` và chi tiết `chapters`. Với người đã đăng nhập: ảnh bìa qua `signImageUrls` (`/api/image/<id>?pid=<postId>&thumb=1`); với khách chưa đăng nhập: trả `["/api/og-image/<postId>"]` để không lộ Drive file ID.
- **`POST`:**
  - **Auth:** Chỉ `admin` (`403`).
  - **Body JSON (`postSchema`):** `title` (1–100, bắt buộc), `description` (<=300), `tags[]` (chuẩn hóa lowercase, tối đa 20 tags <=30 ký tự), `author`, `translator` (<=100), `content`, `images[]`, `chapters[]` (`title`, `chapterNumber`, `content`, `images`, `translator`, `accessType`).
  - **Response:** `201` bản ghi truyện đã serialize (`serializePost`), `400`, `403`, `500`. Invalidate cache `posts:`.

### 3.2. `GET /api/posts/[id]`, `PUT /api/posts/[id]` & `DELETE /api/posts/[id]`
- **Source:** [`src/app/api/posts/[id]/route.ts`](../src/app/api/posts/%5Bid%5D/route.ts)
- **Params:** `id` (ObjectId).
- **`GET`:**
  - **Auth:** Kiểm tra qua `canViewPost` và `canViewChapter` theo từng chương.
  - **Query Params:** `lite=1` (trình đọc chỉ lấy metadata chương, `images: []`, `imageCount`, `imagesLoaded` để tải ảnh theo từng chương ở endpoint riêng).
  - **Response:** `200` chi tiết truyện (ẩn `sharedWith` của người khác và ẩn `accessedUsers` nếu không phải `admin`; chương bị khóa trả `isLocked: true`, `content: ''`, `images: []`), `400`, `401` (`REQUIRE_LOGIN`), `403` (`ACCESS_DENIED`), `404`, `500`.
- **`PUT`:**
  - **Auth:** Chỉ `admin` (`403`).
  - **Body JSON (`updatePostSchema`):** `title`, `description`, `tags`, `author`, `translator`, `content`, `images`, `accessType`, `sharedWith`, `chapters[]`, `hasUploadTask` *(boolean — bỏ qua gửi Telegram diff nếu có task upload đang chạy riêng)*, **`expectedUpdatedAt`** *(ISO timestamp cho optimistic locking)*.
  - **Response:** `200` bài viết sau cập nhật, `400`, `403`, `404`, **`409` Conflict** (khi `expectedUpdatedAt` hoặc atomic filter `updatedAt` không khớp do có thao tác khác ghi xen giữa), `500`. Chạy nền đổi tên thư mục Drive qua `after()`, invalidate `posts:`, `img_access:`, `admin:shares`.
- **`DELETE`:**
  - **Auth:** Chỉ `admin` (`403`).
  - **Query Params:** `isDraft=true` (nếu là truyện nháp bị hủy từ `CreatePostForm` thì không gửi thông báo xóa lên Telegram).
  - **Response:** `200` `{ message }`, `400`, `403`, `404`, `500`. Xóa `Bookmark` liên quan và chạy nền `deleteDriveFolder` qua `after()`.

### 3.3. `GET /api/posts/[id]/chapters` & `POST /api/posts/[id]/chapters`
- **Source:** [`src/app/api/posts/[id]/chapters/route.ts`](../src/app/api/posts/%5Bid%5D/chapters/route.ts)
- **`GET`:** Kiểm tra `canViewPost` + `canViewChapter` từng chương, trả `{ chapters, chapterCount }` đã lọc dữ liệu nhạy cảm (`400`, `401`, `403`, `404`, `500`).
- **`POST` (Admin):**
  - **Body JSON:** `title`, `chapterNumber` *(optional — tự cấp số tiếp theo nếu bỏ trống)*, `content`, `images[]` (bắt buộc có `content` hoặc ít nhất 1 ảnh), `translator`, `accessType` (`inherit`/`restricted`/`public`).
  - **Lưu ý:** Thêm chương nguyên tử bằng điều kiện `'chapters.chapterNumber': { $ne: chapterNumber }` (retry tối đa 20 lần nếu tự cấp số), tự cập nhật `imageIds` và đồng bộ `content`/`images` legacy của chương đầu tiên.
  - **Response:** `200` `{ chapter, post }`, `400`, `403`, `404`, `409` (trùng `chapterNumber` hoặc tranh chấp đồng thời), `500`.

### 3.4. `GET /api/posts/[id]/chapters/[chapterNumber]`
- **Source:** [`src/app/api/posts/[id]/chapters/[chapterNumber]/route.ts`](../src/app/api/posts/%5Bid%5D/chapters/%5BchapterNumber%5D/route.ts)
- **Auth:** Kiểm tra `canViewPost` + `canViewChapter` cho đúng chương `chapterNumber` (hỗ trợ fallback dữ liệu legacy Oneshot khi `chapterNumber === 1` và `chapters` rỗng).
- **Response:** `200` `{ chapterNumber, imageCount, images }` (URL dạng `/api/image/...`, header `Cache-Control: private, no-store`), `400`, `401`, `403`, `404`, `500`.

### 3.5. `GET /api/posts/[id]/share`, `POST /api/posts/[id]/share` & `DELETE /api/posts/[id]/share`
- **Source:** [`src/app/api/posts/[id]/share/route.ts`](../src/app/api/posts/%5Bid%5D/share/route.ts)
- **`GET`:** Yêu cầu đăng nhập (`401`). Admin xem toàn bộ `sharedWith`, `chapters`, `accessedUsers`; người dùng thường chỉ xem được mục chia sẻ của chính mình nếu bài `public` hoặc được share (`403` nếu bài `restricted` và không được share), ẩn email Admin (`owner.email = ''`).
- **`POST` (Admin):**
  - `action: 'update_access'` với `accessType: 'restricted' | 'public'`: đổi chế độ hiển thị truyện, revalidate `/`, `/products`, `/posts/[id]`.
  - `action: 'add_user'` với `email` (emailSchema) và `chapterNumber` *(optional, số nguyên dương)*: cấp quyền `viewer` nguyên tử cho chương cụ thể hoặc toàn truyện (`400` nếu email đã có quyền, `404` nếu không thấy truyện/chương).
- **`DELETE` (Admin):**
  - Nhận `email` và `chapterNumber` *(optional)* qua query string (`?email=...&chapterNumber=...`) hoặc JSON body.
  - Thu hồi quyền của email trên chương cụ thể, hoặc trên toàn truyện (`$pull` khỏi `sharedWith`, `accessedUsers` và `chapters.$[].sharedWith`).
- **Status Codes:** `200`, `400`, `401`, `403`, `404`, `500`. Invalidate `posts:`, `img_access:`, `admin:shares`.

### 3.6. `POST /api/posts/[id]/access` & `GET /api/posts/[id]/access`
- **Source:** [`src/app/api/posts/[id]/access/route.ts`](../src/app/api/posts/%5Bid%5D/access/route.ts)
- **`POST`:** Khách chưa đăng nhập trả `200` `{ message: 'Khách vãng lai truy cập' }`. Nếu đã đăng nhập và qua `canViewPost`, ghi nhận vào `accessedUsers` (`recordPostAccess`, debounce 15 phút trên Redis); chỉ trả mảng `accessedUsers` nếu `user.role === 'admin'`.
- **`GET`:** Chỉ `admin` (`403`), trả `{ accessedUsers }` (`400`, `404`, `500`).

### 3.7. `POST /api/posts/[id]/reading-session`
- **Source:** [`src/app/api/posts/[id]/reading-session/route.ts`](../src/app/api/posts/%5Bid%5D/reading-session/route.ts)
- **Auth:** Khách chưa đăng nhập trả `200` bỏ qua. Người đăng nhập kiểm tra `canViewPost`.
- **Rate-Limit:** `reading-session:<userId>` (6 request / 60 giây).
- **Body JSON:** `durationSeconds` (`int` 1–86400; `< 10s` được bỏ qua), `chapters[]` *(optional)*, `lastChapter` *(optional)*, `page` *(optional, 0–1000)*, `isFinished` *(optional boolean)*.
- **Response:** `200` `{ success: true, durationSeconds, totalReadingTime }`, `400`, `401`, `403`, `404`, `429`, `500`. Chặn trần thời lượng theo thời gian thực kể từ `lastAccessedAt` (`recordReadingSession`) và gửi log hoàn thành / thoát giữa chừng về Telegram.

---

## 4. Đánh dấu trang — Bookmarks (2 routes)

### 4.1. `GET /api/bookmarks` & `POST /api/bookmarks`
- **Source:** [`src/app/api/bookmarks/route.ts`](../src/app/api/bookmarks/route.ts)
- **Auth:** Bắt buộc đăng nhập (`401`).
- **`GET`:** Trả danh sách bookmark của user (sort `updatedAt: -1`), tự lọc những truyện user còn quyền xem qua `canViewPost`, ký ảnh bìa bằng `signImageUrls`.
- **`POST`:** Body `{ postId, chapterIndex = 0, currentPage, totalPages }` (bắt buộc số nguyên hợp lệ: `currentPage`, `totalPages` trong `0..100000`, `chapterIndex` hợp lệ theo mảng `chapters`). Kiểm tra `canViewPost` và `canViewChapter` cho `chapterIndex`, upsert bookmark (`400`, `401`, `403`, `404`, `500`).

### 4.2. `GET /api/bookmarks/[postId]` & `DELETE /api/bookmarks/[postId]`
- **Source:** [`src/app/api/bookmarks/[postId]/route.ts`](../src/app/api/bookmarks/%5BpostId%5D/route.ts)
- **Auth:** Bắt buộc đăng nhập (`401`).
- **`GET`:** Trả object bookmark cho `postId` hoặc `null` nếu ID sai / không thấy / mất quyền xem.
- **`DELETE`:** Xóa bookmark của user hiện tại cho `postId`, trả `{ success: true }` (`400` nếu `postId` sai, `401`, `500`).

---

## 5. Ảnh DRM & OpenGraph (2 routes)

### 5.1. `GET /api/image/[id]`
- **Source:** [`src/app/api/image/[id]/route.ts`](../src/app/api/image/%5Bid%5D/route.ts) (`runtime = 'nodejs'`, `maxDuration = 60`).
- **Auth / Role:** Bắt buộc đã đăng nhập (`401` nếu thiếu hoặc token không hợp lệ).
- **Rate-Limit:** `img:<userId>:<ip>` — mặc định `IMAGE_RATE_LIMIT_MAX = 800` request / `IMAGE_RATE_LIMIT_WINDOW_MS = 60_000`ms (`429`).
- **Params & Query Params:**
  - `id`: Google Drive file ID (`^[a-zA-Z0-9_-]{10,}$`, tự bỏ đuôi `.webp/.jpg/.jpeg/.png`).
  - `pid` *(optional)*: Gợi ý `postId` để tra cứu O(1) theo `_id` (vẫn xác minh ảnh thực sự nằm trong bài đó, chống BOLA/IDOR); nếu không có sẽ tra theo index `Post.imageIds`.
  - `thumb=1` (hoặc `type=thumb`): Trả thumbnail WebP (rộng tối đa `480px`, `quality: 85`), không xáo trộn. **Quy tắc bảo mật:** mọi tài khoản không phải `admin` (cả `user` lẫn `guest`) khi xin `?thumb=1` bắt buộc phải qua [`authorizeThumbnailImage`](../src/lib/imageAccess.ts) — chỉ cho phép nếu đó đúng là **ảnh bìa** của truyện/chương mà họ có quyền xem (chống dùng `?thumb=1` tải ảnh nội dung chương không bị xáo trộn).
  - `raw=1` hoặc `pre_scrambled=1`: **Chỉ `admin` (`isAdmin`)** mới có hiệu lực; người dùng thường sẽ rơi vào nhánh xáo trộn bình thường. Dùng cho tính năng "Chuẩn hoá & Tải lại" hoặc kiểm tra ảnh gốc.
  - `v` *(optional)*: Phiên bản phục vụ tính `ETag` (`If-None-Match` -> `304`).
- **Cơ chế phân phát & Dự phòng:**
  - Mọi tài khoản không phải `admin` (cả `user` lẫn `guest`) đều đi qua kiểm tra quyền qua [`authorizeReaderImage`](../src/lib/imageAccess.ts) (`findOwnerPosts` + `canViewChapter`/`canViewPost`, cache `img_access:` 60s, fail-closed `503` nếu lỗi DB), chặn `user` tải ảnh chương `restricted` hoặc file Drive ngoài bài viết.
  - Chế độ đọc mặc định (`isScrambledRead`): gọi Worker bằng URL ký số HMAC (`120s` TTL) qua `fetchUpstreamBuffer` (đọc stream giới hạn 25MB, retry 2 lần + fallback tải trực tiếp Google Drive API bằng `fetchDirectDriveImageBuffer`), sau đó xáo trộn 8×8 trên server (`scrambleImageBuffer`, WebP `quality: 90`, `effort: 1`) và cache RAM qua `scrambledImageCache`.
  - Header trả về: `Cache-Control: private, max-age=60, must-revalidate`, `Vary: Cookie`, `X-Content-Type-Options: nosniff`.
- **Status Codes:** `200`, `304`, `400`, `401`, `403`, `404`, `413` (>25MB), `415`, `429`, `500`, `502`, `503`.

### 5.2. `GET /api/og-image/[postId]`
- **Source:** [`src/app/api/og-image/[postId]/route.ts`](../src/app/api/og-image/%5BpostId%5D/route.ts) (`runtime = 'nodejs'`, `maxDuration = 30`).
- **Auth / Role:** Public (dành cho social crawlers & thẻ truyện công khai của khách chưa đăng nhập).
- **Rate-Limit:** `og:<ip>` (30 request / 60 giây).
- **Xử lý & Bảo mật:** Chỉ phục vụ khi `post.accessType === 'public'`; chọn ảnh bìa từ chương không bị hạn chế qua [`pickPublicCoverUrl`](../src/lib/ogCover.ts); timeout fetch `15s`, kiểm tra `Content-Type` ảnh (chặn SVG) và giới hạn `25MB`, resize WebP rộng tối đa `600px`, `quality: 75`, cache RAM + gộp request song song qua `getOrCreateScrambled('og:<postId>:<fileId>')`; cache CDN `public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400`.
- **Status Codes:** `200`, `400`, `404`, `413`, `415`, `429`, `500`, `502`.

---

## 6. Ủng hộ & SePay Webhook — Donate (3 routes)

### 6.1. `POST /api/donate/invoices`
- **Source:** [`src/app/api/donate/invoices/route.ts`](../src/app/api/donate/invoices/route.ts)
- **Auth:** Public (nếu đã đăng nhập sẽ tự lưu `userId` và fallback `donorName`).
- **Rate-Limit:** `donate-invoice:<ip>` (20 request / 60 giây). Giới hạn body `<= 4KB`.
- **Body JSON (`createDonationInvoiceSchema`):** `donorName` (<=80), `donorMessage` (<=160), `amount` (`int`, `0` hoặc `1000..500_000_000`).
- **Response:** `201` `{ code, token, donorName, donorMessage, amount, transferContent, status, createdAt, expiresAt }` (TTL 72h), `400`, `413`, `429`, `500`.

### 6.2. `GET /api/donate/invoices/[code]`
- **Source:** [`src/app/api/donate/invoices/[code]/route.ts`](../src/app/api/donate/invoices/%5Bcode%5D/route.ts)
- **Auth:** Không cần session, nhưng bắt buộc khớp query `?token=<32-hex>` với `accessTokenHash` bằng `safeEqual`.
- **Rate-Limit:** `donate-invoice-poll:<ip>` (60 request / 60 giây).
- **Params:** `code` khớp `/^ST[A-Z0-9]{6}$/`.
- **Response:** `200` thông tin hóa đơn (`Cache-Control: no-store`), `404` (nếu không khớp token hoặc hóa đơn `pending` đã quá `expiresAt`), `429`, `500`.

### 6.3. `POST /api/donate/webhook`
- **Source:** [`src/app/api/donate/webhook/route.ts`](../src/app/api/donate/webhook/route.ts)
- **Auth:** Chữ ký SePay HMAC-SHA256 trên byte gốc body (`X-SePay-Signature: sha256=<hex>` và `X-SePay-Timestamp`, sai lệch tối đa 5 phút, kiểm tra với `DONATE_WEBHOOK_SECRET` >= 16 ký tự).
- **Rate-Limit:** `donate-webhook:<ip>` (30 req / 60s) + `donate-webhook-auth:<ip>` (tối đa 10 lần sai chữ ký / 15 phút). Giới hạn body `<= 16KB`.
- **Body JSON:** Payload chuẩn SePay (`id`, `gateway`, `transactionDate`, `accountNumber`, `subAccount`, `code`, `content`, `transferType`, `transferAmount`, `referenceCode`, `description`).
- **Response & Status Codes:**
  - `200`: `{ ok: true, success: true, ignored: true, reason }` (nếu không phải `transferType: 'in'`), hoặc `{ ok: true, success: true, duplicate: true }` (nếu trùng `dedupeHash`), hoặc `{ ok: true, success: true, id, amount, matchedKeyword, invoiceStatus: 'paid'|'underpaid'|'not_found', telegramSent }`.
  - `400` / `401` / `413` / `429` / `500` / `503` (khi `DONATE_WEBHOOK_SECRET` chưa cấu hình).

---

## 7. Tags, Roles, Contact, Unlock & Telegram (6 routes)

### 7.1. `GET /api/tags`, `POST /api/tags`, `PUT /api/tags`, `DELETE /api/tags`
- **Source:** [`src/app/api/tags/route.ts`](../src/app/api/tags/route.ts)
- **`GET`:** Public, cache `tags:list` (60s, `public, s-maxage=60, stale-while-revalidate=300`), trả danh sách tag sort tăng dần.
- **`POST` (Admin):** Body `{ name }` (`tagSchema`, 1–30 ký tự, chuẩn hóa lowercase), `201` / `400` / `403` / `409` (trùng tag).
- **`PUT` (Admin):** Body `{ oldTag, newTag }` (`updateTagSchema`), đổi tên trong `Tag` và chạy `Post.collection.updateMany` bằng aggregation pipeline, `200` / `400` / `403` / `409`.
- **`DELETE` (Admin):** Query `?tag=<name>`, xóa trong `Tag` và `$pull` khỏi `Post.tags`, `200` / `400` / `403`.
- Cả 3 thao tác ghi đều invalidate `tags:`, `posts:`, `posts:catalog`.

### 7.2. `GET /api/roles`
- **Source:** [`src/app/api/roles/route.ts`](../src/app/api/roles/route.ts)
- **Auth / Role:** Chỉ `admin` (`isAdmin` -> `403`).
- **Response:** `200` danh sách tài liệu `Role` sort theo `createdAt: 1`; `403`, `500`.

### 7.3. `POST /api/contact`
- **Source:** [`src/app/api/contact/route.ts`](../src/app/api/contact/route.ts)
- **Auth / Role:** Public.
- **Rate-Limit:** `contact:<ip>` (5 tin nhắn / 15 phút).
- **Body JSON (`contactSchema`):** `name` (1–100), `email` (email <= 254), `message` (1–5000).
- **Response:** `200` `{ message }`, `400`, `429`, `500`. Gửi email qua Gmail SMTP (`from` là `EMAIL_USER`, `replyTo` là `email`, lọc `\r\n"'\\` ở tên người gửi) và ghi log Telegram.

### 7.4. `POST /api/unlock`
- **Source:** [`src/app/api/unlock/route.ts`](../src/app/api/unlock/route.ts)
- **Auth / Role:** Public.
- **Rate-Limit:** `site-pin:<ip>` qua `verifySitePin` (5 lần sai / 15 phút).
- **Body JSON:** `{ pin: string }` (<= 32 ký tự).
- **Response:** `200` `{ success: true }` + set cookie `site_access_token` (hạn 7 ngày), `400`, `401`, `429`, `500`.

### 7.5. `POST /api/telegram/log`
- **Source:** [`src/app/api/telegram/log/route.ts`](../src/app/api/telegram/log/route.ts)
- **Auth / Role:** Public (dùng bởi `error.tsx` / `global-error.tsx`).
- **Rate-Limit:** `tglog:<userId|ip>` (20 req / 60s nếu đã đăng nhập, 5 req / 60s nếu khách) + throttle `10s` cho sự kiện `info`. Giới hạn body `<= 8KB`.
- **Body JSON:** `type` (`'error' | 'info'`), `module` (<=60), `message` (<=300), `stack` (<=1500), `metadata` (tối đa 10 keys). Lọc ký tự điều khiển và `\r`/`\n` ở các trường một dòng (`cleanSingleLine`) trước khi chuyển Telegram.
- **Response:** `200` `{ success: true }`, `400`, `413`, `429`, `500`.

### 7.6. `POST /api/telegram/progress`
- **Source:** [`src/app/api/telegram/progress/route.ts`](../src/app/api/telegram/progress/route.ts)
- **Auth / Role:** Chỉ `admin` (`403`).
- **Body JSON:** `{ action: 'start' | 'progress' | 'success' | 'error' | 'update', messageId?, title, completed?, total?, status?, errorMessage?, details?, author? }`.
- **Response:** `200` `{ success, messageId?, skipped?, error? }` (tạo mới hoặc `editTelegramMessage` theo `messageId`), `400`, `403`.

---

## 8. Server Actions (`src/actions/*.ts`)

| File | Exported Actions | Input & Quyền | Hành vi & Kết quả trả về |
| :--- | :--- | :--- | :--- |
| [`src/actions/authActions.ts`](../src/actions/authActions.ts) | `unlockSiteAction(pin)` | `pin: string`, Public (dùng IP từ `headers()`) | Gọi `verifySitePin(pin, ip)` (5 lần / 15 phút), đặt cookie `site_access_token` (7 ngày) và ghi log Telegram. Trả `{ success, error? }`. |
| | `getCurrentUserAction()` | Không tham số | Gọi `getCurrentUser()`, trả `AuthUser \| null`. |
| | `logoutAction()` | Không tham số | Thu hồi cả `token` và `site_access_token` vào Blacklist (`revokeToken`), xóa cookie `token` và `site_access_token`. Trả `{ success }`. |
| [`src/actions/bookmarkActions.ts`](../src/actions/bookmarkActions.ts) | `saveBookmarkAction(input)` | `{ postId, chapterIndex?, currentPage, totalPages }`, Yêu cầu đăng nhập | Kiểm tra `canViewPost` & `canViewChapter`, upsert `Bookmark`. Trả `{ success, bookmark?, error? }`. |
| | `getBookmarkAction(postId)` | `postId: string`, Yêu cầu đăng nhập | Kiểm tra `canViewPost`, trả `{ _id, postId, chapterIndex, currentPage, totalPages } \| null`. |
| | `deleteBookmarkAction(postId)` | `postId: string`, Yêu cầu đăng nhập | Xóa bookmark của user hiện tại cho `postId`. Trả `{ success, error? }`. |
| [`src/actions/postActions.ts`](../src/actions/postActions.ts) | `trackPostAccessAction(postId, chapterInfo?)` | `postId`, `{ chapterTitle?, chapterNumber? }?`, Yêu cầu đăng nhập | Kiểm tra `canViewPost`, gọi `recordPostAccess` (kèm `clientIp` từ `headers()`), trả `{ success, message?, error?, accessedUsers? }` (`accessedUsers` chỉ trả cho `admin`). |

---

## 9. Cloudflare Worker (`cloudflare-worker/index.js`)

Worker chạy tại `CLOUDFLARE_WORKER_URL` / `NEXT_PUBLIC_CLOUDFLARE_WORKER_URL`, đóng vai trò cổng trung gian giữa Next.js/Client và Google Drive API v3 (OAuth2 Refresh Token). Mọi response đều gắn CORS (`*`), `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cross-Origin-Resource-Policy: cross-origin`.

| Endpoint | Method | Xác thực | Tham số & Ràng buộc | Phản hồi & Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| `/upload` | `POST` | `Authorization: Bearer <UPLOAD_SECRET>` **hoặc** JWT ngắn hạn (`<= 15m`) có `scope: 'upload'` và `role: 'admin'` ký bằng `UPLOAD_JWT_SECRET`/`JWT_SECRET` (token phiên thông thường bị từ chối). | `multipart/form-data`: `files` (1–10 ảnh/request, <=10MB/ảnh, tổng <=40MB/request; kiểm tra magic bytes `png`/`jpeg`/`webp`/`gif`/`avif`), `title`, `postId` *(24-hex ObjectId)*, `chapter`, `isAvatar` *(chỉ hợp lệ khi không có `postId` & `chapter`)*. | `200` `{ urls: string[] }` (`/image/<id>` hoặc `/avatar/<id>`), `400`, `401`, `413`, `500`. Upload song song 2 file/lần với retry exponential backoff khi Drive trả `429`/`408`/`5xx`/`403 rateLimit`. File không cấp quyền public trên Drive. |
| `/sync` | `GET` | Giống `/upload`. | Query: `title`, `postId` *(24-hex)*, `chapter`. | `200` `{ urls: string[] }` (liệt kê tối đa 1000 ảnh trong thư mục Drive tương ứng, sắp xếp tự nhiên theo tên), `400`, `401`, `500`. |
| `/image/:fileId` | `GET` | **HMAC-SHA256 Signed URL:** Query `?exp=<unix>&sub=<subject>&sig=<base64url>` (chuỗi ký `v1\nGET\n/image/<fileId>\n<exp>\n<sub>`, `exp` không quá `now + 600s`, so sánh hằng thời gian `constantTimeEqual`). | `:fileId` khớp `^[a-zA-Z0-9_-]{10,}$`. Kiểm tra file không bị xóa (`trashed=false`), là ảnh hợp lệ và nằm trong cây thư mục `GOOGLE_DRIVE_FOLDER_ID` (tối đa sâu 3 cấp). | `200` stream ảnh gốc, edge cache `1 năm` (`caches.default`), client cache `30 ngày` (`immutable`), `400`, `401`, `403`, `404`, `415`, `500`. |
| `/avatar/:fileId` | `GET` | Không cần chữ ký, **nhưng bắt buộc** `assertFileIsAvatar`: file phải có `appProperties.sutieKind === 'avatar'` hoặc nằm trực tiếp trong thư mục gốc `Avatars` (chặn phục vụ trang truyện qua endpoint này). | `:fileId` khớp `^[a-zA-Z0-9_-]{10,}$`. | `200` stream ảnh avatar, edge cache riêng namespace `cv=2` (`1 năm`), `400`, `403`, `404`, `415`, `500`. |
