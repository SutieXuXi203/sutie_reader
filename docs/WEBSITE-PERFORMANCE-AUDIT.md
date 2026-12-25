# Báo Cáo Kiểm Toán Hiệu Suất Website — Sutie Reader (`project-su.vercel.app`)

- **Ngày thực hiện:** `2026-12-23`
- **URL Production:** `https://project-su.vercel.app` (deployment `dpl_AQ37gu3CEG1zzJUBeMbsaztJSBmk`, trạng thái `Ready`, Node.js `26.x`, Next.js `16.4.6` Turbopack, React `19.2.3`, Tailwind CSS v4)
- **Phạm vi đo thực tế (Google Lighthouse CLI — Chrome Headless + `curl` + Vercel CLI + phân tích mã nguồn & build `.next/`):**
  - 4 trang công khai không cần đăng nhập (10 lượt chạy Lighthouse): `/` (2 Desktop + 2 Mobile), `/donate`, `/contact`, `/unlock` (mỗi trang 1 Desktop + 1 Mobile).
  - Đo HTTP TTFB & header trực tiếp từ Việt Nam qua `curl` (2 lượt/URL, tổng 6 URL gồm `/`, `/donate`, `/contact`, `/unlock`, `/robots.txt`, `/sitemap.xml`).
  - Phân tích static build (`.next/static`), tài nguyên `public/`, dependencies (`package.json`), và nhật ký **Vercel function-invocations** thu thập cùng ngày cho các luồng cần đăng nhập (`/api/posts`, `/api/tags`, `/api/bookmarks`, `/api/image/[id]`, `/api/posts/[id]/chapters`).
- **Lưu ý tính trung thực số liệu:**
  - Chưa có dữ liệu **CrUX (Field INP)** nên cột **INP** ghi rõ chưa đo được ngoài thực địa và cung cấp **TBT (Total Blocking Time — chỉ số lab proxy chính thức của Google cho INP)** cùng **Max Potential FID**.
  - Các trang yêu cầu đăng nhập (`/`, phiên đã đăng nhập, `/posts/[id]` nội dung đầy đủ, `/admin`, `/products`) không thể chạy Lighthouse công khai mà không vượt kiểm soát truy cập; chúng được đánh giá qua **mã nguồn + số liệu invocation thực tế từ Vercel**.
  - Không có mã nguồn ứng dụng nào bị chỉnh sửa trong quá trình Audit.

---

### I. Executive Summary

- **Đánh giá tổng quan:** Hiệu suất trên **Desktop rất tốt (`99–100`)**, **Best Practices đạt `100/100`**, **CLS = `0`** trên cả 4 trang công khai. Tuy nhiên hiệu suất trên **Mobile tụt mạnh xuống `67–89`** (riêng `/unlock`, `/contact`, `/donate` chỉ đạt **`67–71`** — mức trung bình/kém theo chuẩn Google) kèm **TBT rất cao (`440–840 ms`)**, **LCP chậm (`2.6–4.0 s` ở 3/4 trang)**, **Speed Index tới `6.2 s` trên `/donate`**, và **TTFB thực tế từ Việt Nam khá cao (`437–479 ms` warm, `1.81–2.78 s` cold start)** do Vercel Serverless đặt tại **`iad1` (US East)** trong khi người dùng ở Việt Nam đi qua edge **`hkg1`**.
- **Những vấn đề nghiêm trọng nhất:**
  1. **`SitePreloader` chặn render toàn màn hình và trở thành phần tử LCP trên cả 4 trang**, buộc Mobile chờ `1.2s+`, `window.load`, `fonts.ready`, `SakugaProgressBar` (canvas 779 dòng); đồng thời luôn nằm trong root JS bundle.
  2. **Main-thread Mobile quá tải (`4.2–5.7 s`, TBT `440–840 ms`)**: 2 root chunk (`0k64y177pawmq.js` + `3kxyayonbsdnp.js`) gộp `motion`, `GravityStarsBackground` (canvas 70 sao kèm `ctx.shadowBlur` chạy 60fps trên mọi trang), `SakugaProgressBar` và `ui-primitives`.
  3. **`/logo.png` (`292.9 KB`) bị tải ở mọi trang dù không hiển thị**, chiếm tới **29–31% tổng dung lượng trang** (`935–1,009 KB`).
  4. **Vercel region `iad1` gây trễ mạng xuyên Thái Bình Dương (`+300–340 ms`/request)** + `RootLayout` gọi `getCurrentUser()` khiến **mọi route kể cả `/contact`, `/unlock`, `/donate` bị ép dynamic (`no-store`)**, mất hoàn toàn **bfcache (`0`)**.
  5. **Cloudflare Worker fallback + xử lý ảnh `sharp` trên CPU serverless** khiến các request ảnh có lúc kéo dài `2.86–7.42 s` (nhật ký thực tế cùng ngày).
- **Mức độ ưu tiên:** Ưu tiên xử lý nhóm **P0** trước (preloader/LCP, `GravityStarsBackground` trên mobile & reader, region `iad1 -> sin1/hkg1`, `/logo.png`), tiếp đến **P1** (cache `public/`, bfcache/tách `getCurrentUser` khỏi route tĩnh, tối ưu `PostCard`/`ReaderImage`, loại 3 dependency thừa, dọn `7.34 MB` file rác `public/`), và **P2** (font WOFF2 cho `UTM-Cookies`, legacy JS polyfills, phân trang `/api/posts`, `React.cache` ở `posts/[id]`).

---

### II. Performance Score

#### 1. Bảng tổng hợp Desktop vs Mobile (Lighthouse — giá trị trung vị/phạm vi trên 4 trang công khai)

| Metric | Desktop | Mobile | Assessment |
|---|---|---|---|
| **Performance Score** | **99 – 100** | **67 – 89** | Desktop Tốt; Mobile Cần cải thiện / Kém (`/unlock`: 67, `/contact`: 70, `/donate`: 71) |
| **FCP** | **0.3 s** | **1.1 s** | Tốt (ngưỡng Good ≤ 1.8 s) |
| **LCP** | **0.4 – 0.8 s** | **1.5 – 4.0 s** | Desktop Tốt; Mobile Kém trên `/contact` (4.0 s), `/unlock` (3.9 s), Cần cải thiện trên `/donate` (2.6 s) (ngưỡng Good ≤ 2.5 s) |
| **INP** | *Chưa có CrUX* (Lab: TBT **10–30 ms**, Max FID **60–80 ms**) | *Chưa có CrUX* (Lab: TBT **440–840 ms**, Max FID **230–470 ms**) | Desktop Tốt; Mobile **Rủi ro INP Kém** (TBT vượt xa ngưỡng Good ≤ 200 ms) |
| **CLS** | **0** | **0** | Tốt (ngưỡng Good ≤ 0.1) — *chưa đo luồng đọc truyện `/posts/[id]` (có rủi ro nhảy layout ảnh)* |
| **TTFB** | LH: **30 ms** · `curl` VN: **0.44–0.48 s** warm / **1.81–2.78 s** cold | LH: **30–40 ms** · `curl` VN: **0.44–0.48 s** warm / **1.81–2.78 s** cold | Theo `curl` thực tế từ VN: Cần cải thiện (warm) / Kém (cold) (ngưỡng Good ≤ 0.8 s) |
| **Speed Index** | **1.1 – 1.2 s** | **2.9 – 6.2 s** | Desktop Tốt; Mobile **Kém** trên `/donate` (6.2 s), Cần cải thiện trên các trang còn lại (ngưỡng Good ≤ 3.4 s) |

> **Giải thích chênh lệch TTFB:** Lighthouse đo cục bộ trả `30–40 ms` trên kết nối keep-alive tới edge Vercel, trong khi đo `curl` độc lập từ Việt Nam (TLS + RTT thực tế tới `iad1` sau `hkg1`) ghi nhận `437–479 ms` (warm) và `1.81–2.78 s` (cold).

#### 2. Chi tiết từng trang công khai (10 lượt chạy Lighthouse)

| Trang & Lần đo | Perf | Best Practices | FCP | LCP | TBT | CLS | Speed Index | Main-Thread | Total Size | Requests |
|---|---|---|---|---|---|---|---|---|---|---|
| `/` Desktop #1 | 99 | 100 | 0.3 s | 0.5 s | 20 ms | 0 | 1.2 s | 1.7 s | 1,015.9 KB | 42 |
| `/` Desktop #2 | 99 | 100 | 0.3 s | 0.8 s | 10 ms | 0 | 1.1 s | 1.1 s | 1,007.6 KB | 40 |
| `/` Mobile #1 | 89 | 100 | 1.1 s | 1.5 s | 440 ms | 0 | 2.9 s | 4.7 s | 1,007.5 KB | 40 |
| `/` Mobile #2 | 87 | 100 | 1.1 s | 1.6 s | 460 ms | 0 | 3.4 s | 4.2 s | 1,008.0 KB | 41 |
| `/donate` Desktop | 99 | 100 | 0.3 s | 0.4 s | 10 ms | 0 | 1.2 s | 1.3 s | 987.1 KB | 43 |
| `/donate` Mobile | **71** | 100 | 1.1 s | 2.6 s | **840 ms** | 0 | **6.2 s** | **5.7 s** | 987.1 KB | 43 |
| `/contact` Desktop | 99 | 100 | 0.3 s | 0.8 s | 30 ms | 0 | 1.1 s | 1.3 s | 959.8 KB | 39 |
| `/contact` Mobile | **70** | 100 | 1.1 s | **4.0 s** | **620 ms** | 0 | 3.6 s | 5.0 s | 959.7 KB | 39 |
| `/unlock` Desktop | 100 | 100 | 0.3 s | 0.5 s | 20 ms | 0 | 1.1 s | 1.1 s | 942.6 KB | 35 |
| `/unlock` Mobile | **67** | 100 | 1.1 s | **3.9 s** | **800 ms** | 0 | 3.8 s | 5.0 s | 942.3 KB | 35 |

> *Ghi chú:* Trang chủ `/` ở trên là trạng thái **chưa đăng nhập** (hiển thị `AuthDialog` fullscreen thay vì danh sách truyện và bookmarks), do đó chi phí thực tế khi đã đăng nhập sẽ cao hơn.

#### 3. Đo lường `curl` HTTP thực tế từ Việt Nam & Vercel Invocations

| Endpoint / Route | Nguồn đo | TTFB / Duration | Trạng thái Cache / Region |
|---|---|---|---|
| `GET /` | `curl` VN | Cold `2.778 s` (total `7.765 s`) · Warm `0.469 s` | `MISS`, `no-store`, `br` (`9,190 B` / `8,402 B`) |
| `GET /donate` | `curl` VN | Cold `1.805 s` · Warm `0.465 s` | `MISS`, `no-store`, `br` (`11,542 B`) |
| `GET /contact` | `curl` VN | Run1 `0.479 s` · Run2 `0.458 s` | `MISS`, `no-store`, `br` (`10,183 B`) |
| `GET /unlock` | `curl` VN | Run1 `0.451 s` · Run2 `0.437 s` | `MISS`, `no-store`, `br` (`9,521 B`) |
| `GET /robots.txt` | `curl` VN | Cold `0.495 s` · Warm **`0.142 s`** | **`HIT`** (`158 B`) |
| `GET /sitemap.xml` | `curl` VN | Cold `0.374 s` · Warm **`0.135 s`** | **`HIT`**, `br` (`515 B`) |
| `GET /api/posts` | Vercel Invocations (`2026-12-23`) | `1,828 – 6,891 ms` (cold/warm) | `iad1` ← edge `hkg1`, peak `244–344 MB` |
| `GET /api/tags` | Vercel Invocations (`2026-12-23`) | `4,726 ms` | `iad1` ← edge `hkg1` |
| `GET /api/bookmarks` | Vercel Invocations (`2026-12-23`) | `3,026 ms` | `iad1` ← edge `hkg1` |
| `GET /api/image/*.webp` | Vercel Invocations (`2026-12-23`) | Hot `427–2,515 ms` · Cold `2,857–3,957 ms` · Worker fallback `5,537–7,419 ms` | `iad1` ← edge `hkg1`, peak `242–347 MB` |
| `POST /api/posts/[id]/chapters` | Vercel Invocations (`2026-12-23`) | `5,361 ms` | `iad1` ← edge `hkg1` |
| `DELETE /api/posts/[id]` | Vercel Invocations (`2026-12-23`) | `6,750 ms` | `iad1` ← edge `hkg1`, peak `366 MB` |

---

### III. Performance Issues

#### 1. `SitePreloader` chặn hiển thị ban đầu, chiếm LCP và nhúng `SakugaProgressBar` vào root bundle
- **Vị trí:** [src/app/layout.tsx](../src/app/layout.tsx), [src/components/SitePreloader.tsx](../src/components/SitePreloader.tsx), [src/components/SakugaProgressBar.tsx](../src/components/SakugaProgressBar.tsx) (`779` dòng, `32.6 KB` source), [src/app/HomeClient.tsx](../src/app/HomeClient.tsx)
- **Nguyên nhân:** `SitePreloader` được import tĩnh trong `RootLayout`, khởi tạo `isMounted = true` ngay cả khi đã có `sessionStorage['lubu:preloader-seen']` (chỉ ẩn sau hydration trong `useEffect` + `rAF`), khóa cuộn `document.body.style.overflow = 'hidden'`, ép `minDuration = 1200ms` và chờ `window.load` + `document.fonts.ready` + `!isAuthLoading` + canvas `SakugaProgressBar` hoàn tất (+ tối đa `2000ms` safety). Ở `HomeClient.tsx`, `AuthDialog` còn bị chặn mở đến khi `isPreloading === false`.
- **Mức độ ảnh hưởng:** **Nghiêm trọng (P0)** — ảnh hưởng trực tiếp LCP, Speed Index, TBT và trải nghiệm tải đầu/tải lại trên mọi trang.
- **Bằng chứng đo lường:**
  - Lighthouse xác nhận phần tử LCP trên cả 4 trang đều là ảnh bên trong `SitePreloader` (`sticker_vuive.webp` / `bubble_chat.webp`): `/contact` Mobile **LCP `4.0 s`**, `/unlock` Mobile **LCP `3.9 s`**, `/donate` Mobile **LCP `2.6 s` / SI `6.2 s`**.
  - Chunk `3kxyayonbsdnp.js` (`177.5 KB` raw / `64.6 KB` br) chứa đồng thời `SitePreloader`, `SakugaProgressBar`, `GravityStars`, `motion` và `ui-primitives`, tiêu tốn `631–1,931 ms` bootup trên Mobile.
  - `bubble_chat.webp` bị request lặp lại do `new window.Image()` preload song song với `<Image>` (`31.5 KB` + `0.1 KB` trong trace `/donate`).
- **Giải pháp đề xuất:**
  - Chuyển `SitePreloader` sang chỉ render ở lần truy cập đầu bằng cờ client/cookie (không che nội dung khi reload hoặc vào sâu `/posts/[id]`, `/donate`, `/contact`, `/unlock`).
  - Dynamic import (`next/dynamic`) cho `SakugaProgressBar` và loại bỏ `minDuration = 1200ms` cứng + vòng `setInterval(45ms)`; bỏ `new window.Image()` trùng URL với `<Image priority>`.

#### 2. `GravityStarsBackground` chạy Canvas 2D + `ctx.shadowBlur` liên tục 60fps trên mọi trang
- **Vị trí:** [src/app/layout.tsx](../src/app/layout.tsx), [src/components/animate-ui/backgrounds/gravity-stars.tsx](../src/components/animate-ui/backgrounds/gravity-stars.tsx)
- **Nguyên nhân:** Mount cố định toàn màn hình trên mọi route (kể cả trình đọc truyện `/posts/[id]`, `/admin`, `/unlock`, `/contact`, `/donate`). Vòng `requestAnimationFrame` vẽ `70` ngôi sao mỗi frame trên canvas `dpr <= 2` và đặt `ctx.shadowBlur = glowIntensity * (p.glowMultiplier || 1) * 2` (tới `16–48px` Gaussian blur phần mềm cho từng ngôi sao). Ngoài ra listener `pointermove` toàn `window` gọi `canvas.getBoundingClientRect()` trên mỗi sự kiện di chuột.
- **Mức độ ảnh hưởng:** **Nghiêm trọng (P0)** — làm nóng máy, tốn pin, tăng Main-Thread/GPU work trên Mobile và cạnh tranh compositor khi cuộn truyện hoặc kết hợp với `17` vị trí `backdrop-blur`.
- **Bằng chứng đo lường:**
  - Lighthouse Mobile ghi nhận `Other` (rendering/compositing/idle work) rất cao: `1,311 – 1,893 ms`, `Style & Layout`: `483 – 768 ms`, `Rendering`: `120 – 209 ms` dù các trang `/unlock`, `/contact`, `/donate` có DOM rất nhỏ.
  - Kết hợp với 3 orb `blur-[60–80px]` ở `/unlock` (`TBT 800 ms`) và orb `blur-[120px]` + `mix-blend-screen` ở `/contact` (`TBT 620 ms`).
- **Giải pháp đề xuất:**
  - Tắt hoặc hạ số sao / tắt `ctx.shadowBlur` (vẽ radial gradient pre-rendered 1 lần vào offscreen canvas thay vì `shadowBlur` mỗi frame), giảm mật độ trên màn hình nhỏ / thiết bị `coarse` pointer, và không mount trên `/posts/[id]` (hoặc tạm dừng khi cuộn).
  - Cache `rect` của canvas theo `ResizeObserver` thay vì gọi `getBoundingClientRect()` trong `pointermove`.

#### 3. Root JS bundle nặng & chi phí hydration/evaluation cao trên Mobile
- **Vị trí:** `0k64y177pawmq.js`, `3kxyayonbsdnp.js`, `3q8kq3ytkr1m4.js`, [src/app/layout.tsx](../src/app/layout.tsx)
- **Nguyên nhân:** `RootLayout` nạp trực tiếp `motion`, `SitePreloader`, `SakugaProgressBar`, `GravityStarsBackground`, `UploadProgressProvider` (chỉ admin mới dùng upload), `GooeyToastProvider` (import tĩnh `motion`), `SiteNav` (import `AnimatedMenu` từ `@animate-ui/react` + nhiều icon `motion`). Build `.next/static` có tổng **`2,127.8 KB` JS** và **`214.1 KB` CSS** (`1kq2ovv3n-gic.css` = `206.4 KB` raw).
- **Mức độ ảnh hưởng:** **Nghiêm trọng (P0)** — nguyên nhân chính khiến TBT Mobile lên tới `440–840 ms` và Score Mobile tụt về `67–71`.
- **Bằng chứng đo lường:**
  - `0k64y177pawmq.js`: `234.8 KB` raw / `75.0 KB` br — `1,605 – 2,379 ms` CPU Mobile (gồm `22.3 KB` unused JS trên `/` và `14.2 KB` legacy polyfills như `Array.prototype.at`, `Array.prototype.flat`).
  - `3kxyayonbsdnp.js`: `177.5 KB` raw / `64.6 KB` br — `631 – 1,931 ms` CPU Mobile.
  - `3q8kq3ytkr1m4.js`: `131.8 KB` raw / `36.6 KB` br — long task `229 ms` trên `/`.
  - Render-blocking CSS (`3smngyjci7a4o.css`, `1q2-nqh8ip7tx.css`, `3jnn6wvy9sv03.css`): Lighthouse ước tính tiết kiệm `200 – 290 ms`.
- **Giải pháp đề xuất:**
  - Dùng `LazyMotion` (`domAnimation` nhỏ hơn toàn bộ `motion`) thay cho `motion` đầy đủ trên root shell.
  - Dynamic import `UploadProgressProvider` chỉ khi `user?.role === 'admin'`; lazy-load `SitePreloader` / `SakugaProgressBar`.
  - Kiểm tra `browserslist` để tránh biên dịch polyfill thừa (`14.2 KB`).

#### 4. `/logo.png` (`292.9 KB`) bị tải trên mọi trang nhưng không hiển thị
- **Vị trí:** [public/logo.png](../public/logo.png) (`299,425 B`), khai báo tại [src/app/layout.tsx](../src/app/layout.tsx) (`icons.icon`, `icons.apple`).
- **Nguyên nhân:** Trình duyệt tự động tải `<link rel="icon" type="image/png" href="/logo.png">` và `apple-touch-icon` dung lượng gốc `292.9 KB` trên **tất cả các trang**, dù UI hiển thị logo bằng text font `UTM Cookies`.
- **Mức độ ảnh hưởng:** **Nghiêm trọng (P0)** — lãng phí gần `293 KB` băng thông trên mọi lượt tải trang đầu (không có browser cache dài hạn).
- **Bằng chứng đo lường:** Lighthouse `network-requests` ghi nhận `/logo.png` (`Other`, `292.7–293.3 KB`) là tài nguyên **lớn nhất** trên cả `/`, `/donate`, `/contact`, `/unlock` (chiếm **29–31%** tổng dung lượng mỗi trang).
- **Giải pháp đề xuất:** Xuất các phiên bản nhỏ đúng kích thước: `icon-32.png` (~`2 KB`), `apple-touch-icon.png` `180×180` (~`8–15 KB`), giữ bản `512×512` tối ưu riêng cho OG metadata (`openGraph.images`).

#### 5. Vercel Serverless đặt tại `iad1` (US East) cách xa người dùng Việt Nam (`hkg1`)
- **Vị trí:** Cấu hình project Vercel (mặc định `iad1`).
- **Nguyên nhân:** Mọi request động SSR và API từ Việt Nam đi qua `edgeNetworkRegion: "hkg1"` rồi vòng sang `iad1` (Virginia, Mỹ) để chạy function.
- **Mức độ ảnh hưởng:** **Nghiêm trọng (P0)** — cộng thêm `~300–340 ms` độ trễ cố định cho mỗi HTML SSR, mỗi Server Action (`POST /products`, `checkAuth`) và mỗi lần gọi API/ảnh không cache edge.
- **Bằng chứng đo lường:**
  - `vercel inspect`: `λ index [iad1]`, `λ admin [iad1]`, `λ posts/[id] [iad1]`.
  - `curl` VN: `/robots.txt` và `/sitemap.xml` (`HIT` tại edge) mất **`135–142 ms`**, trong khi `/`, `/donate`, `/contact`, `/unlock` (warm `MISS` chạy ở `iad1`) mất **`437–479 ms`**.
  - Cold start: `/` **`2.778 s` TTFB / `7.765 s` total**; `/donate` **`1.805 s` TTFB**.
- **Giải pháp đề xuất:** Chuyển Vercel Function Region sang **`sin1` (Singapore)** hoặc **`hkg1` (Hong Kong)** (gần Việt Nam và gần cluster MongoDB/Redis châu Á nếu đặt cùng vùng).

#### 6. Toàn bộ route bị ép Dynamic (`no-store`) & mất hoàn toàn Back/Forward Cache (`bfcache`)
- **Vị trí:** [src/app/layout.tsx](../src/app/layout.tsx) (`await getCurrentUser()` gọi `cookies()`).
- **Nguyên nhân:** Việc gọi `getCurrentUser()` ở `RootLayout` khiến cả `/contact`, `/unlock`, `/donate` không thể prerender tĩnh hay cache CDN, trả `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate`.
- **Mức độ ảnh hưởng:** **Cao (P1)** — làm mất bfcache khi người dùng nhấn Back/Forward và tăng tải serverless không cần thiết.
- **Bằng chứng đo lường:**
  - Header live `curl` trên `/`, `/donate`, `/contact`, `/unlock`: `X-Vercel-Cache: MISS`, `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate`.
  - Lighthouse `bf-cache`: score **`0` (`2 failure reasons`: `MainResourceHasCacheControlNoStore`, `JsNetworkRequestReceivedCacheControlNoStoreResource`)**.
- **Giải pháp đề xuất:** Cân nhắc tách route public (`/contact`, `/donate`, `/unlock`) sang layout riêng không gọi `cookies()` ở server (hydrate auth phía client hoặc route group `(public)` / `(app)`), giữ SSR auth cho `/`, `/admin`, `/products`, `/posts/[id]`.

#### 7. Tài nguyên tĩnh trong `public/` thiếu Browser Caching dài hạn (`max-age=0`)
- **Vị trí:** [next.config.ts](../next.config.ts) (`headers()` chỉ gán security headers, không gán `Cache-Control` cho `public/fonts/`, `public/images_welcome/`, `public/bubblechat_images/`, `public/donate/`).
- **Nguyên nhân:** Vercel trả mặc định `Cache-Control: public, max-age=0, must-revalidate` cho file tĩnh không hash trong `public/`.
- **Mức độ ảnh hưởng:** **Cao (P1)** — mọi lần quay lại trang vẫn phải revalidate `logo.png`, `UTM-Cookies.ttf`, `bubble_chat.webp`, `sticker_*.webp`.
- **Bằng chứng đo lường:** `curl -I` trả `Cache-Control: public, max-age=0, must-revalidate` cho `/logo.png`, `/fonts/UTM-Cookies.ttf`, `/bubblechat_images/bubble_chat.webp`.
- **Giải pháp đề xuất:** Cấu hình `Cache-Control: public, max-age=31536000, immutable` cho `/fonts/(.*)` (và `max-age=86400, stale-while-revalidate=604800` hoặc versioned filename cho ảnh tĩnh trong `public/`).

#### 8. `public/` chứa `7.34 MB` tài nguyên thừa (`33/47` file) & `3` dependency không dùng trong `package.json`
- **Vị trí:** `public/`, [package.json](../package.json)
- **Nguyên nhân:** Quá trình thử nghiệm UI để lại nhiều ảnh PNG/OTF gốc không còn tham chiếu (`0` kết quả grep trong `src/` và `public/sw.js`).
- **Mức độ ảnh hưởng:** **Trung bình – Cao (P1)** — phình repo, thời gian deploy/CDN sync chậm, dễ gây nhầm lẫn bảo trì.
- **Bằng chứng đo lường:**
  - Tổng `public/`: **`8.18 MB`**, trong đó **`33` file không có tham chiếu = `7,691,595 B` (`7.34 MB`, `89.7%`)**:
    - `images_login/half_head_trimmed.png` (`1,206.8 KB`), `half_head_2.png` (`1,103.2 KB`), `half_head.png` (`1,038.3 KB`), `eyes.png` (`590.8 KB`)
    - `dragon.png` (`519.0 KB`), `bubblechat_images/bubble_chat.png` (`347.0 KB` — đã có `.webp` `31.3 KB`)
    - 9 file font `.otf` trong `public/fonts/` (~`1,794 KB` — đã dùng 3 file `.woff2` ~`162 KB`)
    - `images_welcome/sticker_vuive.png` (`151.8 KB`), `sticker_vuivehanhphuc.png` (`144.3 KB`) — đã có `.webp`
    - `cat_foot*.png`, `sfx_*.png`, `shard_*.png`, `wave_*.png`, `impact_wave_*.png`, `icon_meta.png`, `file.svg`, `globe.svg`, `window.svg`.
  - `package.json` có **`framer-motion`**, **`gsap`**, **`goey-toast`** với **`0` import** trên toàn `src/`, `scripts/`, `tests/` *(Lưu ý: `bcrypt` và `bcryptjs` đều được dùng hợp lệ qua dynamic `import()` trong [src/lib/password.ts](../src/lib/password.ts))*.
- **Giải pháp đề xuất:** Gỡ 3 dependency thừa khỏi `package.json` và rà soát/dọn 33 file không tham chiếu trong `public/` (kiểm tra trước xem có link ngoài nào trỏ vào `icon_meta.png`/`dragon.png` không).

#### 9. Luồng ảnh DRM (`/api/image/[id]`) + `ReaderImage`/`ScrambledCanvas` có điểm nghẽn CPU, CLS & rò rỉ nhỏ
- **Vị trí:** [src/app/api/image/[id]/route.ts](../src/app/api/image/[id]/route.ts), [src/components/ReaderImage.tsx](../src/components/ReaderImage.tsx), [src/components/ScrambledCanvas.tsx](../src/components/ScrambledCanvas.tsx), [public/sw.js](../public/sw.js)
- **Nguyên nhân:**
  - Server giải mã + xáo trộn + mã hóa lại WebP bằng `sharp` trên mỗi cache miss (RAM cache mất khi cold start / scale instance), sau đó trả `private, max-age=60, must-revalidate`. Khi Cloudflare Worker lỗi/timeout phải fallback Drive trực tiếp (`5.5–7.4 s`).
  - `ReaderImage` và `ScrambledCanvas` render **chồng 2 lớp skeleton** đều gắn `backdrop-blur-xs animate-pulse` + `animate-bounce` trên mỗi trang chưa tải.
  - Trước khi ảnh tải xong, khung giữ `min-h-[300px]` cố định (không lưu `width`/`height` hay `aspectRatio` trong DB) → nhảy layout lớn (CLS) khi đọc chương webtoon dài.
  - `ScrambledCanvas.handleRetry` tạo `new window.Image()` không gỡ `onload`/`onerror` cũ và không kiểm tra unmount; `ReaderImage` không reset `measuredHeight` khi `prevSrc !== src`; `PostCard.handleImageError` có `setTimeout(..., 1000)` chưa clear khi unmount.
  - `public/sw.js` dùng **network-first** (vì lý do bảo mật 401/403 — không được tắt), nhưng `trimCache` xóa tuần tự từng key một trong vòng `for ... await cache.delete` sau mỗi lần vượt `800` ảnh.
- **Mức độ ảnh hưởng:** **Cao (P1)** — ảnh hưởng trực tiếp tốc độ mở chương, cuộn mượt và CLS của luồng đọc truyện cốt lõi (dù chưa chạy Lighthouse sau đăng nhập).
- **Bằng chứng đo lường:** Vercel Invocations (`2026-12-23`): `GET /api/image/*.webp` tốn `427–2,515 ms` (hot), `2,857–3,957 ms` (cold), `5,537–7,419 ms` khi Worker lỗi fallback Drive; peak RAM `345–366 MB`.
- **Giải pháp đề xuất:**
  - Lưu `width`/`height` (hoặc tỉ lệ khung hình) từng trang khi upload để đặt `aspect-ratio` trước khi tải (triệt tiêu CLS trình đọc).
  - Bỏ skeleton `backdrop-blur-xs` kép (chỉ giữ 1 skeleton nhẹ không blur/bounce).
  - Sửa cleanup timeout/image listener ở `ScrambledCanvas`, `ReaderImage`, `PostCard`.
  - Theo dõi & sửa dứt điểm `GOOGLE_CLIENT_SECRET`/ổn định Cloudflare Worker để không rơi vào fallback `5.5–7.4 s`.

#### 10. Trùng truy vấn MongoDB ở `posts/[id]`, tải toàn bộ danh sách ở `/api/posts`, và font `UTM-Cookies.ttf`
- **Vị trí:** [src/app/posts/[id]/page.tsx](../src/app/posts/[id]/page.tsx), [src/lib/postsCatalog.ts](../src/lib/postsCatalog.ts), [src/app/globals.css](../src/app/globals.css), [src/app/layout.tsx](../src/app/layout.tsx)
- **Nguyên nhân:**
  - `posts/[id]/page.tsx` gọi `Post.findById(id)` **2 lần** (`generateMetadata` và `PostPage`, chưa bọc `React.cache()`); `PostPage` tải toàn bộ mảng `chapters[].images` của mọi chương chỉ để tính `length` của các chương chưa mở.
  - `getSharedPostsList()` trả toàn bộ collection bài viết (không phân trang server) cho cả SSR `/` lẫn `GET /api/posts`. Hiện `GET /api/posts` mất `1.8–6.9 s` (tùy cold/cache miss).
  - `UTM-Cookies.ttf` (`57.4 KB` raw / `21.9 KB` transfer) chưa nén WOFF2 và bị tải trên `/unlock` dù trang này không dùng chữ logo `Sutie`.
  - Script inline chặn `<head>` trong `src/app/layout.tsx` ghi đè `Element.prototype.setAttribute` toàn cục (chặn `bis_skin_checked` của extension) gây overhead nhỏ trên mọi thao tác DOM.
  - `bubble_chat.webp` (`32 KB`): Lighthouse `image-delivery-insight` báo dư `16.4 KB` do kích thước ảnh lớn hơn khung hiển thị.
  - `17` vị trí dùng `backdrop-blur` (gồm cả thanh điều hướng cố định, card trên `/contact`, `/unlock`, `/donate`, skeleton đọc truyện) cộng thêm `blur-[60–120px]` trên 3 trang public.
- **Mức độ ảnh hưởng:** **Trung bình (P2)** — tối ưu tăng dần, đặc biệt quan trọng khi thư viện truyện lớn lên.
- **Bằng chứng đo lường:** Vercel Invocations (`GET /api/posts` `1.8–6.9 s`, `GET /api/tags` `4.7 s`, `GET /api/bookmarks` `3.0 s`); Lighthouse fonts (`UTM-Cookies.ttf` `21.9 KB` trên cả 4 trang); Lighthouse `image-delivery-insight` (`Est savings of 40 KiB`).
- **Giải pháp đề xuất:**
  - Bọc truy vấn `Post` trong `React.cache()` và dùng projection `$size` cho `chapters.images` của các chương chưa mở.
  - Bổ sung phân trang server/cursor khi số bài viết tăng lớn.
  - Chuyển `UTM-Cookies.ttf` sang `.woff2` subset tiếng Việt (~`8–12 KB`) và preload có điều kiện hoặc đặt `@font-face` đúng phạm vi.
  - Nén lại `bubble_chat.webp`, `vietqr-bidv.png` (`111.5 KB` → WebP/PNG tối ưu), `half_head_2_trimmed.webp` (`136.2 KB`).
  - Xóa hoặc chỉ kích hoạt script patch `setAttribute` nếu thật sự cần chống hydration warning của extension trên dev.

---

### IV. Optimization Roadmap

#### P0 — Cần xử lý ngay (tác động lớn nhất tới Mobile Score & TTFB)
1. **Tối ưu / bỏ chặn của `SitePreloader` & lazy-load `SakugaProgressBar`:** không chặn render khi reload hoặc trên `/donate`, `/contact`, `/unlock`; bỏ `minDuration = 1200ms` và preload trùng `bubble_chat.webp`.
2. **Tối ưu `GravityStarsBackground`:** thay `ctx.shadowBlur` bằng sprite radial gradient pre-render, giảm mật độ trên Mobile, cache `getBoundingClientRect()` qua `ResizeObserver`, tắt/tạm dừng trên trình đọc `/posts/[id]`.
3. **Nén & tách `/logo.png` (`292.9 KB`):** tạo icon `32×32` & `180×180` riêng cho `<head>` icons (< `15 KB`).
4. **Đổi Vercel Function Region từ `iad1` sang `sin1` (Singapore) hoặc `hkg1` (Hong Kong)** (kiểm tra vùng MongoDB/Redis cùng khu vực) và giữ ổn định Cloudflare Worker tránh fallback `5.5–7.4 s`.

#### P1 — Cải thiện đáng kể runtime, caching & bảo trì
1. **Giảm root JS bundle:** chuyển sang `LazyMotion` (`domAnimation`), dynamic import `UploadProgressProvider` chỉ cho `admin`, tối ưu `GooeyToastProvider` và icon imports.
2. **Thêm `Cache-Control` dài hạn cho tài nguyên tĩnh `public/`** trong `next.config.ts` (`/fonts/*`, ảnh tĩnh).
3. **Tách layout công khai `(public)` khỏi `cookies()`/`getCurrentUser()`** cho `/contact`, `/donate`, `/unlock` để bật static prerender & **bfcache** (khắc phục điểm `0` bfcache).
4. **Tối ưu trình đọc truyện:** bỏ skeleton `backdrop-blur-xs` kép, lưu tỉ lệ khung hình (`width`/`height`) chống CLS, sửa cleanup listener/timer ở `ScrambledCanvas`, `ReaderImage`, `PostCard`, tối ưu `trimCache` theo batch trong `public/sw.js`.
5. **Dọn dependency & tài nguyên rác:** gỡ `framer-motion`, `gsap`, `goey-toast` khỏi `package.json`; rà soát xóa `33` file không tham chiếu (`7.34 MB`) trong `public/`.

#### P2 — Cải tiến bổ sung & mở rộng dài hạn
1. **Tối ưu DB ở `posts/[id]` và `postsCatalog`:** dùng `React.cache()` tránh query trùng giữa `generateMetadata` và `PostPage`; dùng `$size` cho ảnh chương chưa mở; lập kế hoạch phân trang server cho `GET /api/posts`.
2. **Tối ưu font & media còn lại:** nén `UTM-Cookies.ttf` sang WOFF2 subset, tối ưu `bubble_chat.webp` (~`16 KB` tiết kiệm), `vietqr-bidv.png`, `half_head_2_trimmed.webp`.
3. **Cấu hình `browserslist` hiện đại** để giảm `14.2 KB` legacy JS polyfills trong `0k64y177pawmq.js`.
4. **Giảm `backdrop-blur` & blur orb tĩnh lớn** trên Mobile (`/unlock`, `/contact`, `/donate`) và loại bỏ override toàn cục `Element.prototype.setAttribute` trong `<head>` nếu không còn cần thiết.
5. **Thiết lập theo dõi Real-User Core Web Vitals (Vercel Speed Insights đã cài)** để đo **INP thực địa** cho luồng đọc truyện `/posts/[id]` và trang chủ đã đăng nhập.

---

### V. Expected Improvements

> *Toàn bộ giá trị dưới đây là **ước tính kỹ thuật dự kiến** (không phải số liệu đã đo sau khi sửa). Số liệu hiện trạng được giữ đúng theo kết quả đo thực tế tại Mục II.*

| Chỉ số / Hạng mục | Hiện trạng đo thực tế | Cải thiện dự kiến sau P0 + P1 |
|---|---|---|
| **Dung lượng tải trang đầu** (`/`, `/unlock`, `/contact`, `/donate`) | `942 – 1,016 KB` | Giảm ~`300 – 450 KB` (`~30–45%`) nhờ nén `/logo.png` (`-280 KB`), bỏ preload trùng & lazy `SakugaProgressBar`/`UploadProgressProvider` |
| **LCP Mobile** (`/unlock`, `/contact`, `/donate`) | `2.6 – 4.0 s` | Kỳ vọng về **`1.2 – 2.2 s`** (đạt ngưỡng Good ≤ 2.5 s) sau khi bỏ chặn `SitePreloader` & giảm main-thread |
| **TBT Mobile** (lab proxy INP) | `440 – 840 ms` | Kỳ vọng giảm xuống **`< 200 ms`** nhờ tối ưu `GravityStarsBackground` (bỏ `shadowBlur` mỗi frame), `LazyMotion` và giảm blur trên Mobile |
| **Performance Score Mobile** | `67 – 89` | Kỳ vọng đạt **`88 – 96`** trên cả 4 trang công khai |
| **TTFB warm từ Việt Nam** | `437 – 479 ms` | Kỳ vọng **`120 – 220 ms`** khi chuyển region `iad1 → sin1/hkg1` (và **`~140 ms`** với route public tách static) |
| **Dung lượng `public/` trong repo** | `8.18 MB` (`47` file) | Còn ~`0.6 – 0.9 MB` sau khi dọn 33 file không tham chiếu & nén `logo.png` |
| **Back/Forward Cache (`bfcache`)** | `0` (bị chặn trên mọi trang) | Khôi phục **Pass** cho các trang public tách khỏi `no-store` |

---

### VI. Final Assessment

- **Kết luận:** Website đã đạt mức hiệu suất **tốt trên Desktop (`99–100`)**, **Best Practices `100/100`**, bảo mật ảnh DRM và lazy-load chương (`?lite=1`) thiết kế rất bài bản — **tuy nhiên chưa đạt chuẩn hiệu suất tốt trên Mobile (`67–89`, TBT `440–840 ms`, LCP tới `4.0 s`, SI tới `6.2 s`)** và **chưa tối ưu địa lý/cache cho người dùng Việt Nam** (`iad1`, `no-store` toàn site, `logo.png` `292.9 KB`, `public/` `max-age=0`).
- **Những việc bắt buộc nên giải quyết để đạt chuẩn Production tốt trên cả Mobile & Desktop:**
  1. Hoàn thành toàn bộ **P0** (`SitePreloader`/`SakugaProgressBar`, `GravityStarsBackground`, `/logo.png`, region `iad1 → sin1/hkg1` + độ ổn định Cloudflare Worker).
  2. Hoàn thành tối thiểu mục caching `public/`, tách static/bfcache cho route public, và sửa skeleton/cleanup của `ReaderImage`/`ScrambledCanvas` trong **P1**.
  3. Đo lại bằng Lighthouse trên cả **Desktop/Mobile** và **theo dõi Speed Insights thực địa** cho `/posts/[id]`, `/admin`, `/products` và trang chủ đã đăng nhập sau khi triển khai.
