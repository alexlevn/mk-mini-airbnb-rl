# Cơ sở dữ liệu — Mini-airbnb

PostgreSQL 16, truy cập qua Drizzle ORM. Schema: `backend/packages/db/src/schema.ts`. Migration: `backend/packages/db/drizzle/`.

## 1. Sơ đồ quan hệ

```mermaid
erDiagram
  users ||--o{ sessions : "đăng nhập"
  users ||--o{ password_reset_tokens : "khôi phục"
  users ||--o{ listings : "sở hữu"
  users ||--o{ bookings : "đặt"
  users ||--o{ notifications : "nhận"
  users ||--o{ favorites : "lưu"
  users ||--o{ messages : "gửi"
  users ||--o{ conversations : "tham gia"
  users ||--o{ reviews : "viết"
  listings ||--o{ listing_photos : "có"
  listings ||--o{ blocked_dates : "khóa ngày"
  listings ||--o{ bookings : "nhận đơn"
  listings ||--o{ conversations : "về"
  listings ||--o{ favorites : "được lưu"
  listings ||--o{ reviews : "được đánh giá"
  bookings ||--o| reviews : "tối đa một"
  bookings |o--o{ conversations : "gắn kèm"
  conversations ||--o{ messages : "chứa"
```

Khoá chính là `uuid` tự sinh, trừ `favorites` dùng khoá ghép. Xoá người dùng hoặc tin đăng thì dữ liệu phụ thuộc bị xoá theo (`ON DELETE CASCADE`); riêng `conversations.booking_id` chuyển về `NULL`.

## 2. Các bảng

### Tài khoản

| Bảng | Cột chính | Ràng buộc |
| --- | --- | --- |
| `users` | `email`, `password_hash`, `full_name`, `phone`, `avatar_url`, `bio`, `active_mode`, `role` | `email` duy nhất; `active_mode` là `guest` hoặc `host`; `role` là `user` hoặc `admin` |
| `sessions` | `user_id`, `token_hash`, `expires_at`, `revoked_at` | `token_hash` duy nhất |
| `password_reset_tokens` | `user_id`, `token_hash`, `expires_at`, `used_at` | `token_hash` duy nhất |

### Chỗ ở

| Bảng | Cột chính | Ràng buộc |
| --- | --- | --- |
| `listings` | `host_id`, `title`, `description`, `property_type`, `city`, `neighborhood`, `full_address`, `check_in_instructions`, `house_rules`, `max_guests`, `bedrooms`, `beds`, `bathrooms`, `amenities`, `nightly_price_cents`, `cleaning_fee_cents`, `min_nights`, `cancellation_policy`, `status`, `avg_rating`, `review_count` | Tin `published` phải có giá lớn hơn 0, mô tả và địa chỉ; `amenities` chỉ nhận mã trong danh sách chuẩn |
| `listing_photos` | `listing_id`, `url`, `sort_order` | `sort_order >= 0`; ảnh có `sort_order = 0` là ảnh bìa |
| `blocked_dates` | `listing_id`, `blocked_date`, `reason` | Duy nhất theo `(listing_id, blocked_date)` |
| `favorites` | `user_id`, `listing_id` | Khoá chính `(user_id, listing_id)` |

Giới hạn 15 ảnh mỗi tin và yêu cầu ít nhất 1 ảnh khi đăng được kiểm ở tầng ứng dụng.

### Đặt chỗ và đánh giá

| Bảng | Cột chính | Ràng buộc |
| --- | --- | --- |
| `bookings` | `listing_id`, `guest_id`, `check_in`, `check_out`, `nights`, `guests_count`, các cột `*_snapshot*`, `total_price_cents`, `status`, `guest_note`, `host_decline_reason`, `cancel_reason`, `cancel_penalty_type`, `cancel_penalty_cents`, `expires_at`, `confirmed_at`, `cancelled_at` | `check_out > check_in`; `nights` khớp khoảng ngày; `total_price_cents` khớp công thức `nights × giá đêm + phí dọn dẹp` |
| `reviews` | `booking_id`, `listing_id`, `guest_id`, `rating`, `comment`, `host_reply`, `host_replied_at` | `booking_id` duy nhất; `rating` từ 1 đến 5; `comment` 10–1500 ký tự |

### Tin nhắn và thông báo

| Bảng | Cột chính | Ràng buộc |
| --- | --- | --- |
| `conversations` | `listing_id`, `booking_id`, `guest_id`, `host_id`, `last_message_at` | Duy nhất theo `(listing_id, guest_id)`; khách và chủ nhà phải khác nhau |
| `messages` | `conversation_id`, `sender_id`, `body`, `read_at` | `body` 1–2000 ký tự |
| `notifications` | `user_id`, `type`, `title`, `body`, `reference_type`, `reference_id`, `read_at` | `type` và `reference_type` giới hạn theo danh sách; `title` tối đa 160, `body` tối đa 500 ký tự |

## 3. Chống trùng lịch

```sql
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_confirmed_no_overlap_excl"
  EXCLUDE USING gist (
    "listing_id" WITH =,
    daterange("check_in", "check_out", '[)') WITH &&
  ) WHERE ("status" = 'confirmed');
```

Hai đơn `confirmed` của cùng một chỗ ở không thể giao nhau, kể cả khi hai xác nhận chạy cùng lúc. Đơn ở trạng thái khác không bị ràng buộc này. Cần extension `btree_gist`, migration tự tạo.

## 4. Trạng thái đơn đặt

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> confirmed : chủ nhà xác nhận
  pending --> declined : chủ nhà từ chối hoặc trùng đêm
  pending --> expired : quá 24 giờ hoặc tới ngày nhận phòng
  pending --> cancelled_by_guest
  confirmed --> cancelled_by_guest
  confirmed --> cancelled_by_host : bắt buộc có lý do
  confirmed --> completed : đã qua ngày trả phòng
```

## 5. Index đáng chú ý

| Index | Phục vụ |
| --- | --- |
| `listings_status_created_at_idx` | Danh sách tin đang đăng, mới nhất trước |
| `bookings_listing_status_dates_idx` | Kiểm tra lịch trống |
| `bookings_status_expires_idx` | Tìm đơn chờ đã quá hạn |
| `messages_conversation_created_id_idx` | Đọc tin nhắn theo thứ tự |
| `notifications_user_read_idx` | Đếm thông báo chưa đọc |

## 6. Migration và dữ liệu mẫu

```sh
cd backend && npm run db:migrate
```

```sh
cd backend && npm run db:seed
```

Seed chạy lại nhiều lần không tạo trùng. Dữ liệu gồm 4 tài khoản, 6 chỗ ở (4 đang đăng, 1 nháp, 1 đã gỡ), đơn đặt ở đủ mọi trạng thái, hội thoại, thông báo, yêu thích và đánh giá. Ảnh mẫu nằm trong `backend/packages/db/seed-assets/`.
