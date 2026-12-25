# Tính năng & Mô-đun Hệ thống (Features & Modules)

Tài liệu tổng hợp toàn bộ tính năng hướng người dùng, tính năng quản trị, luồng nghiệp vụ và danh mục đầy đủ các route, provider, hook, component và model dữ liệu trong **Sutie Reader (Lubu Corp)**.

---

## 1. Tổng quan Tính năng & Luồng Nghiệp vụ

### 1.1. Khám phá & Đọc truyện ([`/`](../src/app/page.tsx), [`/posts/[id]`](../src/app/posts/[id]/page.tsx))

- **Phân quyền hiển thị & Đọc truyện ([`permissions.ts`](../src/lib/permissions.ts)):**
  - `public`: Truyện được đưa vào danh sách công khai. Trang chủ vẫn mở hộp thoại đăng nhập cho người chưa có phiên (ảnh xem trước dùng [`/api/og-image/[postId]`](../src/app/api/og-image/%5BpostId%5D/route.ts); tại trang đọc [`PostDetailClient`](../src/app/posts/%5Bid%5D/PostDetailClient.tsx) cần đăng nhập để tải ảnh DRM `/api/image/[id]`).
  - `restricted`: Mặc định khi tạo mới. Chỉ `admin`, `user`, hoặc `guest` có email/`userId` nằm trong `post.sharedWith` hoặc `chapter.sharedWith` (hoặc chương đánh dấu `accessType: 'public'`) mới thấy và đọc được.
  - **Phân quyền cấp chương (`accessType`):** `inherit` (chỉ người có quyền toàn truyện mới đọc được), `restricted` (khóa riêng từng chương, hiển thị thông báo kèm tên dịch giả chương), `public` (mọi tài khoản đã đăng nhập đều có thể đọc chương đó).
  - Khách `guest` được chia sẻ lẻ vài chương sẽ thấy nhãn chương được cấp quyền trên thẻ truyện (`isPartialAccess`, `accessibleChapterLabel`).
- **Tìm kiếm, Sắp xếp & Che ảnh bìa ([`HomeClient.tsx`](../src/app/HomeClient.tsx)):**
  - Tìm kiếm tức thì không dấu tiếng Việt (`normalizeSearchText`) theo tiêu đề, mô tả, tác giả, dịch giả và tags; hỗ trợ IME composition và placeholder gõ chữ (`TypewriterPlaceholder`), lọc theo `?tag=...`, phân trang 12 truyện/trang (lưu trang hiện tại vào `sessionStorage`).
  - Sắp xếp theo 5 chế độ: `newest` (Mới nhất), `recently` (Mới cập nhật), `oldest` (Cũ nhất), `a-z`, `z-a`.
  - **Chế độ che thumbnail ([`ThumbnailBlurProvider.tsx`](../src/providers/ThumbnailBlurProvider.tsx)):** 3 chế độ `off` (Hiện ảnh), `blur` (Làm mờ + hover để rõ), `cover` (Che kín bằng `/blurImg/blur.png`), lưu bền vững trong `localStorage`.
- **Trình đọc Webtoon & Bảo vệ DRM ([`PostDetailClient.tsx`](../src/app/posts/%5Bid%5D/PostDetailClient.tsx), [`ReaderImage.tsx`](../src/components/ReaderImage.tsx), [`ScrambledCanvas.tsx`](../src/components/ScrambledCanvas.tsx)):**
  - **Lazy load theo chương:** SSR tại [`posts/[id]/page.tsx`](../src/app/posts/%5Bid%5D/page.tsx) chỉ trả ảnh của chương đang mở đầu tiên (`initialChapterIdx`), hoặc nếu client tự hydrate sau khi đăng nhập sẽ gọi `GET /api/posts/[id]?lite=1`. Khi đọc một chương, client tải ảnh chương kế tiếp trước qua `GET /api/posts/[id]/chapters/[chapterNumber]`.
  - **Xáo trộn ảnh 8×8 (Server Scramble + Canvas Descramble):** Route [`/api/image/[id]`](../src/app/api/image/%5Bid%5D/route.ts) cắt ảnh gốc thành lưới `8×8` (64 ô), hoán vị bằng PRNG **Mulberry32** ([`scramble.ts`](../src/lib/scramble.ts)) với seed dẫn xuất từ `fileId` + salt nội bộ (`deriveScrambleSeed`), xuất WebP (`quality: 90`) qua `sharp` ([`scramble-server.ts`](../src/lib/scramble-server.ts)). Trình duyệt giải xáo trộn lên `<canvas>` trong [`ScrambledCanvas`](../src/components/ScrambledCanvas.tsx) với `imageSmoothingEnabled = false`, ghi đè `toDataURL`/`toBlob` và phủ overlay chống chuột phải/kéo thả.
  - **Virtual Windowing (Giải phóng VRAM):** [`ReaderImage`](../src/components/ReaderImage.tsx) dùng `IntersectionObserver` (`rootMargin: 2500px 0px`), tự hủy `<canvas>` (`width = 0; height = 0`) khi cuộn xa quá 2500px để tránh tràn RAM trên iOS Safari với chương dài; tự động retry khi lỗi mạng và có nút tải lại thủ công.
  - **Thứ tự tải:** Trang người đọc đang chờ (trang đã lưu hoặc trang đầu chương) được tải xong trước (`lead`), các trang lân cận chờ (`hold`) tới khi trang đó xong, lỗi hoặc quá 6 giây. `ScrambledCanvas` giải mã bằng `createImageBitmap(blob)` ngoài luồng chính và hủy lượt tải khi unmount.
  - **EyeCare (Màu ấm):** Phủ lớp ấm `bg-[#f4ecd8] opacity-50 mix-blend-multiply`, lưu trạng thái trong `localStorage` (`eyeCareMode`).
  - **Auto-scroll / Auto-flip:** Phím `Space` hoặc nút Play/Pause để bật/tắt; 2 chế độ **Cuộn** (`scroll` dùng `requestAnimationFrame`) và **Lật trang** (`flip` lật từng trang theo chu kỳ `4000 / autoSpeed` ms) với 6 mức tốc độ (`0.25x`, `0.5x`, `1x`, `1.25x`, `1.5x`, `2x`); phím `ArrowLeft` / `ArrowRight` chuyển chương; thanh điều hướng tự ẩn sau 3s–3.5s khi không tương tác.
  - **Cảnh báo nội dung 18+ (NSFW Gate):** Nếu truyện có tag chứa `18+`, hiển thị màn hình xác nhận đủ 18 tuổi trước khi render ảnh.
  - **Legacy Oneshot fallback:** Với dữ liệu cũ không có mảng `chapters`, [`getPostChapters`](../src/lib/utils.ts) và [`normalizeChapters`](../src/app/posts/%5Bid%5D/PostDetailClient.tsx) tự chuẩn hóa `post.content` và `post.images` thành chương 1 (`Oneshot`).
  - **Theo dõi truy cập & Thời gian đọc ([`trackAccess.ts`](../src/lib/trackAccess.ts)):**
    - Khi vào đọc, gọi Server Action [`trackPostAccessAction`](../src/actions/postActions.ts) ghi nhận vào `Post.accessedUsers` (tối đa 50 người gần nhất, debounce 15 phút trên Redis) và báo Telegram "Bắt đầu đọc truyện" (cooldown 10 phút).
    - Bộ đếm thời gian đọc tích cực chỉ cộng giây khi tab đang mở (`visibilityState === 'visible'`) và có tương tác trong vòng 3 phút (`180_000ms`). Khi rời trang (`beforeunload`, `pagehide`, unmount), nếu thời lượng `>= 10s`, client gửi `fetch(..., { keepalive: true })` (hoặc `navigator.sendBeacon`) tới `POST /api/posts/[id]/reading-session`. Server chặn trần theo thời gian thực trôi qua từ `lastAccessedAt` để chống gian lận thống kê.

### 1.2. Cổng khóa PIN toàn site ([`/unlock`](../src/app/unlock/page.tsx), [`proxy.ts`](../src/proxy.ts))

- Khi biến môi trường `UNLOCK_PIN` được cấu hình, [`src/proxy.ts`](../src/proxy.ts) cho phép đi qua các đường dẫn công khai có chủ đích (`/`, `/unlock`, `/posts/*`, `/contact`, `/donate`), còn các đường dẫn nội bộ khác nếu thiếu cookie `site_access_token` hợp lệ (JWT ký HS256 với `scope: 'site_unlock'`, `jti`, dấu vân tay `pv` khớp `UNLOCK_PIN` hiện tại, hạn 7 ngày, hỗ trợ `SITE_UNLOCK_SECRET` riêng) sẽ bị chuyển hướng về `/unlock?callbackUrl=...`. Server Component của `/admin` và `/products` cũng xác minh lại token này ở phía server.
- Trang [`/unlock`](../src/app/unlock/page.tsx) hiển thị bàn phím/ô nhập PIN 6 số, tự động submit khi đủ 6 ký tự qua Server Action [`unlockSiteAction`](../src/actions/authActions.ts) (hoặc API `POST /api/unlock`).
- Cả hai đường vào đều dùng chung [`verifySitePin`](../src/lib/sitePin.ts): so sánh hằng thời gian (`safeEqual`) và giới hạn **tối đa 5 lần sai / 15 phút theo IP** (Redis hoặc MongoDB `RateLimit`), khóa và gửi cảnh báo Telegram khi vượt ngưỡng.
- Tài khoản `admin`, `user`, hoặc `TEST_USERNAME` khi đăng nhập thành công (có nhập đúng PIN) cũng được tự động cấp luôn cookie `site_access_token`.

### 1.3. Xác thực & Tài khoản ([`AuthDialog.tsx`](../src/components/AuthDialog.tsx), [`ProfileDialog.tsx`](../src/components/ProfileDialog.tsx))

- **Đăng ký & Xác thực OTP (`POST /api/auth/register`, `POST /api/auth/verify`):**
  - Chỉ chấp nhận tài khoản `@gmail.com` (chặn đăng ký trực tiếp email trùng `ADMIN_USERNAME` hoặc `TEST_USERNAME`).
  - Sinh OTP 6 chữ số bằng `crypto.randomInt(100000, 1000000)` có **hạn OTP 15 phút** (`otpExpiresAt`), tối đa **5 lần nhập sai** (kiểm tra nguyên tử `$lt: 5` trước khi so sánh bằng `crypto.timingSafeEqual`).
  - Gửi email HTML qua Gmail SMTP ([`mail.ts`](../src/lib/mail.ts)); nếu gửi mail lỗi sẽ tự rollback bản ghi DB.
  - **TTL tài khoản chưa xác thực 24 giờ:** Tài khoản `guest`/`user` chưa xác thực có `verificationExpiresAt = createdAt + 24h` (MongoDB TTL index `unverified_user_ttl_24h`). Khi người dùng cố đăng nhập/xác thực sau khi quá 24h, hoặc khi admin mở tab Users (chạy ngầm qua `after()`), [`cleanupExpiredUnverifiedUsers`](../src/lib/unverifiedUserCleanup.ts) lưu trữ bản ghi vào collection `deleted_users` ([`DeletedAccount`](../src/models/DeletedAccount.ts)) trước khi xóa khỏi `users`.
- **Đăng nhập & Mã PIN (`POST /api/auth/login`):**
  - Chống timing attack bằng `DUMMY_PASSWORD_HASH` khi email không tồn tại.
  - Rate limit 2 lớp: theo cặp `IP + email` và theo `email` (5 lần / 15 phút).
  - Hỗ trợ đăng nhập đặc biệt từ biến môi trường cho Root Admin (`ADMIN_USERNAME`/`ADMIN_PASSWORD`) và tài khoản kiểm thử (`TEST_USERNAME`/`TEST_PASSWORD`).
  - Nếu `UNLOCK_PIN` được bật, yêu cầu nhập thêm PIN đối với `admin`, `user`, hoặc tài khoản test (`requirePin: true`, có rate limit PIN riêng 5 lần / 15 phút).
- **Phiên `rememberMe` & Token Blacklist ([`server-auth.ts`](../src/lib/server-auth.ts), [`tokenBlacklist.ts`](../src/lib/tokenBlacklist.ts)):**
  - JWT ký `HS256` mang claim `rm: boolean`. `rememberMe = true` -> hết hạn `7d` và đặt cookie `maxAge = 7 ngày`; `rememberMe = false` -> hết hạn `24h` và cookie phiên (session cookie, mất khi đóng trình duyệt).
  - [`resolveSessionLifetime`](../src/lib/server-auth.ts) bảo toàn nguyên trạng `rememberMe` và phần thời gian còn lại khi đúc lại token ở `/api/auth/me`, `/api/auth/refresh`, hoặc khi cập nhật hồ sơ.
  - **Thu hồi token (Blacklist 2 tầng):** Khi đăng xuất (`/api/auth/logout` hoặc `logoutAction`) hoặc đổi token, cả `token` lẫn `site_access_token` bị đưa vào Redis (`blacklist:token:<hash>`) và MongoDB collection `revoked_tokens` ([`RevokedToken`](../src/models/RevokedToken.ts), có TTL index tự dọn khi token hết hạn), đồng thời xóa cache phiên RAM (15s; bỏ qua L1 RAM cho `admin` khi có Redis) và Redis (60s, kèm `session:epoch:<userId>` chống race).
- **Hồ sơ cá nhân ([`ProfileDialog.tsx`](../src/components/ProfileDialog.tsx), `PUT /api/auth/me`):**
  - Cho phép sửa tên hiển thị (tối đa 50 ký tự) và cắt ảnh đại diện (`react-easy-crop`), nén/kiểm tra `<= 2MB` (chỉ `png`/`jpeg`/`webp`, kiểm tra magic bytes, chặn SVG).
  - Ảnh avatar dạng `data:` được tải lên Cloudflare Worker (`POST /upload` với `isAvatar: 'true'`, lưu vào thư mục `avatars` trên Google Drive và phục vụ qua `/avatar/<fileId>`).

### 1.4. Bookmarks — "Đang đọc dở" ([`bookmarkActions.ts`](../src/actions/bookmarkActions.ts), [`/api/bookmarks`](../src/app/api/bookmarks/route.ts))

- Khi người dùng đã đăng nhập cuộn đọc trong [`PostDetailClient`](../src/app/posts/%5Bid%5D/PostDetailClient.tsx), hệ thống debounce `1500ms` và tự động gọi `saveBookmarkAction` lưu `{ postId, chapterIndex, currentPage, totalPages }` vào MongoDB (mỗi cặp `userId + postId` là duy nhất).
- Nếu đọc tới trang cuối của chương cuối, bookmark tự động được xóa (`deleteBookmarkAction`). Người dùng cũng có thể bấm nút Bookmark thủ công trên thanh reader hoặc nút `X` xóa thẻ ở mục **"Đang đọc dở"** trên trang chủ.
- Khi quay lại truyện, server đọc bookmark ([`src/lib/bookmarks.ts`](../src/lib/bookmarks.ts)) và mở thẳng chương đã lưu (`resolveResumeTarget` trong [`src/lib/readerResume.ts`](../src/lib/readerResume.ts), dùng chung cho server và client). Reader nhảy tới sát trang đã lưu (`pendingResume`), cuộn mượt (`scrollIntoView`) đoạn cuối và hiện toast thông báo.
- Trang chủ nhận danh sách "Đang đọc dở" ngay trong SSR (`initialBookmarks`). Dữ liệu SSR chỉ dùng cho lần mount đầu: khi bấm Back, router trả lại payload cũ nên client gọi lại `GET /api/bookmarks`.

### 1.5. Ủng hộ / Donate ([`/donate`](../src/app/donate/page.tsx), [`DonateClient.tsx`](../src/app/donate/DonateClient.tsx))

- **Bước 1 — Tạo hóa đơn (`POST /api/donate/invoices`):** Người dùng nhập tên hiển thị (tùy chọn), lời nhắn (tùy chọn, tối đa 160 ký tự) và chọn mốc preset (`10k`, `20k`, `50k`, `100k`, `200k`, `500k`) hoặc nhập số tiền tùy ý (`0` hoặc `>= 1.000đ`, tối đa 500 triệu). Server sinh mã hóa đơn duy nhất `ST` + 6 ký tự (`STxxxxxx`), tạo `accessToken` 32 hex (lưu hash SHA-256) và đặt TTL tự xóa **72 giờ** cho hóa đơn `pending`.
- **Bước 2 — Hiển thị VietQR & Mở app ngân hàng ([`vietqr.ts`](../src/lib/vietqr.ts)):**
  - Sinh ảnh QR động qua `https://img.vietqr.io/image/BIDV-<accountNumber>-compact2.png` (có nút tải PNG 2x render từ SVG qua Canvas, fallback về ảnh tĩnh `/donate/vietqr-bidv.png`).
  - Hỗ trợ deeplink `dl.vietqr.io/pay` cho **34 ứng dụng ngân hàng** (5 app hỗ trợ autofill: BIDV, VietinBank, MB, ACB, OCB), lưu app ưa thích vào `localStorage` và hóa đơn đang chờ vào `sessionStorage`.
  - **Polling trạng thái:** Client tự động hỏi `GET /api/donate/invoices/[code]?token=...` mỗi **4 giây** (tối đa 20 phút, tạm dừng khi tab ẩn, hỏi ngay khi quay lại tab) hoặc kiểm tra thủ công.
- **Bước 3 — Đối soát tự động SePay Webhook (`POST /api/donate/webhook`, [`donateWebhook.ts`](../src/lib/donateWebhook.ts)):**
  - Xác thực chữ ký `X-SePay-Signature: sha256=<hex>` + `X-SePay-Timestamp` (HMAC-SHA256 trên byte gốc body, lệch tối đa 5 phút, `timingSafeEqual`, rate limit 30 req/phút + khóa xác thực 10 lần sai / 15 phút).
  - Chỉ xử lý giao dịch tiền vào (`transferType === 'in'`), loại bỏ đoạn "Số dư" nhạy cảm, tạo `dedupeHash` (`sha256("tx:<gateway>:<transactionId>")`) để chống ghi trùng tuyệt đối khi SePay retry.
  - Tách mã `STxxxxxx` và đối soát nguyên tử: chỉ chuyển hóa đơn `pending -> paid` khi `amount <= receivedAmount` (hoặc hóa đơn `amount === 0`), đồng thời `$unset: { expiresAt: 1 }` để hóa đơn đã thanh toán được giữ vĩnh viễn và gửi thông báo về Telegram Bot.

### 1.6. Liên hệ ([`/contact`](../src/app/contact/page.tsx), [`/api/contact`](../src/app/api/contact/route.ts))

- Cho phép khách hoặc người dùng đã đăng nhập (tự điền & khóa sẵn `name`, `email`) gửi tin nhắn (tối đa 5000 ký tự).
- Backend validate bằng `contactSchema`, giới hạn **5 tin / 15 phút theo IP** (`consumeAttempt`), escape HTML chống injection, gửi email qua Nodemailer Gmail SMTP tới `CONTACT_TO_EMAIL` (fallback `EMAIL_USER`) và ghi log lên Telegram (`logApiAction`).

### 1.7. Quản trị `/admin` ([`AdminClient.tsx`](../src/app/admin/AdminClient.tsx)) & `/products` ([`products/page.tsx`](../src/app/products/page.tsx), [`ProductsClient.tsx`](../src/app/products/ProductsClient.tsx))

Trang `/admin` được bảo vệ bởi [`proxy.ts`](../src/proxy.ts) (tự chuyển qua `/api/auth/refresh` nếu token cookie cũ chưa cập nhật role `admin`) và kiểm tra lại `verifySiteAccessToken` + `getCurrentUser()` trên server trước khi load dữ liệu ban đầu qua [`getInitialAdminData`](../src/lib/adminCatalog.ts). Giao diện thiết kế lại theo hướng **Editorial Studio Console** (`src/app/admin/admin.css` + `src/app/admin/components/*`, sử dụng CSS container queries `@container` theo nội dung thay cho `useIsDesktop()`, range media queries `em` 3 hình dạng: thanh tab ngang `< 46em` / icon rail `46em–68em` / sidebar `>= 68em`, fluid `clamp()` zoom-safe, đồng bộ URL `?tab=`, tìm kiếm riêng theo từng tab kèm phím tắt `/`), gồm **5 tab**:

1. **Tab `Truyện` ([`PostsTab.tsx`](../src/app/admin/tabs/PostsTab.tsx)):**
   - KPI strip (Tổng · Công khai · Hạn chế), lọc nhanh `Tất cả / Công khai / Hạn chế`, sắp xếp (`Mới nhất`, `Cũ nhất`, `Tên A–Z`, `Tên Z–A`), bộ lọc thẻ dạng dải đóng/mở gọn, đổi số dòng qua `@base-ui/react` `Select` (`10`/`15`/`30`/`Tất cả`), bảng hairline (`>= 43rem`) hoặc card (`< 43rem`) với bìa chuẩn `aspect-[3/4] object-top`.
   - **Tạo truyện ([`CreatePostForm.tsx`](../src/components/CreatePostForm.tsx)):** Quy trình 2 bước: (1) Tạo metadata truyện (`POST /api/posts`) -> (2) Thêm từng chương có thể chạy ngầm (`processBackgroundChapterSave` hiển thị trên [`UploadProgressWidget`](../src/components/UploadProgressWidget.tsx) + báo tiến độ Telegram qua `/api/telegram/progress`). Nếu đóng dialog khi chưa lưu chương nào, tự động dọn truyện nháp qua `DELETE /api/posts/[id]?isDraft=true`.
   - **Chỉnh sửa truyện ([`EditPostForm.tsx`](../src/components/EditPostForm.tsx)):**
     - **Upload ảnh lên Cloudflare Worker ([`uploadService.ts`](../src/lib/uploadService.ts)):** Nén WebP trên trình duyệt (`browser-image-compression`, tối đa 0.8MB / 2048px, `COMPRESS_CONCURRENCY = 4`), lấy JWT ngắn hạn `scope: 'upload'` từ `/api/auth/token`, chia batch 6 ảnh gửi song song tối đa 3 batch tới `POST <worker>/upload` (batch 0 chạy trước để tạo đúng 1 thư mục Drive), lưu về DB dưới dạng `/api/image/<fileId>`.
     - **Import file `.zip` ([`zipHelper.ts`](../src/lib/zipHelper.ts)):** Giải nén bằng `JSZip`, bỏ qua `.DS_Store`/`__MACOSX`, sắp xếp tự nhiên (`localeCompare(..., { numeric: true })`), hỗ trợ kéo thả vào vùng tải lên.
     - **Đồng bộ Google Drive (`syncDriveImages`):** Gọi `GET <worker>/sync` để quét lại danh sách ảnh trong thư mục chương trên Drive.
     - **"Chuẩn hóa tên ảnh" (`handleReuploadChapterImages`):** Tải các ảnh cũ trong chương qua `/api/image/<id>?raw=1`, đổi tên chuẩn `<ten_truyen>_chap_<so_chuong>_<001>.webp` (gắn cờ `skipCompression = true`) và đánh dấu là ảnh mới để admin bấm "Lưu thay đổi" tải lại gọn gàng.
     - **Optimistic Locking:** Gửi kèm `expectedUpdatedAt` trong `PUT /api/posts/[id]` để phát hiện xung đột (`409 Conflict`) nếu bài bị chỉnh sửa đồng thời; tự động đổi tên thư mục truyện/chương hoặc xóa thư mục Drive ở nền qua `after()`.
2. **Tab `Chia sẻ` ([`SharesTab.tsx`](../src/app/admin/tabs/SharesTab.tsx)):**
   - Gọi `GET /api/admin/shares` hiển thị thống kê khách (`guest`) đã truy cập: tổng truyện có khách đọc, số tài khoản khách duy nhất, tổng lượt truy cập, thời gian đọc tích lũy (`formatReadingTime`) và lần truy cập gần nhất; lọc theo `Tất cả` / `Hạn chế` / `Công khai`, container query `49rem`, mở nhanh [`ShareDialog`](../src/components/ShareDialog.tsx) để cấp/thu hồi quyền theo toàn truyện hoặc từng chương.
3. **Tab `Thẻ` ([`TagsTab.tsx`](../src/app/admin/tabs/TagsTab.tsx)):**
   - Quản lý thẻ qua `/api/tags` trên lưới responsive tự co giãn (`auto-fill minmax(min(17rem, 100%), 1fr)`), KPI 3 ô (Tổng · Đang dùng · Chưa dùng), sửa inline hỗ trợ `Enter`/`Escape`, nút thao tác chỉ ẩn chờ hover trên thiết bị có chuột. Đổi tên hoặc xóa thẻ tự động cập nhật hàng loạt trên toàn bộ truyện (`Post.collection.updateMany`) và xóa cache liên quan.
4. **Tab `Người dùng` ([`UsersTab.tsx`](../src/app/admin/tabs/UsersTab.tsx)):**
   - Tách 2 sub-tab gọn gàng: **Hiện tại** (`GET /api/admin/users`, lọc vai trò `Tất cả vai trò / Quản trị viên / Thành viên / Khách`, container query `53rem`, gộp email dưới tên, đổi vai trò RBAC qua `UserRoleSelect` -> `PATCH /api/admin/users/[id]`, xóa kèm dọn `Bookmark`) và **Đã xóa tự động** (`GET /api/admin/deleted-accounts`, container query `48.75rem`, lưu lịch sử tài khoản chưa xác thực quá hạn 24h).
5. **Tab `Ủng hộ` ([`DonationsTab.tsx`](../src/app/admin/tabs/DonationsTab.tsx)):**
   - Gọi `GET /api/admin/donations?limit=...` hiển thị KPI (Tổng số giao dịch · Tổng tiền đã nhận · Mã hoặc từ khóa), tìm kiếm theo tên/lời nhắn/mã `ST`, lọc `Tất cả / Trùng khớp / Khác`, chọn giới hạn `50 / 100 / 200 / 500` bản ghi, hỗ trợ chọn nhiều / xóa từng dòng / xóa toàn bộ kết quả lọc đã tải qua `DELETE /api/admin/donations` kèm hộp thoại xác nhận, container query `49.75rem`.

---

## 2. Danh mục App Router Pages & Special Files (`src/app/**`)

| Route / File | Loại | Quyền truy cập | Mô tả |
| :--- | :--- | :--- | :--- |
| [`src/app/layout.tsx`](../src/app/layout.tsx) | Server Layout | Toàn site | Nạp font `SF Pro Display` (400/500/700 WOFF2), metadata SEO, skip-link `#main-content`, nền lưới caro, `Providers`, `UploadProgressProvider`, `SmoothScrollProvider`, `SitePreloader`, `ServiceWorkerRegistration`, `DevToolsProtection`, `SiteNav`, `GooeyToastProvider`, `SpeedInsights`. |
| [`src/app/template.tsx`](../src/app/template.tsx) | Server Template | Toàn site | Bọc children trong `<div className="enter-up">` tạo hiệu ứng chuyển trang bằng CSS. **Không** dùng motion `initial` ở đây: HTML từ server sẽ vô hình tới khi hydration xong. |
| [`src/app/loading.tsx`](../src/app/loading.tsx) | UI Skeleton | Toàn site | Skeleton loading (thanh tìm kiếm, tag pills, lưới 12 thẻ tỉ lệ `3:4`). |
| [`src/app/not-found.tsx`](../src/app/not-found.tsx) | Trang 404 | Toàn site | Trang báo lỗi 404 kèm liên kết về `/` và `/contact`. |
| [`src/app/error.tsx`](../src/app/error.tsx) | Client Error Boundary | Toàn site | Bắt lỗi render, tự gửi báo cáo chi tiết về `POST /api/telegram/log`. |
| [`src/app/global-error.tsx`](../src/app/global-error.tsx) | Root Error Boundary | Toàn site | Bắt lỗi crash ở Root Layout, gửi báo cáo về `POST /api/telegram/log`. |
| [`src/app/robots.ts`](../src/app/robots.ts) | Metadata Route | Public | Sinh `/robots.txt`, disallow `/admin`, `/admin/*`, `/api/*`, `/unlock`, `/products`. |
| [`src/app/sitemap.ts`](../src/app/sitemap.ts) | Metadata Route | Public | Sinh `/sitemap.xml` (`revalidate = 3600`) gồm `/`, `/contact`, `/donate` và các truyện `accessType: 'public'`. |
| [`src/app/page.tsx`](../src/app/page.tsx) & [`HomeClient.tsx`](../src/app/HomeClient.tsx) | Server + Client Page | Public / Đã đăng nhập | Trang chủ: lấy catalog cache (`posts:catalog`), lọc quyền theo user hiện tại, hiện màn hình đăng nhập cho khách chưa login hoặc danh sách "Đang đọc dở" + "Danh sách truyện" cho user. |
| [`src/app/posts/[id]/page.tsx`](../src/app/posts/%5Bid%5D/page.tsx) & [`PostDetailClient.tsx`](../src/app/posts/%5Bid%5D/PostDetailClient.tsx) | Server + Client Page | Tùy quyền truyện/chương | `dynamic = 'force-dynamic'`. Sinh OG metadata an toàn (ẩn tên truyện hạn chế), render trình đọc Webtoon + Scramble Canvas + Bookmark + EyeCare + Auto-scroll + Tracking. |
| [`src/app/unlock/page.tsx`](../src/app/unlock/page.tsx) | Client Page | Public | Cổng nhập mã PIN 6 số mở khóa toàn site (`unlockSiteAction`). |
| [`src/app/contact/page.tsx`](../src/app/contact/page.tsx) | Client Page | Public | Form liên hệ gửi qua `POST /api/contact`. |
| [`src/app/donate/page.tsx`](../src/app/donate/page.tsx) & [`DonateClient.tsx`](../src/app/donate/DonateClient.tsx) | Server + Client Page | Public | Trang ủng hộ VietQR BIDV 3 bước + polling thanh toán tự động. |
| [`src/app/products/page.tsx`](../src/app/products/page.tsx) & [`ProductsClient.tsx`](../src/app/products/ProductsClient.tsx) | Server + Client Page | Admin (`proxy.ts` + Server Component + client guard) | Trang "Quản lý truyện" dành cho Admin: xác minh `verifySiteAccessToken` + `getCurrentUser()` trên server, tìm kiếm, tạo truyện mới, sửa/xóa nhanh qua `PostCard`. |
| [`src/app/admin/page.tsx`](../src/app/admin/page.tsx), [`AdminClient.tsx`](../src/app/admin/AdminClient.tsx), [`admin.css`](../src/app/admin/admin.css), [`types.ts`](../src/app/admin/types.ts), [`components/*`](../src/app/admin/components/AdminSidebar.tsx) & [`tabs/*`](../src/app/admin/tabs/PostsTab.tsx) | Server + Client Page | Admin | Bảng điều khiển quản trị 5 tab ([`PostsTab`](../src/app/admin/tabs/PostsTab.tsx), [`SharesTab`](../src/app/admin/tabs/SharesTab.tsx), [`TagsTab`](../src/app/admin/tabs/TagsTab.tsx), [`UsersTab`](../src/app/admin/tabs/UsersTab.tsx), [`DonationsTab`](../src/app/admin/tabs/DonationsTab.tsx)) với CSS container queries theo nội dung, URL `?tab=` sync và responsive 3 hình dạng. |

---

## 3. Providers & Hooks

### 3.1. Providers (`src/providers/*`)

| File | Provider / Hook Export | Vai trò |
| :--- | :--- | :--- |
| [`src/providers/ThemeProvider.tsx`](../src/providers/ThemeProvider.tsx) | `Providers` | Gói gốc kết hợp `AuthProvider` (nhận `initialUser` từ SSR), `next-themes` (`attribute="class"`, `defaultTheme="dark"`), `ThumbnailBlurProvider` và `PreloaderProvider`. |
| [`src/providers/AuthContext.tsx`](../src/providers/AuthContext.tsx) | `AuthProvider`, `useAuth` | Quản lý trạng thái phiên người dùng (`user`, `isLoading`, `isAdmin`), gọi `getCurrentUserAction` / `logoutAction`, đồng bộ xóa cache ảnh Service Worker khi đổi/thoát tài khoản (`syncImageCacheOwner`, `clearImageCache`), tự kiểm tra lại phiên khi `focus`/`visibilitychange` (throttle 5s). |
| [`src/providers/PreloaderContext.tsx`](../src/providers/PreloaderContext.tsx) | `PreloaderProvider`, `usePreloader` | Điều phối trạng thái `isPreloading` của [`SitePreloader`](../src/components/SitePreloader.tsx) để tránh mở popup đăng nhập đè lên màn hình chờ. |
| [`src/providers/SmoothScrollProvider.tsx`](../src/providers/SmoothScrollProvider.tsx) | `SmoothScrollProvider` | Giữ native scroll cho hiệu năng compositor thread, chỉ chặn click anchor `a[href^="#"]` để cuộn mượt bù chiều cao header (`72px`), tôn trọng `prefers-reduced-motion`. |
| [`src/providers/ThumbnailBlurProvider.tsx`](../src/providers/ThumbnailBlurProvider.tsx) | `ThumbnailBlurProvider`, `useThumbnailBlur` | Đồng bộ chế độ che thumbnail (`off` / `blur` / `cover`) qua `useSyncExternalStore` + `localStorage` + custom event `thumbnail-blur-change`. |
| [`src/providers/UploadProgressProvider.tsx`](../src/providers/UploadProgressProvider.tsx) | `UploadProgressProvider`, `useUploadProgress` | Quản lý hàng đợi tác vụ upload chạy ngầm (`showProgress`, `updateProgress`, `hideProgress`), hiển thị [`UploadProgressWidget`](../src/components/UploadProgressWidget.tsx) và đồng bộ tiến độ về Telegram Bot (`telegramClient.ts`). |

### 3.2. Hooks (`src/hooks/*`)

| File | Export | Vai trò |
| :--- | :--- | :--- |
| [`src/hooks/use-media-query.ts`](../src/hooks/use-media-query.ts) | `useMediaQuery`, `useIsDesktop` | Theo dõi CSS media query phía client bằng `useSyncExternalStore` không gây hydration mismatch (`useIsDesktop` kiểm tra `(min-width: 768px)`). |
| [`src/hooks/use-motion-value-state.tsx`](../src/hooks/use-motion-value-state.tsx) | `useMotionValueState` | Chuyển `MotionValue` của `motion/react` thành state React qua `useSyncExternalStore`. |

---

## 4. Danh mục Components (`src/components/*`)

### 4.1. Components đang hoạt động (Active)

| Component | File | Sử dụng tại & Mô tả |
| :--- | :--- | :--- |
| `SiteNav` | [`src/components/SiteNav.tsx`](../src/components/SiteNav.tsx) | Header cố định (ẩn trên `/posts/*`, `/admin` và trang chủ khi chưa đăng nhập), thanh tiến trình cuộn (`ScrollProgress`), menu tài khoản, mobile drawer. |
| `SitePreloader` | [`src/components/SitePreloader.tsx`](../src/components/SitePreloader.tsx) | Màn hình chờ lần đầu trong phiên (`sessionStorage` `lubu:preloader-seen`), sticker hoạt ảnh + bong bóng chat + `SakugaProgressBar`. Đợi sự kiện `load`, nên trang chủ hoãn bìa ngoài khung nhìn đầu tiên (`deferCover`) tới khi nó tắt. |
| `SakugaProgressBar` | [`src/components/SakugaProgressBar.tsx`](../src/components/SakugaProgressBar.tsx) | Thanh tiến trình Canvas anime VFX (mây cuộn, sỏi nảy, chữ SFX manga `gogo`/`don`, tia sáng). Dùng bởi `SitePreloader`. |
| `AuthDialog` | [`src/components/AuthDialog.tsx`](../src/components/AuthDialog.tsx) | Dialog đăng nhập, đăng ký OTP, xác thực OTP, bước nhập mã PIN và mascot tương tác. |
| `ProfileDialog` | [`src/components/ProfileDialog.tsx`](../src/components/ProfileDialog.tsx) | Dialog chỉnh sửa tên hiển thị và cắt/upload ảnh đại diện (`react-easy-crop`, giới hạn chọn ảnh 25MB, payload sau cắt `<= 2MB`). |
| `PostCard` | [`src/components/PostCard.tsx`](../src/components/PostCard.tsx) | Thẻ truyện tỉ lệ `4:5` (`compact`) hoặc `16:9` với `GlareHover`, HoverCard xem trước, badge trạng thái (`Đang dịch`/`Hoàn thành`/chương lẻ), che mờ ảnh, nút quản trị nhanh. |
| `GlareHover` | [`src/components/GlareHover.tsx`](../src/components/GlareHover.tsx), [`GlareHover.css`](../src/components/GlareHover.css) | Hiệu ứng ánh sáng lướt qua thẻ khi hover. Dùng trong `PostCard`. |
| `ReaderImage` | [`src/components/ReaderImage.tsx`](../src/components/ReaderImage.tsx) | Khung hiển thị từng trang truyện trong trình đọc: virtual windowing 2500px, auto-retry, chọn `ScrambledCanvas` hoặc `Image`. |
| `ScrambledCanvas` | [`src/components/ScrambledCanvas.tsx`](../src/components/ScrambledCanvas.tsx) | Giải xáo trộn lưới `8×8` lên `<canvas>`, khóa `toDataURL`/`toBlob`, overlay chống copy/kéo thả, dọn VRAM khi unmount. |
| `CreatePostForm` | [`src/components/CreatePostForm.tsx`](../src/components/CreatePostForm.tsx) | Dialog tạo truyện 2 bước + upload nhiều chương ngầm + giải nén `.zip` + kéo thả sắp xếp ảnh + dọn truyện nháp. |
| `EditPostForm` | [`src/components/EditPostForm.tsx`](../src/components/EditPostForm.tsx) | Dialog sửa truyện/chương, quản lý `accessType` từng chương, đồng bộ Drive (`/sync`), giải nén `.zip`, "Chuẩn hóa tên ảnh", optimistic locking. |
| `ShareDialog` | [`src/components/ShareDialog.tsx`](../src/components/ShareDialog.tsx) | Dialog quản lý công khai/hạn chế truyện, cấp/thu hồi quyền theo email (toàn truyện hoặc từng chương) và sidebar lịch sử người đọc. |
| `DeleteConfirmDialog` | [`src/components/DeleteConfirmDialog.tsx`](../src/components/DeleteConfirmDialog.tsx) | Dialog xác nhận xóa tái sử dụng cho bài viết, người dùng, tag, ảnh chương. |
| `MotionSpinnerOverlay` | [`src/components/MotionSpinnerOverlay.tsx`](../src/components/MotionSpinnerOverlay.tsx) | Lớp phủ spinner + checkmark mượt (Motion Prompt #070) dùng trong `ShareDialog`. |
| `TagPicker` | [`src/components/TagPicker.tsx`](../src/components/TagPicker.tsx) | Bộ chọn và nhập tag gợi ý theo danh sách tag có sẵn (`CreatePostForm`, `EditPostForm`). |
| `UserRoleSelect` | [`src/components/UserRoleSelect.tsx`](../src/components/UserRoleSelect.tsx) | Dropdown đổi vai trò `guest`/`user`/`admin` trong `UsersTab`. |
| `Pagination` | [`src/components/Pagination.tsx`](../src/components/Pagination.tsx) | Thanh phân trang dùng chung cho trang chủ, `/products` và các tab `/admin`. |
| `ThemeToggle` | [`src/components/ThemeToggle.tsx`](../src/components/ThemeToggle.tsx) | Nút chuyển Sáng/Tối (`next-themes`) kèm View Transitions API nếu trình duyệt hỗ trợ. |
| `ThumbnailBlurToggle` | [`src/components/ThumbnailBlurToggle.tsx`](../src/components/ThumbnailBlurToggle.tsx) | Select chọn chế độ che thumbnail (`Hiện ảnh` / `Làm mờ` / `Che kín`). |
| `TypewriterPlaceholder` | [`src/components/TypewriterPlaceholder.tsx`](../src/components/TypewriterPlaceholder.tsx) | Placeholder chữ chạy hiệu ứng máy đánh chữ dùng ở thanh tìm kiếm trang chủ và ô tin nhắn `/contact`. |
| `UploadProgressWidget` | [`src/components/UploadProgressWidget.tsx`](../src/components/UploadProgressWidget.tsx) | Widget nổi góc dưới phải hiển thị tiến trình nén & upload chương ngầm. |
| `GooeyToastProvider` | [`src/components/GooeyToastProvider.tsx`](../src/components/GooeyToastProvider.tsx) | Container thông báo toast (`motion/react`, không dùng gói `goey-toast`), được gọi thông qua helper [`notify`](../src/lib/notify.ts). |
| `ServiceWorkerRegistration` | [`src/components/ServiceWorkerRegistration.tsx`](../src/components/ServiceWorkerRegistration.tsx) | Đăng ký `/sw.js` khi load trang. |
| `DevToolsProtection` | [`src/components/DevToolsProtection.tsx`](../src/components/DevToolsProtection.tsx) | Chặn chuột phải và phím tắt DevTools (`F12`, `Ctrl+Shift+I/J/C`, `Ctrl+U`) trong môi trường `production`. |
| `DevPointerCaptureGuard` | [`src/components/DevPointerCaptureGuard.tsx`](../src/components/DevPointerCaptureGuard.tsx) | Vá lỗi `NotFoundError` của `releasePointerCapture` trong môi trường `development` (React Strict Mode / Base UI). |
| `AnimateIcon` & Primitives | [`AnimateIcon.tsx`](../src/components/animate-ui/icons/AnimateIcon.tsx), [`scroll-progress.tsx`](../src/components/animate-ui/primitives/animate/scroll-progress.tsx), [`slot.tsx`](../src/components/animate-ui/primitives/animate/slot.tsx) | Các icon có animation và primitive `ScrollProgress` / `Slot` dựa trên `motion/react`. |
| UI Primitives (Active) | [`button.tsx`](../src/components/ui/button.tsx), [`dialog.tsx`](../src/components/ui/dialog.tsx), [`input.tsx`](../src/components/ui/input.tsx), [`label.tsx`](../src/components/ui/label.tsx), [`select.tsx`](../src/components/ui/select.tsx), [`textarea.tsx`](../src/components/ui/textarea.tsx) | Các thành phần UI nền tảng (`@base-ui/react` / `radix-ui` / CVA) đang được sử dụng rộng rãi. |

### 4.2. Components Legacy / Hiện chưa sử dụng (Unused)

Các file sau tồn tại trong `src/components/` nhưng **không được import ở bất kỳ trang, component hay test nào** trong codebase hiện tại:

| File | Trạng thái | Ghi chú |
| :--- | :--- | :--- |
| [`src/components/PostDetail.tsx`](../src/components/PostDetail.tsx) | **Legacy / Unused** | Trình đọc dạng modal cũ (1 chương) — đã được thay thế hoàn toàn bởi trang đọc chuyên dụng [`/posts/[id]`](../src/app/posts/%5Bid%5D/PostDetailClient.tsx). |
| [`src/components/Sidebar.tsx`](../src/components/Sidebar.tsx) | **Unused** | Component Sidebar tổng quát (sử dụng biến CSS `--wukong-*`) hiện không được mount ở trang nào; `/admin` dùng `<aside>` riêng trong `AdminClient.tsx`. |
| [`src/components/Footer.tsx`](../src/components/Footer.tsx) | **Unused** | Footer cũ hiện không được render trong `layout.tsx` hoặc các trang con. |
| [`src/components/ui/card.tsx`](../src/components/ui/card.tsx) | **Unused** | UI primitive `Card` chưa được import ở file nào (các trang đang dùng thẻ `div` / `section` với class Tailwind trực tiếp). |
| [`src/components/ui/form.tsx`](../src/components/ui/form.tsx) | **Unused** | Wrapper `react-hook-form` UI primitive chưa được import ở file nào (các form đang quản lý state trực tiếp bằng React hooks + Zod ở API). |

---

## 5. Mô hình dữ liệu MongoDB / Mongoose (`src/models/*`)

Hệ thống sử dụng **10 Mongoose Models**:

| Model | File | Tên Collection | Các trường chính & Index / TTL | Quan hệ chính |
| :--- | :--- | :--- | :--- | :--- |
| `Post` | [`Post.ts`](../src/models/Post.ts) | `comics` | `title` (<=100), `description` (<=300), `tags[]`, `content`, `images[]`, `chapters[]` (`title`, `chapterNumber`, `content`, `images[]`, `translator`, `accessType`, `sharedWith[]`), `imageIds[]` (`select: false`, tự đồng bộ qua `pre('save')`), `author`, `translator`, `accessType` (`restricted`/`public`), `sharedWith[]`, `accessedUsers[]` (`readingTime`, `lastAccessedAt`). Index: `createdAt: -1`, `tags`, `accessType`, `sharedWith.email`, `accessedUsers.email`, `imageIds`. | Tham chiếu `User` qua `sharedWith.userId` và `accessedUsers.userId`; được `Bookmark` tham chiếu qua `postId`. |
| `User` | [`User.ts`](../src/models/User.ts) | `users` *(mặc định Mongoose)* | `email` (unique, lowercase), `password` (`select: false`), `name`, `avatar`, `role` (`guest`/`user`/`admin`), `isVerified`, `verificationCode` (`select: false`), `otpExpiresAt`, `verificationExpiresAt`, `verificationAttempts`. Partial TTL index `unverified_user_ttl_24h` (`expireAfterSeconds: 0`) cho `guest`/`user` chưa xác thực. | Tham chiếu logic bởi `Post` (`sharedWith`, `accessedUsers`), `Bookmark` (`userId`), `DonationInvoice` (`userId`). |
| `Bookmark` | [`Bookmark.ts`](../src/models/Bookmark.ts) | `bookmarks` *(mặc định Mongoose)* | `userId` (indexed), `postId` (ObjectId ref `Post`), `chapterIndex`, `currentPage`, `totalPages`. Unique compound index `{ userId: 1, postId: 1 }`. | Liên kết `User` và `Post` (1 bookmark cho mỗi user/truyện). |
| `Tag` | [`Tag.ts`](../src/models/Tag.ts) | `genres` | `name` (unique, trim, lowercase, <=30 ký tự), `createdAt`. | Đồng bộ tên tag sang mảng `Post.tags`. |
| `Role` | [`Role.ts`](../src/models/Role.ts) | `roles` | `name` (`guest`/`user`/`admin`, unique), `displayName`, `description`, `isDefault`. | Danh mục mô tả vai trò cho RBAC. |
| `Donation` | [`Donation.ts`](../src/models/Donation.ts) | `donations` *(mặc định Mongoose)* | `dedupeHash` (unique), `amount` (>=1), `note`, `description`, `invoiceCode` (indexed), `donorName`, `donorMessage`, `matchedKeyword`, `gateway`, `accountNumber`, `source` (`macrodroid`/`tasker`/`sepay`/`webhook`), `transactionTimeText`, `telegramSent`, `receivedAt` (indexed). | Liên kết với `DonationInvoice` qua `invoiceCode` và `DonationInvoice.donationId`. |
| `DonationInvoice` | [`DonationInvoice.ts`](../src/models/DonationInvoice.ts) | `donationinvoices` *(mặc định Mongoose)* | `code` (`STxxxxxx`, unique, uppercase), `accessTokenHash`, `donorName`, `donorMessage`, `userId` (indexed), `amount`, `transferContent`, `status` (`pending`/`paid`, indexed), `paidAmount`, `paidAt`, `donationId` (ref `Donation`), `expiresAt`. TTL index `expireAfterSeconds: 0` trên `expiresAt` (tự xóa hóa đơn `pending` sau 72h; bị `$unset` khi `paid`). | Liên kết với `Donation` qua `donationId` và `User` qua `userId` (tùy chọn). |
| `DeletedAccount` | [`DeletedAccount.ts`](../src/models/DeletedAccount.ts) | `deleted_users` | `originalUserId` (indexed), `email` (indexed), `name`, `role`, `verificationExpiresAt`, `deletionReason` (`unverified_expired_24h`), `deletionTrigger` (`login`/`verify`/`system`), `deletedAt` (indexed). | Lưu trữ bản ghi `User` chưa xác thực quá hạn 24h trước khi bị xóa. |
| `RateLimit` | [`RateLimit.ts`](../src/models/RateLimit.ts) | `api_rate_limits` | `ip` (unique, thực tế lưu rate-limit key như `pwd:login:...`, `site-pin:...`), `attempts`, `lockUntil`, `createdAt` (`expires: 86400` — tự xóa sau 24h). | Fallback lưu trữ bộ đếm chống brute-force khi Redis không khả dụng. |
| `RevokedToken` | [`RevokedToken.ts`](../src/models/RevokedToken.ts) | `revoked_tokens` | `tokenHash` (unique), `expiresAt` (TTL index `expireAfterSeconds: 0`). | Danh sách đen JWT bền vững đồng hành cùng Redis blacklist. |
