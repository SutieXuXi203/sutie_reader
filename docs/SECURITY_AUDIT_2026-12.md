# Báo cáo kiểm tra bảo mật — 2026-12-02

Phạm vi: toàn bộ dự án, ưu tiên **mã thêm/sửa sau đợt kiểm toán lần 2** (commit `eb73e5b`): route ảnh (thử lại + cứu cánh Google Drive trực tiếp), phiên đọc báo Telegram, chế độ công khai truyện, Service Worker cache ảnh, trang Donate. Phần Donate đã có báo cáo riêng: [DONATE_SECURITY_AUDIT.md](DONATE_SECURITY_AUDIT.md).

Phương pháp:
- Đọc mã các route và thư viện đã thay đổi; đối chiếu với các lỗi đã sửa trong `AUDIT_REPORT.md`.
- Kiểm thử tấn công trên **route handler thật + MongoDB local** (database test riêng, xóa sau khi chạy). Telegram được giả lập, không gửi tin thật.
- Kiểm tra **chỉ đọc, không đăng nhập** trên production `lubu-reader.vercel.app`. Không dùng tài khoản/mã PIN thật, không thay đổi dữ liệu production.

## 1. Tóm tắt

| Hạng mục | Kết quả |
| :--- | :--- |
| Lỗi mới xác nhận | 5 (2 MEDIUM, 3 LOW) — **đã sửa cả 5** |
| Lỗi cũ (đợt kiểm toán trước) | Bộ test hồi quy hiện có vẫn pass — chưa thấy lỗi cũ quay lại |
| `npm audit --omit=dev` | **0 lỗ hổng** trong dependency chạy trên server |
| `npm audit` (cả dev) | 11 (10 moderate, 1 critical) — chỉ ở công cụ dev, không đóng gói vào production |
| `npm test` | **264/264 pass** |
| `npm run test:integration` | **75/75 pass** (9 lần chạy; 1 lần có 1 test donate lỗi ngẫu nhiên, không tái hiện được — xem mục 5) |
| `npm run build` | Thành công |

Không tìm thấy lỗi cho phép lấy ảnh gốc chưa xáo trộn, vượt quyền admin hay đọc truyện bị hạn chế khi không có quyền.

## 2. Kiểm tra trên production (không đăng nhập)

| Kiểm tra | Kết quả |
| :--- | :--- |
| Header: HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` | ✅ Có |
| `Content-Security-Policy` | ⚠️ Không có (LOW, chưa sửa) |
| `/api/admin/users`, `/donations`, `/shares`, `/deleted-accounts` | ✅ 403 |
| `/admin` | ✅ Chuyển hướng về `/` |
| `/api/image/<id>` khi chưa đăng nhập | ✅ 401 |
| `/api/posts` khi chưa đăng nhập | ✅ Chỉ trả 11 truyện `public`, không có URL Worker / `sig=` (lỗi SEC-01 cũ không quay lại) |
| `/api/bookmarks` khi chưa đăng nhập | ✅ 401 |
| `/api/auth/login` với body JSON hỏng | ❌ **500** (lỗi SEC-D04, đã sửa trong mã) |
| Webhook donate không chữ ký / chữ ký sai | ✅ 401 |

## 3. Lỗi phát hiện

### SEC-D01 — Phiên đọc: spam Telegram và thổi phồng thời gian đọc — MEDIUM — Đã sửa
- **Endpoint**: `POST /api/posts/[id]/reading-session` · **Bảng**: `comics.accessedUsers.readingTime`
- **Tái hiện** (test tích hợp, tài khoản guest + truyện công khai): gửi 30 request liên tiếp với `durationSeconds: 86400`.
- **Thực tế trước sửa**: **30 tin nhắn Telegram** gửi tới nhóm admin trong ~3 giây; `readingTime` cộng thành **2.592.000 giây (30 ngày)**.
- **Nguyên nhân**: không giới hạn tần suất; tin tưởng hoàn toàn thời lượng do client tự khai; mỗi request đều gọi `logApiAction` (không chống flood).
- **Tác động**: bất kỳ tài khoản đã đăng ký nào cũng có thể làm ngập kênh Telegram của admin (che mất cảnh báo thật) và làm sai thống kê đọc.
- **Sửa**:
  - Giới hạn 6 phiên/phút/người dùng (`429` khi vượt).
  - Thời lượng ghi nhận ≤ thời gian thực đã trôi qua kể từ `lastAccessedAt` của người đó trên truyện (mở truyện hoặc phiên đọc trước); chưa có mốc thì tối đa 6 giờ.
  - Sau khi chặn trần, phiên < 10 giây không gửi Telegram; tin Telegram hiển thị thời lượng đã chặn trần, không phải số client gửi.
- **Kiểm chứng**: 30 request → ≤ 3 tin Telegram, `readingTime` ≤ 1 ngày. Luồng đọc thật không đổi (client gửi 1 phiên khi rời trang, sau khi đã ghi nhận truy cập lúc mở truyện).

### SEC-D02 — Nhánh cứu cánh Google Drive bỏ qua giới hạn thư mục — MEDIUM — Đã sửa
- **File**: `src/lib/driveDirect.ts`, `src/app/api/image/[id]/route.ts`
- **Mô tả**: khi Worker lỗi mạng/timeout/502, route ảnh tải trực tiếp từ Google Drive bằng OAuth. Worker luôn kiểm tra file nằm trong `GOOGLE_DRIVE_FOLDER_ID` (`fileIsInAllowedFolder`), nhưng nhánh cứu cánh thì **không** → đọc được **mọi ảnh** trong tài khoản Google Drive (vd. ảnh cá nhân) nếu biết file id.
- **Điều kiện khai thác**: tài khoản role `user`/`admin` (guest bị chặn bởi kiểm tra truyện sở hữu ảnh), biết file id, và Worker đang lỗi tạm thời. Khả năng khai thác thấp nhưng tác động là lộ dữ liệu ngoài phạm vi truyện.
- **Sửa**: trước khi tải nội dung, đọc metadata và kiểm tra file nằm trong thư mục gốc (tối đa 3 cấp, có cache thư mục đã xác minh) giống Worker; file trong thùng rác → 404; ngoài phạm vi → 403 (không tải nội dung). Không cấu hình `GOOGLE_DRIVE_FOLDER_ID` → tắt nhánh cứu cánh (fail-closed).
- **Kiểm chứng**: unit test với Drive giả lập (ngoài thư mục → 403 và **0 lần** tải nội dung; thư mục con 2 cấp → cho phép; thùng rác → 404; thiếu cấu hình → không dùng cứu cánh). Chưa tái hiện trên Drive thật.

### SEC-D03 — Service Worker lưu ảnh gốc của admin và không xóa khi đăng xuất — LOW — Đã sửa
- **File**: `public/sw.js`, `src/providers/AuthContext.tsx`
- **Mô tả**: Service Worker trả ảnh `/api/image/*` từ cache **mà không hỏi lại server**, bỏ qua `Cache-Control: no-store`, nên lưu cả ảnh gốc `?raw=1` / `?pre_scrambled=1` của admin. Cache không bị xóa khi đăng xuất/đổi tài khoản → người dùng kế tiếp trên **cùng máy** mở đúng URL vẫn nhận ảnh (kể cả ảnh gốc chưa xáo trộn).
- **Sửa**: không cache `raw=1` / `pre_scrambled=1` và phản hồi `no-store`; đổi tên cache sang `v2` để xóa cache cũ có thể chứa ảnh gốc; xóa cache ảnh khi đăng xuất và khi người dùng hiện tại khác chủ sở hữu cache trước đó (`src/lib/imageCacheClient.ts`).
- **Kiểm chứng**: xác nhận bằng đọc mã + build; **chưa kiểm thử trong trình duyệt**.

### SEC-D04 — Body JSON hỏng gây lỗi 500 và báo lỗi hệ thống về Telegram — LOW — Đã sửa
- **Route**: `auth/login`, `auth/register`, `contact` (công khai), `bookmarks`, `posts`, `posts/[id]`, `posts/[id]/chapters`, `posts/[id]/share` (2 chỗ), `tags` (2 chỗ), `admin/users/[id]`.
- **Tái hiện**: production `POST /api/auth/login` body `{bad` → **500**; test tích hợp xác nhận cả `bookmarks`.
- **Tác động**: lỗi của client bị tính là lỗi hệ thống; người lạ có thể tạo cảnh báo lỗi trên Telegram (bị giới hạn 1 tin/30 giây cho lỗi trùng).
- **Sửa**: bắt lỗi parse → `400 { error: 'Dữ liệu JSON không hợp lệ' }`.

### SEC-D05 — Phiên đọc trả chi tiết lỗi validation nội bộ — LOW — Đã sửa
- `reading-session` trả `details: parsed.error.format()` cho client. Đã bỏ, chỉ trả thông báo chung.

## 4. File thay đổi

| File | Thay đổi |
| :--- | :--- |
| `src/app/api/posts/[id]/reading-session/route.ts` | Rate limit, chỉ báo Telegram theo thời lượng đã chặn trần, bỏ `details` (D01, D05) |
| `src/lib/trackAccess.ts` | `recordReadingSession` chặn trần theo thời gian thực, trả `recordedSeconds` (D01) |
| `src/lib/driveDirect.ts`, `src/app/api/image/[id]/route.ts` | Kiểm tra phạm vi thư mục cho nhánh cứu cánh, xử lý 403 (D02) |
| `public/sw.js`, `src/lib/imageCacheClient.ts` (mới), `src/providers/AuthContext.tsx` | Không cache ảnh gốc / `no-store`, cache v2, xóa cache khi đăng xuất / đổi tài khoản (D03) |
| 11 route handler (mục D04) | Body JSON hỏng → 400 (D04) |
| `tests/integration/security-audit-dec.test.ts` (mới) | 3 ca tấn công: spam phiên đọc, JSON hỏng ở login/bookmarks |
| `src/lib/driveDirect.test.ts`, `src/lib/imageRouteFallback.test.ts` | Drive giả lập có metadata; +3 ca phạm vi thư mục |

## 5. Rủi ro còn lại / chưa kiểm tra

- **Không có CSP** (LOW): giảm tác động nếu sau này có lỗi XSS. Chưa thêm vì cần rà toàn bộ script/style inline (preloader, theme, font) để không làm hỏng giao diện.
- **Khóa 10 lần sai ở webhook donate** khóa nhầm SePay khi cấu hình sai — giữ nguyên theo quyết định của chủ dự án.
- **Dependency dev** còn 11 lỗ hổng (1 critical) trong công cụ dev; không chạy trên server.
- **Test donate lỗi ngẫu nhiên 1/9 lần** chạy song song (`chuyển thiếu…`), không tái hiện được khi chạy lại 8 lần; mã donate không thay đổi trong đợt này. Cần theo dõi thêm.
- **Chưa kiểm tra**: Cloudflare Worker đang deploy có đúng bản trong repo không; các luồng cần đăng nhập trên production (không dùng tài khoản thật); kiểm thử XSS toàn bộ giao diện; tải lớn.
- Tài khoản, mật khẩu, mã PIN và API key cũ đã xuất hiện trong lịch sử chat — nên đổi.

## 6. Việc cần làm khi triển khai

1. Đảm bảo `GOOGLE_DRIVE_FOLDER_ID` có trên Vercel (Production). Nếu thiếu, nhánh cứu cánh Google Drive sẽ tự tắt (ảnh vẫn tải qua Worker như bình thường).
2. Sau khi deploy, trình duyệt người đọc tự xóa cache ảnh `v1` cũ và tải lại ảnh một lần.
