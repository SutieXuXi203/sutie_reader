# 🎨 Hệ Thống Thiết Kế & Quy Chuẩn Giao Diện (`UI_DESIGN_SYSTEM.md`)

Tài liệu đặc tả hệ thống thiết kế thực tế đang triển khai trong `src/app/globals.css`, `src/app/layout.tsx`, `components.json`, `src/providers/ThemeProvider.tsx`, `src/components/PostCard.tsx`, `src/app/posts/[id]/PostDetailClient.tsx`, `src/components/ReaderImage.tsx`, `src/components/ScrambledCanvas.tsx`, `src/components/GooeyToastProvider.tsx` và `src/lib/notify.ts`.

---

## 1. Bảng Màu OKLCH & Dark/Light Mode (`next-themes`)

- **Quản lý theme**: `src/providers/ThemeProvider.tsx` bọc `<ThemeProvider attribute="class" defaultTheme="dark">`. `<html>` gắn `suppressHydrationWarning`.
- **Tailwind CSS v4**: `src/app/globals.css` khai báo `@custom-variant dark (&:is(.dark *));` và ánh xạ biến qua `@theme inline`.
- **Hiệu ứng chuyển theme**: `src/components/ThemeToggle.tsx` dùng View Transitions API (`::view-transition-new(root)`) phóng tròn từ tâm nút Sun/Moon (260ms, `cubic-bezier(0.16, 1, 0.3, 1)`), đồng bộ DOM class qua `flushSync` và tự động tắt hiệu ứng khi `prefers-reduced-motion: reduce`.

### Bảng Token Màu Thực Tế (`src/app/globals.css`)

| Token CSS | Light Mode (`:root`) | Dark Mode (`.dark`) | Vai trò |
| :--- | :--- | :--- | :--- |
| `--background` | `oklch(1 0 0)` | `oklch(0.145 0 0)` | Nền trang chính |
| `--foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` | Chữ chính |
| `--card` / `--popover` | `oklch(1 0 0)` | `oklch(0.205 0 0)` | Nền thẻ truyện, popover, dialog |
| `--primary` | `oklch(0.205 0 0)` | `oklch(0.922 0 0)` | Màu nhấn hành động chính |
| `--primary-foreground` | `oklch(0.985 0 0)` | `oklch(0.205 0 0)` | Chữ trên nền `--primary` |
| `--secondary` / `--muted` / `--accent` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` | Nền phụ, nút phụ, trạng thái hover |
| `--muted-foreground` | `oklch(0.556 0 0)` | `oklch(0.708 0 0)` | Chữ phụ, mô tả, metadata |
| `--destructive` | `oklch(0.577 0.245 27.325)` | `oklch(0.704 0.191 22.216)` | Cảnh báo, xóa, lỗi, 18+ |
| `--border` | `oklch(0.922 0 0)` | `oklch(0.26 0 0)` | Viền thẻ, thanh điều hướng |
| `--input` | `oklch(0.922 0 0)` | `oklch(0.28 0 0)` | Viền ô nhập liệu |
| `--ring` | `oklch(0.708 0 0)` | `oklch(0.556 0 0)` | Vòng focus `:focus-visible` |

- **Bo góc mặc định**: `--radius: 0.5rem` (`8px`), đồng bộ `--radius-xs` đến `--radius-4xl` = `8px` trong `@theme inline` (tạo cảm giác tối giản Apple Minimalist).
- **Nền Gravity Stars toàn site**: `src/app/layout.tsx` dựng lớp nền cố định `fixed inset-0 z-0 pointer-events-none` sử dụng `GravityStarsBackground` (`src/components/animate-ui/backgrounds/gravity-stars.tsx`, tự đổi màu sao theo Light/Dark, tạm dừng khi ẩn tab hoặc bật `prefers-reduced-motion`, tương tác con trỏ qua `globalPointer` thụ động; trên màn hình nhỏ/cảm ứng vẽ lại 30 lần/giây với tốc độ trôi không đổi) phủ gradient đáy nhẹ.

---

## 2. Hệ Thống Typography & Local Fonts (`public/fonts/`)

1. **SF Pro Display (`--font-sans`)**:
   - Nạp bằng `next/font/local` trong `src/app/layout.tsx` với 3 trọng số thực dùng đã subset Latin + tiếng Việt dạng WOFF2:
     - `SFPRODISPLAYREGULAR.woff2` (`400`)
     - `SFPRODISPLAYMEDIUM.woff2` (`500`)
     - `SFPRODISPLAYBOLD.woff2` (`700`)
   - Gắn class `sfPro.variable` lên `<html>` và `<body>`, `display: "swap"`.
2. **UTM Cookies (`@font-face` trong `globals.css`)**:
   - Nạp từ `/fonts/UTM-Cookies.woff2` với `font-display: swap`.
   - Chỉ dùng cho wordmark thương hiệu `.sutie-logo-effect` trong `SiteNav.tsx` (chữ trắng viền đen `2.8px`, đổ bóng cứng đổi màu theo Light/Dark) và chữ bong bóng chat trong `SitePreloader.tsx`.

---

## 3. Kiến Trúc Component & Pattern Cốt Lõi

### 3.1 UI Primitives (`components.json` & `@base-ui/react`)
- `components.json`: dùng style `base-vega`, `rsc: true`, `iconLibrary: "lucide"`, aliases `@/components`, `@/components/ui`, `@/lib`, `@/hooks`, và registry `@animate-ui`.
- Các primitives trong `src/components/ui/` (`button.tsx`, `dialog.tsx`, `input.tsx`, `select.tsx`...) xây dựng trên **`@base-ui/react`** (`@base-ui/react/button`, `@base-ui/react/dialog`, `@base-ui/react/input`, `@base-ui/react/select`):
  - `Dialog` (`src/components/ui/dialog.tsx`): mặc định `disablePointerDismissal = true` (bấm ra ngoài backdrop không làm đóng dialog mất dữ liệu form đang nhập; vẫn đóng bằng nút đóng hoặc phím `Escape`), có `data-lenis-prevent=""` để vùng cuộn trong modal không bị Lenis smooth scroll chặn.
  - `Select` (`src/components/ui/select.tsx`): triển khai theo spec Motion Prompt #053 (mở `150ms easeOut`, đóng `100ms easeInOut`, xoay chevron `180deg`).
  - `radix-ui` chỉ dùng chọn lọc ở vài widget như `HoverCard` trong `PostCard.tsx` (`RemainingTagsBadge`).
  - Icons dùng `lucide-react` kết hợp wrapper hoạt ảnh `src/components/animate-ui/icons/AnimateIcon.tsx`.

### 3.2 Thẻ Truyện `PostCard` (`src/components/PostCard.tsx`)
- **Tỉ lệ khung bìa & Skeleton**:
  - Skeleton tổng quát trong `src/app/loading.tsx` dùng lưới bìa truyện tỉ lệ **`aspect-[3/4]`** (thẻ truyện đứng cổ điển).
  - Trong `PostCard.tsx`, chế độ lưới chính (`compact` trên Home và `/products`) dùng **`aspect-[4/5]`** kèm `object-cover object-top` để giữ cân đối phần đầu nhân vật, còn chế độ không compact mặc định dùng **`aspect-[16/9]`**.
- **Pattern Stretched Link & Nút anh em (TUYỆT ĐỐI KHÔNG lồng `<button>` trong `<a>`)**:
  - `<article className="... relative">` chứa `<Link href={postDetailHref} prefetch={false} className="... after:content-[''] after:absolute after:inset-0 after:z-0">` đặt ở tiêu đề `<h3>`.
  - Lớp phủ `after:inset-0` giúp toàn bộ thẻ bấm được để mở truyện, trong khi các nút anh em (tag chips, nút `+N` mở `HoverCard`, nút Chia sẻ / Sửa / Xóa, nút Tải lại ảnh, nút mở khóa bìa `18+`) đều đặt **`relative z-10`** và gọi `e.preventDefault(); e.stopPropagation();`.
- **Hiển thị bìa & Bảo vệ nội dung**:
  - Hỗ trợ `ScrambledCanvas` nếu URL ảnh bìa không mang `thumb=1` mà có scramble params; bình thường dùng `<Image ... unoptimized />` với auto-retry (2 lần) và nút tải lại thủ công.
  - Tích hợp `ThumbnailBlurProvider` (`blur` làm mờ CSS khi chưa hover; `cover` phủ `/blurImg/blur.png`).
  - Nhãn góc trên ảnh bìa (`z-[6]`): badge tiến độ/quyền đọc (`resolveThumbnailLeftBadge`: `partial`, `ongoing`, `complete`) và badge trạng thái (`Công khai` / `Hạn chế`).
  - Nội dung `18+`: che nút phủ `z-10` yêu cầu xác nhận qua portal dialog (`role="dialog"`, `aria-modal="true"`, hỗ trợ `Escape`, tự khóa lại sau 5 giây).

### 3.3 Trình Đọc Webtoon (`PostDetailClient.tsx`, `ReaderImage.tsx`, `ScrambledCanvas.tsx`)
- **Bố cục Webtoon cuộn dọc**:
  - Các trang ảnh xếp dọc liên tục trong `<main id="main-content">` (`max-w-5xl`, `gap-[4px]`).
  - Tải ảnh lười theo chương (`GET /api/posts/[id]?lite=1` + `GET /api/posts/[id]/chapters/[chapterNumber]`), tự tải trước chương kế tiếp ngay sau khi chương hiện tại tải xong.
- **Virtual Windowing & Khử nhiễu VRAM (`ReaderImage.tsx`)**:
  - Dùng `IntersectionObserver` với `rootMargin: '2500px 0px 2500px 0px'` để chỉ mount `<ScrambledCanvas>` / `<Image>` gần viewport, tự giải phóng VRAM khi cuộn xa (tránh crash iOS Safari với chương hàng trăm trang).
  - Tự retry tối đa 3 lần khi lỗi mạng và hiển thị UI tải lại từng trang khi quá giới hạn.
- **Canvas giải xáo trộn (`ScrambledCanvas.tsx`)**:
  - Khôi phục lưới 8×8 từ `generateTilePermutation` (Mulberry32 PRNG) với `ctx.imageSmoothingEnabled = false` để tránh lem biên tile.
  - Ghi đè `canvas.toDataURL` và `canvas.toBlob` để chống công cụ cào ảnh, đặt lớp phủ trong suốt `z-10` chặn `onContextMenu` và `onDragStart`, giải phóng VRAM (`canvas.width = 0; canvas.height = 0`) khi unmount.
- **Thanh điều khiển đọc truyện (`PostDetailClient.tsx`)**:
  - Top bar (`createPortal`, `z-40`), thanh tiến độ đáy (`z-40`), thanh điều khiển nổi đáy (`z-40`) tự ẩn sau thời gian không tương tác (trừ khi chuột đang hover/touch hoặc menu chọn chương/cài đặt đang mở).
  - Hỗ trợ phím tắt: `Space` (bật/tắt tự cuộn), `ArrowLeft` / `ArrowRight` (chuyển chương, tự bỏ qua khi đang mở dialog hoặc đang focus vào input/button/option).
  - Chế độ **Màu ấm** (lớp phủ sepia `#f4ecd8` `z-30` `mix-blend-multiply`), tự động cuộn (`scroll`) hoặc lật trang (`flip`) với tốc độ `0.25x`–`2x`, tự lưu & khôi phục bookmark (`saveBookmarkAction`).

### 3.4 Thông Báo Toast: BẮT BUỘC Dùng `@/lib/notify` + `GooeyToastProvider`
- **Luật cứng**: Mọi thông báo toast phải gọi qua `notify` từ **`@/lib/notify`** (`notify.success`, `notify.error`, `notify.info`, `notify.warning`, `notify.show`, `notify.promise`, `notify.dismiss`). **Tuyệt đối không** import hoặc gọi trực tiếp gói `goey-toast` (gói này không còn được render trực tiếp trong UI).
- `src/components/GooeyToastProvider.tsx`:
  - Render 1 toast tại một thời điểm qua `createPortal(..., document.body)` ở `z-[999999999]` (`top: calc(env(safe-area-inset-top) + 72px)`).
  - Dùng `role="alert"` + `aria-live="assertive"` cho `error`/`warning`, `role="status"` + `aria-live="polite"` cho các loại còn lại.
  - Hỗ trợ tạm dừng thanh tiến trình khi hover, vuốt lên/ngang để đóng, phím `Escape` để đóng, và tôn trọng `useReducedMotion()`.

---

## 4. Quy Chuẩn Accessibility (A11y) & Z-Index Layering

### Checklist Bắt Buộc Khi Viết UI:
1. **Focus Outline rõ ràng**: `globals.css` tắt outline khi click chuột (`:focus:not(:focus-visible)`) và giữ viền focus 2px theo `--ring` khi điều hướng bàn phím (`:focus-visible`). Không xóa `focus-visible` trên component tương tác.
2. **Skip Link & Landmarks**:
   - `src/app/layout.tsx` có skip link `<a href="#main-content" className="sr-only focus:not-sr-only ... focus:z-[100]">`.
   - Các trang chính phải có `<main id="main-content">` (`HomeClient`, `ProductsClient`, `ContactPage`, `PostDetailClient`; `AdminClient` dùng `<main>`) và một `<h1>` ngữ nghĩa rõ ràng.
3. **Dialog & Popover**:
   - Mọi modal phải có `role="dialog"`, `aria-modal="true"`, tiêu đề liên kết (`DialogTitle` / `aria-labelledby`), đóng được bằng phím `Escape` và giữ `data-lenis-prevent` nếu có nội dung cuộn.
4. **Kích thước vùng bấm (Hit Target)**:
   - Tối thiểu `24×24px` (`min-w-6 min-h-6` ở các nút icon/tag dạng `compact` trong `PostCard`), khuyến nghị `32×32px`–`40×40px` (`h-8`, `h-9`, `min-w-8 min-h-8`) cho nút điều khiển chính.
   - CSS mobile (`max-width: 768px`) áp `touch-action: manipulation` để loại bỏ độ trễ 300ms khi chạm.
5. **Reduced Motion**:
   - `src/app/globals.css` có khối `@media (prefers-reduced-motion: reduce)` vô hiệu hóa animation trang trí; `GooeyToastProvider` dùng `useReducedMotion()`; `ThemeToggle` bỏ qua View Transition khi bật giảm chuyển động.

### Phân Tầng Z-Index (Không Đè Modal `z-50` & Toast)

| Lớp `z-index` | Thành phần sử dụng |
| :--- | :--- |
| `z-0` | Nền lưới chấm/ô cố định (`layout.tsx`) & pseudo stretched link (`PostCard`) |
| `z-[4]`–`z-[6]` | Lớp che thumbnail `cover`, badge trên thumbnail (`PostCard`, `HomeClient`) |
| `z-10` | Khung nội dung chính (`layout.tsx`), nút/tag anh em trong `PostCard`, lớp chống chuột phải trên `ScrambledCanvas` |
| `z-30` | Lớp phủ bảo vệ mắt (`PostDetailClient`), sticky header trong `AdminClient` |
| `z-40` | Thanh top/bottom/progress trình đọc (`PostDetailClient`), mobile drawer (`SiteNav`), màn hình khóa trang chủ (`HomeClient`) |
| `z-50` | `SiteNav` header, `DialogOverlay`/`DialogContent`, `SelectContent`, `HoverCard.Content`, `Sidebar`, menu chọn chương & cài đặt |
| `z-[100]` | Skip link khi focus (`layout.tsx`) |
| `z-[9999]`–`z-[10000]` | `UploadProgressWidget` (`z-[9999]`), portal xác nhận 18+ (`PostCard`, `z-[10000]`) |
| `z-[99999]` | `SitePreloader` lúc khởi động |
| `z-[999999999]` | `GooeyToastProvider` (luôn nổi trên cùng) |

> **Nguyên tắc**: Mọi popover, dropdown, tooltip hoặc nút nổi trong trang thường **phải giữ `z-index <= 50`** (hoặc `z-10` bên trong card) để không bao giờ đè lên modal (`z-50`) hoặc toast hệ thống.

---

## 5. Các Trạng Thái Hệ Thống (System States)

- **Skeleton Loader**:
  - `src/app/loading.tsx`: Skeleton search bar, tag pills và lưới 12 thẻ `aspect-[3/4]` có `animate-pulse`.
  - `HomeClient.tsx` & `ProductsClient.tsx`: lưới 6 ô skeleton `h-56 sm:h-64` trong lúc tải danh sách.
  - `ReaderImage.tsx` & `ScrambledCanvas.tsx`: khung chờ giữ đúng tỉ lệ trang bằng CSS `aspect-ratio` (mặc định `1200 / 1800`, sau khi tải dùng kích thước thật) và hiển thị `"Đang tải trang N…"`. **Không** đổi về chiều cao cố định: ảnh hiện ra sẽ đẩy nội dung (CLS).
- **Empty State**:
  - Danh sách truyện rỗng hoặc không khớp bộ lọc (`HomeClient.tsx`, `ProductsClient.tsx`), chương chưa có ảnh (`PostDetailClient.tsx`).
- **Error & 404 States**:
  - `src/app/not-found.tsx`: Trang 404 tối giản với nút về trang chủ `/` và báo lỗi `/contact`.
  - `src/app/error.tsx` & `src/app/global-error.tsx`: Bắt lỗi React runtime, tự động `POST /api/telegram/log` báo Telegram Bot và hiển thị nút `Thử lại`.
  - Lỗi tải từng ảnh (`PostCard.tsx`, `ReaderImage.tsx`, `ScrambledCanvas.tsx`): tự retry rồi hiển thị nút tải lại thủ công.
- **Auth, Lock & PIN Gate States**:
  - `HomeClient.tsx`: màn hình khóa yêu cầu mở `AuthDialog` khi chưa đăng nhập.
  - `PostDetailClient.tsx`: màn hình yêu cầu đăng nhập, màn hình chưa được cấp quyền truy cập truyện/chương bị khóa (`lockReason`), và màn hình xác nhận `18+`.
  - `src/app/unlock/page.tsx`: màn hình nhập mã PIN 6 chữ số (1 input ẩn `inputMode="numeric"` đồng bộ 6 ô hiển thị + hiệu ứng rung khi sai).
