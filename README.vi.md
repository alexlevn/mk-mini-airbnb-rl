# Mini-airbnb

<p align="left">
  <a href="README.md">English</a> · <b>Tiếng Việt</b>
</p>

**Mini-airbnb** là nền tảng cho thuê chỗ ở ngắn hạn kết nối Khách thuê (Guest) và Chủ nhà (Host) trên ba ứng dụng đồng bộ là **Web**, **iOS native** và **Android native** dùng chung một máy chủ cục bộ. Một tài khoản duy nhất có thể chuyển đổi tức thì giữa chế độ Guest và Host để đăng tin chỗ ở, quản lý lịch trống, tìm kiếm theo ngày còn trống, gửi yêu cầu đặt phòng chống trùng lịch nguyên tử, nhắn tin, hủy phòng theo chính sách và đánh giá sau lưu trú.

## Giao diện demo

Toàn bộ ảnh chụp thật từ môi trường chạy cục bộ (lưu tại [`docs/screenshots/`](docs/screenshots/)).

### Web (`Next.js 16` · App Router)

<p align="center">
  <img src="docs/screenshots/web-explore.png" alt="Web — Tìm kiếm và lọc chỗ ở" width="100%" />
  <br />
  <sub><b>Tìm kiếm & lọc chỗ ở</b> — lọc theo địa điểm, khoảng ngày trống, số khách, giá, loại phòng và tiện nghi</sub>
</p>

| Chi tiết chỗ ở & tính giá | Duyệt yêu cầu đặt phòng (Host) |
| :---: | :---: |
| ![Web — Chi tiết chỗ ở](docs/screenshots/web-listing-detail.png) | ![Web — Quản lý đặt phòng](docs/screenshots/web-host-bookings.png) |
| **Lịch trống & khóa ngày (Host)** | **Nhắn tin trực tiếp (Inbox)** |
| ![Web — Lịch phòng Chủ nhà](docs/screenshots/web-host-calendar.png) | ![Web — Hộp thư nhắn tin](docs/screenshots/web-inbox.png) |

### iOS Native (`Swift 6` · `SwiftUI`)

| Tìm phòng (Explore) | Chi tiết chỗ ở | Duyệt đặt phòng (Host) | Hộp thư (Inbox) |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/ios-explore.png" alt="iOS — Explore" width="210" /> | <img src="docs/screenshots/ios-listing-detail.png" alt="iOS — Chi tiết chỗ ở" width="210" /> | <img src="docs/screenshots/ios-host-bookings.png" alt="iOS — Host Bookings" width="210" /> | <img src="docs/screenshots/ios-inbox.png" alt="iOS — Inbox" width="210" /> |

### Android Native (`Kotlin` · `Jetpack Compose`)

| Tìm phòng (Explore) | Chi tiết chỗ ở | Quản lý chỗ ở (Host) | Quản lý đặt phòng (Host) |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/android-explore.png" alt="Android — Explore" width="210" /> | <img src="docs/screenshots/android-listing-detail.png" alt="Android — Chi tiết chỗ ở" width="210" /> | <img src="docs/screenshots/android-host-listings.png" alt="Android — Host Listings" width="210" /> | <img src="docs/screenshots/android-host-bookings.png" alt="Android — Host Bookings" width="210" /> |

## Cần cài trên máy

Toàn bộ dự án chạy 100% cục bộ, **không cần tài khoản hay API key dịch vụ ngoài**:

- **Node.js 24 LTS & npm** (`node -v`, `npm -v`)
- **Docker Desktop** (hoặc OrbStack / Colima chạy được `docker compose`)
- **Chromium cho Playwright** (tự cài khi chạy kiểm thử Web)
- **Xcode 16+** kèm Command Line Tools (`swift`, `swift format`, `xcodebuild`) — cho `ios`
- **XcodeGen** (`xcodegen --version`) — để sinh `ios/MiniAirbnb.xcodeproj` từ `ios/project.yml`
- **JDK 21** (`java -version`) và **Android SDK (API 35 & Build Tools 35.0.0)** tại `~/Library/Android/sdk` — cho `android`

## Cách cài

Chạy từ thư mục gốc `mini-airbnb/`:

1. Khởi động hạ tầng cục bộ (PostgreSQL 16 cổng `55414`, Mailpit UI `18414` / SMTP `11414`):

```sh
docker compose up -d --wait postgres mailpit
```

2. Cài gói cho máy chủ `api`, chạy migration và nạp dữ liệu mẫu:

```sh
cd backend && npm ci && npm run db:migrate && npm run db:seed
```

3. Cài gói cho ứng dụng `web`:

```sh
cd web && npm ci
```

4. Sinh project Xcode cho `ios`:

```sh
cd ios && xcodegen generate
```

5. Kiểm tra biên dịch debug APK cho `android`:

```sh
cd android && ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" ./gradlew assembleDebug --no-daemon
```

*(Mọi script của `backend` và `web` đều có giá trị mặc định cục bộ nên chạy được ngay trên bản clone mới mà không cần tạo tệp `.env`.)*

## Cách chạy

### Cổng cục bộ của dự án

| Thành phần | Cổng | Địa chỉ cục bộ |
| --- | --- | --- |
| Mini-airbnb Web (`web`) | `3514` | `http://localhost:3514` |
| Máy chủ API (`api`) | `23313` | `http://localhost:23313` (Android Emulator: `http://10.0.2.2:23313`) |
| PostgreSQL 16 (`postgres`) | `55414` | `postgresql://postgres:postgres@localhost:55414/mini_airbnb` |
| Mailpit Web UI / API (`mailpit`) | `18414` | `http://localhost:18414` |
| Mailpit SMTP (`mailpit`) | `11414` | `127.0.0.1:11414` |

### Bật tất cả (hạ tầng + máy chủ API + Web)

Mở lần lượt 2 cửa sổ terminal từ gốc repo:

- **Terminal 1** — bật Docker, migrate, nạp dữ liệu mẫu và chạy máy chủ API (`23313`):

```sh
docker compose up -d --wait postgres mailpit && cd backend && { [ -d node_modules ] || npm ci; } && npm run db:migrate && npm run db:seed && PORT=23313 npm run dev
```

- **Terminal 2** — chạy ứng dụng Web (`3514`):

```sh
cd web && { [ -d node_modules ] || npm ci; } && NEXT_PUBLIC_API_BASE_URL=http://localhost:23313 API_BASE_URL=http://localhost:23313 npm run dev -- --port 3514
```

Sau đó mở trình duyệt tại `http://localhost:3514` và hộp thư email cục bộ tại `http://localhost:18414`.

### Chạy từng app

- **App `api` — Máy chủ Mini-airbnb** (cổng `23313`):

```sh
docker compose up -d --wait postgres mailpit
```

```sh
cd backend && { [ -d node_modules ] || npm ci; } && npm run db:migrate && npm run db:seed && PORT=23313 npm run dev
```

- **App `web` — Mini-airbnb Web** (cổng `3514`, cần `api` đang chạy):

```sh
cd web && { [ -d node_modules ] || npm ci; } && NEXT_PUBLIC_API_BASE_URL=http://localhost:23313 API_BASE_URL=http://localhost:23313 npm run dev -- --port 3514
```

- **App `ios` — Mini-airbnb iOS** (cần `api` đang chạy):
  Chạy `cd ios && xcodegen generate`, mở `ios/MiniAirbnb.xcodeproj` trong Xcode và bấm Run trên iPhone Simulator hướng dọc (mặc định nối tới `http://127.0.0.1:23313`).

- **App `android` — Mini-airbnb Android** (cần `api` đang chạy):
  Mở thư mục `android/` trong Android Studio và bấm Run trên Android Emulator hướng dọc (hoặc cài `android/app/build/outputs/apk/debug/app-debug.apk`); mặc định nối tới `http://10.0.2.2:23313` (địa chỉ vòng về máy Mac từ Android Emulator, không dùng `localhost`).

### Tài khoản mẫu cục bộ

Lệnh `npm run db:seed` tạo sẵn 4 tài khoản mẫu (mật khẩu chung `12345678`), 6 chỗ ở (4 đang đăng, 1 nháp, 1 ẩn), lịch khóa, đơn đặt đủ trạng thái, hội thoại nhắn tin, thông báo, yêu thích và đánh giá:

- Chủ nhà: `host1@demo.com` (Elena) · `host2@demo.com` (Liam)
- Khách thuê: `guest1@demo.com` (Marcus) · `guest2@demo.com` (Sofia)

### Dừng hạ tầng cục bộ (giữ nguyên dữ liệu)

```sh
docker compose down
```

## Cách kiểm

Chạy từng lệnh từ thư mục gốc `mini-airbnb/`.

### Phần chung — Khởi động hạ tầng kiểm thử

```sh
docker compose up -d --wait postgres mailpit
```

### App `api` — Máy chủ Mini-airbnb

```sh
cd backend && npm ci
cd backend && npm run lint
cd backend && npm run typecheck
cd backend && npm run db:migrate:test
cd backend && npm test -- --run
cd backend && npm run build
```

### App `web` — Mini-airbnb Web

```sh
cd web && npm ci
cd web && npm run lint
cd web && npx tsc --noEmit
cd web && npm test -- --run
cd web && npm run build
cd web && npx playwright install chromium
cd web && npm run test:e2e
```

### App `ios` — Mini-airbnb iOS

```sh
cd ios && swift format lint --strict --configuration .swift-format --recursive Sources Packages/MiniAirbnbCore/Sources Packages/MiniAirbnbCore/Tests
cd ios/Packages/MiniAirbnbCore && swift test
cd ios && xcodegen generate && xcodebuild build -project MiniAirbnb.xcodeproj -scheme MiniAirbnb -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO
```

### App `android` — Mini-airbnb Android

```sh
cd android && ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" ./gradlew ktlintCheck lintDebug testDebugUnitTest assembleDebug --no-daemon
```

### Dọn dẹp sau khi kiểm thử

```sh
docker compose down
```

## Tài liệu

| Tài liệu | Nội dung |
| --- | --- |
| [Mục lục](docs/README.md) | Danh sách toàn bộ tài liệu |
| [Yêu cầu](docs/requirements.md) | Phạm vi P0/P1/P2, dữ liệu, 6 luồng chính và 28 tiêu chí nghiệm thu |
| [Kiến trúc](docs/architecture.md) | Tech stack, phân lớp code, luồng quan trọng và kiểm thử |
| [Cơ sở dữ liệu](docs/database.md) | Sơ đồ quan hệ, bảng, ràng buộc và migration |
| [API](docs/api.md) | HTTP endpoint, quyền truy cập và mã lỗi |
| [Triển khai](docs/deploy.md) | Biến môi trường, cài lên điện thoại và việc cần làm trước production |
| [Các mốc](docs/milestones.md) | Tiến độ xây dựng |

## Cấu trúc thư mục

```text
mini-airbnb/
├── docker-compose.yml       # PostgreSQL 16 (55414) + Mailpit (18414 / 11414)
├── docker/                  # Script khởi tạo DB kiểm thử mini_airbnb_test
├── contracts/
│   └── openapi.yaml         # Nguồn chân lý duy nhất cho hợp đồng HTTP API & JSON DTO
├── backend/                 # App `api`: Hono + Drizzle + PostgreSQL + Nodemailer (Mailpit)
│   ├── apps/api/            # Routes HTTP, middleware xác thực/quyền, integration/concurrency tests
│   └── packages/
│       ├── core/            # Nghiệp vụ thuần (giá, chính sách hủy, bảo trì, Zod, mailer, uploads)
│       └── db/              # Drizzle schema, migrations (gồm btree_gist), queries & seed
├── web/                     # App `web`: Next.js 16 (App Router) + React 19 + Tailwind v4 + Playwright
├── ios/                     # App `ios`: Swift 6 + SwiftUI + XcodeGen + local package MiniAirbnbCore
├── android/                 # App `android`: Kotlin + Jetpack Compose (Material 3) + Gradle Kotlin DSL
└── docs/                    # Yêu cầu, kiến trúc, cơ sở dữ liệu, API, triển khai và ảnh demo
```
