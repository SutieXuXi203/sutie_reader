# 📚 Sutie Reader – Đọc và quản lý truyện (Lubu Corp)

> Sutie Reader giúp độc giả tìm truyện, đọc theo chương và lưu vị trí đọc. Quản trị viên có thể đăng truyện, phân quyền theo chương và quản lý tài khoản.

---

## 🛠️ 1. Công nghệ sử dụng

### 🖥️ Giao diện
* **Next.js 16.4.6** dùng App Router, Server Components, Server Actions, Turbopack và `src/proxy.ts`.
* **React và React DOM 19.2.3** dùng để xây dựng các thành phần giao diện.
* **Tailwind CSS v4** kết hợp với `@tailwindcss/postcss` và `tw-animate-css`.
* **Phông chữ** gồm SF Pro Display với ba độ đậm 400, 500, 700 và UTM Cookies cho một số chi tiết nhận diện.
* **Thành phần và biểu tượng**
  * `@base-ui/react` (v1.6) & `radix-ui` (v1.4) (shadcn/ui headless components).
  * `lucide-react` cung cấp các biểu tượng trên giao diện.
  * `@/lib/notify` và `GooeyToastProvider` hiển thị thông báo.
  * `next-themes` quản lý giao diện sáng và tối.
* **Chuyển động trên giao diện**
  * `motion/react` điều khiển hiệu ứng chuyển động của các thành phần và hộp thoại.
  * Trình đọc dùng tính năng cuộn của trình duyệt.
  * `ThemeToggle` dùng View Transitions API khi trình duyệt hỗ trợ.
* **Xử lý ảnh trên trình duyệt**
  * `browser-image-compression` (v2.0): Nén ảnh trước khi tải lên.
  * `react-easy-crop` (v5.5): Công cụ cắt ảnh đại diện trực tiếp trên trình duyệt.

### ⚙️ Máy chủ, dữ liệu và bảo mật
* **MongoDB và Mongoose** lưu truyện, chương, tài khoản, vai trò và dấu trang.
* **Xác thực và bảo mật**
  * `jose` ký và xác minh JWT.
  * `bcrypt` băm mật khẩu. Ứng dụng dùng `bcryptjs` nếu không nạp được thư viện gốc.
  * `zod` kiểm tra dữ liệu đầu vào. `react-hook-form` được dùng trong `src/components/ui/form.tsx`.
  * **Timing-Safe Comparison (`crypto.timingSafeEqual`)**: Chống tấn công phân tích thời gian cho mã OTP và mã PIN website.
  * **Xáo trộn ảnh** chia ảnh thành các ô và thay đổi vị trí trước khi gửi cho người đọc.
* **Email và thông báo**
  * `nodemailer` (v10.3): Gửi email OTP xác thực tài khoản qua SMTP.
  * `googleapis` (v171.4): Tương tác trực tiếp với Google Drive API v3.
  * **Telegram Bot API**: Giám sát lỗi hệ thống, ghi nhận thao tác CRUD và tiến trình tải dữ liệu thời gian thực.

### 🌐 Hạ tầng và lưu trữ
* **Cloudflare Worker** kết nối Google Drive để nhận và cung cấp ảnh. Next.js xử lý ảnh trang truyện tại `/api/image/[id]` trước khi gửi đến trình duyệt.
* **Google Drive API (OAuth 2.0)** lưu ảnh truyện trong thư mục đã cấu hình.
* **Vercel Speed Insights** (`@vercel/speed-insights`) đo hiệu năng giao diện.

---

## 💻 2. Yêu cầu hệ thống

Chuẩn bị môi trường và tài khoản cho các tính năng cần chạy.
1. **Node.js**. Quy trình CI của dự án dùng Node.js 22.
2. **npm** để cài các gói và chạy lệnh trong `package.json`.
3. **Cơ sở dữ liệu MongoDB**:
   * Có thể dùng [MongoDB Atlas](https://www.mongodb.com/cloud/atlas).
   * Hoặc MongoDB Community Server cài đặt cục bộ tại `mongodb://127.0.0.1:27017`.
4. **Tài khoản Google**: Để tạo OAuth 2.0 Client ID và kết nối Google Drive lưu ảnh.
5. **Tài khoản Cloudflare**: Để triển khai Cloudflare Worker phục vụ ảnh.
6. **Telegram** là tùy chọn nếu cần nhận cảnh báo từ hệ thống.

---

## 🚀 3. Cài đặt

### Bước 1. Tải mã nguồn và cài thư viện
```bash
# Thay URL mẫu bằng địa chỉ kho mã và chuyển vào thư mục dự án
git clone <URL_DỰ_ÁN>
cd sutie_reader

# Cài các gói phụ thuộc
npm install
```

---

### Bước 2. Chuẩn bị dịch vụ bên ngoài

#### 1. MongoDB
* Tạo một Database có tên `sutie_archive`.
* Lấy chuỗi kết nối dạng: `mongodb+srv://<username>:<password>@cluster0.xxx.mongodb.net/sutie_archive?retryWrites=true&w=majority`.

#### 2. Email SMTP (Gmail App Password)
* Truy cập [Google Account Security](https://myaccount.google.com/security).
* Bật **Xác minh 2 bước (2-Step Verification)**.
* Tạo một **Mật khẩu ứng dụng (App Password)** 16 ký tự để điền vào biến `EMAIL_PASS`.

#### 3. Google Drive API (OAuth 2.0)
* Truy cập [Google Cloud Console](https://console.cloud.google.com/), tạo một Project mới và bật **Google Drive API**.
* Tạo OAuth 2.0 Client ID (Loại Web Application) với Redirect URI: `https://developers.google.com/oauthplayground`.
* Lấy **Client ID** và **Client Secret**.
* Dùng [Google OAuth Playground](https://developers.google.com/oauthplayground/) với scope `https://www.googleapis.com/auth/drive` để lấy mã **Refresh Token**.
* Tạo một thư mục trên Google Drive để lưu ảnh và lấy ID thư mục từ đường link URL (`folders/<FOLDER_ID>`).
*(Xem hướng dẫn chi tiết từng bước tại tệp [docs/oauth2_instructions.md](docs/oauth2_instructions.md))*

#### 4. Cloudflare Worker
Mã nguồn Worker nằm tại thư mục `cloudflare-worker/`:
```bash
cd cloudflare-worker
# Đăng nhập vào tài khoản Cloudflare
npx wrangler login

# Triển khai Worker lên mạng Cloudflare
npx wrangler deploy
cd ..
```
* Sau khi deploy, bạn sẽ nhận được URL Worker dạng: `https://lubu-images.<subdomain>.workers.dev`.

#### 5. Telegram Bot (tùy chọn)
* Mở ứng dụng Telegram, tìm bot `@BotFather` và gửi lệnh `/newbot` để tạo bot mới -> Nhận `TELEGRAM_BOT_TOKEN`.
* Tìm bot `@userinfobot` để lấy mã ID tài khoản cá nhân hoặc Group chat của bạn -> Nhận `TELEGRAM_CHAT_ID`.

---

### Bước 3. Cấu hình biến môi trường

Tạo tệp `.env` tại thư mục gốc của dự án (sao chép từ `.env.example`):
```bash
cp .env.example .env
```

Điền các biến trong `.env` theo `.env.example`. Phần dưới chỉ minh họa một số biến. Xem danh sách đầy đủ trong [tài liệu hạ tầng](docs/TOOLS_AND_INFRA.md).

```env
# ==============================================================================
# 1. Cơ sở dữ liệu MongoDB
# ==============================================================================
MONGODB_URI=mongodb+srv://<db_user>:<db_password>@cluster0.mongodb.net/sutie_archive?retryWrites=true&w=majority

# ==============================================================================
# 2. Tài khoản quản trị viên gốc
# ==============================================================================
ADMIN_USERNAME=admin@domain.com
ADMIN_PASSWORD=mat_khau_admin_an_toan

# Tài khoản kiểm thử tự động (cho test suite)
TEST_USERNAME=test@domain.com
TEST_PASSWORD=mat_khau_test_an_toan

# ==============================================================================
# 3. URL Website & Cấu hình SEO
# ==============================================================================
NEXT_PUBLIC_SITE_URL=http://localhost:3000

# ==============================================================================
# 4. Xác thực & Khóa Website
# ==============================================================================
# Chuỗi bí mật ký JWT (tối thiểu 32 ký tự ngẫu nhiên)
JWT_SECRET=chuoi_bi_mat_jwt_ngau_nhien_dai_hon_32_ky_tu

# Mã PIN 6 chữ số cho khu vực được bảo vệ. Để trống nếu không dùng PIN.
UNLOCK_PIN=041023

# ==============================================================================
# 5. Cấu hình Email gửi mã OTP (Nodemailer)
# ==============================================================================
EMAIL_USER=email_cua_ban@gmail.com
EMAIL_PASS=mat_khau_ung_dung_16_ky_tu

# ==============================================================================
# 6. Tích hợp Google Drive API
# ==============================================================================
GOOGLE_CLIENT_ID=56699603273-xxx.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-xxx
GOOGLE_REFRESH_TOKEN=1//04xxx
GOOGLE_DRIVE_FOLDER_ID=1eUXtTx7uvcA8KivVnrouwc0OZmQTm6Bw

# ==============================================================================
# 7. Cấu hình Cloudflare Worker & Bảo vệ Ảnh
# ==============================================================================
CLOUDFLARE_WORKER_URL=https://lubu-images.your-subdomain.workers.dev
NEXT_PUBLIC_CLOUDFLARE_WORKER_URL=https://lubu-images.your-subdomain.workers.dev
CLOUDFLARE_UPLOAD_SECRET=khoa_bi_mat_dong_bo_giua_nextjs_va_worker
CLOUDFLARE_API_TOKEN=cfut_xxx

# Khóa ký số URL ảnh (HMAC Token)
IMAGE_SIGNING_SECRET=chuoi_bi_mat_ky_anh_hmac_rat_dai
IMAGE_SIGNED_URL_TTL_SECONDS=120
IMAGE_RATE_LIMIT_MAX=360
IMAGE_RATE_LIMIT_WINDOW_MS=60000

# ==============================================================================
# 8. Cảnh báo lỗi qua Telegram Bot
# ==============================================================================
TELEGRAM_BOT_TOKEN=8820132707:AAxxx
TELEGRAM_CHAT_ID=8820132707
```

---

## 🏃‍♂️ 4. Chạy và kiểm tra ứng dụng

### Chạy trên máy phát triển
```bash
npm run dev
```
Mở [http://localhost:3000](http://localhost:3000) trong trình duyệt.

---

### Kiểm thử tự động
Chạy các bài kiểm thử đơn vị và bảo mật. Xem [quy trình kiểm thử](docs/TESTING_MONITORING.md) để cấu hình kiểm thử tích hợp.
```bash
npm test
```

---

### Biên dịch và chạy bản phát hành
```bash
# Biên dịch mã nguồn với Next.js Turbopack
npm run build

# Khởi chạy server production
npm run start
```

---

### Kiểm tra mã bằng ESLint
```bash
npm run lint
```

---

## 👑 5. Đăng nhập lần đầu bằng tài khoản quản trị viên

1. Đặt `ADMIN_USERNAME` và `ADMIN_PASSWORD` trong `.env` rồi khởi động lại ứng dụng.
2. Chọn **Đăng nhập** và nhập thông tin đã cấu hình. Địa chỉ quản trị viên được dành riêng nên biểu mẫu đăng ký sẽ từ chối địa chỉ này.
3. Nhập mã PIN nếu được yêu cầu. Sau khi đăng nhập, mở [trang quản trị](http://localhost:3000/admin) để quản lý truyện, thẻ, quyền đọc, tài khoản và giao dịch ủng hộ.

---

## 🔒 6. Cách ứng dụng bảo vệ ảnh truyện

1. **Xử lý ảnh khi đọc.** Với ảnh trang truyện ở chế độ đọc mặc định, máy chủ chia ảnh thành lưới 8 × 8 và xáo trộn các ô. Trình đọc ghép lại hình ảnh trên Canvas.
2. **Quyền truy cập.** API kiểm tra phiên đăng nhập và quyền xem ảnh. Tùy chọn `pre_scrambled` dành cho quản trị viên.
3. **Liên kết có chữ ký.** Khi truy vấn ảnh qua Worker, máy chủ dùng URL có chữ ký HMAC. Thời hạn mặc định là 120 giây và có thể cấu hình bằng `IMAGE_SIGNED_URL_TTL_SECONDS`.
