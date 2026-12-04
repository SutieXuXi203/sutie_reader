# 🧪 Kiểm Thử & Giám Sát Hệ Thống (Testing & Monitoring)

Tài liệu mô tả đầy đủ quy trình kiểm thử đơn vị, kiểm thử tích hợp, kiểm tra chất lượng trước khi bàn giao, pipeline CI/CD và hệ thống giám sát qua Telegram Bot.

---

## 1. Kiểm Thử Đơn Vị & Bảo Mật (`npm test`)

Chạy toàn bộ các bài test nhẹ, không phụ thuộc MongoDB/Redis thật bằng `node:test` thông qua `tsx`:

```bash
npm test
# Thực thi: tsx --test "src/**/*.test.ts"
```

- **Quy mô thực tế hiện tại**: **280 bài kiểm thử (tests)** thuộc **84 test suites** (tất cả 280/280 pass), phân bổ trên **27 tệp `*.test.ts`**.
- **Bắt buộc**: Phải đạt **100% Pass (0 failed, 0 skipped)** trước khi hoàn thành bất kỳ thay đổi nào.

### Danh sách các bộ kiểm thử đơn vị trong `src/`

| Nhóm kiểm thử | Tệp test tiêu biểu (số test) | Phạm vi xác minh |
| :--- | :--- | :--- |
| **Proxy & Edge Gate** | `src/proxy.test.ts` (11) | Chặn `/admin`, `/products`, kiểm tra `UNLOCK_PIN` (`site_access_token` gắn phiên bản PIN & hỗ trợ `SITE_UNLOCK_SECRET`), từ chối JWT mang `scope` sai ở cookie `token`, cho phép public paths. |
| **Cloudflare Worker** | `src/worker.test.ts` (18) | Xác thực HMAC `/image/<id>`, cô lập `/avatar/<id>`, upload token `scope: 'upload'` (`exp <= 15m`), magic bytes chống SVG/HTML giả mạo, upload song song có giới hạn, retry Drive 429/403. |
| **Phân quyền & Vai trò** | `src/lib/permissions.test.ts` (48), `src/models/roles.test.ts` (9) | RBAC `admin`/`user`/`guest`/khách vãng lai cho truyện và chương (`inherit`/`restricted`/`public`), ẩn `accessedUsers`/`sharedWith`, khóa bảo vệ `ADMIN_USERNAME`, PIN theo vai trò. |
| **Bảo mật & Chống tấn công** | `src/lib/security.test.ts` (55), `src/lib/donateWebhook.test.ts` (15), `src/lib/donateInvoice.test.ts` (5) | `getClientIp`, `getSafeCallbackUrl`, `safeEqual`, Zod schemas, `isAllowedAvatarUrl`, xác thực HMAC-SHA256 SePay Webhook, chống replay `> 5 phút`, lọc `"Số dư"`, hóa đơn `STxxxxxx` & TTL. |
| **Ảnh DRM & Fallback Drive** | `src/lib/imageAccess.test.ts` (13), `src/lib/driveDirect.test.ts` (10), `src/lib/scramble-server.test.ts` (3), `src/lib/scrambledImageCache.test.ts` (5), `src/lib/upstreamRetry.test.ts` (7), `src/lib/imageRouteFallback.test.ts` (1), `src/lib/imageUrls.test.ts` (3), `src/lib/imageIds.test.ts` (2), `src/lib/ogCover.test.ts` (6), `src/lib/adminCatalog.test.ts` (2) | `authorizeReaderImage` / `authorizeThumbnailImage` / `authorizeGuestImage`, giới hạn thư mục gốc Drive, magic bytes, xáo trộn ảnh WebP (`scrambleImageBuffer`), LRU cache ảnh đã xáo trộn & gộp inflight, retry mạng, không lộ host Worker. |
| **Redis, Tiện ích & UI** | `src/lib/redis.test.ts` (11), `src/lib/helpers.test.ts` (19), `src/lib/postStatus.test.ts` (9), `src/lib/pagination.test.ts` (7), `src/lib/vietqr.test.ts` (7), `src/lib/spinnerMotion.test.ts` (5), `src/lib/notify.test.ts` (4), `src/lib/siteUrl.test.ts` (4), `src/lib/zipHelper.test.ts` (4), `src/lib/readingTracker.test.ts` (2) | Graceful fallback Redis, chuẩn hóa tìm kiếm/chuỗi, phân trang, VietQR deeplink/số tiền, toast store, `getSiteUrl`, giải nén ZIP natural sort, reading tracker. |

---

## 2. Kiểm Thử Tích Hợp (`npm run test:integration`)

Chạy kiểm thử trực tiếp trên **Route Handlers thật** kết nối tới **MongoDB thật** (và tùy chọn **Redis thật**), với các dịch vụ ngoài (Drive/Worker, Nodemailer, Telegram) được stub an toàn:

```bash
# Windows PowerShell
$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/sutie_test"
$env:REDIS_TEST_URL="redis://127.0.0.1:6379"
npm run test:integration
```

```bash
# Linux / macOS / CI
MONGODB_TEST_URI=mongodb://127.0.0.1:27017/sutie_test REDIS_TEST_URL=redis://127.0.0.1:6379 npm run test:integration
```

> [!CAUTION]
> **CẢNH BÁO DỮ LIỆU**: Nếu không thiết lập `MONGODB_TEST_URI`, toàn bộ các bài test tích hợp sẽ tự động `skip`. Khi chạy, mỗi file test sẽ tạo database theo hậu tố riêng (ví dụ `<tên>_p0fixes`, `<tên>_p1fixes`, `<tên>_donate`, `_adminperf`, `_lazy`, `_phaseb`, `_secdec`) và **DROP DATABASE** sau khi chạy xong. **Tuyệt đối không** truyền URI của database Production/Staging.

### Danh sách 9 bộ kiểm thử tích hợp (`tests/integration/*.test.ts`)

| Tệp kiểm thử | Nội dung xác minh chính |
| :--- | :--- |
| `p0-fixes.test.ts` | Bản vá P0: `GET /api/bookmarks` hỗ trợ chia sẻ theo chương (`$$c`) & đồng bộ `coverImage`; tách `otpExpiresAt` (15m) khỏi `verificationExpiresAt` (24h); TTL cleanup loại trừ `admin`; `PUT /api/posts/[id]` khớp chương theo `_id`, giữ ACL legacy và validate Zod. |
| `p1-fixes.test.ts` | Bản vá P1: `DELETE /api/posts/[id]/share` validate `chapterNumber` & email, trả `404` khi `matchedCount=0`; `GET /share` lọc chương khóa với non-admin; `POST /share` xóa cache; Oneshot `chapters/1`; `PUT`/`DELETE /api/posts/[id]` xóa cache `img_access:` & `admin:shares`; chặn chuỗi trắng ở `POST /api/posts` & `/api/tags`. |
| `admin-perf.test.ts` | Cache RAM thumbnail `thumb:<id>`, gộp request song song, vẫn kiểm quyền `guest` (RBAC/IDOR), `getInitialAdminData` SSR. |
| `donate-security.test.ts` | Quy trình tạo hóa đơn `POST /api/donate/invoices`, xác thực webhook SePay HMAC-SHA256, chống replay, chống brute-force chữ ký, đối soát idempotent & trạng thái chuyển thiếu. |
| `lazy-chapters.test.ts` | Tải ảnh lười theo chương (`GET /api/posts/[id]/chapters/[chapterNumber]`) và `GET /api/posts/[id]?lite=1`. |
| `phase-b.test.ts` | Tra ảnh theo multikey index `imageIds`, bookmark gọn, thu hồi token bền vững trên MongoDB, cập nhật tag bằng `updateMany`, xóa session cache theo từng user qua Redis index. |
| `security-audit-dec.test.ts` | Các bản vá bảo mật đợt 2026-12: giới hạn & sanitize endpoint `/api/telegram/log`, xử lý JSON body lỗi ở route auth. |
| `security-routes.test.ts` | Kiểm thử trực tiếp toàn bộ route handler nhạy cảm (auth, upload token, image route, admin users/posts) với Drive/Worker giả lập. |
| `session-revocation.test.ts` | Thu hồi phiên ngay lập tức khi `/api/auth/logout` (cần cả MongoDB + Redis) và kiểm tra `/api/og-image/[postId]` không làm lộ chương bị khóa. |

---

## 3. Quy Trình Kiểm Tra Toàn Diện & CI Pipeline

### Các lệnh kiểm tra tại máy (Local Verification)

Trước khi bàn giao hoặc tạo Pull Request, cần xác minh đầy đủ các bước sau:

| Bước | Lệnh | Mô tả |
| :--- | :--- | :--- |
| 1. Unit & Security Tests | `npm test` | Đạt 280/280 tests (84 suites). |
| 2. Integration Tests | `npm run test:integration` | Chạy với `MONGODB_TEST_URI` (+ `REDIS_TEST_URL` nếu có). |
| 3. Type Check | `npx tsc --noEmit` | Kiểm tra toàn bộ kiểu TypeScript nghiêm ngặt (`strict: true`). |
| 4. Lint | `npm run lint` | Chạy `eslint src`; mọi `error` đều làm thất bại build/CI (`react-hooks/set-state-in-effect` là `warn`). |
| 5. Check Mojibake | `node scripts/check-mojibake.mjs` | Đảm bảo không có lỗi font/encoding UTF-8 trong `src/`. |
| 6. Production Build | `npm run build` | Đóng gói Next.js sạch sẽ không lỗi compile/bundle. |

### Pipeline GitHub Actions ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml))

Kích hoạt tự động khi `push` vào nhánh `main` hoặc mở `pull_request`:
- **Môi trường**: `ubuntu-latest`, Node.js `22` (cache `npm`), chạy kèm 2 service containers: `mongo:7` (`27017`) và `redis:7` (`6379`).
- **Các bước chạy tuần tự**:
  1. `npm ci`
  2. `npm test`
  3. `npm run test:integration` (với `MONGODB_TEST_URI=mongodb://127.0.0.1:27017/sutie_ci_test` và `REDIS_TEST_URL=redis://127.0.0.1:6379`)
  4. `npx tsc --noEmit`
  5. `npm run lint`
  6. `npm run build` (với biến môi trường CI giả lập cho `MONGODB_URI`, `JWT_SECRET`, `NEXT_PUBLIC_SITE_URL`)
  7. `npm audit --omit=dev --audit-level=high` (fail nếu có lỗ hổng `high` hoặc `critical` ở production dependencies).

---

## 4. Hệ Thống Giám Sát & Cảnh Báo Telegram

Hệ thống ghi nhật ký và cảnh báo thời gian thực qua Telegram Bot sử dụng các biến `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID`. Nếu thiếu cấu hình, hệ thống bỏ qua an toàn mà không làm gián đoạn request của người dùng.

### A. Kiến trúc các tệp liên quan

| Tệp | Vai trò |
| :--- | :--- |
| [`src/lib/telegramLogger.ts`](../src/lib/telegramLogger.ts) | Core logger phía server: gọi native `https.request` (IPv4 `family: 4`, timeout `10s`) tới `api.telegram.org`, tự cắt ngắn nội dung > `3900` ký tự (dưới giới hạn `4096` của Telegram), chuẩn hóa giờ Việt Nam (`Asia/Ho_Chi_Minh`, UTC+7). |
| [`src/lib/telegram.ts`](../src/lib/telegram.ts) | Re-export hàm logger và cung cấp `formatters` (`start`, `progress`, `success`, `update`, `delete`, `error`) cho quy trình upload/cập nhật/xóa truyện. |
| [`src/lib/telegramClient.ts`](../src/lib/telegramClient.ts) | Helper phía client cho Admin upload nhiều ảnh: quản lý `taskId`, gọi `POST /api/telegram/progress` để tạo tin nhắn ban đầu rồi cập nhật tại chỗ (`editMessageText`). |
| [`src/app/api/telegram/log/route.ts`](../src/app/api/telegram/log/route.ts) | Endpoint công khai nhận báo lỗi client (`error.tsx` / `global-error.tsx`). |
| [`src/app/api/telegram/progress/route.ts`](../src/app/api/telegram/progress/route.ts) | Endpoint gửi/cập nhật tiến trình upload từ trình duyệt Admin. |

### B. Phân loại thông báo & Cơ chế bảo vệ

1. **`logApiError` (Lỗi hệ thống & Cảnh báo bảo mật)**:
   - Tự động gắn nhãn `[CẢNH BÁO BẢO MẬT]` nếu `statusCode` là `401`, `403`, `429` (và ẩn stack trace); các lỗi khác gắn nhãn `[LỖI HỆ THỐNG / API ERROR]` kèm tối đa 8 dòng đầu của stack trace.
   - Đính kèm `module`, `METHOD URL`, thông tin người dùng (`email (role)` hoặc `Khách vãng lai`), `Client IP` (qua `getClientIp`), `HTTP Status` và `metadata` đã lọc.
   - **Throttling chống flood**: Giới hạn **1 tin nhắn / 30 giây** (`cooldownMs = 30_000`) cho mỗi cặp khóa `${module}:${errorMessage}`; bản ghi throttle quá `120s` được dọn định kỳ và giới hạn tối đa `2.000` khóa (`MAX_THROTTLE_ENTRIES`) tránh phình RAM.
   - Riêng cảnh báo mất kết nối Redis trong [`src/lib/redis.ts`](../src/lib/redis.ts) được throttle tối đa **1 lần / 10 phút** (`REDIS_ALERT_INTERVAL_MS`).

2. **`logApiAction` (Nhật ký hoạt động)**:
   - Hỗ trợ 3 mức `level`: `info` (`[HOẠT ĐỘNG]`), `success` (`[THÀNH CÔNG]`), `warn` (`[CẢNH BÁO]`).
   - Dùng cho các sự kiện quan trọng: đăng nhập thành công, khóa brute-force mật khẩu/PIN/OTP, gửi tin nhắn liên hệ, thao tác quản trị.

3. **`sanitizeData` (Ẩn dữ liệu nhạy cảm)**:
   - Tự động duyệt đệ quy object/array và thay giá trị bằng `'******'` đối với các key (không phân biệt hoa thường):
     `password`, `pin`, `token`, `secret`, `authorization`, `cookie`, `jwt`, `key`, `verificationcode`, `email_pass`.

4. **Throttle cập nhật tiến trình & Bảo vệ endpoint `/api/telegram/*`**:
   - `notifyTelegramProgress` (`src/lib/telegramClient.ts`): Ở trạng thái `uploading`, throttle tối thiểu **`1500ms`** giữa các lần gọi để tránh vượt rate-limit Telegram API.
   - `POST /api/telegram/progress`: Bắt buộc quyền Quản trị viên (`await isAdmin(req)` -> `403` nếu không phải admin).
   - `POST /api/telegram/log`: Endpoint công khai (dành cho trang lỗi client), áp dụng rate-limit `20 req/phút` cho user đã đăng nhập và `5 req/phút` theo IP cho khách, giới hạn body tối đa **`8KB`** (`MAX_BODY_BYTES`), lọc bỏ ký tự điều khiển và `\r`/`\n` cho các trường một dòng (`cleanSingleLine`, chống chèn dòng giả), giới hạn độ dài `message` (`300`), `module` (`60`), `stack` (`1500`), tối đa `10` trường `metadata`, và throttle `10s` cho sự kiện `info`.
