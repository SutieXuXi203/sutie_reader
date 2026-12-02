# DONATION SYSTEM SECURITY AUDIT REPORT

Ngày kiểm thử: 2026-12-02 · Phạm vi: toàn bộ luồng Donate trên nhánh `main` (commit gốc `da7f681`)
Môi trường: MongoDB local (`127.0.0.1:27017`, database test riêng `sutie_test_donate`, xóa sau khi chạy). Không dùng tiền thật, không gửi Telegram thật, không chạm dữ liệu Production.

---

## 1. Executive Summary

Hệ thống Donate **không có ví, số dư, vật phẩm hay quyền lợi** nào được cấp cho người dùng. "Quyền lợi" duy nhất là:
hóa đơn chuyển `pending → paid` (người ủng hộ thấy màn hình cảm ơn), tên người ủng hộ được gắn vào bản ghi `Donation`, và thông báo Telegram cho admin. Vì vậy rủi ro tài chính trực tiếp thấp; rủi ro chính là **sai lệch dữ liệu đối soát** và **thông báo sai cho admin**.

Kiểm thử thực tế trên route handler thật phát hiện **4 lỗi đã xác minh** (1 HIGH, 2 MEDIUM, 1 LOW). Cả 4 lỗi **đã được sửa và kiểm thử lại**. Lỗi nặng nhất: **chuyển 1.000đ cho hóa đơn 100.000đ vẫn được đánh dấu `paid`**.

Không tìm thấy cách giả mạo thanh toán khi không có webhook secret: mọi request webhook không có hoặc sai secret đều bị từ chối và không ghi DB.

## 2. Donation Architecture

```
Người dùng ─► /donate (DonateClient.tsx)
   │  POST /api/donate/invoices {donorName, donorMessage, amount}
   ▼
DonationInvoice {code STxxxxxx, accessTokenHash, amount, status: pending}
   │  ← trả về code + token (token chỉ lưu dạng SHA-256)
   ▼
Người dùng quét VietQR, chuyển khoản ngân hàng thật với nội dung "STxxxxxx Ung Ho Sutie"
   ▼
SePay theo dõi tài khoản ngân hàng
   │  POST /api/donate/webhook  (X-SePay-Signature + X-SePay-Timestamp, HMAC-SHA256 trên raw body JSON)
   ▼
parseSepayWebhook → Donation (unique dedupeHash = gateway + mã giao dịch) → settleInvoice → Telegram admin
   ▲
Người dùng poll GET /api/donate/invoices/[code]?token=… để biết trạng thái
Admin xem GET /api/admin/donations (isAdmin)
```

| Thành phần | File |
| :--- | :--- |
| UI | `src/app/donate/page.tsx`, `src/app/donate/DonateClient.tsx` |
| Tạo hóa đơn | `src/app/api/donate/invoices/route.ts`, `src/lib/donateInvoice.ts` |
| Tra cứu hóa đơn | `src/app/api/donate/invoices/[code]/route.ts` |
| Webhook | `src/app/api/donate/webhook/route.ts`, `src/lib/donateWebhook.ts` |
| Admin | `src/app/api/admin/donations/route.ts` |
| Model | `src/models/Donation.ts`, `src/models/DonationInvoice.ts` |
| QR / deeplink | `src/lib/vietqr.ts` |

- **Payment Gateway**: không có cổng thanh toán có API xác minh; nguồn sự thật là webhook SePay. Xác thực bằng **chữ ký HMAC-SHA256** của SePay (xem DON-07). (Đường MacroDroid/Tasker — đọc thông báo BIDV trên điện thoại — đã được gỡ bỏ, xem DON-05.)
- **Trạng thái thực tế**: `DonationInvoice.status ∈ {pending, paid}`. Không có Failed/Cancelled/Expired/Refunded.
- **Refund**: không tồn tại → Phase 7 **N/A**.
- **Wallet/Balance/Reward/Inventory**: không tồn tại → các ca cộng tiền/vật phẩm **N/A**.
- **Lịch sử donate cho người dùng**: không có API liệt kê; người dùng chỉ xem được hóa đơn của mình qua `code + token`.

## 3. Functional Test Results

Bộ kiểm thử mới: `tests/integration/donate-security.test.ts` (21 ca ban đầu + 4 ca gỡ MacroDroid/Tasker + 4 ca TTL + 3 ca HMAC; route thật + MongoDB thật).

| | Trước khi sửa | Sau khi sửa |
| :--- | :--- | :--- |
| Total | 21 | 32 |
| Passed | 17 | **32** |
| Failed | 4 | 0 |
| Blocked | 0 | 0 |

Hồi quy toàn dự án sau khi sửa: `npm test` **261/261 pass**; `npm run test:integration` **72/72 pass** (các ca cần Redis bị bỏ qua vì không có `REDIS_TEST_URL`); `npm run build` **thành công**.

Not Tested / Blocked: xem mục 10.

## 4. Payment Security

| Hạng mục | Kết quả | Bằng chứng (test) |
| :--- | :--- | :--- |
| Sửa số tiền khi tạo hóa đơn (âm, thập phân, <1.000, >500tr, kiểu chuỗi, MAX_SAFE_INTEGER) | ✅ Từ chối 400, không ghi DB | `tạo hóa đơn: từ chối số tiền…` |
| Mass assignment (`status: 'paid'`, `paidAmount`, `code`, `userId`, `accessTokenHash`) | ✅ Bị bỏ qua (zod schema) | `mass-assignment…` |
| **Chuyển thiếu so với hóa đơn** | ❌→✅ **DON-01**, đã sửa | `chuyển thiếu…` |
| Số tiền dùng để đối soát | ✅ Lấy từ thông báo ngân hàng, không lấy từ hóa đơn/Frontend; khi retry lấy số tiền **đã lưu** | `khôi phục…` |
| Gọi webhook không/sai secret, secret sửa 1 ký tự | ✅ 401, không ghi DB | `webhook: không secret…` |
| Secret chưa cấu hình / < 16 ký tự | ✅ 503 fail-closed | `chưa cấu hình secret…` |
| Brute-force secret | ✅ Khóa sau 10 lần sai/IP (cả secret đúng cũng bị chặn khi đang khóa) | `brute-force secret…` |
| API đổi trạng thái hóa đơn phía người dùng | ✅ Không tồn tại PATCH/PUT/DELETE/GET-list | `không tồn tại endpoint…` |
| Replay cùng callback 5 lần | ✅ 1 Donation, `paidAt`/`donationId` không đổi | `replay…` |
| Callback cho hóa đơn đã paid | ✅ Không ghi đè `paidAmount`/`donationId` | `hóa đơn đã paid…` |
| Tiền ra, số âm, 0, NaN, chuỗi âm | ✅ `ignored`, không ghi DB | `số tiền bất thường…` |
| Số cực lớn dạng number (1e20) | ❌→✅ **DON-04**, đã sửa | `số tiền cực lớn…` |
| Mã hóa đơn chưa tồn tại | ✅ Không tạo hóa đơn ma | `callback mã hóa đơn đến trước…` |
| Chữ ký HMAC / timestamp chống replay | ✅ HMAC-SHA256 trên raw body + timestamp ±5 phút; sửa body/timestamp → 401 | `HMAC: …` |

## 5. Database Integrity

- `Donation.dedupeHash` **unique** → chống ghi trùng ở tầng DB, đã kiểm tra với 20 callback song song từ 20 IP: đúng 1 bản ghi, 0 lỗi 500.
- `DonationInvoice.code` **unique**; chuyển `pending → paid` bằng `findOneAndUpdate` có điều kiện trong filter → nguyên tử, chỉ 1 request thắng.
- Không dùng MongoDB transaction giữa `Donation.create` và cập nhật hóa đơn → có thể cập nhật một phần khi crash. Trước đây callback retry **không** khôi phục được (**DON-02**). Sau khi sửa, retry đối soát lại hóa đơn một cách idempotent.
- Double credit: không có số dư/vật phẩm; hóa đơn chỉ chuyển trạng thái một lần.
- Refund consistency: N/A.

## 6. Security Vulnerabilities

| ID | Lỗ hổng | Mức | Trạng thái |
| :--- | :--- | :--- | :--- |
| DON-01 | Chuyển thiếu vẫn đánh dấu hóa đơn `paid` | HIGH | Đã sửa |
| DON-02 | Crash giữa chừng làm hóa đơn kẹt `pending` vĩnh viễn | MEDIUM | Đã sửa |
| DON-03 | Từ bất kỳ dạng `ST` + 6 ký tự (vd `STANDARD`) được tính là donate | MEDIUM | Đã sửa |
| DON-04 | Số tiền dạng number không giới hạn trên | LOW | Đã sửa |
| DON-05 | Dedupe không có `transactionId` dựa vào thời gian | LOW | Đã xử lý (gỡ MacroDroid/Tasker) |
| DON-06 | Hóa đơn pending không bao giờ hết hạn | LOW | Đã sửa (TTL 72 giờ) |
| DON-07 | Webhook chỉ có shared secret tĩnh | INFO | Đã sửa (HMAC-SHA256 + chống replay 5 phút) |

Các mục Phase 6 khác đã kiểm tra:
- **IDOR hóa đơn**: thiếu token, token sai, token của hóa đơn khác → đều 404; so khớp bằng hash + `safeEqual`. Response không lộ `accessTokenHash`/`userId`.
- **Admin**: `/api/admin/donations` không đăng nhập → 403.
- **NoSQL injection**: tham số `code` được kiểm tra regex `^ST[A-Z0-9]{6}$`; body tạo hóa đơn qua zod; webhook chỉ dùng giá trị đã `cleanText` làm chuỗi → không có đường đưa object `$` vào truy vấn.
- **XSS/Telegram**: tin nhắn gửi dạng text thuần (không `parse_mode`) → tên/lời nhắn không chèn được markup.
- **Lộ secret**: `.env` bị `.gitignore`, chỉ `.env.example` được theo dõi; lỗi 500 trả thông báo chung, không lộ stack trace.
- **Rate limit**: tạo hóa đơn 20/phút/IP (đã kiểm chứng: 20 × 201, 2 × 429), poll 60/phút/IP, webhook 30/phút/IP. IP lấy theo phần tử thứ N từ cuối `X-Forwarded-For` (chống giả mạo).

## 7. Performance Audit

Đo trên máy local (MongoDB local, không Redis), số liệu chỉ mang tính tham khảo:
- Webhook hợp lệ end-to-end: ~40–140 ms/request.
- 20 webhook đồng thời: ~230 ms tổng, không lỗi.
- 10 request tạo hóa đơn đồng thời: ~45 ms tổng.
- Truy vấn dùng index: `Donation.dedupeHash` (unique), `DonationInvoice.code` (unique), `status`, `userId`, `receivedAt`. Không phát hiện N+1.
- Không chạy load test lớn (không có môi trường staging được phép).

## 8. Bugs Found

### DON-01 — Chuyển thiếu vẫn được đánh dấu đã thanh toán
- **Module**: Webhook / đối soát hóa đơn · **Severity**: HIGH
- **Endpoint**: `POST /api/donate/webhook` · **Bảng**: `donationinvoices`, `donations`
- **Steps**: tạo hóa đơn 100.000đ → gửi webhook `transferAmount: 1000`, nội dung chứa mã hóa đơn.
- **Expected**: hóa đơn vẫn `pending`. **Actual (trước sửa)**: `'paid' !== 'pending'`. Người dùng thấy "đã nhận ủng hộ", admin thấy tên người ủng hộ gắn với giao dịch 1.000đ.
- **Root cause**: `findOneAndUpdate({ code, status: 'pending' })` không so sánh `amount` của hóa đơn với số tiền nhận.
- **Fix**: thêm điều kiện `$or: [{ amount: { $lte: 0 } }, { amount: { $lte: receivedAmount } }]` vào filter (vẫn nguyên tử). Chuyển thiếu → hóa đơn giữ `pending`, Telegram có dòng "⚠️ Chuyển thiếu", response có `invoiceStatus: 'underpaid'`. Chuyển đủ sau đó → `paid`.
- **Verification**: test `chuyển thiếu…` pass (cả bước chuyển đủ sau đó).

### DON-02 — Callback retry không khôi phục được hóa đơn sau khi server lỗi giữa chừng
- **Severity**: MEDIUM · **Endpoint**: `POST /api/donate/webhook`
- **Steps**: ghi sẵn `Donation` với đúng `dedupeHash` (mô phỏng crash sau `Donation.create`) → gửi lại callback.
- **Expected**: không ghi trùng, hóa đơn được đối soát thành `paid`. **Actual (trước sửa)**: trả `duplicate: true`, hóa đơn kẹt `pending` mãi mãi.
- **Root cause**: nhánh lỗi `11000` trả về ngay, bỏ qua bước cập nhật hóa đơn; hai thao tác không nằm trong transaction.
- **Fix**: khi trùng, đọc Donation đã lưu; nếu chưa gắn `invoiceCode` thì chạy `settleInvoice` với `_id` và **số tiền đã lưu** (không dùng số tiền trong request lặp). Không gửi Telegram lần hai.
- **Verification**: test `khôi phục…` pass; test replay/đồng thời vẫn pass (không double).

### DON-03 — Chuyển khoản thường bị thống kê là donate
- **Severity**: MEDIUM (toàn vẹn dữ liệu thống kê admin)
- **Steps**: webhook với nội dung `thanh toan goi STANDARD thang 12`.
- **Expected**: `matchedKeyword = false`. **Actual (trước sửa)**: `true` → cộng vào `donateAmount` trên trang admin.
- **Root cause**: `matchedKeyword = Boolean(invoiceCode) || …` với `invoiceCode` chỉ là kết quả regex `ST[A-Z0-9]{6}`, chưa kiểm tra hóa đơn tồn tại.
- **Fix**: route lưu `matchedKeyword` chỉ theo từ khóa; `settleInvoice` đặt `true` khi mã khớp hóa đơn thật.
- **Verification**: test `mã STxxxxxx không tồn tại…` pass.

### DON-04 — Số tiền dạng number không có giới hạn trên
- **Severity**: LOW (cần secret webhook)
- **Steps**: webhook `{ amount: 1e20 }`. **Actual (trước sửa)**: Donation được ghi với 1e20 → làm hỏng `totalAmount`.
- **Root cause**: nhánh chuỗi giới hạn 1.000 tỷ nhưng nhánh number thì không.
- **Fix**: áp cùng ngưỡng `MAX_NOTIFICATION_AMOUNT` cho cả hai nhánh.
- **Verification**: test tích hợp `số tiền cực lớn…` + unit test mới trong `donateWebhook.test.ts` pass.

### DON-05 — Dedupe dựa vào thời gian khi không có transactionId (đã xử lý)
- **Severity**: LOW.
- Trước đây, với MacroDroid/Tasker (không có mã giao dịch), `dedupeHash` dựa vào số tiền + nội dung + thời gian trong thông báo, hoặc **bucket 15 giây** → có thể ghi trùng khi retry chậm, hoặc gộp mất hai khoản ủng hộ giống hệt nhau.
- **Fix**: dự án không dùng MacroDroid/Tasker nên đã gỡ hẳn: webhook chỉ nhận payload JSON SePay (`transferType: "in"`), **bắt buộc** có `referenceCode` hoặc `id` (thiếu → `ignored: missing_transaction_id`). `dedupeHash` chỉ còn phụ thuộc gateway + mã giao dịch, giữ đúng công thức cũ nên tương thích với bản ghi SePay đã có. Bỏ phân tích text thông báo BIDV và body form-urlencoded.
- `Donation.source` vẫn giữ giá trị enum cũ (`macrodroid`, `tasker`) để bản ghi lịch sử hợp lệ (không đổi schema), mặc định mới là `sepay`.
- **Verification**: 4 ca tích hợp mới (header cũ → 401, payload text/form cũ không được ghi, thiếu mã giao dịch bị bỏ qua, hai khoản giống hệt nhưng khác mã → ghi đủ 2) + unit test pass.

### DON-06 — Hóa đơn pending không hết hạn (đã sửa)
- **Severity**: LOW. Endpoint tạo hóa đơn không cần đăng nhập (20/phút/IP) → collection có thể phình vô hạn.
- **Fix**:
  - `DonationInvoice.expiresAt` (không có default) + TTL index `{ expiresAt: 1 }, { expireAfterSeconds: 0 }`.
  - Tạo hóa đơn: `expiresAt = now + 72 giờ` (`DONATION_INVOICE_TTL_MS`).
  - Webhook đối soát thành công: `$unset: { expiresAt }` trong cùng lệnh `findOneAndUpdate` → hóa đơn đã paid không bao giờ bị xóa. Chuyển thiếu thì giữ hạn.
  - Tra cứu hóa đơn pending đã quá hạn nhưng TTL chưa kịp quét → 404.
  - Giao dịch đến sau khi hóa đơn bị xóa vẫn được ghi `Donation` + Telegram, chỉ thiếu tên người ủng hộ (`invoiceStatus: 'not_found'`).
- **Migration / Rollback**: chỉ thêm trường tùy chọn và index; Mongoose tự tạo index khi khởi động (`autoIndex` bật, trừ khi `MONGOOSE_AUTO_INDEX=false` — khi đó cần tạo index thủ công). Hóa đơn tạo trước bản cập nhật không có `expiresAt` nên **không** tự xóa; muốn dọn có thể chạy một lần: `db.donationinvoices.updateMany({ status: 'pending', expiresAt: { $exists: false } }, [{ $set: { expiresAt: { $add: ['$createdAt', 259200000] } } }])`. Rollback: `db.donationinvoices.dropIndex('expiresAt_1')`.
- **Verification**: 4 ca tích hợp + 1 unit test pass; kiểm chứng TTL thật trên MongoDB local (database tạm): tài liệu `expiresAt` đã qua bị xóa sau 15 giây, tài liệu còn hạn và tài liệu paid (không có `expiresAt`) vẫn còn.

### DON-07 — Webhook chỉ có shared secret tĩnh (đã sửa)
- **Severity**: INFO (sẽ thành CRITICAL nếu donate gắn quyền lợi).
- **Trước**: SePay gửi `Authorization: Apikey <key>` nguyên văn trong mỗi request. Ai thấy key một lần (log, proxy) là giả mạo được mãi; key không bảo vệ nội dung (sửa `transferAmount` không bị phát hiện); không có timestamp chống replay.
- **Fix** (theo tài liệu SePay, phương thức được SePay khuyến nghị):
  - `verifySepaySignature()`: kiểm tra `X-SePay-Signature: sha256=<hex>` = `HMAC-SHA256(secret, "{X-SePay-Timestamp}.{raw body}")`, so sánh hằng thời gian (`crypto.timingSafeEqual`).
  - Ký trên **byte gốc** của body (`request.arrayBuffer()`), không ký lại JSON đã parse → đúng cả với nội dung tiếng Việt.
  - Timestamp lệch quá **±5 phút** → 401 (chống replay request cũ; replay trong 5 phút bị `dedupeHash` chặn).
  - Sai chữ ký vẫn bị đếm vào khóa brute-force 10 lần/IP/15 phút; body > 16KB bị chặn trước khi tính HMAC.
  - Gỡ hoàn toàn xác thực API key (`Authorization: Apikey`, `x-webhook-secret`, `Bearer`).
- **Verification**: 4 unit test (vector HMAC độc lập, hex hoa/thường, sửa body/timestamp/secret, sai định dạng, cửa sổ ±300s/±301s) + 4 ca tích hợp (sửa số tiền sau khi ký → 401 và hóa đơn vẫn pending; timestamp cũ/tương lai 6 phút → 401; body Unicode hợp lệ → 200; header API key cũ → 401). Mọi request trong bộ tích hợp đều được ký HMAC thật.
- **Triển khai**: trên my.sepay.vn đổi phương thức xác thực webhook sang **HMAC-SHA256**, tạo Secret Key, đặt vào `DONATE_WEBHOOK_SECRET` **cùng lúc** với deploy. Chưa kiểm thử với request SePay thật (BLOCKED).
- **Còn lại**: nếu Secret Key lộ (biến môi trường hosting, tài khoản SePay) vẫn giả mạo được → bảo vệ tài khoản SePay/hosting, đổi key khi nghi lộ. Nâng cấp thêm (tùy chọn): giới hạn IP nguồn SePay, đối soát định kỳ qua API giao dịch SePay.

## 9. Fixes Applied

| File | Thay đổi |
| :--- | :--- |
| `src/app/api/donate/webhook/route.ts` | Đọc raw body trước khi xác thực chữ ký HMAC (DON-07). Thêm `settleInvoice()` (kiểm tra đủ tiền trong filter nguyên tử, gắn người ủng hộ, `matchedKeyword` chỉ khi hóa đơn thật); khôi phục đối soát khi callback trùng bằng dữ liệu đã lưu; trả `invoiceStatus`; bỏ option `new` đã deprecated. (DON-01/02/03) |
| `src/lib/donateWebhook.ts` | `verifySepaySignature` / `computeSepaySignature` (HMAC-SHA256, ±5 phút), gỡ xác thực API key (DON-07). Giới hạn số tiền dạng number; dòng cảnh báo chuyển thiếu trong Telegram (DON-01/04). Chỉ còn `parseSepayWebhook`: bắt buộc `transferType: "in"` + mã giao dịch, chỉ body JSON; gỡ phân tích thông báo BIDV/MacroDroid/Tasker (DON-05). |
| `src/models/Donation.ts` | `source` mặc định `sepay` (giữ enum cũ cho dữ liệu lịch sử). |
| `src/models/DonationInvoice.ts` | Trường `expiresAt` + TTL index, hằng `DONATION_INVOICE_TTL_MS` (DON-06). |
| `src/app/api/donate/invoices/route.ts` | Đặt `expiresAt` = tạo + 72 giờ, trả về trong response (DON-06). |
| `src/app/api/donate/invoices/[code]/route.ts` | Hóa đơn pending quá hạn → 404; trả `expiresAt` (DON-06). |
| `.env.example` | Mô tả `DONATE_WEBHOOK_SECRET` là API key SePay. |
| `src/lib/donateWebhook.test.ts` | Viết lại theo payload SePay (13 ca). |
| `src/lib/donateInvoice.test.ts` | +1 unit test TTL index. |
| `tests/integration/donate-security.test.ts` | Mới: 32 ca tích hợp bảo mật Donate (request được ký HMAC thật). |

API contract: response webhook có thêm trường tùy chọn `invoiceStatus`; response tạo/tra cứu hóa đơn có thêm `expiresAt`. **Thay đổi có chủ đích**: webhook chỉ nhận chữ ký HMAC (`X-SePay-Signature`/`X-SePay-Timestamp`), không còn nhận `Authorization: Apikey`, `x-webhook-secret`, `Bearer`, body form-urlencoded hoặc payload text thông báo (MacroDroid/Tasker). Không đổi schema DB.

Lệnh tái kiểm:
```bash
npm test
MONGODB_TEST_URI=mongodb://127.0.0.1:27017/sutie_test npm run test:integration
npm run build
```

## 10. Remaining Risks

- Hóa đơn pending tạo trước bản cập nhật DON-06 không tự xóa cho tới khi chạy lệnh bổ sung `expiresAt` một lần (mục DON-06).
- Chuyển thiếu nhiều lần không cộng dồn: 2 lần 50.000đ cho hóa đơn 100.000đ → hóa đơn vẫn `pending` (admin vẫn thấy cả hai giao dịch + cảnh báo trên Telegram). Giao diện người dùng tiếp tục hiển thị "đang chờ".
- Chỉ còn rủi ro lộ Secret Key HMAC (xem DON-07).
- **BLOCKED**: kiểm thử với payload và chữ ký SePay thật (không có thiết bị/tài khoản test; không dùng tiền thật). Các ca Redis (rate limit phân tán) bị bỏ qua vì không có `REDIS_TEST_URL`. Không kiểm thử E2E trên trình duyệt hay môi trường staging; không load test.
- **N/A**: Refund, ví/số dư, phần thưởng, lịch sử donate của người dùng (không tồn tại trong mã nguồn).

## 11. Final Assessment

| Hạng mục | Đánh giá |
| :--- | :--- |
| Donation Functional Integrity | Tốt sau khi sửa DON-01/02 |
| Payment Security | Tốt — webhook ký HMAC, chống sửa nội dung và replay; vẫn phụ thuộc bí mật của Secret Key |
| API Security | Tốt — validate bằng zod/regex, không mass assignment, không IDOR |
| Backend Security | Tốt — fail-closed khi thiếu secret, chống brute-force, lỗi không lộ thông tin |
| Database Integrity | Khá — unique index + update nguyên tử; không có transaction nhưng đã có đường khôi phục |
| Authentication & Authorization | Tốt — admin route kiểm tra `isAdmin`, hóa đơn cần token |
| Anti-Fraud Protection | Tốt — chống replay/song song đã kiểm chứng; dedupe chỉ theo mã giao dịch SePay |
| Performance | Đạt ở quy mô local; chưa load test |
| Deployment Readiness | Sẵn sàng triển khai các bản sửa; nên thử một giao dịch SePay thật số tiền nhỏ sau khi deploy |

Báo cáo này không khẳng định hệ thống an toàn tuyệt đối; kết luận chỉ áp dụng cho các ca đã kiểm thử ở trên.
