# 📚 Trung Tâm Tài Liệu Kỹ Thuật — Sutie Reader (Lubu Corp)

Tài liệu tham chiếu chính thức cho toàn bộ kiến trúc, tính năng, API, bảo mật, giao diện và quy trình kiểm thử của **Sutie Reader (Lubu Corp)** — xây dựng trên **Next.js 16.4.6**, **React 19.2.3**, **Tailwind CSS v4**, **MongoDB/Mongoose**, **Redis** và **Cloudflare Worker + Google Drive**.

---

## 🗺️ Danh Mục Tài Liệu (`docs/`)

| Tài liệu | Phạm vi & Nội dung chính | Khi nào cần đọc? |
| :--- | :--- | :--- |
| 📖 **[README.md](README.md)** | Bản đồ tổng quan tài liệu, lệnh chạy nhanh và cấu trúc thư mục dự án. | Khi mới tiếp nhận repo hoặc tìm đúng tài liệu cần tra cứu. |
| 📊 **[PROJECT_PROGRESS.md](PROJECT_PROGRESS.md)** | Bảng tiến độ từng phân hệ, chỉ số hiện tại, nhật ký các mốc và nợ kỹ thuật còn tồn đọng. | Khi cần theo dõi tiến độ dự án hoặc lập kế hoạch phát triển tiếp. |
| 🧩 **[FEATURES_AND_MODULES.md](FEATURES_AND_MODULES.md)** | Kiến trúc nghiệp vụ, luồng người dùng, các trang (`src/app/**/page.tsx`), Models MongoDB (`src/models/`), Providers, Hooks & Components. | Khi thêm/sửa tính năng, schema database hoặc luồng đọc/quản trị. |
| 🔌 **[API_REFERENCE.md](API_REFERENCE.md)** | Đặc tả toàn bộ 32 API routes (`src/app/api/**/route.ts`), 3 Server Actions (`src/actions/*.ts`) và Cloudflare Worker (`cloudflare-worker/index.js`). | Khi gọi, tạo mới hoặc chỉnh sửa endpoint API, Server Action, webhook. |
| 🛠️ **[TOOLS_AND_INFRA.md](TOOLS_AND_INFRA.md)** | Danh sách thư viện (`package.json`), dịch vụ hạ tầng (MongoDB, Redis, Drive, Cloudflare, SePay, Telegram), bảng biến `.env.example` và scripts. | Khi cài gói mới, cấu hình biến môi trường hoặc vận hành hạ tầng. |
| 📘 **[NEXTJS16_CONVENTIONS.md](NEXTJS16_CONVENTIONS.md)** | Quy chuẩn Next.js 16.4.6 + React 19 + Turbopack: `src/proxy.ts`, async `params`/`cookies()`/`headers()`, RSC vs Client, `after()`, `next.config.ts`. | Khi làm việc với routing, proxy, layout, Server/Client Component, config. |
| 🛡️ **[SECURITY_RULES.md](SECURITY_RULES.md)** | Kiến trúc bảo mật thực tế: JWT session vs `scope` (`upload`, `site_unlock`), xáo trộn ảnh 8×8, HMAC Signed URL (TTL 120s), RBAC, rate limit, CSP. | **Bắt buộc** trước khi chạm vào auth, phân quyền, ảnh, webhook, token. |
| 🧪 **[TESTING_MONITORING.md](TESTING_MONITORING.md)** | Quy trình kiểm thử (kiểm thử đơn vị bằng `npm test`, `test:integration`, `tsc`, `lint`, `check-mojibake`, `build`), CI và hệ thống log Telegram. | **Bắt buộc** trước khi kết thúc tác vụ và khi xử lý lỗi/monitoring. |
| 🎨 **[UI_DESIGN_SYSTEM.md](UI_DESIGN_SYSTEM.md)** | Hệ thống màu OKLCH Light/Dark, font `SF Pro Display` & `UTM Cookies`, `@base-ui/react`, `PostCard`, `ReaderImage`/`ScrambledCanvas`, `notify`, A11y & z-index. | Khi xây dựng/chỉnh sửa giao diện, component, CSS, modal hoặc trải nghiệm đọc. |
| 🔑 **[oauth2_instructions.md](oauth2_instructions.md)** | Hướng dẫn tạo OAuth 2.0 Client ID/Secret và lấy Refresh Token cho Google Drive. | Khi cấu hình hoặc xoay vòng chứng chỉ Google Drive Storage. |

### Báo cáo kiểm thử & QA (`docs/`)

| Tài liệu | Nội dung |
| :--- | :--- |
| 📋 **[SYSTEM-TEST-REPORT.md](SYSTEM-TEST-REPORT.md)** | Tổng quan kết quả kiểm thử toàn hệ thống, số liệu Lighthouse `13.9.1`, các điểm chưa test được và đánh giá phát hành. |
| 🐞 **[BUG-REPORT.md](BUG-REPORT.md)** | Danh sách chi tiết lỗi (`BUG-001`..`BUG-022`), mức độ nghiêm trọng, cách tái hiện và trạng thái xử lý. |
| ✅ **[TEST-CASE-REPORT.md](TEST-CASE-REPORT.md)** | Bảng 64 test cases theo từng nhóm (UI, Functional, API, Performance, Security, Compatibility, Integration). |
| 🔧 **[FIX-REPORT.md](FIX-REPORT.md)** | Danh sách tệp đã sửa, nguyên nhân/cách khắc phục và kết quả regression testing. |
| 🌐 **[WEBSITE-PERFORMANCE-AUDIT.md](WEBSITE-PERFORMANCE-AUDIT.md)** | Đánh giá hiệu suất toàn website. |
| 📱 **[MOBILE-PERFORMANCE-REPORT.md](MOBILE-PERFORMANCE-REPORT.md)** | Hiện trạng hiệu suất mobile trước khi tối ưu, môi trường đo và danh sách vấn đề. |
| 📈 **[MOBILE-PERFORMANCE-BEFORE-AFTER.md](MOBILE-PERFORMANCE-BEFORE-AFTER.md)** | So sánh số đo mobile trước và sau khi tối ưu. |
| 🛠️ **[MOBILE-PERFORMANCE-FIXES.md](MOBILE-PERFORMANCE-FIXES.md)** | Các sửa đổi hiệu suất mobile: file, nguyên nhân, cách sửa, kết quả. |
| 🧾 **[MOBILE-REGRESSION-REPORT.md](MOBILE-REGRESSION-REPORT.md)** | Kết quả kiểm tra hồi quy sau khi tối ưu mobile và các vấn đề còn lại. |

---

## ⚡ Bảng Lệnh Chạy Nhanh (Quick Command Cheat Sheet)

| Mục đích | Lệnh | Ghi chú |
| :--- | :--- | :--- |
| Chạy dev server (Turbopack) | `npm run dev` | Khởi chạy `next dev` tại `http://localhost:3000`. |
| Biên dịch production | `npm run build` | Build Next.js 16 + kiểm tra type/bundle. |
| Chạy bản production local | `npm start` | Khởi chạy `next start` sau khi build. |
| Kiểm tra TypeScript | `npx tsc --noEmit` | Kiểm tra lỗi kiểu tĩnh toàn repo. |
| Kiểm tra ESLint | `npm run lint` | Chạy `eslint src`. |
| Chạy Unit Tests | `npm test` | Chạy `tsx --test "src/**/*.test.ts"`. |
| Chạy Integration Tests | `npm run test:integration` | Chạy `tsx --conditions=react-server --test "tests/integration/**/*.test.ts"` (cần `MONGODB_TEST_URI`, tuỳ chọn `REDIS_TEST_URL`). |
| Kiểm tra lỗi encoding Mojibake | `node scripts/check-mojibake.mjs` | Quét dấu hiệu lỗi mã hóa văn bản trong `src/`. |
| Sửa nhanh Mojibake (nếu có) | `node scripts/fix-mojibake.mjs` | Tự động sửa các chuỗi mojibake đã nhận diện. |
| Seed dữ liệu truyện mẫu | `npx tsx scripts/seed-mock-comics.ts` | Tạo dữ liệu truyện mẫu phục vụ môi trường dev/test. |
| Seed phân quyền Roles | `node scripts/seed-roles.mjs` | Khởi tạo/đồng bộ bảng `Role` trong MongoDB. |

---

## 📁 Cấu Trúc Thư Mục Dự Án

```text
sutie_reader/
├── .github/workflows/ci.yml    # Pipeline CI (kiểm thử, kiểm tra kiểu, lint, build, npm audit)
├── cloudflare-worker/          # Cloudflare Worker proxy ảnh Google Drive & xác thực HMAC
│   ├── index.js
│   └── wrangler.toml
├── docs/                       # Tài liệu kỹ thuật, hướng dẫn, tiến độ & các báo cáo của dự án
├── public/                     # Tài nguyên tĩnh (fonts/, blurImg/, donate/, sw.js, icons)
│   └── fonts/                  # SFPRODISPLAY*.woff2/.otf & UTM-Cookies.woff2/.ttf
├── scripts/                    # Scripts kiểm tra & seed dữ liệu
│   ├── check-mojibake.mjs
│   ├── fix-mojibake.mjs
│   ├── seed-mock-comics.ts
│   └── seed-roles.mjs
├── src/
│   ├── actions/                # Next.js Server Actions ('use server')
│   │   ├── authActions.ts
│   │   ├── bookmarkActions.ts
│   │   └── postActions.ts
│   ├── app/                    # App Router pages, layouts, error boundaries & API routes
│   │   ├── admin/              # Quản trị (Truyện, Thẻ, Chia sẻ, Người dùng, Ủng hộ)
│   │   ├── api/                # 32 Route Handlers (auth, posts, image, admin, donate, telegram...)
│   │   ├── contact/            # Trang liên hệ
│   │   ├── donate/             # Trang ủng hộ VietQR + SePay
│   │   ├── posts/[id]/         # Trang đọc truyện Webtoon (Server + PostDetailClient)
│   │   ├── products/           # Trang quản lý truyện (Server + ProductsClient)
│   │   ├── unlock/             # Mở khóa khu vực được bảo vệ bằng PIN 6 chữ số
│   │   ├── error.tsx           # App Error Boundary (tự log Telegram)
│   │   ├── global-error.tsx    # Root Layout Error Boundary
│   │   ├── globals.css         # Tailwind v4 + OKLCH tokens + animations + A11y rules
│   │   ├── layout.tsx          # Root Layout (Server Component, SF Pro font, skip link, Providers)
│   │   ├── loading.tsx         # Skeleton loader cấp app
│   │   ├── not-found.tsx       # Trang 404
│   │   └── page.tsx            # Trang chủ (Server Component + HomeClient)
│   ├── components/             # UI components, dialogs, trình đọc ảnh & animate-ui
│   │   ├── animate-ui/         # Animated icons & scroll progress primitives
│   │   └── ui/                 # Primitives dựa trên @base-ui/react (button, card, dialog, input, select...)
│   ├── hooks/                  # Custom hooks (use-media-query, use-motion-value-state)
│   ├── lib/                    # Logic dùng chung (auth, permissions, scramble, signing, siteAccessToken, redis, db, notify, telegram...)
│   ├── models/                 # Mongoose schemas (10 models: Post, User, Role, Bookmark, Donation...)
│   ├── providers/              # React Context Providers (Auth, Theme, ThumbnailBlur, Preloader, SmoothScroll, UploadProgress)
│   └── proxy.ts                # Network boundary của Next.js 16 (THAY THẾ middleware.ts)
├── tests/integration/          # Bộ integration tests (p0-fixes, p1-fixes, security-routes, session-revocation...)
├── AGENTS.md                   # Quy tắc bắt buộc cho AI Coding Assistant
├── components.json             # Cấu hình shadcn (`base-vega`, `rsc: true`, lucide icons)
├── next.config.ts              # Cấu hình Next.js 16 (images, serverActions 5mb, CSP & security headers)
├── package.json                # Dependencies & npm scripts (Next 16.4.6, React 19.2.3)
└── vercel.json                 # Cấu hình triển khai Vercel
```
