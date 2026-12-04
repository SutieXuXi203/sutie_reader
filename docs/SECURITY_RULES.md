# 🛡️ Quy Định Bảo Mật & Bảo Vệ Bản Quyền (Security Rules)

Tài liệu đặc tả kiến trúc bảo mật thực tế đang vận hành tại **Sutie Reader / Lubu Corp**, bao gồm các lớp phòng thủ từ tầng biên (`src/proxy.ts`), xác thực/phiên đăng nhập, phân quyền RBAC, bảo vệ ảnh DRM (Scramble + HMAC Signed URLs), chống brute-force/timing attack và quy định **TUYỆT ĐỐI KHÔNG LÀM**.

---

## 1. Kiến Trúc Bảo Vệ Tầng Biên (`src/proxy.ts`)

> **Quy ước bắt buộc của Next.js 16**: Dự án dùng [`src/proxy.ts`](../src/proxy.ts) (`export async function proxy(request)`), **tuyệt đối không** tạo `middleware.ts`.

Luồng xử lý mọi request khớp matcher trong `src/proxy.ts` (đã loại trừ `api`, `_next/static`, `_next/image`, `favicon.ico` và các đuôi tệp tĩnh thực sự):

1. **Bỏ qua tài nguyên tĩnh**: Bỏ qua `/_next`, `/api`, và đường dẫn khớp `STATIC_FILE_PATTERN` (`.png`, `.webp`, `.css`, `.js`, `.woff2`, v.v.).
2. **Bảo vệ `/admin/*`**:
   - Yêu cầu cookie `token` có chữ ký `JWT_SECRET` hợp lệ và **`payload.scope === undefined`** (từ chối mọi token có scope như `upload` hay `site_unlock`).
   - Nếu thiếu hoặc không hợp lệ -> redirect về `/`.
   - Nếu `payload.role !== 'admin'` -> redirect qua `/api/auth/refresh?callbackUrl=...` để đồng bộ lại quyền từ MongoDB (phòng trường hợp user vừa được thăng quyền admin nhưng cookie còn cũ).
3. **Bảo vệ `/products/*`**: Bắt buộc có session cookie `token` hợp lệ (`payload.scope === undefined`), nếu không -> redirect `/`.
4. **Cổng công khai (`isPublicPath`)**: Cho phép truy cập trực tiếp `/`, `/unlock`, `/posts/*`, `/contact`, `/donate` (quyền đọc chi tiết từng truyện/chương vẫn bị kiểm tra ở tầng server qua `permissions.ts`).
5. **Khóa PIN toàn site (`UNLOCK_PIN`)**:
   - Nếu `UNLOCK_PIN` có cấu hình, mọi route không thuộc `isPublicPath` phải có cookie `site_access_token` là JWT mang claim **`scope: 'site_unlock'`** và dấu vân tay **`pv`** khớp `UNLOCK_PIN` hiện tại (ký bằng `SITE_UNLOCK_SECRET`, fallback `JWT_SECRET`, qua [`src/lib/siteAccessToken.ts`](../src/lib/siteAccessToken.ts)).
   - Tuyệt đối không lưu hay so sánh cookie với giá trị PIN thô (tránh dò PIN không qua rate-limit). Thiếu, sai hoặc đổi `UNLOCK_PIN` -> redirect `/unlock?callbackUrl=...`. Server Component của `/admin` và `/products` cũng kiểm tra lại token này (kèm kiểm tra blacklist).

---

## 2. Xác Thực, Tách Scope JWT & Thu Hồi Phiên

Các module chính: [`src/lib/server-auth.ts`](../src/lib/server-auth.ts), [`src/lib/auth.ts`](../src/lib/auth.ts), [`src/lib/tokenBlacklist.ts`](../src/lib/tokenBlacklist.ts), [`src/app/api/auth/token/route.ts`](../src/app/api/auth/token/route.ts).

### A. Phân tách khóa và `scope` của JWT (Post-P0/P1)

| Loại JWT | Secret sử dụng | Claim `scope` | Thời hạn (`exp`) | Nơi sử dụng |
| :--- | :--- | :--- | :--- | :--- |
| **Session JWT** (`token` cookie) | `JWT_SECRET` (>= 32 ký tự ở prod) | **Không có (`undefined`)** | `24h` hoặc `7d` (`rm: true`) | Xác thực người dùng trên SSR, API routes và `src/proxy.ts`. |
| **Site Unlock JWT** (`site_access_token` cookie) | `SITE_UNLOCK_SECRET` *(fallback `JWT_SECRET`)* | `'site_unlock'` *(kèm `jti`, `pv`)* | `7d` | Mở khóa cổng `UNLOCK_PIN` tại `src/proxy.ts` và Server Components `/admin`, `/products`. |
| **Upload JWT** (`GET /api/auth/token`) | `UPLOAD_JWT_SECRET` *(fallback `JWT_SECRET`)* | `'upload'` *(kèm `role: 'admin'`)* | `10m` *(Worker chặn tối đa `15m`)* | Admin upload/sync ảnh trực tiếp lên Cloudflare Worker. |

**Quy tắc bắt buộc**:
- `getSessionPayload()` trong `server-auth.ts` và `verifySessionToken()` trong `proxy.ts` **bắt buộc từ chối** nếu `payload.scope !== undefined` — ngăn tuyệt đối việc lấy token upload hoặc token mở khóa PIN dùng làm cookie đăng nhập.
- Cloudflare Worker (`isUploadAuthorized`) chỉ chấp nhận `Authorization: Bearer <UPLOAD_SECRET>` hoặc JWT ngắn hạn có `alg === 'HS256'`, `typeof payload.exp === 'number'`, hạn còn lại `<= 15 phút`, `payload.scope === 'upload'` và `payload.role === 'admin'`. Token phiên đăng nhập 7 ngày của Admin **bị từ chối** tại Worker.
- Secret độ dài `< 32` ký tự sẽ ném lỗi ngay ở `NODE_ENV === 'production'`.

### B. Cache Phiên 2 Tầng & Thu Hồi Bền Vững (`tokenBlacklist.ts`)

Luồng `getCurrentUserFromToken(token)`:
1. **Kiểm tra Blacklist trước L1 Cache**: Gọi `isTokenRevoked(token)` (tra Redis `blacklist:token:<sha256_32>`, nếu Redis không có hoặc lỗi thì tra MongoDB `RevokedToken`) **trước khi** đọc L1 RAM cache, tránh trả về phiên cũ từ RAM sau khi user đăng xuất trên instance khác.
2. **L1 Cache (RAM)**: `userMemoryCache` (TTL `15s`, tối đa `5.000` entries LRU; bỏ qua L1 RAM đối với `role === 'admin'` khi Redis đang hoạt động để hạ quyền có hiệu lực tức thì trên mọi instance).
3. **L2 Cache (Redis)**: Khóa `session:user:<tokenHash>` (TTL `60s`, kèm `cachedAt` đối chiếu với `session:epoch:<userId>` chống read-through race), kèm chỉ mục SET `session:uidx:<userId>` (TTL `5 phút`) để `await clearUserCache(userId)` xóa đúng các phiên của một người mà không `SCAN` toàn Redis.
4. **MongoDB Fallback + Kiểm tra `isVerified`**: Nếu miss L1/L2, kiểm tra `isTokenRevokedInDb` khi Redis đang bật, truy vấn `User.findById` và từ chối nếu `role !== 'admin' && isVerified !== true`.
5. **Thu hồi (`revokeToken`)**: Xóa ngay khỏi RAM instance hiện tại, xóa `session:user:<hash>`, ghi đồng thời vào Redis (`blacklist:token:<hash>`) và MongoDB (`RevokedToken` có TTL index theo `exp + 1h`). Khi đăng xuất, thu hồi cả `token` lẫn `site_access_token`.
6. **Bảo toàn thời hạn phiên (`resolveSessionLifetime`)**: Khi refresh token hoặc đổi hồ sơ, giữ nguyên cờ `rm` (`rememberMe`) và `remainingSeconds` của token gốc để không tự nâng cấp cookie phiên tạm thành cookie 7 ngày.

---

## 3. Phân Quyền RBAC Đa Cấp (`src/lib/permissions.ts`)

Hệ thống có 3 vai trò người dùng (`admin`, `user`, `guest`) và trạng thái chưa đăng nhập (`null`):

| Vai trò | Truyện `public` | Truyện `restricted` | Chương `inherit` | Chương `restricted` | Chương `public` | Quyền quản trị |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Chưa đăng nhập (`null`)** | Xem được | Bị chặn (`REQUIRE_LOGIN`) | Chỉ xem nếu truyện `public` | Bị chặn (`REQUIRE_LOGIN`) | Xem được | Không |
| **`guest`** | Xem được | Chỉ xem nếu có trong `post.sharedWith` hoặc có >= 1 chương chia sẻ/public | Theo quyền toàn truyện (`hasWholePostAccess`) | Chỉ xem nếu có trong `chapter.sharedWith` | Xem được | Không |
| **`user`** | Xem được | Toàn quyền | Toàn quyền | Chỉ xem nếu có trong `chapter.sharedWith` *(trừ khi chỉ check toàn truyện)* | Xem được | Không |
| **`admin`** | Toàn quyền | Toàn quyền | Toàn quyền | Toàn quyền | Toàn quyền | Toàn quyền (`canManagePost`, `canManageUsers`, `canManageShares`, `canManageTags`) |

**Bảo vệ quyền riêng tư & Quản trị (`permissions.ts`)**:
- `filterPostPrivacyForUser(post, user)`: Trả `accessedUsers: []` cho mọi tài khoản không phải `admin`; chỉ giữ bản ghi `sharedWith` của chính `guest` đang đăng nhập, ẩn toàn bộ email người dùng khác.
- `canModifyTargetUser`: Không cho phép xóa hoặc hạ quyền tài khoản gốc `ADMIN_USERNAME`; không cho phép admin tự xóa hoặc tự hạ quyền chính mình.
- `requiresPinOnLogin`: Nếu có `UNLOCK_PIN`, bắt buộc nhập PIN khi đăng nhập đối với `admin`, `user`, và tài khoản kiểm thử `TEST_USERNAME`.

---

## 4. Bảo Vệ Bản Quyền Ảnh DRM: Scramble, Signed URL & Worker

Các module: [`src/app/api/image/[id]/route.ts`](../src/app/api/image/[id]/route.ts), [`src/lib/imageAccess.ts`](../src/lib/imageAccess.ts), [`src/lib/image-signing.ts`](../src/lib/image-signing.ts), [`src/lib/scramble.ts`](../src/lib/scramble.ts), [`src/lib/scramble-server.ts`](../src/lib/scramble-server.ts), [`src/lib/driveDirect.ts`](../src/lib/driveDirect.ts), [`cloudflare-worker/index.js`](../cloudflare-worker/index.js).

### Luồng phân phối ảnh an toàn

```
Trình duyệt ──GET /api/image/<id>.webp?pid=...──▶ Next.js Image Route (Node.js)
                                                       │
   ┌───────────────────────────────────────────────────┘
   ▼
1. Xác thực session cookie (401 nếu thiếu/hết hạn/thu hồi)
2. Rate-limit theo `img:<userId>:<clientIp>` (800 req/phút mặc định hoặc IMAGE_RATE_LIMIT_MAX)
3. Kiểm tra quyền sở hữu & IDOR/BOLA (`imageAccess.ts`, cache 60s, fail-closed 503):
   - Mọi tài khoản không phải `admin` (cả `user` lẫn `guest`): kiểm tra qua `authorizeReaderImage` (bắt buộc ảnh nằm trong bài qua `locateImageInPost`, đồng thời kiểm `canViewChapter` để chặn cả `user` tải ảnh chương `restricted` hoặc file Drive ngoài bài viết)
   - `?thumb=1` với non-admin (cả `user` và `guest`): kiểm tra `authorizeThumbnailImage`
4. Lấy ảnh gốc server-to-server:
   - Ký URL HMAC-SHA256 TTL 120s (`createSignedWorkerImageUrl`) -> Cloudflare Worker `/image/<id>`
   - Retry tối đa 2 lần; nếu Worker timeout/502 -> fallback `fetchDirectDriveImageBuffer` (OAuth2 Drive trực tiếp, vẫn kiểm tra thư mục gốc & magic bytes)
5. Xử lý ảnh trước khi trả về:
   - Đọc truyện thường: `scrambleImageBuffer` (Sharp lưới 8x8 = 64 ô, seed `deriveScrambleSeed(id)` + Mulberry32 + Fisher-Yates, xuất WebP chất lượng `90`) -> cache RAM LRU (`scrambledImageCache.ts`)
   - Thumbnail hợp lệ (`?thumb=1`): resize tối đa `480px` WebP, không xáo trộn
   - `?raw=1` / `?pre_scrambled=1`: chỉ cho phép `user.role === 'admin'`
   - Header phản hồi: `Cache-Control: private, max-age=60, must-revalidate`, `Vary: Cookie`, `X-Content-Type-Options: nosniff`
```

### Chi tiết các chốt chặn DRM quan trọng (Post-P0/P1)

1. **Không bao giờ lộ URL Worker hoặc Drive ra client**: `signImageUrls()` luôn trả `/api/image/<id>.webp?pid=<postId>`.
2. **Chống vượt DRM qua `?thumb=1` (`authorizeThumbnailImage`)**:
   - Chỉ ảnh bìa thật sự của truyện (`location.isCover`, tức `post.images[0]` hoặc fallback `post.chapters[0].images[0]`) mới được phép trả thumbnail không xáo trộn cho non-admin (`user` hoặc `guest`).
   - Nếu ảnh bìa rơi về `chapters[0].images[0]` (`location.chapter !== null`), **bắt buộc** user phải vượt qua `canViewChapter(user, post, location.chapter)` để tránh lộ trang đầu chương đang bị khóa.
3. **Fail-closed khi xáo trộn hoặc kiểm quyền**:
   - Lỗi MongoDB khi kiểm quyền -> trả `503`, tuyệt đối không mặc định cho phép.
   - Lỗi `scrambleImageBuffer` -> trả `500`, tuyệt đối không trả ảnh gốc chưa xáo trộn cho người đọc.
   - Tham số `seed`, `rows`, `cols` từ query string bị bỏ qua hoàn toàn ở server (`deriveScrambleSeed(id)` + `8x8` cố định).
4. **Bảo vệ đọc ảnh đầy đủ cho mọi tài khoản không phải `admin` (`authorizeReaderImage`)**:
   - Route `/api/image/[id]` bắt buộc mọi tài khoản `!isAdmin` (cả `user` lẫn `guest`) đều phải qua `findOwnerPosts` + `authorizeReaderImage`, đồng thời đọc upstream theo stream có chặn trần 25MB (`readResponseBufferWithLimit`).
5. **Chữ ký HMAC Worker (`image-signing.ts` & `cloudflare-worker/index.js`)**:
   - Payload ký: `v1\n<METHOD>\n/image/<fileId>\n<expiresAt>\n<subject>`.
   - TTL mặc định `IMAGE_SIGNED_URL_TTL_SECONDS = 120` (cứng tối đa `600s` ở cả Next.js và Worker).
   - Worker so sánh bằng `constantTimeEqual()`, kiểm tra file không nằm trong thùng rác, đúng MIME ảnh, và nằm trong `GOOGLE_DRIVE_FOLDER_ID` (tối đa 3 cấp thư mục con).
6. **Cô lập `/avatar/<id>` trên Worker (`assertFileIsAvatar`)**:
   - Endpoint `/avatar/<id>` không đòi chữ ký HMAC nên Worker chỉ phục vụ file có `appProperties.sutieKind === 'avatar'` hoặc nằm trực tiếp trong thư mục gốc `Avatars` (không gắn `sutiePostId`). Khi upload, `isAvatar` bị từ chối nếu có `postId` hoặc `chapter`.
7. **Kiểm tra Magic Bytes khi upload & fallback (`detectImageMime` / `imageMagic.ts`)**:
   - Chỉ chấp nhận `image/png`, `image/jpeg`, `image/webp`, `image/gif`, `image/avif` khớp byte đầu file thực tế; từ chối SVG/HTML giả mạo `Content-Type`.

---

## 5. Chống Brute-Force, Timing Attack, Proxy Spoofing & Webhook Security

| Cơ chế | Tệp triển khai | Cách hoạt động |
| :--- | :--- | :--- |
| **Chống giả mạo IP (`getClientIp`)** | [`src/lib/clientIp.ts`](../src/lib/clientIp.ts) | Đọc phần tử thứ `N = TRUSTED_PROXY_COUNT` (mặc định `1`, trong `[1..10]`) tính từ **CUỐI** header `X-Forwarded-For` (vì proxy tin cậy nối IP thật vào cuối), fallback `x-real-ip`, kiểm tra regex IP tránh chèn khóa rate-limit. |
| **Rate Limit nguyên tử (`consumeAttempt`)** | [`src/lib/rateLimit.ts`](../src/lib/rateLimit.ts) | Ghi nhận lượt thử **TRƯỚC** khi kiểm tra mật khẩu/PIN/chữ ký bằng Lua script trên Redis (fallback MongoDB pipeline `findOneAndUpdate`), ngăn race condition khi gửi N request song song. Mặc định khóa `15 phút` sau `5 lần` sai. |
| **Rate Limit cố định (`checkRateLimit`)** | [`src/lib/memoryRateLimit.ts`](../src/lib/memoryRateLimit.ts) | Dùng Redis Lua script (`INCR` + `PEXPIRE`), fallback RAM (`MAX_BUCKETS = 5000`) cho các route như `/api/image/[id]`, `/api/telegram/log`, `/api/donate/webhook`. |
| **Timing-safe Comparison & Env Password** | [`src/lib/password.ts`](../src/lib/password.ts), [`src/app/api/auth/verify/route.ts`](../src/app/api/auth/verify/route.ts), [`src/app/api/auth/login/route.ts`](../src/app/api/auth/login/route.ts), [`src/lib/donateWebhook.ts`](../src/lib/donateWebhook.ts) | `safeEqual(a, b)` băm SHA-256 cả hai chuỗi rồi so sánh `crypto.timingSafeEqual` (an toàn cả khi khác độ dài). OTP tại `/api/auth/verify` dùng `crypto.timingSafeEqual` + khóa nguyên tử `User.findOneAndUpdate` (`verificationAttempts < 5`) + giới hạn 20 lượt/IP. Đăng nhập dùng `DUMMY_PASSWORD_HASH` khi email không tồn tại, và khi `ADMIN_PASSWORD`/`TEST_PASSWORD` được cấu hình trong env thì không fallback xuống hash mật khẩu cũ trong DB. |
| **Chống Open Redirect** | [`src/lib/safeRedirect.ts`](../src/lib/safeRedirect.ts) | `getSafeCallbackUrl()` từ chối đường dẫn không bắt đầu bằng `/`, bắt đầu bằng `//`, chứa `\` hoặc ký tự điều khiển (`\u0000-\u001f`, `\u007f`), rồi xác minh lại `origin` qua `new URL()`. |
| **Bảo mật SePay Webhook** | [`src/lib/donateWebhook.ts`](../src/lib/donateWebhook.ts), [`src/app/api/donate/webhook/route.ts`](../src/app/api/donate/webhook/route.ts) | Giới hạn body `16KB`, rate limit `30 req/phút`, khóa `10 lần` sai chữ ký / `15 phút`, kiểm tra `X-SePay-Signature: sha256=<hex>` ký trên **raw body bytes** `{timestamp}.{rawBody}`, từ chối nếu timestamp lệch `> 5 phút` (`SEPAY_SIGNATURE_MAX_SKEW_MS`), đối soát idempotent qua `dedupeHash` (`sha256("tx:<gateway>:<id>")`) và xóa thông tin `"Số dư"` cá nhân trước khi lưu/gửi Telegram. |
| **Bảo vệ Avatar URL & Input** | [`src/lib/validations.ts`](../src/lib/validations.ts) | `isAllowedAvatarUrl()` chỉ cho phép `https:` từ `api.dicebear.com`, `lh3.googleusercontent.com` hoặc host của `CLOUDFLARE_WORKER_URL`. Toàn bộ input đi qua Zod schema có giới hạn độ dài và kích thước mảng. |

---

## 6. Security Headers & Content Security Policy (`next.config.ts`)

[`next.config.ts`](../next.config.ts) áp dụng các HTTP header bảo mật cho mọi route `/(.*)`:

| Header | Giá trị & Quy tắc |
| :--- | :--- |
| `X-Frame-Options` | `DENY` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), browsing-topics=()` |
| `Content-Security-Policy` | `default-src 'self'`; `script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com` *(chỉ thêm `'unsafe-eval'` khi `NODE_ENV !== 'production'`) *; `img-src 'self' blob: data: https://api.dicebear.com https://lh3.googleusercontent.com https://img.vietqr.io` + đúng `workerInfo.origin`; `connect-src 'self' https://vitals.vercel-insights.com https://va.vercel-scripts.com` + `workerInfo.origin`; `frame-ancestors 'none'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`. |

> Lưu ý: `next.config.ts` chỉ mở CSP `img-src`/`connect-src` và `images.remotePatterns` cho đúng `workerInfo.hostname` đã cấu hình trong env, **không** dùng wildcard `*.workers.dev`.

---

## 7. Quy Định "TUYỆT ĐỐI KHÔNG LÀM" (Strict NEVER-do Rules)

Dành cho lập trình viên và AI Agent khi sửa đổi hoặc thêm tính năng mới:

1. **KHÔNG** trả URL Cloudflare Worker (`CLOUDFLARE_WORKER_URL/image/...`) hoặc URL Google Drive gốc trong bất kỳ API response, SSR prop, hay `<img>` nào gửi tới trình duyệt.
2. **KHÔNG** tạo endpoint công khai bỏ qua kiểm tra đăng nhập/RBAC để tải ảnh truyện gốc chưa xáo trộn, và **KHÔNG** fallback trả ảnh gốc khi `scrambleImageBuffer` gặp lỗi.
3. **KHÔNG** chấp nhận `seed`, `rows`, `cols` từ query/body client ở route ảnh; seed và lưới `8x8` phải suy ra hoàn toàn phía server.
4. **KHÔNG** cho phép `?thumb=1` phục vụ ảnh trang truyện bên trong cho tài khoản không phải `admin` — luôn đi qua `authorizeThumbnailImage()`.
5. **KHÔNG** chấp nhận JWT mang claim `scope` (như `'upload'` hoặc `'site_unlock'`) làm cookie phiên đăng nhập `token`, và **KHÔNG** dùng `JWT_SECRET` để ký upload token nếu `UPLOAD_JWT_SECRET` đã được cấu hình.
6. **KHÔNG** dùng `middleware.ts` — luôn dùng `src/proxy.ts`.
7. **KHÔNG** so sánh secret/OTP/PIN/chữ ký webhook bằng `===` thông thường — luôn dùng `safeEqual()` hoặc `crypto.timingSafeEqual()`.
8. **KHÔNG** đọc `X-Forwarded-For` ở phần tử đầu tiên (`parts[0]`) — luôn dùng `getClientIp()` (`TRUSTED_PROXY_COUNT` từ cuối).
9. **KHÔNG** kiểm tra mật khẩu/PIN/OTP trước khi gọi `consumeAttempt()` / cập nhật bộ đếm nguyên tử.
10. **KHÔNG** đặt `router.push(callbackUrl)` hay `NextResponse.redirect` với tham số redirect từ user mà chưa đi qua `getSafeCallbackUrl()`.
11. **KHÔNG** đọc, ghi log hoặc nhúng giá trị bí mật thật từ `.env` vào mã nguồn, tài liệu hay tin nhắn Telegram.
