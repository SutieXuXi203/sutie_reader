# 📊 Tiến Độ & Trạng Thái Dự Án — Sutie Reader (Lubu Corp)

Tài liệu theo dõi bức tranh tổng thể về **tiến độ hoàn thiện các phân hệ**, **các mốc đã bàn giao**, **tình trạng kiểm thử** và **danh sách việc tồn đọng / nợ kỹ thuật** của **Sutie Reader (Lubu Corp)**.

> **Cập nhật lần cuối:** `2026-12-03`  
> **Stack chính:** Next.js `16.4.6` (App Router + Turbopack + `src/proxy.ts`), React `19.2.3`, Tailwind CSS v4, MongoDB/Mongoose `^9.2.1`, Redis (`ioredis`), Cloudflare Worker + Google Drive API v3.

---

## 1. Chỉ Số Tổng Quan Hiện Tại (Snapshot)

| Hạng mục | Quy mô thực tế | Trạng thái |
| :--- | :--- | :--- |
| **Trang App Router (`src/app/`)** | `/` (`HomeClient`), `/posts/[id]` (`PostDetailClient`), `/admin` (`AdminClient`), `/products` (`ProductsClient`), `/donate` (`DonateClient`), `/contact`, `/unlock`, kèm `robots.ts`, `sitemap.xml`, `error.tsx`, `global-error.tsx`, `not-found.tsx` | Hoàn chỉnh |
| **API Route Handlers (`src/app/api/`)** | **32** route files (Auth 7, Admin 5, Posts/Chapters/Share/Tracking 7, Bookmarks 2, Image/OG 2, Donate/SePay 3, Tags/Roles/Contact/Unlock/Telegram 6) | Hoàn chỉnh |
| **Server Actions (`src/actions/`)** | **3** files (`authActions.ts`, `bookmarkActions.ts`, `postActions.ts`) | Hoàn chỉnh |
| **Cloudflare Worker (`cloudflare-worker/`)** | 4 endpoints (`/upload`, `/sync`, `/image/:fileId`, `/avatar/:fileId`) | Hoàn chỉnh |
| **Mongoose Models (`src/models/`)** | **10** models (`Post`, `User`, `Bookmark`, `Tag`, `Role`, `Donation`, `DonationInvoice`, `DeletedAccount`, `RateLimit`, `RevokedToken`) | Hoàn chỉnh |
| **Unit & Security Tests (`npm test`)** | **280/280** tests pass (**84** suites, **27** files `*.test.ts`) | Đạt 100% |
| **Integration Tests (`tests/integration/`)** | **9** bộ test tích hợp (`p0-fixes`, `p1-fixes`, `admin-perf`, `donate-security`, `lazy-chapters`, `phase-b`, `security-audit-dec`, `security-routes`, `session-revocation`) | Sẵn sàng (cần `MONGODB_TEST_URI`) |
| **Chất lượng Build & Static Checks** | `tsc --noEmit`, `eslint src`, `check-mojibake.mjs`, `next build` | 0 lỗi |

---

## 2. Tiến Độ Theo Từng Phân Hệ (Module Progress Matrix)

| Phân hệ | Thành phần chính | Trạng thái | Ghi chú & Giới hạn đã biết |
| :--- | :--- | :---: | :--- |
| **Khám phá & Danh mục truyện** | [`src/app/page.tsx`](../src/app/page.tsx), [`HomeClient.tsx`](../src/app/HomeClient.tsx), [`PostCard.tsx`](../src/components/PostCard.tsx) | ✅ Hoàn thành | Tìm kiếm không dấu tiếng Việt, lọc tag, 5 kiểu sắp xếp, 3 chế độ che bìa (`off`/`blur`/`cover`), cảnh báo `18+`, badge tiến độ/công khai. |
| **Trình đọc Webtoon & DRM** | [`posts/[id]/page.tsx`](../src/app/posts/%5Bid%5D/page.tsx), [`PostDetailClient.tsx`](../src/app/posts/%5Bid%5D/PostDetailClient.tsx), [`ReaderImage.tsx`](../src/components/ReaderImage.tsx), [`ScrambledCanvas.tsx`](../src/components/ScrambledCanvas.tsx) | ✅ Hoàn thành | Lazy load theo chương, Virtual Windowing 2500px, xáo trộn 8×8 server-side + Worker HMAC + fallback Drive, Service Worker `sutie-reader-images-v3`, EyeCare, Auto-scroll/flip. *Giới hạn cố hữu*: user có quyền đọc vẫn có thể chụp/giải xáo trộn trên thiết bị client. |
| **Bookmark & Theo dõi đọc** | [`bookmarkActions.ts`](../src/actions/bookmarkActions.ts), [`postActions.ts`](../src/actions/postActions.ts), [`trackAccess.ts`](../src/lib/trackAccess.ts) | ✅ Hoàn thành | Tự lưu/khôi phục trang đang đọc, xóa bookmark khi đọc hết chương cuối, chặn trần thời lượng đọc thực tế, log phiên đọc về Telegram. |
| **Xác thực, RBAC & PIN Gate** | [`src/proxy.ts`](../src/proxy.ts), [`server-auth.ts`](../src/lib/server-auth.ts), [`siteAccessToken.ts`](../src/lib/siteAccessToken.ts), [`permissions.ts`](../src/lib/permissions.ts) | ✅ Hoàn thành | OTP Gmail (15m) + dọn tài khoản chưa xác thực sau 24h, Blacklist 2 tầng (Redis + MongoDB), tách scope JWT, `site_access_token` gắn phiên bản PIN (`pv`) + thu hồi khi logout, phân quyền truyện & từng chương. |
| **Quản trị CMS (`/admin`, `/products`)** | [`AdminClient.tsx`](../src/app/admin/AdminClient.tsx), [`ProductsClient.tsx`](../src/app/products/ProductsClient.tsx), [`CreatePostForm.tsx`](../src/components/CreatePostForm.tsx), [`EditPostForm.tsx`](../src/components/EditPostForm.tsx) | ✅ Hoàn thành | 4 tab (`Bài viết`, `Chia sẻ`, `Quản lý Tag`, `Người dùng`), nén WebP client, import `.zip`, sync Drive, chuẩn hóa & tải lại, optimistic locking `409`, progress Telegram real-time. |
| **Ủng hộ VietQR & SePay** | [`donate/page.tsx`](../src/app/donate/page.tsx), [`DonateClient.tsx`](../src/app/donate/DonateClient.tsx), [`donateWebhook.ts`](../src/lib/donateWebhook.ts) | ✅ Hoàn thành | Hóa đơn `STxxxxxx` TTL 72h, QR động + deeplink 34 ngân hàng, polling 4s, xác thực webhook SePay HMAC-SHA256 + `dedupeHash` chống ghi trùng. |
| **Liên hệ & Giám sát Telegram** | [`/api/contact`](../src/app/api/contact/route.ts), [`telegramLogger.ts`](../src/lib/telegramLogger.ts), [`/api/telegram/log`](../src/app/api/telegram/log/route.ts) | ✅ Hoàn thành | Gmail SMTP escape HTML, cảnh báo lỗi/bảo mật/donate/hoạt động về Telegram có `sanitizeData`, chống chèn dòng giả và giới hạn throttle map. |
| **CI/CD & Kiểm thử tự động** | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), `src/**/*.test.ts`, `tests/integration/*.test.ts` | ✅ Hoàn thành | CI chạy unit tests, integration tests (Mongo 7 + Redis 7), `tsc`, `lint`, `build`, `npm audit`. |

---

## 3. Nhật Ký Các Mốc Đã Hoàn Thành (Milestones)

Các mốc lớn dựa trên lịch sử phát triển thực tế của kho mã nguồn:

1. **Tái thiết kế giao diện & Trải nghiệm đọc (Apple Minimalist / OKLCH)**
   - Chuẩn hóa Dark/Light mode (`next-themes` + View Transitions API), font `SF Pro Display` WOFF2 + `UTM Cookies`, nền lưới caro, `SitePreloader` (`SakugaProgressBar`), thay thế gói toast ngoài bằng `GooeyToastProvider` + `@/lib/notify`.
   - Khắc phục triệt để cảnh báo ESLint (`no-explicit-any` và hooks).
2. **Hạ tầng ảnh DRM, Resilience & Hiệu năng**
   - Triển khai Service Worker `sutie-reader-images-v3` (network-first, tự xóa khi `401`/`403`), adaptive retry khi Worker lỗi và nhánh cứu cánh tải trực tiếp từ Google Drive (`driveDirect.ts`).
   - Lazy loading theo từng chương (`/api/posts/[id]?lite=1` và `/chapters/[chapterNumber]`), RAM LRU cache ảnh đã xáo trộn (`scrambledImageCache.ts`), index `imageIds` tránh quét collection.
3. **Phân quyền đa cấp & Chế độ công khai**
   - Hỗ trợ truyện `public`/`restricted`, phân quyền chi tiết tới từng chương (`inherit`/`restricted`/`public`), chia sẻ theo email, thẻ hiển thị chương lẻ (`isPartialAccess`), route `/api/og-image/[postId]` cho social crawler, badge `Đang dịch` / `Hoàn thành`.
4. **Hệ thống Ủng hộ VietQR + SePay Webhook**
   - Tạo hóa đơn `STxxxxxx` trước khi thanh toán, deeplink 34 ngân hàng, đối soát tự động bằng webhook SePay ký HMAC-SHA256 kèm chống replay và thông báo Telegram.
5. **Đợt kiểm toán & vá bảo mật P0/P1 & 2026-12**
   - Vá toàn diện race condition rate-limit (`consumeAttempt` Redis Lua / Mongo pipeline), tách scope JWT (`upload`, `site_unlock`), chặn vượt DRM qua `?thumb=1`, thu hồi phiên bền vững Redis + MongoDB, optimistic locking `PUT /api/posts/[id]`.
   - **Đợt gia cố 2026-12-03**:
     - Chặn `role: 'user'` truy cập ảnh chương `restricted` hoặc file Drive ngoài bài viết tại `/api/image/[id]` (`authorizeReaderImage`).
     - Chặn mật khẩu `ADMIN_PASSWORD`/`TEST_PASSWORD` cũ trong DB khi đã đổi `.env`.
     - `await clearUserCache(id)`, bỏ L1 RAM cache cho `admin` khi có Redis, gắn `session:epoch:<userId>` chống race.
     - Gắn phiên bản PIN (`pv`) + `SITE_UNLOCK_SECRET` cho `site_access_token`, rút TTL còn 7 ngày, thu hồi khi logout; chuyển `/products` sang Server Component guard và kiểm tra PIN server-side ở `/admin`.
     - Thêm cache/timeout/giới hạn size cho `/api/og-image/[postId]`; lọc `\r`/`\n` và throttle `/api/telegram/log`; kiểm tra kiểu số nguyên ở Bookmark; khóa admin cho `/api/roles`; rate-limit trước khi check email đặc quyền ở `/api/auth/register`.

---

## 4. Việc Còn Tồn Đọng & Nợ Kỹ Thuật (Backlog & Technical Debt)

Các hạng mục chưa ảnh hưởng vận hành ngay nhưng nên xử lý khi có thời gian bảo trì:

### A. Dọn dẹp mã nguồn & thư viện dư thừa
- **Components chưa còn sử dụng trong `src/components/`**: `PostDetail.tsx`, `Sidebar.tsx`, `Footer.tsx`, `ui/card.tsx`, `ui/form.tsx` (không được import ở bất kỳ route hay test nào — xem [FEATURES_AND_MODULES.md](FEATURES_AND_MODULES.md#42-components-legacy--hiện-chưa-sử-dụng-unused)).
- **Dependencies dư thừa trong `package.json`**: `gsap`, `goey-toast`, `@hookform/resolvers`, `react-hook-form` (xem [TOOLS_AND_INFRA.md](TOOLS_AND_INFRA.md#lưu-ý-các-thư-viện-dư-thừa--di-sản-legacy--unused-dependencies)) — gỡ bỏ sẽ giúp `npm install` và `npm audit` gọn hơn.

### B. Vận hành & Bảo mật nâng cao (Tùy nhu cầu mở rộng)
- **Tách biến môi trường trên Production**: Thiết lập đầy đủ `SITE_UNLOCK_SECRET`, `UPLOAD_JWT_SECRET` và `IMAGE_SIGNING_SECRET` khác hoàn toàn `JWT_SECRET`.
- **Kiểm tra `TRUSTED_PROXY_COUNT`**: Đảm bảo khớp đúng số lớp proxy thực tế trước Next.js (mặc định `1` trên Vercel; nếu đi qua thêm Cloudflare Proxy cần tăng lên `2` để chống giả mạo IP / khóa oan).
- **Nếu cần chống giả mạo phiên kể cả khi lộ `JWT_SECRET`**: Nâng cấp phiên đăng nhập sang mô hình Session ID (`sid`) allowlist lưu trên Redis/MongoDB thay vì chỉ kiểm tra `User.findById(payload.id)` + blacklist.
- **Nếu cần truy vết nguồn leak ảnh**: Cân nhắc nhúng watermark ẩn hoặc watermark nhẹ theo `user.id` cho tài khoản `guest`/`user`, vì ảnh vẽ ra `<canvas>` phía trình duyệt về nguyên lý luôn chụp/lưu lại được.
- **Chạy `npm run test:integration` định kỳ**: Môi trường cục bộ không có `MONGODB_TEST_URI` sẽ skip 9 bộ test tích hợp — cần đảm bảo chạy đầy đủ trên CI hoặc Docker MongoDB + Redis cục bộ trước khi release lớn.

---

## 5. Quy Trình Cập Nhật Tài Liệu Khi Dự Án Phát Triển Tiếp

Mỗi khi hoàn thành một tính năng mới, sửa API hoặc thay đổi cấu trúc bảo mật:
1. Cập nhật trạng thái trong **`docs/PROJECT_PROGRESS.md`** (bảng phân hệ, cột mốc mới và số lượng test thực tế).
2. Cập nhật tài liệu đặc tả tương ứng (`API_REFERENCE.md`, `FEATURES_AND_MODULES.md`, `SECURITY_RULES.md`, `TOOLS_AND_INFRA.md`, `TESTING_MONITORING.md`).
3. Chạy `node scripts/check-mojibake.mjs` để đảm bảo không phát sinh lỗi encoding tiếng Việt trong cả `src/` lẫn tài liệu.
