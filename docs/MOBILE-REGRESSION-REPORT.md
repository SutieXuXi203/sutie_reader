# Kiểm tra hồi quy sau khi tối ưu mobile

- **Ngày:** 2026-12-25
- **Phạm vi:** code đang có trong thư mục làm việc, so với commit `7bf239d`
- **Kết luận:** không phát hiện chức năng nào bị hỏng trong phạm vi đã kiểm tra. Còn 3 test tích hợp trượt, cả 3 cũng trượt trên code gốc. Chưa kiểm tra trên điện thoại thật.

## PASS

| Kiểm tra | Kết quả |
|---|---|
| `npm test` | 301/301 |
| `npx tsc --noEmit` | Không lỗi |
| `npm run lint` | Không lỗi |
| `node scripts/check-mojibake.mjs` | Đạt |
| `next build` trên bản sao có mã nguồn giống hệt | Đạt |
| CLS ở 5 viewport: trang chủ khách, trang chủ đã đăng nhập, trình đọc | 0 ở cả 15 trường hợp |
| Ảnh chụp 10 trang ở 390×844 và 1440×900 so với bản gốc | Lệch tối đa 0,009%; riêng trang chủ khách 0,575% và 0,134% do câu chào của linh vật được chọn ngẫu nhiên |
| Tràn ngang | Không có |

Ở vòng kiểm tra trước các sửa đổi cuối, 10 trang cũng đã được so ảnh ở đủ 5 viewport mobile, không tràn ngang và không lệch bố cục. Trên bản cuối chỉ chụp lại 390×844 và desktop.

### Kiểm tra chức năng trên trình duyệt: 19/19

Bản gốc đạt 17/19. Hai lỗi có sẵn, "đọc tiếp cùng chương" và "đọc tiếp ở chương khác" dừng sai trang, nay đã hết.

- **Trang chủ:** màn hình chờ, hộp đăng nhập, "Đang đọc dở", bỏ đánh dấu, phân trang, sắp xếp, tìm kiếm, nút Back, chế độ giảm chuyển động.
- **Trình đọc:** vẽ ảnh đúng, chống trích xuất ảnh còn nguyên, đọc tiếp, chuyển chương, ảnh lỗi và tải lại, cổng 18+.
- **Trang khác:** Sản phẩm (phân trang), Ủng hộ, Liên hệ, Mở khóa, Quản trị (tải trang không lỗi).

### Truyện 18+: 8/8

Bản gốc đạt 1/8. Đã kiểm tra: đọc tiếp cùng chương, đọc tiếp chương khác, bấm xác nhận ngay, đợi 9 giây ở cổng, lưu tiến độ khi chưa có bookmark, lưu vị trí mới sau khi đọc tiếp, rời trang khi còn ở cổng, và truyện thường để đối chứng.

Ở lượt chạy đầu trên bản cuối, kiểm tra "ảnh lỗi hiện nút tải lại" trượt một lần. Nguyên nhân có khả năng nhất là script bấm đúng lúc reader đang tự thử lại. Sau khi sửa script, kiểm tra này đạt 3/3 lượt trên cả hai bản.

## FAIL

`npm run test:integration` đạt 89/92. Ba test sau trượt giống hệt trên code gốc. Nguyên nhân đã được tìm ra ở một nhánh riêng; bản sửa chưa có trong code này:

| Test | Hiện tượng | Nguyên nhân |
|---|---|---|
| `security-routes.test.ts`: lỗi DB khi kiểm quyền phải trả 503 | Trả 200 | Test giả lập lỗi ở `Post.findById`, trong khi route đã chuyển sang `Post.aggregate`. Route vẫn trả 503 khi DB lỗi |
| `password-reset-status.test.ts`: chuỗi trạng thái đổi mật khẩu | Trả 500 thay vì 200 | `after()` của Next.js báo lỗi khi test gọi thẳng route. Người dùng thật không bị ảnh hưởng |
| `phase-b.test.ts`: không được có truy vấn `$regex` | Điều kiện kiểm tra không đạt | Test khớp nhầm `$regexMatch`, toán tử chỉ lọc ảnh trong bài đã tìm thấy |

## Vấn đề còn lại

| Mức | Vấn đề |
|---|---|
| MEDIUM | Trên CPU chậm 4 lần, vẫn vượt ngưỡng INP 200 ms: mở tab Người dùng (656 ms), mở menu tài khoản (456), đổi chương (392), đổi giao diện (368), mở sắp xếp (344) |
| MEDIUM | Slow 4G: khách vào trang chủ lần đầu vẫn chờ khoảng 9 giây, trang Sản phẩm khoảng 6 giây |
| LOW | Truyện 18+: nếu dừng ở cổng xác nhận quá 6 giây, trang cần đọc không còn được tải trước các trang khác. Vị trí đọc vẫn đúng. Nhận định từ code, chưa đo |
| MEDIUM | Trang Liên hệ vẫn dùng nhiều CPU khi đứng yên (434 ms mỗi giây) |
| LOW | TBT trang chủ trên Slow 4G tăng 14–29% |
| LOW | Đổi giao diện sáng/tối lần thứ hai chậm hơn bản gốc (312 → 376 ms) |
| LOW | Khoảng 65–85KB JS chưa dùng lúc tải trang |

## Thay đổi hành vi cần biết

- Khung chờ của trang truyện cao đúng tỉ lệ ảnh thay vì 300px, nên thanh cuộn dài hơn khi ảnh chưa tải. Khung báo lỗi ảnh cũng nằm giữa khung cao này.
- 8 ảnh bìa dưới màn hình đầu tiên của trang chủ tải sau khi màn hình chờ tắt.
- Nền sao trên điện thoại vẽ 30 lần mỗi giây. Trên màn hình 120Hz, sao trôi bằng tốc độ ở 60Hz, tức chậm hơn trước.
- Các sửa đổi nằm trong code dùng chung nên cũng áp dụng cho desktop.

## Chưa kiểm tra được

- **Điện thoại thật:** FPS, nhiệt, pin, bộ nhớ và cảm giác cuộn trên iOS/Android.
- **Safari/iOS:** mọi phép đo dùng Chrome.
- **Production:** TTFB, CDN, ảnh thật từ Google Drive, HTTP/2 và HTTP/3.
- **Dữ liệu người dùng thật** (field data).
- **Thanh toán, gửi email, tạo hóa đơn, gửi form liên hệ:** chỉ kiểm tra tải trang và nhập liệu, không gửi thật.
- **`npm run build` ngay trong repo:** không chạy vì `.env` ở đó trỏ tới dịch vụ thật. Đã build bản sao có mã nguồn giống hệt.
- **Hiệu suất desktop:** chỉ so ảnh giao diện, không đo tốc độ.
