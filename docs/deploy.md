# Chạy và triển khai — Mini-airbnb

Bản này được thiết kế để chạy cục bộ. Mục 5 liệt kê những gì cần bổ sung trước khi đưa lên máy chủ công cộng.

## 1. Chạy cục bộ

Từ thư mục gốc của repo, bật PostgreSQL và Mailpit:

```sh
docker compose up -d --wait postgres mailpit
```

Chạy API ở cổng `23313`:

```sh
cd backend && npm ci && npm run db:migrate && npm run db:seed && npm run dev
```

Mở terminal khác, chạy Web ở cổng `3514`:

```sh
cd web && npm ci && npm run dev
```

Không cần tạo file `.env`: mọi giá trị đều có mặc định cục bộ.

## 2. Biến môi trường

### API (`backend/.env.example`)

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` bật cookie `Secure` và tắt endpoint bảo trì |
| `PORT` | `23313` | Cổng API |
| `DATABASE_URL` | PostgreSQL cục bộ, cổng `55414` | Cơ sở dữ liệu chính |
| `TEST_DATABASE_URL` | Như trên, DB `mini_airbnb_test` | Cơ sở dữ liệu cho kiểm thử |
| `SMTP_HOST`, `SMTP_PORT` | `127.0.0.1`, `11414` | Máy chủ gửi email |
| `MAILPIT_API_URL` | `http://127.0.0.1:18414` | REST API của Mailpit |
| `WEB_BASE_URL` | `http://localhost:3514` | Gốc của các liên kết trong email |
| `UPLOADS_DIR` | `backend/uploads` | Nơi lưu ảnh |
| `CORS_ORIGINS` | Các origin cục bộ | Danh sách origin, cách nhau bằng dấu phẩy |
| `MAINTENANCE_INTERVAL_MS` | `60000` | Chu kỳ bảo trì đơn đặt |

API đọc biến từ môi trường của tiến trình, không tự nạp file `.env`.

### Web (`web/.env.example`)

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `API_BASE_URL` | `http://localhost:23313` | Địa chỉ API dùng phía server |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:23313` | Địa chỉ API dùng trong trình duyệt, được gắn cứng lúc build |

## 3. iOS

```sh
cd ios && xcodegen generate
```

- **Simulator:** mở `ios/MiniAirbnb.xcodeproj`, chọn một iPhone và bấm Run. App gọi `http://127.0.0.1:23313`.
- **iPhone thật:** chọn Team ký ứng dụng trong Xcode, rồi đổi `API_BASE_URL` trong `ios/Config/Local.xcconfig` thành IP LAN của máy chạy API. Điện thoại và máy tính phải cùng mạng.

## 4. Android

```sh
cd android && ./gradlew assembleDebug
```

- **Emulator:** mở thư mục `android/` bằng Android Studio và bấm Run. App gọi `http://10.0.2.2:23313`, là địa chỉ của máy tính nhìn từ emulator.
- **Điện thoại thật:** bật USB debugging, đổi `API_BASE_URL` trong `android/app/build.gradle.kts` thành IP LAN, và thêm IP đó vào `android/app/src/main/res/xml/network_security_config.xml` vì app chặn HTTP thường theo mặc định.

APK debug nằm ở `android/app/build/outputs/apk/debug/app-debug.apk`.

## 5. Trước khi lên production

- [ ] **Email:** bộ gửi hiện dùng SMTP không mã hoá, không đăng nhập, chỉ hợp với Mailpit. Cần thêm TLS và tài khoản SMTP trong `backend/packages/core/src/mailer.ts`.
- [ ] **HTTPS:** cookie phiên có cờ `Secure` khi `NODE_ENV=production`, nên Web và API phải chạy qua HTTPS. Cookie dùng `SameSite=Lax`, vì vậy đặt Web và API dưới cùng một tên miền gốc.
- [ ] **Lưu ảnh:** ảnh nằm trên đĩa của máy chủ. Cần ổ đĩa bền vững, hoặc chuyển sang object storage nếu chạy nhiều bản API.
- [ ] **Cách chạy API:** `npm run dev` chạy TypeScript trực tiếp bằng `tsx`. Chưa có script khởi động production hay Dockerfile.
- [ ] **Cơ sở dữ liệu:** đổi mật khẩu mặc định, bật sao lưu, và cho phép extension `btree_gist`.
- [ ] **Dữ liệu mẫu:** không chạy `db:seed`, vì các tài khoản demo dùng mật khẩu công khai.
- [ ] **Chống lạm dụng:** thêm giới hạn tần suất cho đăng nhập, đăng ký và khôi phục mật khẩu.
- [ ] **Ứng dụng di động:** trỏ `API_BASE_URL` tới API HTTPS, tạo khoá ký phát hành riêng cho iOS và Android.

## 6. Dừng hệ thống

Giữ nguyên dữ liệu:

```sh
docker compose down
```

Xoá luôn dữ liệu:

```sh
docker compose down -v
```
