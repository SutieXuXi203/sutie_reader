# So sánh hiệu suất mobile trước và sau

- **Ngày đo:** 2026-12-25
- **Before:** commit `7bf239d`. **After:** code đang có trong thư mục làm việc, chưa commit.
- **Điều kiện chung:** Chrome headless giả lập mobile, 390×844, CPU chậm 4 lần, hai bản chạy xen kẽ trên cùng máy. Số liệu là trung vị của 3 lượt, trừ khi ghi khác.
- **Đây là số đo phòng thí nghiệm.** Chưa có số đo trên điện thoại thật hay từ người dùng thật.

"Thấy nội dung" là lúc tiêu đề của trang đạt độ mờ từ 0,9 và không bị lớp nào che. FCP và LCP tính cả nội dung ở độ mờ 0,001 nên bản gốc trông nhanh hơn những gì người dùng thực sự thấy.

Tốc độ máy đo thay đổi giữa các đợt, nên chỉ so sánh hai cột trong cùng một bảng.

Bảng trình đọc 4G, Liên hệ, Ủng hộ, Mở khóa và Lighthouse của Trình đọc, Ủng hộ, Liên hệ được đo trên đúng bản cuối. Các bảng trang chủ, Lighthouse trang chủ, INP trang chủ và các trang đo 1 lượt được đo trên bản ngay trước đó; khác biệt duy nhất là hiệu ứng hiện trang bắt đầu từ độ mờ 0 thay vì 0,01.

Sau các đợt đo có thêm bản sửa cho truyện 18+ (mục 9 của báo cáo sửa đổi). Bản sửa này chỉ tác động khi cổng xác nhận tuổi đang hiện nên hiệu suất không được đo lại.

## Kết quả chính

| Trải nghiệm | Before | After |
|---|---|---|
| Mở truyện, trang đầu hiện ra (4G) | 6,1 giây | 3,0 giây |
| Đọc tiếp ở trang 26 (4G) | quá 20 giây chưa hiện, dừng sai trang | 3,1 giây, đúng trang |
| Vào lại trang chủ trong cùng phiên (Slow 4G) | 14,6 giây | 3,7 giây |
| Lần đầu vào trang chủ, đã đăng nhập (Slow 4G) | 15,4 giây | 12,6 giây |
| Lần đầu vào trang chủ, khách (Slow 4G) | 9,0 giây | 8,8 giây (gần như không đổi) |
| Trang Liên hệ, thấy nội dung (Slow 4G) | 5,9 giây | 2,6 giây |
| Bấm sang trang 2 ở trang chủ (INP) | 896 ms | 248 ms |

## Trình đọc truyện

LCP không tính `<canvas>` nên dùng thời gian tới khi trang truyện cần đọc hiện ra.

### Mở mới, 4G

| Metric | Before | After | Improvement |
|---|---|---|---|
| Trang cần đọc hiện ra (ms) | 6138 | 3022 | giảm 51% |
| Đã tải tới lúc đó (KB) | 5462 | 547 | giảm 90% |
| FCP (ms) | 896 | 864 | giảm 4% |
| CLS | 0,199 | 0 | giảm 100% |
| TBT (ms) | 1589 | 927 | giảm 42% |

Lượt đo riêng (1 lượt, bản build trước các sửa đổi cuối): LCP 2092 → 1964 ms, Total Load Size 5147 → 1116 KB, JavaScript Execution 724 → 663 ms.

### Đọc tiếp ở trang 26, 4G

| Metric | Before | After | Improvement |
|---|---|---|---|
| Trang cần đọc hiện ra (ms) | hơn 20.000 | 3139 | giảm hơn 84% |
| Đã tải tới lúc đó (KB) | 23975 | 576 | giảm 98% |
| FCP (ms) | 880 | 892 | gần như không đổi |
| CLS | 1,221 | 0 | giảm 100% |
| TBT (ms) | 2506 | 1050 | giảm 58% |
| Trang dừng lại | 23 (sai) | 26 (đúng) | đã sửa |

### Slow 4G

Hai lượt, bản build trước các sửa đổi cuối.

| Trường hợp | Before | After |
|---|---|---|
| Mở mới, trang đầu hiện ra | 24,5 / 24,5 giây | 9,3 / 9,3 giây |
| Đọc tiếp ở trang 26 | quá 45 giây chưa hiện ở cả hai lượt | 10,0 / 10,2 giây |

## Trang chủ, đã đăng nhập

### Lần đầu, Slow 4G

| Metric | Before | After | Improvement |
|---|---|---|---|
| FCP (ms) | 2448 | 2464 | gần như không đổi |
| LCP (ms) | 13212 | 2728 | giảm 79% |
| CLS | 0,025 | 0,024 | giảm 4% |
| TBT (ms) | 1923 | 2481 | **tăng 29%** |
| Total Load Size (KB) | 1807 | 1264 | giảm 30% |
| JavaScript Execution (ms) | 5791 | 3791 | giảm 35% |
| Màn hình chờ tắt (ms) | 15438 | 12628 | giảm 18% |

CLS bản gốc phụ thuộc thời điểm màn hình chờ tắt: đợt đo trước ghi 0,371 ở cùng điều kiện, bản mới là 0,024 ở cả hai đợt.

### Vào lại trong cùng phiên, Slow 4G

| Metric | Before | After | Improvement |
|---|---|---|---|
| FCP (ms) | 2436 | 2384 | giảm 2% |
| LCP (ms) | 3632 | 5136 | **tăng 41%** |
| CLS | 0,346 | 0 | giảm 100% |
| TBT (ms) | 2474 | 3147 | **tăng 27%** |
| Total Load Size (KB) | 1787 | 1801 | gần như không đổi |
| JavaScript Execution (ms) | 5661 | 3478 | giảm 39% |
| Thấy nội dung (ms) | 14625 | 3668 | giảm 75% |

LCP cao hơn vì phần tử được đo khác nhau: ở bản gốc là hình linh vật của màn hình chờ đang che trang, ở bản mới là ảnh bìa thật.

### Lần đầu, 4G

| Metric | Before | After | Improvement |
|---|---|---|---|
| FCP (ms) | 932 | 980 | **tăng 5%** |
| LCP (ms) | 3316 | 980 | giảm 70% |
| CLS | 0,024 | 0,024 | không đổi |
| TBT (ms) | 759 | 544 | giảm 28% |
| Total Load Size (KB) | 1628 | 1264 | giảm 22% |
| JavaScript Execution (ms) | 2237 | 1815 | giảm 19% |

## Trang chủ, khách

### Slow 4G

| Metric | Before | After | Improvement |
|---|---|---|---|
| FCP (ms) | 2504 | 2516 | gần như không đổi |
| LCP (ms) | 7372 | 2696 | giảm 63% |
| CLS | 0,024 | 0,024 | không đổi |
| TBT (ms) | 1043 | 1187 | **tăng 14%** |
| Total Load Size (KB) | 731 | 709 | giảm 3% |
| JavaScript Execution (ms) | 2451 | 2524 | **tăng 3%** |
| Màn hình chờ tắt (ms) | 8951 | 8833 | gần như không đổi |

### 4G

| Metric | Before | After | Improvement |
|---|---|---|---|
| FCP (ms) | 728 | 796 | **tăng 9%** |
| LCP (ms) | 2764 | 812 | giảm 71% |
| CLS | 0,024 | 0,024 | không đổi |
| TBT (ms) | 701 | 679 | giảm 3% |
| Total Load Size (KB) | 731 | 724 | gần như không đổi |
| JavaScript Execution (ms) | 1874 | 1795 | giảm 4% |

## Liên hệ, Ủng hộ, Mở khóa

### Liên hệ, 4G

| Metric | Before | After | Improvement |
|---|---|---|---|
| FCP (ms) | 816 | 792 | giảm 3% |
| LCP (ms) | 816 | 816 | không đổi |
| CLS | 0 | 0 | không đổi |
| TBT (ms) | 407 | 400 | giảm 2% |
| Total Load Size (KB) | 591 | 583 | gần như không đổi |
| JavaScript Execution (ms) | 1073 | 857 | giảm 20% |
| Thấy nội dung (ms) | 2279 | 1212 | giảm 47% |

### Ủng hộ, 4G

| Metric | Before | After | Improvement |
|---|---|---|---|
| FCP (ms) | 852 | 856 | gần như không đổi |
| LCP (ms) | 852 | 856 | gần như không đổi |
| CLS | 0 | 0 | không đổi |
| TBT (ms) | 521 | 518 | gần như không đổi |
| Total Load Size (KB) | 621 | 613 | gần như không đổi |
| JavaScript Execution (ms) | 1134 | 857 | giảm 24% |
| Thấy nội dung (ms) | 2385 | 1229 | giảm 48% |

### Slow 4G

Đơn vị ms, CLS bằng 0 ở cả hai bản.

| Trang | FCP | LCP | TBT | Dung lượng (KB) | JS chạy | Thấy nội dung |
|---|---|---|---|---|---|---|
| Liên hệ | 2156 → 2128 | 2512 → 2468 | 507 → 392 | 591 → 583 | 1226 → 1099 | 5925 → 2633 |
| Ủng hộ | 2156 → 2152 | 2548 → 2556 | 741 → 642 | 621 → 613 | 1279 → 1357 | 6050 → 2710 |
| Mở khóa | 2160 → 2272 | 2284 → 2272 | 516 → 568 | 570 → 563 | 1059 → 1122 | 5859 → 2421 |

## Các trang chỉ đo 1 lượt

Slow 4G, đơn vị ms, CLS bằng 0 ở cả hai bản. Một lượt đo có thể lệch nhiều, chỉ nên xem như tham khảo.

| Trang | FCP | LCP | TBT | Dung lượng (KB) | JS chạy | Thấy nội dung |
|---|---|---|---|---|---|---|
| Quản trị | 2980 → 3004 | 6172 → 8040 | 1438 → 835 | 1977 → 1974 | 5478 → 6043 | 13544 → 3007 |
| Sản phẩm | 2684 → 2384 | 10128 → 9752 | 1071 → 1287 | 1254 → 1246 | 2240 → 2093 | 6399 → 6232 |
| Đặt lại mật khẩu | 2324 → 2444 | 2324 → 2444 | 568 → 616 | 582 → 575 | 1473 → 1051 | 6026 → 2568 |
| Chi tiết truyện, khách | 2404 → 2448 | 2404 → 2448 | 473 → 628 | 565 → 563 | 719 → 822 | 5737 → 2338 |

## Tương tác (INP)

Đơn vị ms, trung vị 3 lượt, CPU chậm 4 lần. Ngưỡng tốt là 200 ms.

### Trang chủ

| Thao tác | Before | After | Improvement |
|---|---|---|---|
| Sang trang 2 | 896 | 248 | giảm 72% |
| Chọn sắp xếp Tên A–Z | 824 | 264 | giảm 68% |
| Mở sắp xếp | 424 | 344 | giảm 19% |
| Chọn Làm mờ ảnh bìa | 400 | 360 | giảm 10% |
| Mở chế độ ảnh bìa | 248 | 248 | không đổi |
| Mở menu tài khoản | 456 | 456 | không đổi |
| Đóng menu tài khoản | 256 | 272 | **tăng 6%** |
| Mở menu mobile | 232 | 264 | **tăng 14%** |
| Đóng menu mobile | 168 | 184 | **tăng 10%** |
| Gõ tìm kiếm | 128 | 104 | giảm 19% |
| Xóa tìm kiếm | 192 | 184 | giảm 4% |
| Chia sẻ | 136 | 136 | không đổi |
| Đổi giao diện sáng/tối | 360 | 368 | **tăng 2%** |
| Mở truyện | 128 | 120 | giảm 6% |

Ở CPU thường (1 lượt, bản build trước các sửa đổi cuối), mọi thao tác trang chủ đều đạt: cao nhất 168 ms ở bản gốc và 56 ms ở bản mới.

### Các trang khác

Bản build trước các sửa đổi cuối.

| Trang | Thao tác | Before | After | Số lượt |
|---|---|---|---|---|
| Quản trị | Mở tab Người dùng | 648 | 656 | 3 |
| Quản trị | Mở tab Thẻ | 376 | 376 | 3 |
| Quản trị | Mở tab Chia sẻ | 264 | 288 | 3 |
| Quản trị | Tìm kiếm | 160 | 152 | 3 |
| Sản phẩm | Gõ tìm kiếm | 72 | 208 | 3, dao động mạnh |
| Trình đọc | Chương sau | 352 | 392 | 3 |
| Trình đọc | Về danh sách | 120 | 128 | 3 |
| Đăng nhập | Nhập email / mật khẩu | 32 / 32 | 32 / 48 | 1 |
| Ủng hộ | Nhập số tiền / tên | 112 / 40 | 96 / 64 | 1 |
| Liên hệ | Nhập form | 32 | 32 | 1 |

Các thao tác khác trong trình đọc (danh sách chương, cài đặt, đánh dấu, màu ấm) không đo được tin cậy: kết quả bất hợp lý giống nhau ở cả hai bản.

## CPU khi trang đứng yên

Mili giây CPU mỗi giây, 1 lượt, CPU chậm 4 lần, bản build trước các sửa đổi cuối.

| Trang | Before | After | Improvement |
|---|---|---|---|
| Trang chủ, khách | 277 | 133 | giảm 52% |
| Trang chủ, đã đăng nhập | 398 | 361 | giảm 9% |
| Ủng hộ | 320 | 118 | giảm 63% |
| Mở khóa | 388 | 287 | giảm 26% |
| Liên hệ | 438 | 434 | gần như không đổi |
| Trình đọc | 9 | 8 | giảm 11% |

## Bộ nhớ và cuộn

- **Bộ nhớ:** cả hai bản đều không tăng node hay listener sau 6 vòng đi lại giữa các trang. Số listener giảm từ 1077 xuống 917.
- **Canvas trình đọc:** tối đa 98,9MB ở cả hai bản, không đổi.
- **Cuộn:** trang chủ 130 → 140, trình đọc 142 → 142 khung hình/giây (2 lượt, màn hình ảo khoảng 130–140Hz). Không có tác vụ dài. Đây không phải FPS trên điện thoại.

## Lighthouse mobile

Mạng và CPU do Lighthouse mô phỏng. Mỗi ô là hai lượt.

| Trang | Điểm trước | Điểm sau | LCP trước (ms) | LCP sau (ms) | Speed Index trước (ms) | Speed Index sau (ms) |
|---|---|---|---|---|---|---|
| Trang chủ, khách | 74 / 99 | 98 / 98 | 4264 / 1664 | 1744 / 1735 | 3374 / 2161 | 1750 / 1731 |
| Trang chủ, đã đăng nhập | 72 / 75 | 91 / 92 | 2551 / 1536 | 1975 / 1981 | 3758 / 2325 | 2254 / 2217 |
| Trình đọc | 55 / 56 | 73 / 64 | 5365 / 5216 | 4891 / 7910 | 4544 / 4485 | 2803 / 2525 |
| Ủng hộ | 71 / 95 | 95 / 94 | 1215 / 1210 | 1214 / 1212 | 3089 / 1906 | 1505 / 1695 |
| Liên hệ | 72 / 93 | 96 / 96 | 4981 / 1061 | 1064 / 1065 | 2420 / 1807 | 1814 / 1449 |

LCP mô phỏng của trình đọc dao động lớn ở bản mới (799–7910 ms qua các đợt) nên chưa thể kết luận tốt hơn hay kém hơn.

## Những chỗ không cải thiện hoặc kém đi

- TBT trang chủ trên Slow 4G cao hơn: 1923 → 2481 ms lần đầu, 2474 → 3147 ms khi vào lại.
- Trang chủ cho khách trên Slow 4G gần như không nhanh hơn, vì vẫn phải đợi tải JS.
- Trang Sản phẩm trên Slow 4G vẫn mất khoảng 6 giây mới thấy nội dung.
- Lượng JS tải về gần như không đổi (giảm 2–3KB).
- Đổi giao diện lần thứ hai: 312 → 376 ms (4 lượt đo riêng).
- Trang chủ đã đăng nhập cần thêm tối đa hai truy vấn DB trước khi trả HTML. Ảnh hưởng tới TTFB trên production chưa đo được.
