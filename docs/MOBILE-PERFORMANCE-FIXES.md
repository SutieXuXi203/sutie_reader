# Các sửa đổi hiệu suất mobile

- **Ngày:** 2026-12-25
- **Trạng thái:** đã sửa trong thư mục làm việc trên nhánh `main`, chưa commit.
- **Thư viện mới:** không có. Font được chuyển đổi bằng công cụ chạy một lần, không thêm vào `package.json`.
- **Số liệu:** trung vị, 390×844, CPU chậm 4 lần, trừ khi ghi khác. Chi tiết ở [MOBILE-PERFORMANCE-BEFORE-AFTER.md](MOBILE-PERFORMANCE-BEFORE-AFTER.md).

## 1. Nội dung vô hình cho tới khi JS chạy xong (CRITICAL, mọi trang)

- **File:** `src/app/template.tsx`, `src/app/globals.css`, `src/app/HomeClient.tsx`, `src/app/products/ProductsClient.tsx`, `src/app/contact/page.tsx`, `src/app/donate/DonateClient.tsx`, `src/app/unlock/page.tsx`, `src/app/reset-password/ResetPasswordClient.tsx`, `src/app/posts/[id]/PostDetailClient.tsx`
- **Nguyên nhân:** lớp bọc chung của website dùng motion `initial={{ opacity: 0 }}`. HTML từ server đã có đủ nội dung nhưng ở độ mờ 0,001 cho tới khi JS tải và chạy xong. FCP/LCP vẫn đẹp vì trình duyệt coi như đã vẽ.
- **Cách sửa:** cùng hiệu ứng (quãng trượt, thời lượng, độ trễ, đường cong) nhưng chạy bằng CSS (`.enter-up`). Độ mờ bắt đầu từ 0,01 vì bản build làm tròn 0,001 thành 0, và ở mức 0 trình duyệt ghi FCP/LCP muộn khoảng 0,5 giây.
- **Kết quả:** trên Slow 4G, người dùng thấy nội dung trang Liên hệ sau 2,6 giây thay vì 5,9; Ủng hộ 2,7 thay vì 6,1; Mở khóa 2,4 thay vì 5,9 (3 lượt). LCP của ba trang này không đổi đáng kể, vì LCP bản gốc đã tính cả phần nội dung chưa nhìn thấy.

## 2. Trình đọc: trang cần đọc hiện ra sau cùng (CRITICAL)

- **File:** `src/app/posts/[id]/PostDetailClient.tsx`, `src/app/posts/[id]/page.tsx`, `src/components/ReaderImage.tsx`, `src/lib/readerResume.ts` (mới), `src/lib/bookmarks.ts` (mới), `src/actions/bookmarkActions.ts`
- **Nguyên nhân:** 5–8 ảnh tải song song và chia đều băng thông. Khi đọc tiếp, reader tải các trang đầu trước, rồi cuộn mượt qua mọi trang ở giữa nên kéo cả chương về máy.
- **Cách sửa:** trang đang chờ tải xong trước, các trang lân cận đợi nó xong, lỗi, hoặc quá 6 giây. Server đọc bookmark và mở thẳng chương đã lưu. Reader nhảy tới sát trang đã lưu, chỉ cuộn mượt đoạn cuối.
- **Kết quả (4G):** trang đầu hiện sau 3,0 giây thay vì 6,1. Đọc tiếp ở trang 26: 3,1 giây, còn bản gốc quá 20 giây chưa hiện và dừng ở khoảng trang 21–23.

## 3. Nhảy bố cục (CRITICAL)

- **File:** `src/components/ReaderImage.tsx`, `src/components/ScrambledCanvas.tsx`, `src/app/page.tsx`, `src/app/HomeClient.tsx`, `src/app/api/bookmarks/route.ts`
- **Nguyên nhân:** khung chờ của trang truyện cao cố định 300px rồi giãn ra khi có ảnh. Ở trang chủ, mục "Đang đọc dở" đến sau và đẩy danh sách xuống.
- **Cách sửa:** khung chờ giữ đúng tỉ lệ trang bằng `aspect-ratio`. "Đang đọc dở" được render sẵn từ server, vẫn kiểm tra quyền trên từng truyện. Khi bấm Back, client tải lại danh sách vì dữ liệu cũ trong bộ nhớ router có thể lỗi thời.
- **Kết quả:** CLS trình đọc 0,199 → 0 khi mở mới, 1,221 → 0 khi đọc tiếp. CLS trang chủ khi vào lại 0,346 → 0.

## 4. Màn hình chờ trang chủ tắt muộn (HIGH)

- **File:** `src/components/SitePreloader.tsx`, `src/app/layout.tsx`, `src/app/HomeClient.tsx`, `src/components/PostCard.tsx`
- **Nguyên nhân:** màn hình chờ đợi sự kiện `load`, tức đợi cả 12 ảnh bìa dù 8 ảnh nằm dưới màn hình điện thoại. Bong bóng chào chỉ hiện sau khi JS chạy. Trong cùng phiên, màn hình chờ vẫn che trang dù đã xem rồi.
- **Cách sửa:** 8 ảnh ngoài khung nhìn tải sau khi màn hình chờ tắt. Bong bóng có sẵn trong HTML và nảy bằng CSS theo đúng đường cong lò xo cũ. Đã xem trong phiên thì ẩn trước lần vẽ đầu tiên.
- **Kết quả (Slow 4G, đã đăng nhập):** lần đầu tắt sau 12,6 giây thay vì 15,4. Vào lại trong cùng phiên thấy nội dung sau 3,7 giây thay vì 14,6.

## 5. Chuyển trang và sắp xếp bị khựng (HIGH)

- **File:** `src/components/PostCard.tsx`, `src/app/HomeClient.tsx`, `src/app/products/ProductsClient.tsx`
- **Nguyên nhân:** 12 thẻ được dựng lại đồng bộ trong lúc xử lý cú chạm. Mỗi thẻ có 3 icon động kèm bộ lắng nghe cử chỉ dù nằm dưới lớp link nên không bao giờ nhận chạm (đã kiểm bằng `elementFromPoint`), và tạo lại bộ định dạng ngày.
- **Cách sửa:** `useDeferredValue` cho trang và kiểu sắp xếp, icon tĩnh cùng hình dạng, dùng chung bộ định dạng ngày (2.000 mốc thời gian cho kết quả giống hệt).
- **Kết quả:** sang trang 2: 896 → 248 ms. Chọn "Tên A–Z": 824 → 264 ms.

## 6. Giải mã ảnh trên luồng chính (HIGH)

- **File:** `src/components/ScrambledCanvas.tsx`
- **Nguyên nhân:** vẽ thẳng từ `<img>` khiến mỗi trang truyện bị giải mã trên luồng chính, 240–410 ms mỗi ảnh (trace, CPU chậm 4 lần).
- **Cách sửa:** `fetch` → `createImageBitmap(blob)` để giải mã ở luồng nền, hủy lượt tải khi rời trang. Các lớp chống trích xuất giữ nguyên.
- **Kết quả:** TBT trình đọc 1.589 → 927 ms (4G).

## 7. Nền sao chiếm CPU (MEDIUM)

- **File:** `src/components/animate-ui/backgrounds/gravity-stars.tsx`
- **Nguyên nhân:** canvas vẽ lại ở mỗi khung hình của màn hình.
- **Cách sửa:** trên màn hình nhỏ/cảm ứng vẽ 30 lần mỗi giây, tính bước theo thời gian nên tốc độ trôi bằng đúng tốc độ ở màn hình 60Hz.
- **Kết quả (CPU khi trang đứng yên):** Ủng hộ 320 → 118 ms/giây, trang chủ khách 277 → 133. Trang Liên hệ gần như không đổi (438 → 434). Đo 1 lượt, trước các sửa đổi cuối cùng ở mục 1.

## 8. Font logo (LOW)

- **File:** `public/fonts/UTM-Cookies.woff2` (mới), `src/app/globals.css`
- **Cách sửa:** chuyển TTF sang WOFF2 không mất dữ liệu (đủ 251 ký tự, các bảng font cùng kích thước).
- **Kết quả:** 21,9 KB (TTF đã nén gzip) → 17,3 KB. File TTF cũ vẫn giữ trong repo.

## 9. Truyện 18+ mất vị trí đọc (HIGH, lỗi chức năng có từ trước)

- **File:** `src/app/posts/[id]/PostDetailClient.tsx`
- **Nguyên nhân:** việc đọc tiếp, theo dõi trang và tự lưu chạy ngay khi mở truyện, trong lúc cổng xác nhận tuổi còn che và các trang truyện chưa có trong DOM. Vị trí đã lưu bị bỏ, và bộ theo dõi trang không được gắn lại sau khi xác nhận.
- **Ảnh hưởng:** đọc tiếp quay về trang 1, bookmark ở chương khác bị ghi đè về trang 1, tiến độ đọc truyện 18+ không được lưu.
- **Cách sửa:** các bước này đợi người đọc xác nhận tuổi rồi mới chạy. Cổng 18+ và cách hiển thị không đổi.
- **Kết quả:** 8/8 kịch bản đạt, bản gốc 1/8.

## Đã thử rồi bỏ

- **Preload ảnh trang truyện:** Chrome báo "Failed to fetch" khi ảnh preload còn đang tải dở, khiến ảnh bị tải hai lần trên mạng chậm.
- **Biến CSS cho độ trễ từng thẻ:** khi đổi giao diện sáng/tối, trình duyệt tính lại style lâu hơn và thao tác chậm từ 184 lên 256 ms. Sau khi thay bằng `animationDelay` trực tiếp, lần bấm đầu ngang bản gốc (408 và 408 ms), lần bấm thứ hai vẫn chậm hơn (312 → 376 ms).

## Tài liệu đã cập nhật

`docs/FEATURES_AND_MODULES.md`, `docs/UI_DESIGN_SYSTEM.md`, `docs/README.md`.
