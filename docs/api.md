# HTTP API — Mini-airbnb

Địa chỉ cục bộ: `http://localhost:23313`. Request, response và enum chi tiết nằm trong [`contracts/openapi.yaml`](../contracts/openapi.yaml).

## 1. Xác thực

- **Web:** cookie `mini_airbnb_session` (`HttpOnly`, `SameSite=Lax`).
- **iOS, Android:** header `Authorization: Bearer <token>`, token trả về khi đăng ký hoặc đăng nhập.
- Phiên có hạn 30 ngày. Đăng xuất thu hồi phiên ngay.

Quyền sở hữu luôn được kiểm ở máy chủ. Chế độ Guest/Host chỉ đổi giao diện, không cấp thêm quyền.

## 2. Endpoint

Cột "Đăng nhập" cho biết endpoint có bắt buộc phiên hợp lệ hay không.

### Hệ thống

| Method | Đường dẫn | Đăng nhập | Chức năng | Mã trả về |
| --- | --- | --- | --- | --- |
| GET | `/health` | Không | Kiểm tra API, PostgreSQL và Mailpit | 200, 503 |
| GET | `/uploads/{path}` | Không | Phục vụ ảnh đã tải lên | 200, 404 |
| POST | `/api/v1/internal/run-maintenance` | Không | Chạy bảo trì đơn đặt; trả `404` ở production | 200, 400, 404 |

### Tài khoản và hồ sơ

| Method | Đường dẫn | Đăng nhập | Chức năng | Mã trả về |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/auth/register` | Không | Đăng ký và mở phiên | 201, 400, 409 |
| POST | `/api/v1/auth/login` | Không | Đăng nhập | 200, 400, 401 |
| POST | `/api/v1/auth/logout` | Có | Thu hồi phiên hiện tại | 200, 401 |
| GET | `/api/v1/auth/me` | Có | Người dùng đang đăng nhập | 200, 401 |
| POST | `/api/v1/auth/forgot-password` | Không | Gửi mã khôi phục qua email | 200, 400 |
| POST | `/api/v1/auth/reset-password` | Không | Đặt mật khẩu mới, thu hồi mọi phiên cũ | 200, 400, 409 |
| GET | `/api/v1/profile` | Có | Xem hồ sơ | 200, 401 |
| PATCH | `/api/v1/profile` | Có | Sửa tên, số điện thoại, giới thiệu | 200, 400, 401 |
| PATCH | `/api/v1/profile/mode` | Có | Chuyển chế độ Guest/Host | 200, 400, 401 |
| POST | `/api/v1/profile/avatar` | Có | Tải ảnh đại diện | 200, 400, 401 |
| PATCH | `/api/v1/users/{userId}/profile` | Có | Sửa hồ sơ theo id, chỉ chính chủ | 200, 400, 401, 403 |

### Tìm kiếm chỗ ở

| Method | Đường dẫn | Đăng nhập | Chức năng | Mã trả về |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/listings` | Không | Tìm kiếm, lọc, sắp xếp tin đang đăng | 200, 400 |
| GET | `/api/v1/listings/{listingId}` | Có | Chi tiết công khai và các ngày không trống | 200, 400, 404 |
| GET | `/api/v1/listings/{listingId}/quote` | Không | Báo giá theo ngày và số khách | 200, 400, 404 |

### Chủ nhà: tin đăng, ảnh, lịch

| Method | Đường dẫn | Đăng nhập | Chức năng | Mã trả về |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/host/listings` | Có | Các tin của chủ nhà | 200, 401 |
| POST | `/api/v1/host/listings` | Có | Tạo tin mới ở trạng thái nháp | 201, 400, 401 |
| GET | `/api/v1/host/listings/{listingId}` | Có | Chi tiết tin, gồm địa chỉ riêng tư | 200, 400, 401, 403, 404 |
| PATCH | `/api/v1/host/listings/{listingId}` | Có | Sửa tin | 200, 400, 401, 403, 404 |
| PATCH | `/api/v1/host/listings/{listingId}/status` | Có | Đổi giữa `draft`, `published`, `unlisted` | 200, 400, 401, 403, 404 |
| POST | `/api/v1/host/listings/{listingId}/photos` | Có | Tải ảnh chỗ ở | 201, 400, 401, 403, 404 |
| PUT | `/api/v1/host/listings/{listingId}/photos/order` | Có | Sắp xếp ảnh | 200, 400, 401, 403, 404 |
| PATCH | `/api/v1/host/listings/{listingId}/photos/{photoId}/cover` | Có | Chọn ảnh bìa | 200, 400, 401, 403, 404 |
| DELETE | `/api/v1/host/listings/{listingId}/photos/{photoId}` | Có | Xoá ảnh | 200, 400, 401, 403, 404 |
| GET | `/api/v1/host/listings/{listingId}/calendar` | Có | Lịch theo tháng | 200, 400, 401, 403, 404 |
| POST | `/api/v1/host/listings/{listingId}/calendar/blocked-dates` | Có | Khoá một khoảng ngày | 200, 400, 401, 403, 404, 409 |
| DELETE | `/api/v1/host/listings/{listingId}/calendar/blocked-dates` | Có | Mở lại một khoảng ngày | 200, 400, 401, 403, 404, 409 |

### Đơn đặt

| Method | Đường dẫn | Đăng nhập | Chức năng | Mã trả về |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/bookings` | Có | Gửi yêu cầu đặt chỗ | 201, 400, 401, 403, 404, 409 |
| GET | `/api/v1/bookings/trips` | Có | Các chuyến đi của khách | 200, 400, 401 |
| GET | `/api/v1/bookings/{bookingId}` | Có | Chi tiết đơn của khách | 200, 400, 401, 403, 404 |
| POST | `/api/v1/bookings/{bookingId}/cancel` | Có | Khách hủy đơn | 200, 400, 401, 403, 404, 409 |
| GET | `/api/v1/host/bookings` | Có | Các đơn chủ nhà nhận được | 200, 400, 401 |
| GET | `/api/v1/host/bookings/{bookingId}` | Có | Chi tiết đơn của chủ nhà | 200, 400, 401, 403, 404 |
| POST | `/api/v1/host/bookings/{bookingId}/confirm` | Có | Xác nhận đơn, tự từ chối đơn chờ trùng đêm | 200, 400, 401, 403, 404, 409 |
| POST | `/api/v1/host/bookings/{bookingId}/decline` | Có | Từ chối đơn | 200, 400, 401, 403, 404, 409 |
| POST | `/api/v1/host/bookings/{bookingId}/cancel` | Có | Chủ nhà hủy đơn đã xác nhận, bắt buộc có lý do | 200, 400, 401, 403, 404, 409 |

### Tin nhắn

| Method | Đường dẫn | Đăng nhập | Chức năng | Mã trả về |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/conversations` | Có | Tạo hoặc mở lại hội thoại | 200, 201, 400, 401, 403, 404 |
| GET | `/api/v1/conversations` | Có | Danh sách hội thoại | 200, 401 |
| GET | `/api/v1/conversations/{conversationId}` | Có | Hội thoại và tin nhắn | 200, 400, 401, 403, 404 |
| POST | `/api/v1/conversations/{conversationId}/messages` | Có | Gửi tin nhắn | 201, 400, 401, 403, 404 |
| POST | `/api/v1/conversations/{conversationId}/read` | Có | Đánh dấu đã đọc | 200, 400, 401, 403, 404 |

### Thông báo

| Method | Đường dẫn | Đăng nhập | Chức năng | Mã trả về |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/notifications` | Có | Danh sách thông báo (`unread_only`, `limit`) | 200, 400, 401 |
| GET | `/api/v1/notifications/unread-count` | Có | Số thông báo chưa đọc | 200, 401 |
| POST | `/api/v1/notifications/read-all` | Có | Đánh dấu đã đọc tất cả | 200, 401 |
| POST | `/api/v1/notifications/{notificationId}/read` | Có | Đánh dấu đã đọc một thông báo | 200, 400, 401, 403, 404 |

### Yêu thích

| Method | Đường dẫn | Đăng nhập | Chức năng | Mã trả về |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/favorites` | Có | Danh sách yêu thích | 200, 401 |
| PUT | `/api/v1/favorites/{listingId}` | Có | Lưu chỗ ở | 200, 400, 401, 404 |
| DELETE | `/api/v1/favorites/{listingId}` | Có | Bỏ lưu | 200, 400, 401 |

### Đánh giá

| Method | Đường dẫn | Đăng nhập | Chức năng | Mã trả về |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/bookings/{bookingId}/cancel-preview` | Có | Xem trước phí hủy | 200, 400, 401, 403, 404, 409 |
| POST | `/api/v1/bookings/{bookingId}/review` | Có | Đánh giá đơn đã hoàn tất | 201, 400, 401, 403, 404, 409 |
| POST | `/api/v1/reviews/{reviewId}/reply` | Có | Chủ nhà phản hồi, một lần | 200, 400, 401, 403, 404, 409 |
| GET | `/api/v1/host/reviews` | Có | Đánh giá trên các tin của chủ nhà | 200, 400, 401 |

## 3. Tham số tìm kiếm

`GET /api/v1/listings` nhận các tham số sau, tất cả đều tùy chọn:

| Tham số | Ý nghĩa |
| --- | --- |
| `q` | Từ khoá, so với thành phố, khu vực và tiêu đề |
| `check_in`, `check_out` | Khoảng ngày `YYYY-MM-DD`, phải gửi cùng nhau, tối đa 365 đêm |
| `guests` | Số khách tối thiểu chỗ ở phải chứa được |
| `min_price_cents`, `max_price_cents` | Khoảng giá mỗi đêm, tính bằng cent |
| `property_type` | `apartment`, `house`, `villa`, `studio`, `private_room` |
| `amenities` | Danh sách cách nhau bằng dấu phẩy, chỗ ở phải có đủ tất cả |
| `sort` | `newest` (mặc định), `price_asc`, `price_desc`, `rating_desc` |

## 4. Định dạng lỗi

```json
{
  "error": {
    "code": "BOOKING_DATES_UNAVAILABLE",
    "message": "Human readable English message",
    "details": {}
  }
}
```

| HTTP | Mã lỗi |
| --- | --- |
| 400 | `VALIDATION_ERROR`, `INVALID_RESET_TOKEN`, `RESET_TOKEN_EXPIRED`, `PUBLISH_REQUIREMENTS_NOT_MET`, `PHOTO_LIMIT_EXCEEDED`, `CANNOT_DELETE_LAST_PHOTO`, `LISTING_NOT_BOOKABLE`, `LISTING_NOT_MESSAGEABLE`, `CHECK_IN_IN_THE_PAST`, `BELOW_MIN_NIGHTS`, `EXCEEDS_MAX_GUESTS`, `MISSING_FILE`, `FILE_TOO_LARGE`, `INVALID_FILE_TYPE` |
| 401 | `UNAUTHORIZED`, `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN`, `SELF_BOOKING_NOT_ALLOWED`, `SELF_CONVERSATION_NOT_ALLOWED` |
| 404 | `NOT_FOUND`, `LISTING_NOT_FOUND`, `BOOKING_NOT_FOUND`, `CONVERSATION_NOT_FOUND`, `NOTIFICATION_NOT_FOUND` |
| 409 | `EMAIL_ALREADY_EXISTS`, `RESET_TOKEN_ALREADY_USED`, `CALENDAR_DATE_CONFIRMED`, `BOOKING_DATES_UNAVAILABLE`, `BOOKING_CONFLICT`, `BOOKING_EXPIRED`, `BOOKING_INVALID_STATE`, `BOOKING_NOT_COMPLETED`, `REVIEW_ALREADY_EXISTS`, `HOST_REPLY_ALREADY_EXISTS` |
| 413 | `PAYLOAD_TOO_LARGE` (JSON quá 1 MB) |
| 500, 503 | `INTERNAL_SERVER_ERROR`, `SERVICE_UNAVAILABLE` |

Response lỗi không bao giờ chứa stack trace hay câu lệnh SQL.
