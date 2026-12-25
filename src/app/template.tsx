/**
 * Hiệu ứng chuyển trang chạy bằng CSS. Không dùng motion `initial={{ opacity: 0 }}` ở đây: HTML từ server
 * sẽ ở trạng thái vô hình cho tới khi JS tải xong, khiến mọi trang trống nhiều giây trên mạng chậm.
 */
export default function Template({ children }: { children: React.ReactNode }) {
    return (
        <div className="enter-up enter-up-8">{children}</div>
    );
}
