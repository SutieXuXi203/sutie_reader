# Báo cáo hiệu suất mobile: hiện trạng trước khi tối ưu

- **Ngày đo:** 2026-12-25
- **Mã nguồn:** nhánh `main`, commit `7bf239d` (chưa có sửa đổi nào)
- **Báo cáo liên quan:** [so sánh trước/sau](MOBILE-PERFORMANCE-BEFORE-AFTER.md), [các sửa đổi](MOBILE-PERFORMANCE-FIXES.md), [kiểm tra hồi quy](MOBILE-REGRESSION-REPORT.md)

## Đánh giá chung

Lượng JS và số request ở mức chấp nhận được. Vấn đề chính là **thứ tự và thời điểm hiển thị**: nội dung có sẵn trong HTML nhưng vô hình tới khi JS chạy xong, trang truyện cần đọc phải chia băng thông với các trang khác, và bố cục nhảy khi dữ liệu về.

| Chỉ số | Ngưỡng | Kết quả bản gốc (390×844) | Trang/component gây ra |
|---|---|---|---|
| LCP | ≤ 2,5s | Đạt trên mạng nhanh. Slow 4G + CPU chậm 4 lần: trang chủ khách 7,4s, trang chủ đã đăng nhập 13,2s | `SitePreloader`, ảnh bìa trong `HomeClient` |
| INP | ≤ 200ms | Đạt ở CPU thường (≤168ms). CPU chậm 4 lần: sang trang 2 là 896ms, sắp xếp 824ms | `HomeClient`, `PostCard` |
| CLS | ≤ 0,1 | Không đạt: trang chủ đã đăng nhập tới 0,567; trình đọc tới 1,332 | Mục "Đang đọc dở", `ReaderImage` |

## Môi trường

| Hạng mục | Giá trị |
|---|---|
| Trình duyệt | Chrome headless, giả lập mobile, có cảm ứng |
| Viewport | 320×568, 375×667, 390×844, 430×932, 768×1024 |
| Mạng | Không giới hạn, 4G, Slow 4G (giới hạn qua DevTools) |
| CPU | Bình thường và chậm 4 lần |
| Bản chạy | `next build` + `next start` trên máy local |
| Dữ liệu | MongoDB riêng với dữ liệu giả: 120 truyện, ảnh trang truyện khoảng 550–590KB |
| Lighthouse | 13.9.1, cấu hình mobile |

### Giới hạn của phép đo

- **Chưa đo trên điện thoại thật.** Mọi số liệu là giả lập trên trình duyệt máy tính.
- **Không có dữ liệu người dùng thật** (field data/CrUX). INP trong báo cáo là số đo trong phòng thí nghiệm.
- Server chạy local nên TTFB không phản ánh production. Kết nối là HTTP/1.1, production qua CDN thường dùng HTTP/2 hoặc HTTP/3.
- Ảnh giả nhiễu hơn ảnh truyện thông thường nên dung lượng có thể cao hơn thực tế.
- Service worker bị bỏ qua khi giới hạn mạng.
- **LCP bỏ qua `<canvas>`**, mà trang truyện được vẽ bằng canvas. Vì vậy báo cáo dùng thêm chỉ số "thời gian tới khi trang truyện cần đọc hiện ra".
- **FCP/LCP tính cả phần tử có độ mờ 0,001**, tức nội dung người dùng chưa nhìn thấy. Vì vậy báo cáo dùng thêm chỉ số "thấy nội dung": tiêu đề của trang đạt độ mờ từ 0,9 và không bị lớp nào che.

## Các trang đã kiểm tra

Điều kiện: 390×844, mạng không giới hạn, CPU thường, 1 lượt.

| Trang | FCP (ms) | LCP (ms) | CLS | TBT (ms) | Dung lượng (KB) | JS của trang (KB, gzip) |
|---|---|---|---|---|---|---|
| Trang chủ, khách | 612 | 612 | 0 | 65 | 716 | 382 |
| Trang chủ, đã đăng nhập | 396 | 2424 | **0,371** | 29 | 1982 | 382 |
| Trình đọc | 232 | 656 | **0,197** | 114 | phụ thuộc số trang đã tải | 354 |
| Chi tiết truyện, khách | 136 | 136 | 0 | 20 | 565 | 354 |
| Sản phẩm | 244 | 924 | 0 | 111 | 620 | 365 |
| Quản trị | 872 | 924 | 0 | 0 | 1430 | 370 |
| Ủng hộ | 220 | 220 | 0 | 69 | 621 | 365 |
| Liên hệ | 376 | 376 | 0 | 13 | 591 | 342 |
| Mở khóa | 256 | 256 | 0 | 10 | 570 | 342 |
| Đặt lại mật khẩu | 164 | 164 | 0 | 20 | 582 | 345 |

### CLS theo viewport

| Trang | 320 | 375 | 390 | 430 | 768 |
|---|---|---|---|---|---|
| Trang chủ, đã đăng nhập | 0,567 | 0,464 | 0,371 | 0,338 | 0,013 |
| Trình đọc, mở mới | 0,125 | 0,189 | 0,197 | 0,229 | 0,535 |
| Trình đọc, đọc tiếp (4G) | chưa đo | chưa đo | 0,878–1,221 | chưa đo | 1,000 |

Trang chủ khách nằm trong khoảng 0,013–0,048.

### CPU khi trang đứng yên, bộ nhớ, cuộn

- **CPU (chậm 4 lần):** trang Liên hệ dùng 438 ms mỗi giây, trang chủ đã đăng nhập 398, Mở khóa 388, Ủng hộ 320, trang chủ khách 277, trình đọc 9. Phần lớn là canvas nền sao.
- **Bộ nhớ:** qua 6 vòng đi lại giữa các trang, số node (1542) và listener (1077) không đổi, heap từ 9,9 lên 11,3MB rồi chững dần. Không thấy dấu hiệu rò rỉ.
- **Canvas trình đọc:** 5–18 canvas cùng lúc, 41–83MB ở lượt đo đầu và tới 98,9MB ở lượt đo bộ nhớ.
- **Cuộn (chậm 4 lần):** 130 khung hình/giây ở trang chủ, 142 ở trình đọc, không có tác vụ dài. Đây là nhịp `requestAnimationFrame` trên màn hình ảo khoảng 130–140Hz, không phải FPS đo trên điện thoại.

## Danh sách vấn đề

Số liệu dưới đây lấy ở CPU chậm 4 lần. Cách sửa chi tiết ở [báo cáo sửa đổi](MOBILE-PERFORMANCE-FIXES.md).

| # | Mức | Trang | Component / file | Nguyên nhân | Ảnh hưởng | Cách tái hiện |
|---|---|---|---|---|---|---|
| 1 | CRITICAL | Mọi trang | `src/app/template.tsx` | motion `initial={{ opacity: 0 }}` làm HTML từ server vô hình tới khi JS chạy xong | Slow 4G: phải chờ hơn 6 giây mới thấy nội dung trang Liên hệ, Ủng hộ, Mở khóa | Giới hạn Slow 4G, mở `/contact` |
| 2 | CRITICAL | Trình đọc | `PostDetailClient.tsx`, `ReaderImage.tsx` | 5–8 ảnh tải song song, khi đọc tiếp tải cả các trang ở giữa | 4G: trang đầu hiện sau 5,5–6,3 giây. Đọc tiếp ở trang 26: quá 20 giây chưa hiện, tải hơn 24MB | Lưu bookmark ở trang 26, mở lại truyện |
| 3 | CRITICAL | Trình đọc, trang chủ | `ReaderImage.tsx`, `ScrambledCanvas.tsx`, `HomeClient.tsx` | Khung chờ cố định 300px; "Đang đọc dở" tải sau | CLS tới 1,332 | Mở truyện ở 768×1024 |
| 4 | HIGH | Trang chủ | `SitePreloader.tsx`, `PostCard.tsx` | Màn hình chờ đợi đủ mọi ảnh bìa, và hiện lại trong cùng phiên | Slow 4G: 13,7–15,4 giây mới vào được trang | Đăng nhập, mở `/` trên Slow 4G |
| 5 | HIGH | Trang chủ, Sản phẩm | `PostCard.tsx`, `HomeClient.tsx` | Dựng lại 12 thẻ đồng bộ, mỗi thẻ có 3 icon động không bao giờ nhận chạm | INP 824–912 ms | Bấm sang trang 2 hoặc chọn "Tên A–Z" |
| 6 | HIGH | Trình đọc | `ScrambledCanvas.tsx` | Ảnh được giải mã trên luồng chính | 240–410 ms mỗi ảnh | Ghi Performance trace khi mở truyện |
| 7 | HIGH | Trình đọc | `PostDetailClient.tsx` | Reader mở chương đầu trước rồi mới chuyển sang chương đã lưu | Lỗi chức năng: đọc tiếp dừng sai trang (16 thay vì 26; 8 thay vì 12) | Lưu bookmark ở chương khác, mở lại |
| 8 | MEDIUM | Trang có nền sao | `gravity-stars.tsx` | Vẽ lại ở mỗi khung hình | Tốn 277–438 ms CPU mỗi giây khi đứng yên | Mở `/donate`, để yên |
| 9 | MEDIUM | Trang chủ | `SiteNav.tsx`, thư viện menu | Chi phí trải đều trong thư viện, không có một điểm gây chậm duy nhất | Mở menu tài khoản 456–584 ms, menu sắp xếp 384–424 ms | Bấm avatar |
| 10 | MEDIUM | Quản trị | `src/app/admin/AdminClient.tsx` | Hiệu ứng tab của motion buộc trình duyệt tính lại bố cục | Mở tab Người dùng 648 ms | Bấm tab Người dùng |
| 11 | LOW | Mọi trang | `globals.css` | Font logo ở định dạng TTF | 21,9KB sau gzip | Xem tab Network |
| 12 | LOW | Mọi trang | Bundle | Khoảng 65–85KB JS chưa dùng lúc tải trang | Tăng thời gian chạy JS | Lighthouse |
| 13 | HIGH | Trình đọc, truyện 18+ | `PostDetailClient.tsx` | Đọc tiếp và theo dõi trang chạy khi cổng xác nhận tuổi còn che | Lỗi chức năng: mất vị trí đọc tiếp, tiến độ không được lưu | Mở truyện 18+ có bookmark, đợi 1 giây rồi bấm xác nhận |

## Lighthouse mobile, bản gốc

Mạng và CPU được Lighthouse mô phỏng. Mỗi ô là hai lượt đo.

| Trang | Điểm | FCP (ms) | LCP (ms) | CLS | TBT (ms) | Speed Index (ms) |
|---|---|---|---|---|---|---|
| Trang chủ, khách | 98 / 99 | 1356 / 1355 | 1732 / 1657 | 0,026 / 0,026 | 97 / 22 | 2835 / 2389 |
| Trang chủ, đã đăng nhập | 76 / 82 | 915 / 920 | 6597 / 1525 | 0,026 / 0,379 | 74 / 66 | 2993 / 2031 |
| Trình đọc | 58 / 50 | 796 / 756 | 5152 / 5014 | 0,220 / 0,438 | 467 / 458 | 2833 / 3223 |
| Ủng hộ | 99 / 100 | 1206 / 1207 | 1206 / 1207 | 0 / 0 | 96 / 86 | 1848 / 1699 |

Trang chủ đã đăng nhập dao động mạnh giữa hai lượt vì phần tử LCP và cú nhảy bố cục phụ thuộc thời điểm màn hình chờ tắt. Speed Index của các trang còn lại chưa được đo ở giai đoạn này.
