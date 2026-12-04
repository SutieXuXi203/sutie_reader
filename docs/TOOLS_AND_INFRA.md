# 🛠️ Công Cụ, Thư Viện & Hạ Tầng (Tools & Infrastructure)

Tài liệu kiểm kê đầy đủ toàn bộ ngăn xếp công nghệ (tech stack), các gói thư viện trong `package.json`, dịch vụ hạ tầng bên ngoài, biến môi trường từ `.env.example`, và các script vận hành của **Sutie Reader / Lubu Corp**.

---

## 1. Core Framework & Giao Diện (Frontend & UI)

Các phiên bản chính xác được khai báo trong [`package.json`](../package.json):

| Gói / Thư viện | Phiên bản | Vai trò & Cách sử dụng thực tế trong repo |
| :--- | :--- | :--- |
| `next` | `^16.4.6` | Framework chính (App Router, Turbopack, Server Actions `bodySizeLimit: '5mb'`, `src/proxy.ts`, tối ưu ảnh AVIF/WebP). |
| `react` / `react-dom` | `19.2.3` | Thư viện UI lõi (React 19 Server/Client Components, `cache()`, `useSyncExternalStore`). |
| `tailwindcss` | `^4` | CSS Framework v4 cấu hình qua `@tailwindcss/postcss` (`^4`) và `@theme inline` trong `src/app/globals.css`. |
| `tw-animate-css` | `^1.4.0` | Tiện ích animation CSS cho Tailwind v4. |
| `class-variance-authority` | `^0.7.1` | Quản lý biến thể class (`cva`) cho UI primitives (`src/components/ui/button.tsx`). |
| `clsx` | `^2.1.1` | Kết hợp điều kiện class CSS. |
| `tailwind-merge` | `^3.5.0` | Gộp class Tailwind không xung đột qua hàm `cn()` trong `src/lib/utils.ts`. |
| `shadcn` *(devDep)* | `^4.13.1` | CLI và preset quản lý UI primitives trong `src/components/ui/` (`components.json`). |
| `@base-ui/react` | `^1.6.0` | Headless UI primitives chính cho Dialog, Select, Input, Field (`src/components/ui/`). |
| `radix-ui` | `^1.4.3` | Dùng cho `Slot` / `Label` trong `src/components/ui/form.tsx` và `HoverCard` trong `src/components/PostCard.tsx`. |
| `lucide-react` | `^0.575.0` | Bộ icon vector thống nhất trên toàn bộ giao diện (33+ files). |
| `motion` | `^12.42.2` | Thư viện animation chính (`motion/react`) cho Dialog, Preloader, UploadProgressWidget, v.v. (19+ files). |
| `framer-motion` | `^12.35.2` | Vẫn được dùng song song ở một số màn hình/component (`src/app/unlock/page.tsx`, `src/components/GooeyToastProvider.tsx` và 3 files khác). |
| `next-themes` | `^0.4.6` | Chuyển đổi giao diện Sáng / Tối (`ThemeProvider.tsx`, `ThemeToggle.tsx`). |
| `react-easy-crop` | `^5.5.6` | Cắt ảnh đại diện (avatar cropper) phía client kết hợp `src/lib/cropImage.ts`. |
| `browser-image-compression` | `^2.0.2` | Nén ảnh về WebP tối đa `0.8MB` / `2048px` trên Web Worker trước khi upload (`src/lib/uploadService.ts`). |
| `jszip` | `^3.10.2` | Giải nén file `.zip` truyện tranh trực tiếp trên trình duyệt và sắp xếp thứ tự tự nhiên (`src/lib/zipHelper.ts`). |
| `@vercel/speed-insights` | `^2.0.0` | Đo lường hiệu năng Core Web Vitals thực tế (`<SpeedInsights />` tại `src/app/layout.tsx`). |

### Lưu ý các thư viện dư thừa / di sản (Legacy / Unused Dependencies)

Các gói sau hiện vẫn có trong `package.json` nhưng hầu như không còn sử dụng trong mã nguồn ứng dụng (không nên viết code mới phụ thuộc vào chúng):

| Gói | Phiên bản | Trạng thái thực tế trong `src/` |
| :--- | :--- | :--- |
| `gsap` | `^3.15.0` | **Không sử dụng** (0 file import trong `src/`). |
| `goey-toast` | `^0.3.0` | **Không sử dụng** (0 file import). Hệ thống toast hiện dùng module nội bộ `src/lib/notify.ts` + `src/components/GooeyToastProvider.tsx` (`framer-motion`). |
| `@hookform/resolvers` | `^5.2.2` | **Không sử dụng** (0 file import trong `src/`). |
| `react-hook-form` | `^7.71.2` | Chỉ nằm trong boilerplate [`src/components/ui/form.tsx`](../src/components/ui/form.tsx), chưa có form ứng dụng nào dùng trực tiếp. |

---

## 2. Backend, Cơ Sở Dữ Liệu, Cache & Bảo Mật

| Gói / Thư viện | Phiên bản | Vai trò & Cách sử dụng thực tế |
| :--- | :--- | :--- |
| `mongoose` | `^9.2.1` | ODM cho MongoDB (10 models trong `src/models/`, hỗ trợ `autoIndex`, TTL index, singleton cache ở `src/lib/db.ts`). |
| `mongodb` | `7.6.0` | MongoDB Node.js driver gốc (dùng `ObjectId`, bulk/native ops trong API routes). |
| `ioredis` | `^6.0.0` | Redis client cho rate-limit nguyên tử (Lua script), session cache L2, API cache và token blacklist (`src/lib/redis.ts`). |
| `jose` | `^6.1.3` | Ký và xác thực JWT chuẩn Web Crypto (`HS256`), tương thích cả Edge/Proxy (`src/proxy.ts`) và Node.js (`src/lib/server-auth.ts`). |
| `bcrypt` | `^6.0.0` | Băm và kiểm tra mật khẩu native C++ chạy trên libuv thread pool (`src/lib/password.ts`, được cấp quyền build trong `allowScripts`). |
| `bcryptjs` | `^3.0.3` | Fallback thuần JS tự động khi môi trường không nạp được binary `bcrypt` (`src/lib/password.ts`). |
| `zod` | `^4.6.7` | Validation payload đầu vào ở API routes và Server Actions (`src/lib/validations.ts`, `src/lib/donateInvoice.ts`, v.v.). |
| `sharp` | `^0.35.5` | Xử lý ảnh tốc độ cao phía server: xáo trộn lưới 8x8 xuất WebP `quality: 90` (`src/lib/scramble-server.ts`), nén thumbnail `<= 480px` (`/api/image/[id]`), tạo ảnh OG (`src/app/api/og-image/[postId]/route.ts`). |
| `googleapis` | `^171.4.0` | Google Drive API v3 OAuth2 client cho nhánh fallback tải ảnh trực tiếp (`src/lib/driveDirect.ts`). |
| `nodemailer` | `^10.3.1` | Gửi email OTP xác thực (`src/lib/mail.ts`) và form liên hệ (`src/app/api/contact/route.ts`) qua Gmail SMTP. |
| `server-only` *(devDep)* | `^0.0.1` | Ngăn chặn import nhầm module bí mật server (`src/lib/server-auth.ts`) vào Client Components. |

### Công cụ phát triển & kiểm thử (`devDependencies`)

- `typescript` (`^5`), `@types/node` (`^20`), `@types/react` (`^19`), `@types/react-dom` (`^19`), `@types/bcrypt` (`^6.0.0`), `@types/bcryptjs` (`^3.0.0`), `@types/ioredis` (`^4.28.10`), `@types/jszip` (`^3.4.0`), `@types/nodemailer` (`^7.0.11`).
- `eslint` (`^9`) + `eslint-config-next` (`^16.4.6`) — cấu hình tại [`eslint.config.mjs`](../eslint.config.mjs).
- `tsx` (`^4.23.15`) — chạy unit/integration test (`node:test`) và script TypeScript (`seed-mock-comics.ts`).
- `dotenv` (`^18.0.9`) — nạp `.env` cho các script seed CLI.

---

## 3. Dịch Vụ & Hạ Tầng Bên Ngoài (External Services & Infrastructure)

| Dịch vụ / Thành phần | Mục đích & Tệp tích hợp chính | Cơ chế kết nối & Dự phòng |
| :--- | :--- | :--- |
| **MongoDB / MongoDB Atlas** | Lưu trữ dữ liệu chính (`comics`, `users`, `genres`, `bookmarks`, `donations`, `donationinvoices`, `revoked_tokens`, `api_rate_limits`, `deleted_users`, `roles`). | Singleton cache qua `globalThis.mongoose` trong [`src/lib/db.ts`](../src/lib/db.ts); tự đặt DNS `8.8.8.8`/`8.8.4.4` trên Windows dev để xử lý lỗi SRV; bật `autoIndex` mặc định. |
| **Redis (Upstash / Self-hosted)** | Rate-limit nguyên tử bằng Lua script, Token Blacklist phân tán, L2 User Session Cache, API Cache (`img_access:`, `admin:shares`). | Kết nối qua `ioredis` trong [`src/lib/redis.ts`](../src/lib/redis.ts). **Graceful Fallback**: tự động lùi về RAM (`memoryRateLimit.ts`) hoặc MongoDB (`rateLimit.ts`, `tokenBlacklist.ts`) nếu mất kết nối; báo Telegram tối đa 1 lần / 10 phút. |
| **Cloudflare Worker (`lubu-images`)** | Proxy upload/sync/phục vụ ảnh từ Google Drive với edge caching (`caches.default`), bảo vệ bằng chữ ký HMAC-SHA256 và JWT upload ngắn hạn. | Mã nguồn tại [`cloudflare-worker/index.js`](../cloudflare-worker/index.js) và cấu hình [`cloudflare-worker/wrangler.toml`](../cloudflare-worker/wrangler.toml) (`compatibility_date = "2024-03-20"`). |
| **Google Drive API v3 (OAuth2)** | Kho lưu trữ ảnh truyện và avatar ở chế độ riêng tư (không cấp quyền public `anyone: reader`). | Worker dùng OAuth2 `refresh_token` để lấy `access_token`; Next.js [`src/lib/driveDirect.ts`](../src/lib/driveDirect.ts) làm lớp fallback tải trực tiếp khi Worker timeout/502. |
| **Gmail SMTP** | Gửi mã OTP 6 số khi đăng ký (`src/lib/mail.ts`) và tin nhắn từ trang `/contact` (`src/app/api/contact/route.ts`). | Nodemailer `service: 'gmail'` sử dụng Gmail App Password, tắt `disableFileAccess` & `disableUrlAccess`. |
| **Telegram Bot API** | Cảnh báo lỗi API/bảo mật, theo dõi tiến trình upload chương real-time và thông báo giao dịch donate. | Native `https.request` IPv4 tới `api.telegram.org` (`src/lib/telegramLogger.ts`), có `sanitizeData` và throttle chống flood. |
| **SePay & VietQR** | Tạo mã QR chuyển khoản & deeplink 34 ngân hàng (`src/lib/vietqr.ts`), đối soát tự động tiền vào qua Webhook HMAC-SHA256 (`src/app/api/donate/webhook/route.ts`). | QR tĩnh/động từ `img.vietqr.io`, deeplink `dl.vietqr.io/pay`, webhook ký `X-SePay-Signature`. |
| **Vercel** | Nền tảng triển khai Next.js chính, cung cấp `X-Forwarded-For` (`TRUSTED_PROXY_COUNT=1`), biến `VERCEL_PROJECT_PRODUCTION_URL` và Speed Insights. | Xem [`src/lib/siteUrl.ts`](../src/lib/siteUrl.ts) và [`src/lib/clientIp.ts`](../src/lib/clientIp.ts). |

---

## 4. Bảng Tham Chiếu Biến Môi Trường (`.env.example`)

Tài liệu dưới đây tổng hợp toàn bộ biến trong [`.env.example`](../.env.example). **Tuyệt đối không** đưa giá trị bí mật thật từ `.env` vào tài liệu hoặc kho lưu trữ.

### A. Cơ sở dữ liệu & Cache

| Tên biến | Bắt buộc | Ví dụ / Mặc định | Mô tả |
| :--- | :---: | :--- | :--- |
| `MONGODB_URI` | **Có** | `mongodb+srv://.../sutie_archive` | Chuỗi kết nối MongoDB (Atlas SRV hoặc Local). |
| `REDIS_URL` | Tùy chọn | `redis://default:...@localhost:6379` | Chuỗi kết nối Redis (`redis://` hoặc `rediss://`) cho cache & rate-limit phân tán. Bỏ trống sẽ fallback về RAM/MongoDB. |
| `MONGOOSE_AUTO_INDEX` | Tùy chọn | `true` | Đặt `false` để tắt tự động tạo index Mongoose khi khởi động (mặc định bật để đảm bảo unique/TTL index). |

### B. Tài khoản Quản trị & Kiểm thử

| Tên biến | Bắt buộc | Ví dụ / Mặc định | Mô tả |
| :--- | :---: | :--- | :--- |
| `ADMIN_USERNAME` | Khuyến nghị | `admin@domain.com` | Email/tên đăng nhập Admin gốc; được bảo vệ không thể bị xóa hoặc hạ quyền. |
| `ADMIN_PASSWORD` | Khuyến nghị | `your_secure_admin_password` | Mật khẩu Admin gốc (hệ thống tự tạo/nâng quyền admin khi đăng nhập khớp). |
| `TEST_USERNAME` | Tùy chọn | `test@domain.com` | Tài khoản `guest` kiểm thử; khi đăng nhập vẫn kích hoạt kiểm tra `UNLOCK_PIN` nếu có. |
| `TEST_PASSWORD` | Tùy chọn | `your_secure_test_password` | Mật khẩu cho tài khoản kiểm thử `TEST_USERNAME`. |

### C. URL Ứng dụng & SEO

| Tên biến | Bắt buộc | Ví dụ / Mặc định | Mô tả |
| :--- | :---: | :--- | :--- |
| `NEXT_PUBLIC_SITE_URL` | Khuyến nghị | `http://localhost:3000` | URL gốc công khai dùng cho `metadataBase`, `og:image`, `sitemap`, `robots`. Ưu tiên cao hơn `VERCEL_PROJECT_PRODUCTION_URL`. |

### D. Xác thực, PIN & JWT

| Tên biến | Bắt buộc | Ví dụ / Mặc định | Mô tả |
| :--- | :---: | :--- | :--- |
| `JWT_SECRET` | **Có** | Chuỗi hex/random >= 32 ký tự | Bí mật ký/xác thực session cookie `token` (và fallback cho `site_access_token` nếu chưa đặt `SITE_UNLOCK_SECRET`). Production bắt buộc >= 32 ký tự. |
| `SITE_UNLOCK_SECRET` | Khuyến nghị | *(trống -> fallback `JWT_SECRET`)* | Bí mật riêng (>= 32 ký tự ở production) dùng để ký/xác thực cookie mở khóa `site_access_token` (`UNLOCK_PIN`), tách biệt khỏi `JWT_SECRET`. |
| `UPLOAD_JWT_SECRET` | Khuyến nghị | *(trống -> fallback `JWT_SECRET`)* | Bí mật riêng (>= 32 ký tự ở production) dùng chung giữa Next.js (`/api/auth/token`) và Cloudflare Worker để ký JWT upload ngắn hạn (`scope: 'upload'`). |
| `UNLOCK_PIN` | Tùy chọn | `123456` | Mã PIN bảo vệ toàn site (và bắt buộc khi đăng nhập `admin`/`user`/`TEST_USERNAME`). Bỏ trống để tắt màn hình khóa PIN. |

### E. Email SMTP (Nodemailer)

| Tên biến | Bắt buộc | Ví dụ / Mặc định | Mô tả |
| :--- | :---: | :--- | :--- |
| `EMAIL_USER` | Khi dùng OTP/Contact | `your_email@gmail.com` | Tài khoản Gmail gửi OTP xác thực và email liên hệ. |
| `EMAIL_PASS` | Khi dùng OTP/Contact | `your_gmail_app_password` | App Password của tài khoản Gmail trên. |
| `CONTACT_TO_EMAIL` | Tùy chọn | *(mặc định: `EMAIL_USER`)* | Email đích nhận tin nhắn từ form `/contact`. |

### F. Google Drive OAuth 2.0

| Tên biến | Bắt buộc | Ví dụ / Mặc định | Mô tả |
| :--- | :---: | :--- | :--- |
| `GOOGLE_CLIENT_ID` | Khi lưu ảnh Drive | `...apps.googleusercontent.com` | OAuth2 Client ID (dùng chung cho Worker và nhánh fallback `driveDirect.ts`). |
| `GOOGLE_CLIENT_SECRET` | Khi lưu ảnh Drive | `your_google_oauth_client_secret` | OAuth2 Client Secret. |
| `GOOGLE_REFRESH_TOKEN` | Khi lưu ảnh Drive | `your_google_oauth_refresh_token` | OAuth2 Refresh Token có scope `drive` (xem [`oauth2_instructions.md`](../oauth2_instructions.md)). |
| `GOOGLE_DRIVE_FOLDER_ID` | **Có** (khi dùng Drive) | `your_google_drive_parent_folder_id` | ID (hoặc URL) thư mục gốc trên Google Drive; Worker và `driveDirect.ts` chỉ phục vụ ảnh bên trong thư mục này. |

### G. Cloudflare Worker & Bảo mật Ảnh DRM

| Tên biến | Bắt buộc | Ví dụ / Mặc định | Mô tả |
| :--- | :---: | :--- | :--- |
| `CLOUDFLARE_WORKER_URL` | **Có** | `https://your-worker-subdomain.workers.dev` | Endpoint Cloudflare Worker để backend Next.js tải ảnh gốc và cấu hình `next.config.ts`. |
| `NEXT_PUBLIC_CLOUDFLARE_WORKER_URL` | **Có** | `https://your-worker-subdomain.workers.dev` | Endpoint Worker phía client để Admin upload/sync ảnh trực tiếp bằng upload token ngắn hạn và cấu hình CSP. |
| `CLOUDFLARE_UPLOAD_SECRET` | Khuyến nghị | `your_secret_upload_passphrase` | Secret dự phòng cho server-to-server upload hoặc fallback ký ảnh nếu thiếu `IMAGE_SIGNING_SECRET`. |
| `CLOUDFLARE_API_TOKEN` | Tùy chọn | `your_cloudflare_api_token` | Token quản trị Cloudflare để deploy/purge cache Worker. |
| `IMAGE_SIGNING_SECRET` | **Có** | `your_image_signing_hmac_secret_key` | Khóa bí mật HMAC-SHA256 ký URL `/image/<id>` giữa Next.js và Cloudflare Worker. |
| `IMAGE_SIGNED_URL_TTL_SECONDS` | Tùy chọn | `120` *(tối đa `600`)* | Thời hạn hiệu lực (giây) của URL Worker đã ký. |
| `IMAGE_RATE_LIMIT_MAX` | Tùy chọn | `360` *(code mặc định `800` nếu trống)* | Số request tối đa vào `/api/image/[id]` trong một cửa sổ thời gian theo `userId:ip`. |
| `IMAGE_RATE_LIMIT_WINDOW_MS` | Tùy chọn | `60000` | Độ dài cửa sổ rate-limit ảnh (mili-giây). |

### H. Telegram Bot Monitoring

| Tên biến | Bắt buộc | Ví dụ / Mặc định | Mô tả |
| :--- | :---: | :--- | :--- |
| `TELEGRAM_BOT_TOKEN` | Tùy chọn | `1234567890:ABC...` | Token bot lấy từ `@BotFather`. |
| `TELEGRAM_CHAT_ID` | Tùy chọn | `1234567890` | ID nhóm/chat nhận log lỗi, log hành động, tiến độ upload và thông báo donate. |

### I. SePay Donate Webhook & Bảo mật Proxy

| Tên biến | Bắt buộc | Ví dụ / Mặc định | Mô tả |
| :--- | :---: | :--- | :--- |
| `DONATE_WEBHOOK_SECRET` | Khi dùng SePay | Chuỗi >= 16 ký tự | Secret HMAC-SHA256 của SePay Webhook (`X-SePay-Signature`). |
| `TRUSTED_PROXY_COUNT` | Khuyến nghị | `1` *(phạm vi 1–10)* | Số lượng reverse proxy tin cậy trước ứng dụng (Vercel = `1`) để đọc đúng IP thật từ cuối `X-Forwarded-For`. |

### J. Biến tinh chỉnh hiệu năng tùy chọn (Runtime / Worker)

Ngoài `.env.example`, mã nguồn còn hỗ trợ các biến môi trường tùy chọn sau:

- **Trên Next.js (`src/lib/scrambledImageCache.ts`, `src/app/api/image/[id]/route.ts`)**: `SCRAMBLED_IMAGE_CACHE_MB` (mặc định `192`, đặt `0` để tắt cache RAM ảnh đã xáo trộn), `UPSTREAM_ATTEMPT_TIMEOUT_MS` (`15000`), `UPSTREAM_RETRY_TIMEOUT_MS` (`18000`), `UPSTREAM_MAX_ATTEMPTS` (`2`), `UPSTREAM_RETRY_BASE_MS` (`500`).
- **Trên Cloudflare Worker (`cloudflare-worker/index.js`)**: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_DRIVE_FOLDER_ID`, `IMAGE_SIGNING_SECRET`, `UPLOAD_JWT_SECRET`, `JWT_SECRET`, `UPLOAD_SECRET`, `PUBLIC_IMAGE_BASE_URL`, `DRIVE_RETRY_BASE_MS`.
- **Trên CI / Integration Test**: `MONGODB_TEST_URI` (bắt buộc cho integration test), `REDIS_TEST_URL` (tùy chọn).

---

## 5. Package Scripts & Utility Scripts

### A. Lệnh trong `package.json`

| Lệnh | Thực thi | Mục đích |
| :--- | :--- | :--- |
| `npm run dev` | `next dev` | Chạy máy chủ phát triển Next.js (Turbopack). |
| `npm run build` | `next build` | Biên dịch production và kiểm tra cấu trúc route/bundle. |
| `npm run start` | `next start` | Khởi chạy bản build production. |
| `npm run lint` | `eslint src` | Kiểm tra lint toàn bộ thư mục `src` (lỗi làm fail CI). |
| `npm test` | `tsx --test "src/**/*.test.ts"` | Chạy toàn bộ **280 unit & security tests** (84 suites), không cần MongoDB/Redis thật. |
| `npm run test:integration` | `tsx --conditions=react-server --test "tests/integration/**/*.test.ts"` | Chạy 9 file kiểm thử tích hợp với route handler thật trên MongoDB & Redis test. |

### B. Các script tiện ích trong `scripts/`

| Script | Cách chạy | Mục đích |
| :--- | :--- | :--- |
| [`scripts/check-mojibake.mjs`](../scripts/check-mojibake.mjs) | `node scripts/check-mojibake.mjs` | Quét đệ quy thư mục `src/` các file `.ts`, `.tsx`, `.js`, `.mjs`, `.css`, `.json`, `.md` để phát hiện lỗi mã hóa tiếng Việt (mojibake / `\uFFFD`). Trả exit code `1` nếu phát hiện lỗi. |
| [`scripts/fix-mojibake.mjs`](../scripts/fix-mojibake.mjs) | `node scripts/fix-mojibake.mjs` | Tự động giải mã lại các file bị lỗi Latin-1 -> UTF-8 trong `src/` nếu số lỗi giảm; báo danh sách file cần kiểm tra thủ công nếu không tự sửa hết. |
| [`scripts/seed-mock-comics.ts`](../scripts/seed-mock-comics.ts) | `npx tsx scripts/seed-mock-comics.ts` | Nạp dữ liệu truyện mẫu và tags vào MongoDB (đọc `.env` qua `dotenv`) để test giao diện cục bộ. |
| [`scripts/seed-roles.mjs`](../scripts/seed-roles.mjs) | `node scripts/seed-roles.mjs` | Khởi tạo/upsert 3 vai trò mặc định (`admin`, `user`, `guest` với `isDefault: true`) vào collection `roles`. |
