# 🤖 Hướng Dẫn & Quy Định Bắt Buộc Dành Cho AI Agent (Lubu Corp / Sutie Reader)

> **CHỈ THỊ QUAN TRỌNG DÀNH CHO AI CODING ASSISTANT / AGENT**:  
> Dự án này áp dụng các tiêu chuẩn kiến trúc hiện đại (Next.js 16, React 19) và cơ chế bảo vệ bản quyền số độc quyền rất nghiêm ngặt. Trước khi bắt đầu thực hiện bất kỳ tác vụ nào, bạn **BẮT BUỘC PHẢI ĐỌC CÁC TÀI LIỆU TƯƠNG ỨNG TRONG THƯ MỤC `docs/`**:

---

## 📚 Danh Mục Tài Liệu Bắt Buộc Đọc (Mandatory Reading)

Trước khi chỉnh sửa hoặc tạo mới bất kỳ mã nguồn nào, Agent phải đọc các tài liệu sau theo phạm vi công việc:

| Tài Liệu Hướng Dẫn | Khi Nào Bắt Buộc Phải Đọc? | Tóm Tắt Nội Dung Cần Nắm |
| :--- | :--- | :--- |
| 📖 **[docs/README.md](docs/README.md)** | Khi mới tiếp nhận tác vụ hoặc cần **tra cứu nhanh cấu trúc repo & danh sách lệnh**. | • Bản đồ trung tâm 9 tài liệu trong `docs/`.<br>• Bảng lệnh dev/test/lint/build/seed.<br>• Sơ đồ thư mục thực tế toàn dự án. |
| 📊 **[docs/PROJECT_PROGRESS.md](docs/PROJECT_PROGRESS.md)** | Khi cần nắm **tiến độ dự án, trạng thái từng phân hệ, mốc bàn giao & nợ kỹ thuật**. | • Chỉ số tổng quan toàn repo & bảng tiến độ theo từng module.<br>• Nhật ký các mốc hoàn thành và danh sách việc cần dọn dẹp/nâng cấp tiếp. |
| 🧩 **[docs/FEATURES_AND_MODULES.md](docs/FEATURES_AND_MODULES.md)** | Khi thêm/sửa **tính năng, luồng người dùng, Mongoose Models, Providers, Hooks hoặc Components**. | • Luồng nghiệp vụ đọc truyện, bookmark, chia sẻ, thanh toán VietQR/SePay.<br>• Danh sách 10 Mongoose Models, các trang App Router, Providers và Components chính. |
| 🔌 **[docs/API_REFERENCE.md](docs/API_REFERENCE.md)** | Khi tạo, sửa hoặc gọi **API Endpoints, Server Actions hoặc Cloudflare Worker**. | • Đặc tả toàn bộ 32 API routes (`src/app/api/**/route.ts`).<br>• 3 Server Actions (`src/actions/*.ts`) và Cloudflare Worker (`cloudflare-worker/index.js`). |
| 🛠️ **[docs/TOOLS_AND_INFRA.md](docs/TOOLS_AND_INFRA.md)** | Khi cài đặt thư viện, sửa **cấu hình `.env`, dịch vụ bên ngoài hoặc scripts vận hành**. | • Phiên bản thư viện thực tế (`package.json`), dịch vụ hạ tầng (MongoDB, Redis, Drive, Cloudflare, SePay, Telegram).<br>• Bảng biến `.env.example` và các scripts trong `scripts/`. |
| 📘 **[docs/NEXTJS16_CONVENTIONS.md](docs/NEXTJS16_CONVENTIONS.md)** | Khi thao tác với **Routing, Proxy, Layouts, Server/Client Components hoặc Next.js Config**. | • Bắt buộc dùng `proxy.ts` (tại `src/proxy.ts`), **tuyệt đối không** tạo lại `middleware.ts`.<br>• Async `params`/`searchParams`/`cookies()`/`headers()`, `after()`, `server-only`, Server Actions 5MB.<br>• Các quy chuẩn của Next.js `16.4.6` & React `19.2.3`. |
| 🛡️ **[docs/SECURITY_RULES.md](docs/SECURITY_RULES.md)** | Khi thao tác với **Xử lý ảnh, API Endpoints, Phân quyền, Đăng nhập/Đăng ký hoặc Token**. | • Mã hóa xáo trộn ảnh Scramble Canvas 8×8, HMAC Signed URL (TTL 120s) qua Cloudflare Worker.<br>• Phân tách `scope` JWT (`UPLOAD_JWT_SECRET`, `site_unlock`), `authorizeThumbnailImage`.<br>• Phân quyền RBAC (`admin`, `user`, `guest`), rate limit, `timingSafeEqual`, CSP. |
| 🧪 **[docs/TESTING_MONITORING.md](docs/TESTING_MONITORING.md)** | **BẮT BUỘC TRƯỚC KHI KẾT THÚC BẤT KỲ TÁC VỤ NÀO** hoặc khi xử lý ngoại lệ/lỗi. | • Quy trình kiểm thử: Bắt buộc chạy `npm test` (Pass **280** unit tests) + `npm run test:integration` (khi có DB test).<br>• Kiểm tra `npx tsc --noEmit`, `npm run lint`, `node scripts/check-mojibake.mjs` và `npm run build`.<br>• Quy ước báo cáo lỗi/phiên đọc về Telegram Bot qua `telegramLogger.ts`. |
| 🎨 **[docs/UI_DESIGN_SYSTEM.md](docs/UI_DESIGN_SYSTEM.md)** | Khi thao tác với **Giao diện người dùng, Components, CSS, Icons, Bố cục hoặc Trải nghiệm đọc**. | • Hệ thống thiết kế Apple Minimalist, bảng màu OKLCH Dark/Light (`next-themes`), font `SF Pro Display` & `UTM Cookies`.<br>• `@base-ui/react`, `PostCard` (stretched link + sibling `z-10`), `ReaderImage`/`ScrambledCanvas`, toast qua `@/lib/notify`.<br>• Quy chuẩn A11y, phân tầng `z-index <= 50` cho popup/modal và các trạng thái hệ thống. |
| 🔑 **[docs/oauth2_instructions.md](docs/oauth2_instructions.md)** | Khi cấu hình hoặc nâng cấp luồng lưu trữ ảnh **Google Drive OAuth 2.0**. | • Hướng dẫn tạo Client ID, Client Secret, cấp quyền scope `drive` và lấy Refresh Token. |

---

## ⚡ Nguyên Tắc Bất Di Bất Dịch Khi Làm Việc

1. **Không hạ thấp tiêu chuẩn bảo mật**: Tuyệt đối không tạo endpoint public để lấy ảnh gốc chưa xáo trộn hoặc bỏ qua kiểm tra quyền truy cập.
2. **Không tự ý đổi quy ước**: Giữ nguyên quy ước `proxy.ts`, không sửa thành `middleware.ts`.
3. **Quy trình nghiệm thu bắt buộc**: Trước khi bàn giao kết quả cho người dùng, Agent phải:
   * Chạy `npm test` (Đạt **280/280** unit tests; chạy thêm `npm run test:integration` khi thay đổi API/DB/bảo mật và có `MONGODB_TEST_URI`).
   * Chạy `npx tsc --noEmit`, `npm run lint`, `node scripts/check-mojibake.mjs`.
   * Chạy `npm run build` (Biên dịch sạch sẽ 0 lỗi).

---

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
