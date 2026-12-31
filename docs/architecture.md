# Kiến trúc — Mini-airbnb

Ba ứng dụng khách (Web, iOS native, Android native) dùng chung một máy chủ API và một cơ sở dữ liệu PostgreSQL. Toàn bộ hệ thống chạy cục bộ, không cần dịch vụ đám mây hay API key.

```mermaid
flowchart LR
  web["web<br/>Next.js 16"] --> api
  ios["ios<br/>SwiftUI"] --> api
  android["android<br/>Jetpack Compose"] --> api
  api["api<br/>Hono"] --> pg[("PostgreSQL 16")]
  api --> mail["Mailpit (SMTP)"]
  api --> files["backend/uploads"]
```

## 1. Tech stack

| Lớp | Công nghệ | Lý do chọn |
| --- | --- | --- |
| API | Node.js 24, TypeScript 5, Hono, Zod | Nhẹ, theo chuẩn Web Request/Response, test trực tiếp bằng `app.request(...)` không cần mở cổng |
| Dữ liệu | PostgreSQL 16, Drizzle ORM | `btree_gist` + `EXCLUDE USING gist` chống trùng lịch ngay ở tầng lưu trữ |
| Xác thực | Token phiên lưu dạng băm SHA-256, mật khẩu băm `scrypt` | Thu hồi phiên tức thì; dùng chung cho cookie (Web) và Bearer (di động) |
| Email, tệp | Mailpit, Nodemailer, đĩa cục bộ | Kiểm được nội dung email tự động qua REST API của Mailpit |
| Hợp đồng API | OpenAPI 3.1 + schema Zod | Một nguồn chân lý cho TypeScript, Swift và Kotlin |
| Web | Next.js 16 (App Router), React 19, Tailwind CSS v4 | Responsive cho desktop và mobile |
| iOS | Swift 6, SwiftUI (iOS 18+), `@Observable`, `URLSession`, Keychain, XcodeGen | Native hoàn toàn; phần lõi test được trên macOS không cần Simulator |
| Android | Kotlin, Jetpack Compose (Material 3), Coroutines/StateFlow, Retrofit, `kotlinx.serialization`, Coil 3 | Native hoàn toàn; phần domain test được trên JVM |

## 2. Cấu trúc thư mục

```text
contracts/openapi.yaml     Hợp đồng HTTP API dùng chung cho mọi app
docker-compose.yml         PostgreSQL 16 + Mailpit
backend/
  apps/api/                Lớp HTTP: routes, middleware, integration test
  packages/core/           Nghiệp vụ thuần: giá, chính sách hủy, schema Zod, email, lưu tệp, bảo trì
  packages/db/             Schema Drizzle, migration, truy vấn, seed
web/
  app/                     Route mỏng của App Router
  features/                Từng khu vực nghiệp vụ (explore, trips, host-listings, inbox…)
  lib/api/                 API client, kiểm tra response bằng Zod
  e2e/                     Kịch bản Playwright
ios/
  Packages/MiniAirbnbCore/ Domain, Data, ViewModels (không phụ thuộc SwiftUI)
  Sources/                 App, UI, Resources
android/app/src/main/java/com/miniairbnb/app/
  domain/                  Model thuần, không import android.*
  data/                    Retrofit API, DTO, repository, lưu token
  ui/                      Màn hình Compose và ViewModel
```

## 3. Phân lớp

- **`packages/core`** không biết gì về HTTP hay cơ sở dữ liệu. Các quy tắc tính tiền, hủy đơn, hết hạn nằm ở đây.
- **`packages/db`** giữ toàn bộ truy vấn và giao dịch. Routes không viết SQL.
- **`apps/api`** kiểm tra đầu vào, kiểm quyền và ánh xạ kết quả sang JSON. `createApp(deps)` nhận phụ thuộc từ ngoài nên test thay được đồng hồ và bộ gửi email.
- **iOS và Android** theo luồng Repository → ViewModel → màn hình, nối phụ thuộc thủ công qua `AppContainer`.

## 4. Các khu của ứng dụng Web

| Khu | Route |
| --- | --- |
| Tài khoản | `/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password`, `/profile` |
| Khách | `/`, `/listings/[id]`, `/trips`, `/trips/[id]`, `/wishlist` |
| Chủ nhà | `/host`, `/host/listings/new`, `/host/listings/[id]/edit`, `/host/listings/[id]/calendar`, `/host/bookings`, `/host/reviews` |
| Dùng chung | `/inbox`, `/inbox/[id]`, `/notifications` |

iOS và Android có các khu tương ứng, điều hướng bằng tab theo chế độ Guest hoặc Host.

## 5. Luồng quan trọng

### Đăng nhập

Máy chủ sinh token ngẫu nhiên 32 byte, chỉ lưu bản băm SHA-256 vào bảng `sessions`, hạn 30 ngày. Web nhận token qua cookie `HttpOnly; SameSite=Lax`; iOS và Android gửi `Authorization: Bearer`. Nếu request có header `Authorization` thì cookie bị bỏ qua.

### Xác nhận đơn không trùng lịch

1. Nhiều đơn `pending` được phép trùng ngày.
2. Khi chủ nhà xác nhận, máy chủ kiểm tra và cập nhật trong một giao dịch, đồng thời chuyển các đơn chờ trùng đêm sang `declined`.
3. Ràng buộc `EXCLUDE` của PostgreSQL là chốt cuối: hai xác nhận chạy song song thì chỉ một thành công, bên còn lại nhận `409`.

Khoảng ngày theo quy ước nửa mở `[check_in, check_out)`, nên khách mới nhận phòng được đúng ngày khách cũ trả phòng.

### Ẩn địa chỉ

`full_address` và `check_in_instructions` không có trong response công khai. Chúng chỉ xuất hiện với chủ nhà và với khách có đơn `confirmed` hoặc `completed`.

### Bảo trì định kỳ

Mỗi 60 giây, máy chủ chuyển đơn `pending` quá hạn sang `expired` và đơn `confirmed` đã qua ngày trả phòng sang `completed`, kèm thông báo cho khách.

### Thông báo và tin nhắn

Mỗi sự kiện tạo một bản ghi `notifications` và một email. Ba ứng dụng cập nhật bằng cách hỏi lại máy chủ mỗi 5 giây.

### Ảnh tải lên

Nhận JPEG, PNG, WebP tối đa 5 MB và kiểm tra nội dung tệp thật. Đường dẫn lưu dạng tương đối `/uploads/...`; mỗi ứng dụng tự ghép với địa chỉ API của mình.

## 6. Quy ước dữ liệu

- Tiền là số nguyên cent (USD), không dùng số thực.
- Ngày lưu trú là `YYYY-MM-DD`, mọi mốc thời gian tính theo UTC.
- Đơn đặt giữ bản sao giá và chính sách hủy tại lúc tạo; sửa tin đăng sau đó không ảnh hưởng đơn cũ.

## 7. Kiểm thử

| App | Công cụ | Phạm vi |
| --- | --- | --- |
| api | Vitest | Unit, tích hợp trên PostgreSQL thật, xác nhận đồng thời, email Mailpit, khớp OpenAPI |
| web | Vitest, Playwright | API client, định dạng, E2E trên desktop 1280px và mobile 375px |
| ios | Swift Testing, `swift format`, `xcodebuild` | Domain, DTO, ViewModel; build cho Simulator |
| android | JUnit, `kotlinx-coroutines-test`, ktlint, Android Lint | Domain, DTO, ViewModel; build APK debug |

Lệnh chạy nằm trong mục "Verification & Tests" của [README](../README.md).
