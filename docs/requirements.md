# Yêu cầu sản phẩm — Mini-airbnb

## 1. Tên sản phẩm

**Mini-airbnb**.

## 2. Mục tiêu

**Mini-airbnb** kết nối khách thuê chỗ ở ngắn hạn (Guest) với chủ nhà có chỗ ở nguyên căn hoặc phòng cho thuê (Host) trên ba nền tảng đồng bộ là Web, iOS native và Android native. Sản phẩm giải quyết toàn bộ vòng đặt chỗ ngắn hạn — từ đăng tin, quản lý lịch trống, tìm kiếm theo ngày và sức chứa, gửi yêu cầu đặt chỗ, chống trùng lịch tuyệt đối khi xác nhận đồng thời, nhắn tin trao đổi, hủy phòng theo chính sách cho tới đánh giá sau lưu trú — bằng một tài khoản thống nhất cho cả hai vai trò. Giá trị cốt lõi của bản đầu là một người dùng bất kỳ có thể chuyển đổi mượt giữa Guest và Host trên Web, iPhone hoặc Android để đăng chỗ ở, tìm thuê và chốt đặt phòng minh bạch, không bao giờ xảy ra trùng lịch.

## 3. Người dùng

- **Khách thuê (Guest)**: Người đi du lịch hoặc công tác cần tìm chỗ ở ngắn hạn. Dùng ứng dụng khi lên kế hoạch chuyến đi, cần tìm nhanh chỗ ở còn trống đúng ngày và số khách, thấy rõ tổng chi phí, trao đổi với chủ nhà, theo dõi trạng thái đơn và để lại đánh giá sau khi ở xong.
- **Chủ nhà (Host)**: Người có căn hộ, nhà nguyên căn hoặc phòng muốn cho thuê ngắn hạn (dùng **cùng tài khoản** với Guest, chuyển chế độ ngay trong ứng dụng mà không mất hồ sơ, tin nhắn hay lịch sử đặt). Dùng ứng dụng khi đăng tin mới, cập nhật ảnh/giá/lịch bận, xét duyệt yêu cầu đặt chỗ, trả lời tin nhắn và phản hồi đánh giá.
- **Quản trị viên (Admin — dự kiến từ P1)**: Người vận hành hệ thống, chưa sử dụng ứng dụng trong bản đầu P0; sẽ dùng khu vực quản trị phân quyền trên Web ở P1 để xử lý báo cáo tin vi phạm và khóa tài khoản lạm dụng.

## 4. Nền tảng

Chốt **nhiều app**: ba ứng dụng riêng biệt dành cho người dùng cuối gồm **Web**, **iOS native** và **Android native** (không dùng framework đa nền tảng cho di động), cùng kết nối tới một máy chủ và kho dữ liệu cục bộ duy nhất để mọi thay đổi (tin đăng, lịch trống, đơn đặt, tin nhắn, thông báo, yêu thích, đánh giá) đồng bộ tức thì giữa cả ba nền tảng. Khu vực quản trị ở P1 nằm chung trong ứng dụng Web (phân quyền theo vai trò), không tách app riêng.

| Id | Tên | Ai dùng | Nền tảng |
| --- | --- | --- | --- |
| web | Mini-airbnb Web | Khách thuê (Guest) và Chủ nhà (Host) | Web (trình duyệt máy tính và di động) |
| ios | Mini-airbnb iOS | Khách thuê (Guest) và Chủ nhà (Host) | Điện thoại iPhone (iOS native) |
| android | Mini-airbnb Android | Khách thuê (Guest) và Chủ nhà (Host) | Điện thoại Android (Android native) |

## 5. Phạm vi theo mức ưu tiên

### P0 — Bản đầu phải có

- **P0-1** (`web`, `ios`, `android`): **Tài khoản, hồ sơ, khôi phục mật khẩu & chuyển chế độ Guest/Host** — Đăng ký bằng email/mật khẩu, đăng nhập/đăng xuất, khôi phục mật khẩu qua liên kết/mã gửi tới hộp thư cục bộ, cập nhật hồ sơ (tên hiển thị, số điện thoại, ảnh đại diện, giới thiệu ngắn) và chuyển đổi chế độ Guest ↔ Host trong cùng tài khoản mà vẫn giữ nguyên hồ sơ, tin nhắn và lịch sử giao dịch; mọi quyền sở hữu được kiểm tra tại máy chủ.
- **P0-2** (`web`, `ios`, `android`): **Chủ nhà quản lý tin chỗ ở & bộ ảnh** — Tạo, chỉnh sửa và đổi trạng thái tin (`draft`, `published`, `unlisted`) với đầy đủ thông tin chỗ ở (tiêu đề, mô tả, loại chỗ ở, thành phố, khu vực công khai, địa chỉ chi tiết, hướng dẫn nhận phòng, nội quy nhà, sức chứa khách, số phòng ngủ/giường/phòng tắm, danh sách tiện nghi, đơn giá theo đêm, phí dọn dẹp cố định tùy chọn, số đêm tối thiểu, chính sách hủy `flexible`/`moderate`/`strict`) và quản lý bộ ảnh (tải ảnh cục bộ, chọn ảnh bìa, sắp xếp thứ tự, xóa ảnh); tin chỉ được đăng công khai khi đủ trường bắt buộc và có ít nhất 1 ảnh.
- **P0-3** (`web`, `ios`, `android`): **Chủ nhà quản lý lịch trống** — Xem lịch theo tháng cho từng chỗ ở, phân biệt rõ ngày trống, ngày tự khóa (`blocked`) và ngày đã có đơn xác nhận (`confirmed`); cho phép chủ nhà đóng hoặc mở các ngày tự khóa thủ công nhưng không cho phép mở đè hoặc khóa đè lên ngày đang có đơn xác nhận.
- **P0-4** (`web`, `ios`, `android`): **Khách tìm kiếm, lọc & xem chi tiết chỗ ở** — Tìm kiếm tin đang đăng (`published`) theo địa điểm (thành phố/khu vực/từ khóa), khoảng ngày `[check_in, check_out)` (chỉ trả về chỗ ở còn trống toàn bộ các đêm trong khoảng đó và thỏa `min_nights`), số khách (`max_guests >= guests`), khoảng giá theo đêm, loại chỗ ở và tiện nghi, kèm sắp xếp (mới nhất, giá tăng/giảm, đánh giá cao); trang chi tiết hiển thị bộ ảnh, tiện nghi, sức chứa, chính sách hủy, lịch trống, đánh giá, điểm trung bình, bảng tính tổng tiền minh bạch (`số đêm × đơn giá + phí dọn dẹp`) và chỉ hiện khu vực công khai cho tới khi đơn được xác nhận.
- **P0-5** (`web`, `ios`, `android`): **Yêu cầu đặt chỗ & duyệt chống trùng lịch đồng thời** — Khách gửi yêu cầu đặt chỗ kèm ghi chú (cấm chủ nhà tự đặt tin của mình, kiểm tra số khách, số đêm tối thiểu và ngày không bị khóa/trùng đơn đã xác nhận); đơn lưu bản sao cố định (snapshot) đơn giá, phí dọn dẹp, tổng tiền và chính sách hủy; nhiều yêu cầu chờ (`pending`) có thể trùng ngày nhưng khi chủ nhà bấm xác nhận (`confirmed`), hệ thống dùng cơ chế giao dịch nguyên tử/ràng buộc ở tầng dữ liệu để đảm bảo chỉ duy nhất một đơn được xác nhận cho các đêm giao nhau theo quy ước nửa mở `[check_in, check_out)`, tự động chuyển các đơn chờ trùng đêm sang `declined`, và tự động chuyển đơn chờ sang `expired` sau 24 giờ chưa duyệt hoặc khi đã tới ngày nhận phòng.
- **P0-6** (`web`, `ios`, `android`): **Quản lý đơn đặt, hủy theo chính sách & hoàn tất lưu trú** — Cả Guest và Host xem danh sách đơn phân nhóm theo trạng thái (chờ duyệt, sắp tới/đã xác nhận, đã hoàn tất, đã hủy/từ chối/hết hạn); ngay khi đơn đạt `confirmed`, Guest thấy địa chỉ chi tiết và hướng dẫn nhận phòng; hỗ trợ Guest hủy đơn chờ (luôn miễn phí) hoặc đơn đã xác nhận (hệ thống tự đối chiếu mốc thời gian của chính sách hủy đã lưu trong đơn để ghi nhận hủy miễn phí hay hủy muộn kèm số tiền tham chiếu) và Host hủy đơn đã xác nhận (bắt buộc nhập lý do), giải phóng toàn bộ ngày trên lịch ngay lập tức; đơn `confirmed` sau khi qua ngày `check_out` chuyển sang `completed`.
- **P0-7** (`web`, `ios`, `android`): **Nhắn tin Guest–Host & trung tâm thông báo** — Hội thoại nhắn tin văn bản giữa Guest và Host gắn theo từng chỗ ở/đơn đặt (chỉ hai bên của hội thoại mới xem và gửi được tin, giữ liền mạch khi chuyển chế độ Guest/Host); trung tâm thông báo trong ứng dụng hiển thị số chưa đọc và đánh dấu đã đọc, đồng thời gửi email cục bộ qua Mailpit cho các sự kiện: khôi phục mật khẩu, có yêu cầu đặt mới, chủ nhà xác nhận/từ chối, đơn bị hủy/hết hạn, có tin nhắn mới và có đánh giá mới.
- **P0-8** (`web`, `ios`, `android`): **Đánh giá sau lưu trú & danh sách yêu thích (Wishlist)** — Guest lưu hoặc bỏ lưu chỗ ở yêu thích đồng bộ giữa Web, iOS và Android; sau khi đơn chuyển trạng thái `completed`, Guest được gửi đúng một đánh giá (điểm 1–5 sao và nhận xét) cho đơn đó, hệ thống tự cập nhật điểm trung bình và tổng số đánh giá trên tin đăng, và Host được gửi một phản hồi công khai dưới đánh giá của khách.

### P1 — Làm nếu còn chỗ

- **P1-1** (`web`): **Khu vực quản trị tối giản (Admin)** — Phân quyền quản trị trên Web để xem báo cáo vi phạm do người dùng gửi, tạm gỡ (`suspended`) hoặc khôi phục tin đăng vi phạm, khóa/mở tài khoản lạm dụng và xem nhật ký kiểm duyệt.
- **P1-2** (`web`, `ios`, `android`): **Thống kê cho Chủ nhà** — Bảng tổng hợp theo tháng cho từng chỗ ở: tổng giá trị đơn xác nhận/hoàn tất, tỷ lệ lấp đầy (occupancy rate), số yêu cầu nhận/từ chối/hủy.
- **P1-3** (`web`, `ios`, `android`): **Bản đồ tương tác** — Lưu tọa độ ước lượng cho tin đăng, hiển thị ghim giá trên bản đồ và lọc chỗ ở theo vùng nhìn.
- **P1-4** (`web`, `ios`, `android`): **Giá linh hoạt theo ngày & Đặt ngay (Instant Book)** — Chủ nhà đặt giá riêng cho cuối tuần/ngày lễ trên lịch và bật tùy chọn tự động xác nhận đơn không cần duyệt thủ công.
- **P1-5** (`web`, `ios`, `android`): **Đánh giá hai chiều** — Chủ nhà đánh giá lại khách sau kỳ lưu trú và bộ lọc đánh giá theo số sao.

### P2 — Để sau

- **P2-1**: Thanh toán trực tuyến, giữ tiền ký quỹ (escrow), hoàn tiền tự động theo chính sách hủy và tính phí dịch vụ nền tảng.
- **P2-2**: Thông báo đẩy thật trên thiết bị vật lý qua APNs (iOS) và FCM (Android).
- **P2-3**: Xác minh danh tính người dùng (eKYC / giấy tờ tùy thân) và danh hiệu Chủ nhà siêu cấp (Superhost).
- **P2-4**: Đa ngôn ngữ giao diện và đa tiền tệ với tự động quy đổi tỷ giá.
- **P2-5**: Mở rộng ngoài lưu trú (trải nghiệm/tour, thuê xe, dịch vụ đưa đón).

## 6. Dữ liệu

Toàn bộ dữ liệu và tệp ảnh được lưu tập trung trên **máy chủ cục bộ** dùng chung cho cả ba ứng dụng (`web`, `ios`, `android`) theo mục 9. Mọi số tiền lưu dưới dạng số nguyên đơn vị cent (USD cents) để tránh sai số làm tròn.

### Thực thể và trường dữ liệu

1. **`users` (Người dùng)**
   - `id` (định danh duy nhất, bắt buộc)
   - `email` (chuỗi, bắt buộc, duy nhất, chuẩn hóa chữ thường)
   - `password_hash` (chuỗi băm mật khẩu, bắt buộc)
   - `full_name` (chuỗi, bắt buộc, 1–100 ký tự)
   - `phone` (chuỗi, tùy chọn, tối đa 30 ký tự)
   - `avatar_url` (chuỗi đường dẫn tệp ảnh cục bộ, tùy chọn)
   - `bio` (chuỗi, tùy chọn, tối đa 500 ký tự)
   - `active_mode` (`guest` | `host`, bắt buộc, mặc định `guest` — chỉ phục vụ nhớ chế độ giao diện, không thay thế kiểm tra quyền)
   - `role` (`user` | `admin`, bắt buộc, mặc định `user`)
   - `created_at`, `updated_at` (thời điểm UTC, bắt buộc)

2. **`password_reset_tokens` (Mã khôi phục mật khẩu)**
   - `id` (định danh duy nhất, bắt buộc)
   - `user_id` (liên kết `users.id`, bắt buộc)
   - `token_hash` (chuỗi băm, bắt buộc, duy nhất)
   - `expires_at` (thời điểm UTC, bắt buộc, hết hạn sau 60 phút)
   - `used_at` (thời điểm UTC, tùy chọn — dùng một lần duy nhất)
   - `created_at` (thời điểm UTC, bắt buộc)

3. **`listings` (Tin đăng chỗ ở)**
   - `id` (định danh duy nhất, bắt buộc)
   - `host_id` (liên kết `users.id`, bắt buộc)
   - `title` (chuỗi, bắt buộc, 5–120 ký tự)
   - `description` (văn bản, bắt buộc khi đăng công khai, tối đa 4000 ký tự)
   - `property_type` (`apartment` | `house` | `villa` | `studio` | `private_room`, bắt buộc)
   - `city` (chuỗi, bắt buộc, 1–100 ký tự)
   - `neighborhood` (chuỗi, bắt buộc — khu vực hiển thị công khai trước khi xác nhận)
   - `full_address` (chuỗi, bắt buộc khi đăng công khai — ẩn cho tới khi đơn `confirmed`)
   - `check_in_instructions` (văn bản, tùy chọn, tối đa 1000 ký tự — ẩn cho tới khi đơn `confirmed`)
   - `house_rules` (văn bản, tùy chọn, tối đa 1000 ký tự)
   - `max_guests` (số nguyên >= 1, bắt buộc)
   - `bedrooms` (số nguyên >= 0, bắt buộc)
   - `beds` (số nguyên >= 1, bắt buộc)
   - `bathrooms` (số thập phân >= 0.5, bước 0.5, bắt buộc)
   - `amenities` (danh sách mã chuẩn: `wifi`, `kitchen`, `ac`, `washer`, `parking`, `pool`, `workspace`, `tv`, `pet_friendly`, `self_checkin`, mặc định rỗng)
   - `nightly_price_cents` (số nguyên > 0, bắt buộc)
   - `cleaning_fee_cents` (số nguyên >= 0, bắt buộc, mặc định `0`)
   - `min_nights` (số nguyên >= 1, bắt buộc, mặc định `1`)
   - `cancellation_policy` (`flexible` | `moderate` | `strict`, bắt buộc, mặc định `flexible`)
   - `status` (`draft` | `published` | `unlisted` | `suspended`, bắt buộc, mặc định `draft`)
   - `avg_rating` (số thập phân 1.00–5.00, tùy chọn, mặc định `null`)
   - `review_count` (số nguyên >= 0, bắt buộc, mặc định `0`)
   - `created_at`, `updated_at` (thời điểm UTC, bắt buộc)

4. **`listing_photos` (Ảnh chỗ ở)**
   - `id` (định danh duy nhất, bắt buộc)
   - `listing_id` (liên kết `listings.id`, bắt buộc)
   - `url` (chuỗi đường dẫn tệp ảnh cục bộ, bắt buộc)
   - `sort_order` (số nguyên >= 0, bắt buộc; `0` là ảnh bìa)
   - `created_at` (thời điểm UTC, bắt buộc)
   - Ràng buộc: tối đa 15 ảnh mỗi tin; tin có `status = 'published'` bắt buộc có ít nhất 1 ảnh.

5. **`blocked_dates` (Ngày chủ nhà tự khóa)**
   - `id` (định danh duy nhất, bắt buộc)
   - `listing_id` (liên kết `listings.id`, bắt buộc)
   - `blocked_date` (ngày `YYYY-MM-DD`, bắt buộc)
   - `reason` (chuỗi, tùy chọn, tối đa 200 ký tự)
   - `created_at` (thời điểm UTC, bắt buộc)
   - Ràng buộc: duy nhất theo cặp `(listing_id, blocked_date)`; không được trùng với bất kỳ đêm nào thuộc đơn `confirmed` của cùng `listing_id`.

6. **`bookings` (Đơn đặt chỗ)**
   - `id` (định danh duy nhất, bắt buộc)
   - `listing_id` (liên kết `listings.id`, bắt buộc)
   - `guest_id` (liên kết `users.id`, bắt buộc; ràng buộc `guest_id != listing.host_id`)
   - `check_in` (ngày `YYYY-MM-DD`, bắt buộc)
   - `check_out` (ngày `YYYY-MM-DD`, bắt buộc; ràng buộc `check_out > check_in`)
   - `nights` (số nguyên >= 1, bằng `check_out - check_in`, bắt buộc, thỏa `>= listing.min_nights` lúc tạo)
   - `guests_count` (số nguyên >= 1, bắt buộc, thỏa `<= listing.max_guests` lúc tạo)
   - `nightly_price_snapshot_cents` (số nguyên > 0, bắt buộc — lưu cố định lúc đặt)
   - `cleaning_fee_snapshot_cents` (số nguyên >= 0, bắt buộc — lưu cố định lúc đặt)
   - `total_price_cents` (số nguyên > 0, bắt buộc, bằng `nights * nightly_price_snapshot_cents + cleaning_fee_snapshot_cents`)
   - `cancellation_policy_snapshot` (`flexible` | `moderate` | `strict`, bắt buộc — lưu cố định lúc đặt)
   - `status` (`pending` | `confirmed` | `declined` | `cancelled_by_guest` | `cancelled_by_host` | `expired` | `completed`, bắt buộc, mặc định `pending`)
   - `guest_note` (chuỗi, tùy chọn, tối đa 500 ký tự)
   - `host_decline_reason` (chuỗi, tùy chọn, tối đa 500 ký tự)
   - `cancel_reason` (chuỗi, tùy chọn, tối đa 500 ký tự)
   - `cancel_penalty_type` (`free_cancel` | `late_cancel`, tùy chọn — ghi khi đơn `confirmed` bị khách hủy)
   - `cancel_penalty_cents` (số nguyên >= 0, tùy chọn — số tiền tham chiếu theo chính sách khi hủy muộn)
   - `expires_at` (thời điểm UTC, bắt buộc khi `pending`, bằng `created_at + 24 giờ` hoặc đầu ngày `check_in`, lấy mốc sớm hơn)
   - `confirmed_at`, `cancelled_at` (thời điểm UTC, tùy chọn)
   - `created_at`, `updated_at` (thời điểm UTC, bắt buộc)
   - **Ràng buộc chống trùng lịch tại tầng dữ liệu**: Các đơn có `status = 'confirmed'` trên cùng `listing_id` tuyệt đối không được giao nhau về khoảng nửa mở `[check_in, check_out)` (cưỡng chế ở tầng lưu trữ dữ liệu để an toàn ngay cả khi nhiều yêu cầu xác nhận chạy đồng thời).

7. **`conversations` (Hội thoại)**
   - `id` (định danh duy nhất, bắt buộc)
   - `listing_id` (liên kết `listings.id`, bắt buộc)
   - `booking_id` (liên kết `bookings.id`, tùy chọn — cập nhật gắn đơn mới nhất giữa hai bên tại chỗ ở đó)
   - `guest_id` (liên kết `users.id`, bắt buộc)
   - `host_id` (liên kết `users.id`, bắt buộc)
   - `last_message_at` (thời điểm UTC, tùy chọn)
   - `created_at` (thời điểm UTC, bắt buộc)
   - Ràng buộc: duy nhất theo cặp `(listing_id, guest_id)`.

8. **`messages` (Tin nhắn)**
   - `id` (định danh duy nhất, bắt buộc)
   - `conversation_id` (liên kết `conversations.id`, bắt buộc)
   - `sender_id` (liên kết `users.id`, bắt buộc — phải bằng `guest_id` hoặc `host_id` của hội thoại)
   - `body` (văn bản, bắt buộc, 1–2000 ký tự)
   - `read_at` (thời điểm UTC, tùy chọn)
   - `created_at` (thời điểm UTC, bắt buộc)

9. **`notifications` (Thông báo trong ứng dụng)**
   - `id` (định danh duy nhất, bắt buộc)
   - `user_id` (liên kết `users.id`, bắt buộc)
   - `type` (`booking_requested` | `booking_confirmed` | `booking_declined` | `booking_cancelled` | `booking_expired` | `booking_completed` | `new_message` | `new_review`, bắt buộc)
   - `title` (chuỗi, bắt buộc, tối đa 160 ký tự)
   - `body` (chuỗi, bắt buộc, tối đa 500 ký tự)
   - `reference_type` (`booking` | `conversation` | `listing`, bắt buộc)
   - `reference_id` (định danh đối tượng đích, bắt buộc)
   - `read_at` (thời điểm UTC, tùy chọn)
   - `created_at` (thời điểm UTC, bắt buộc)

10. **`reviews` (Đánh giá sau lưu trú)**
    - `id` (định danh duy nhất, bắt buộc)
    - `booking_id` (liên kết `bookings.id`, bắt buộc, duy nhất — chỉ cho phép tạo khi đơn có `status = 'completed'`)
    - `listing_id` (liên kết `listings.id`, bắt buộc)
    - `guest_id` (liên kết `users.id`, bắt buộc — phải trùng `booking.guest_id`)
    - `rating` (số nguyên 1–5, bắt buộc)
    - `comment` (văn bản, bắt buộc, 10–1500 ký tự)
    - `host_reply` (văn bản, tùy chọn, tối đa 1000 ký tự — chỉ `listing.host_id` được cập nhật)
    - `host_replied_at` (thời điểm UTC, tùy chọn)
    - `created_at` (thời điểm UTC, bắt buộc)

11. **`favorites` (Chỗ ở yêu thích)**
    - `user_id` (liên kết `users.id`, bắt buộc)
    - `listing_id` (liên kết `listings.id`, bắt buộc)
    - `created_at` (thời điểm UTC, bắt buộc)
    - Ràng buộc: khóa chính `(user_id, listing_id)`.

### Quan hệ chính

- Một `users` có thể sở hữu nhiều `listings` (khi làm Host), tạo nhiều `bookings` (khi làm Guest), lưu nhiều `favorites`, gửi nhiều `messages`, nhận nhiều `notifications` và viết nhiều `reviews`.
- Một `listings` thuộc đúng một `users` (Host), có nhiều `listing_photos`, nhiều `blocked_dates`, nhiều `bookings`, nhiều `conversations` và nhiều `reviews`.
- Một `bookings` gắn với đúng một `listings` và một `users` (Guest), có tối đa một `reviews` sau khi hoàn tất.
- Một `conversations` gắn với một `listings`, một Guest và một Host, chứa nhiều `messages`.

## 7. Luồng P0

### Luồng 1 — Đăng ký, khôi phục mật khẩu, sửa hồ sơ & chuyển chế độ Guest/Host (`web`, `ios`, `android`)

1. Người dùng mở bất kỳ ứng dụng nào (`web`, `ios` hoặc `android`), chọn đăng ký, nhập họ tên, email và mật khẩu (>= 8 ký tự).
2. Hệ thống kiểm tra email chưa tồn tại, tạo tài khoản ở chế độ mặc định `guest` và đăng nhập ngay.
   - *Nhánh lỗi*: Email đã tồn tại hoặc sai định dạng, hoặc mật khẩu < 8 ký tự → trả lỗi rõ trường sai, không tạo tài khoản.
3. Người dùng vào mục Hồ sơ, cập nhật tên hiển thị, số điện thoại, giới thiệu ngắn và tải ảnh đại diện; thông tin mới đồng bộ ngay khi mở lại trên hai ứng dụng còn lại.
4. Người dùng bấm nút chuyển sang chế độ **Host** → giao diện chuyển sang khu vực quản lý chỗ ở và đơn nhận; khi bấm chuyển lại **Guest**, toàn bộ lịch sử thuê, danh sách yêu thích và tin nhắn vẫn giữ nguyên.
   - *Nhánh lỗi quyền*: Dù đang ở chế độ Host, nếu người dùng cố gọi thao tác sửa tin hoặc duyệt đơn thuộc về chủ nhà khác → máy chủ từ chối với lỗi không có quyền (`403`).
5. Khi quên mật khẩu, người dùng nhập email tại màn hình khôi phục → hệ thống sinh mã/liên kết dùng một lần (hiệu lực 60 phút) và gửi email vào hộp thư cục bộ (Mailpit) → người dùng dùng mã đó đặt mật khẩu mới và đăng nhập thành công.
   - *Nhánh lỗi*: Mã đã hết hạn hoặc đã sử dụng → báo lỗi và từ chối đổi mật khẩu.

### Luồng 2 — Chủ nhà đăng tin & quản lý lịch trống, Khách tìm kiếm đa nền tảng (`android` → `web` / `ios`)

1. Chủ nhà đăng nhập trên ứng dụng `android` (hoặc `web`/`ios`), chuyển sang chế độ Host và tạo tin đăng mới: nhập tiêu đề, mô tả, loại chỗ ở, thành phố, khu vực công khai, địa chỉ chi tiết, hướng dẫn nhận phòng, sức chứa, số phòng/giường/phòng tắm, tiện nghi, giá đêm, phí dọn dẹp, số đêm tối thiểu và chính sách hủy; lưu thành bản nháp (`draft`).
2. Chủ nhà tải lên từ 1 đến 15 ảnh chỗ ở và chọn ảnh bìa (`sort_order = 0`), sau đó bấm **Publish** để chuyển tin sang `published`.
   - *Nhánh lỗi*: Bấm Publish khi chưa có ảnh nào, giá đêm <= 0 hoặc thiếu trường bắt buộc → hệ thống giữ nguyên `draft` và báo rõ mục còn thiếu.
3. Chủ nhà mở lịch của tin đăng và chọn đóng các ngày không cho thuê (vd ngày 20–21 tháng sau) → hệ thống lưu `blocked_dates` và hiển thị các ngày đó đã khóa.
   - *Nhánh lỗi*: Cố khóa hoặc mở đè lên ngày đã có đơn `confirmed` → hệ thống từ chối và giữ nguyên trạng thái lịch.
4. Khách thuê mở ứng dụng `web` (hoặc `ios`), nhập địa điểm, ngày nhận phòng, ngày trả phòng, số khách và bộ lọc (khoảng giá, loại chỗ ở, tiện nghi) → hệ thống chỉ hiển thị các tin `published` còn trống trọn vẹn mọi đêm trong `[check_in, check_out)`, đủ sức chứa và thỏa `min_nights`.
5. Khách mở trang chi tiết tin vừa đăng → thấy bộ ảnh, tiện nghi, sức chứa, chính sách hủy, điểm đánh giá, lịch ngày trống/ngày bị khóa, bảng tính tiền minh bạch (`số đêm × đơn giá + phí dọn dẹp`), và chỉ thấy khu vực công khai (chưa thấy `full_address` và `check_in_instructions`).
   - *Nhánh lỗi*: Chọn khoảng ngày chứa ít nhất 1 ngày bị khóa hoặc số đêm < `min_nights` hoặc số khách > `max_guests` → nút gửi yêu cầu bị chặn kèm thông báo lý do cụ thể.

### Luồng 3 — Đặt chỗ đa nền tảng & duyệt chống trùng lịch đồng thời (`web` → `android` → `ios`)

1. Khách A đăng nhập trên `web`, chọn ngày nhận `10` và ngày trả `12` (2 đêm: đêm 10 và đêm 11), số khách hợp lệ, nhập ghi chú và gửi yêu cầu đặt chỗ → hệ thống tạo đơn A ở trạng thái `pending` kèm snapshot giá và chính sách hủy, đặt mốc hết hạn sau 24 giờ, gửi thông báo trong app và email cục bộ tới Chủ nhà.
   - *Nhánh lỗi*: Chủ nhà tự đặt tin của chính mình, hoặc đặt trên tin `draft`/`unlisted` → máy chủ từ chối (`400`/`403`).
2. Khách B cũng gửi yêu cầu đặt cùng chỗ ở cho ngày `10` đến `12` (hoặc `11` đến `13`) → hệ thống vẫn cho tạo đơn B ở trạng thái `pending` (cho phép nhiều đơn chờ).
3. Chủ nhà mở ứng dụng `android`, thấy cả hai yêu cầu `pending` trong danh sách đơn đến và bấm **Xác nhận** đơn A (kể cả khi hai thao tác xác nhận cho đơn A và đơn B gửi tới máy chủ cùng một thời điểm).
4. Máy chủ thực hiện giao dịch nguyên tử kiểm tra lịch khóa và các đơn `confirmed` trùng khoảng `[check_in, check_out)`: đúng **một** đơn (đơn A) chuyển thành `confirmed`; đơn B trùng đêm tự động chuyển sang `declined` (nếu xử lý nối tiếp) hoặc nhận lỗi xung đột lịch `409 Conflict` (nếu bấm xác nhận song song).
5. Hệ thống gửi thông báo trong app và email cục bộ cho Khách A (đã xác nhận) và Khách B (bị từ chối do ngày đã được đặt).
6. Khách A mở ứng dụng `ios`, vào mục Chuyến đi (Trips) → thấy đơn A ở trạng thái `confirmed` cùng `full_address` và `check_in_instructions` vừa được mở khóa.
7. Khách C tìm chỗ ở đó cho ngày `12` đến `14` (nhận phòng đúng ngày Khách A trả phòng) → hệ thống vẫn coi đêm 12 và 13 còn trống và cho phép Khách C gửi yêu cầu và được xác nhận bình thường.
8. Với bất kỳ đơn `pending` nào quá 24 giờ chưa được duyệt (hoặc đã tới ngày `check_in`) → hệ thống chuyển đơn đó sang `expired` và gửi thông báo cho khách.

### Luồng 4 — Nhắn tin trao đổi & theo dõi thông báo (`web`, `ios`, `android`)

1. Từ trang chi tiết chỗ ở hoặc chi tiết đơn đặt trên `web`, Khách bấm nút nhắn tin cho Chủ nhà và gửi nội dung hỏi giờ nhận phòng → hệ thống tạo (hoặc mở lại) hội thoại `(listing_id, guest_id)`, lưu tin nhắn, tăng số thông báo chưa đọc và gửi email cục bộ cho Chủ nhà.
2. Chủ nhà mở ứng dụng `android`, bấm vào thông báo (đánh dấu thông báo đã đọc), xem hội thoại và gửi tin nhắn trả lời.
3. Khách mở ứng dụng `ios` → thấy ngay tin nhắn trả lời của Chủ nhà trong cùng hội thoại; khi Khách chuyển sang chế độ Host rồi quay lại Guest, hội thoại không bị mất.
   - *Nhánh lỗi*: Người dùng thứ ba không phải Guest hay Host của hội thoại cố truy cập hoặc gửi tin → máy chủ từ chối (`403`).

### Luồng 5 — Hủy đơn theo chính sách & giải phóng lịch (`web`, `ios`, `android`)

1. Guest mở một đơn ở trạng thái `pending` hoặc `confirmed` và chọn **Hủy đơn**, nhập lý do tùy chọn.
2. Nếu đơn đang `pending` → chuyển thành `cancelled_by_guest` với `cancel_penalty_type = free_cancel`, `cancel_penalty_cents = 0`.
3. Nếu đơn đang `confirmed` → hệ thống đối chiếu thời điểm hiện tại với `check_in` và `cancellation_policy_snapshot` đã lưu trong đơn:
   - `flexible`: trước `check_in` >= 24 giờ → `free_cancel` (`0`); muộn hơn → `late_cancel` (tham chiếu 100% giá 1 đêm đầu).
   - `moderate`: trước `check_in` >= 5 ngày → `free_cancel` (`0`); muộn hơn → `late_cancel` (tham chiếu 50% tổng tiền đơn).
   - `strict`: trong vòng 48 giờ sau khi tạo đơn VÀ trước `check_in` >= 14 ngày → `free_cancel` (`0`); ngoài ra → `late_cancel` (tham chiếu 100% tổng tiền đơn).
4. Hệ thống chuyển đơn thành `cancelled_by_guest`, giải phóng ngay lập tức các đêm của đơn trên lịch chỗ ở, và gửi thông báo trong app + email cho Chủ nhà.
5. Trường hợp Chủ nhà hủy đơn `confirmed` → bắt buộc nhập lý do hủy; hệ thống chuyển đơn thành `cancelled_by_host`, giải phóng lịch ngay và gửi thông báo + email cho Khách.
   - *Nhánh lỗi*: Cố hủy đơn đã ở trạng thái `completed`, `declined`, `expired` hoặc đã hủy trước đó → máy chủ từ chối (`400`/`409`).

### Luồng 6 — Lưu yêu thích, hoàn tất lưu trú & đánh giá (`web`, `ios`, `android`)

1. Guest bấm biểu tượng yêu thích trên thẻ chỗ ở hoặc trang chi tiết ở `web` → hệ thống lưu vào `favorites`; mở mục Yêu thích trên `ios` hoặc `android` thấy đúng danh sách đó; bấm lại lần nữa để bỏ lưu.
2. Sau khi ngày `check_out` của một đơn `confirmed` đã qua, hệ thống chuyển trạng thái đơn sang `completed` và gửi thông báo mời Khách đánh giá.
3. Guest mở đơn `completed`, chọn số sao (1–5) và nhập nhận xét (>= 10 ký tự) → hệ thống lưu `reviews`, tính lại `avg_rating` và `review_count` trên tin đăng, đồng thời gửi thông báo cho Chủ nhà.
   - *Nhánh lỗi*: Cố đánh giá đơn chưa `completed`, đánh giá hộ người khác, chọn sao ngoài khoảng 1–5 hoặc gửi đánh giá lần thứ hai cho cùng một đơn → máy chủ từ chối (`400`/`403`/`409`).
4. Chủ nhà mở đánh giá vừa nhận trên tin đăng của mình và gửi một phản hồi công khai (`host_reply`) → phản hồi hiển thị ngay bên dưới đánh giá cho mọi người xem.

## 8. Tiêu chí nghiệm thu

### P0-1 — Tài khoản, hồ sơ, khôi phục mật khẩu & chuyển chế độ

- **AC-P0-1.1**: Đăng ký với email hợp lệ và mật khẩu >= 8 ký tự tạo được tài khoản ở chế độ `guest` và đăng nhập thành công; đăng ký lại cùng email (kể cả khác chữ hoa/thường) bị từ chối với mã lỗi xung đột (`409`).
- **AC-P0-1.2**: Yêu cầu khôi phục mật khẩu tạo token có hạn 60 phút và gửi email vào Mailpit cục bộ (xác minh qua API Mailpit); dùng token đó đặt mật khẩu mới thành công, đăng nhập được bằng mật khẩu mới, và dùng lại token lần hai bị từ chối.
- **AC-P0-1.3**: Cập nhật tên, số điện thoại, giới thiệu và ảnh đại diện trên một nền tảng trả về đúng dữ liệu mới khi đọc lại từ tài khoản đó trên hai nền tảng còn lại.
- **AC-P0-1.4**: Người dùng chuyển sang chế độ Host vẫn không thể sửa/xóa tin đăng hay duyệt/từ chối đơn đặt của chủ nhà khác (máy chủ trả `403`); khi chuyển lại chế độ Guest, toàn bộ đơn đã thuê, yêu thích và tin nhắn vẫn còn nguyên vẹn.

### P0-2 — Chủ nhà quản lý tin chỗ ở & bộ ảnh

- **AC-P0-2.1**: Chủ nhà tạo được tin ở trạng thái `draft` với đầy đủ thuộc tính (tiêu đề, mô tả, loại chỗ ở, thành phố, khu vực, địa chỉ chi tiết, hướng dẫn nhận phòng, sức chứa, phòng/giường/phòng tắm, tiện nghi, giá đêm, phí dọn dẹp, số đêm tối thiểu, chính sách hủy); cố chuyển sang `published` khi chưa có ảnh nào bị từ chối (`400`).
- **AC-P0-2.2**: Tải lên ít nhất 1 ảnh (tối đa 15 ảnh), chọn ảnh bìa (`sort_order = 0`) và chuyển trạng thái sang `published` thành công; ảnh truy cập hiển thị được từ máy chủ cục bộ; chuyển sang `unlisted` làm tin biến mất ngay khỏi kết quả tìm kiếm công khai.
- **AC-P0-2.3**: Tin đăng tạo và xuất bản từ ứng dụng Android hiển thị đầy đủ trên Web và iOS ngay sau khi xuất bản.

### P0-3 — Chủ nhà quản lý lịch trống

- **AC-P0-3.1**: Chủ nhà đóng một khoảng ngày trống (vd ngày 20–21) tạo đúng các bản ghi `blocked_dates` và các ngày đó bị đánh dấu không khả dụng trên lịch chi tiết; mở lại ngày đó xóa bản ghi và cho phép tìm/đặt lại.
- **AC-P0-3.2**: Cố gắng khóa hoặc mở đè lên ngày đang thuộc một đơn `confirmed` bị máy chủ từ chối (`409`) và dữ liệu lịch không bị thay đổi.
- **AC-P0-3.3**: Người dùng không phải chủ tin đăng cố gọi thao tác đóng/mở ngày bị máy chủ từ chối (`403`).

### P0-4 — Khách tìm kiếm, lọc & xem chi tiết chỗ ở

- **AC-P0-4.1**: Tìm kiếm kết hợp địa điểm, `[check_in, check_out)`, số khách, khoảng giá, loại chỗ ở và tiện nghi chỉ trả về các tin `published` đáp ứng đủ mọi điều kiện và loại trừ mọi tin có ít nhất một đêm trong `[check_in, check_out)` nằm trong `blocked_dates` hoặc thuộc đơn `confirmed`, hoặc có `min_nights` lớn hơn số đêm khách chọn.
- **AC-P0-4.2**: Công thức tạm tính trên chi tiết chỗ ở và API báo giá luôn trả chính xác `nights = check_out - check_in` và `total_price_cents = nights * nightly_price_cents + cleaning_fee_cents`.
- **AC-P0-4.3**: Người dùng chưa có đơn `confirmed` cho tin đăng (kể cả khách vãng lai hoặc khách đang có đơn `pending`) không nhận được trường `full_address` và `check_in_instructions` trong phản hồi chi tiết chỗ ở.

### P0-5 — Yêu cầu đặt chỗ & duyệt chống trùng lịch đồng thời

- **AC-P0-5.1**: Chủ nhà đăng tin trên Android, Khách tìm thấy trên Web và gửi yêu cầu đặt chỗ, Chủ nhà xác nhận trên Android, sau đó Khách mở iOS thấy đúng trạng thái `confirmed` kèm `full_address` và `check_in_instructions` (kiểm tra tự động qua API + kiểm thử UI từng app).
- **AC-P0-5.2**: Hai khách cùng gửi yêu cầu đặt cùng một chỗ ở từ ngày `10` đến `12`: cả hai đơn được tạo ở trạng thái `pending`; khi gửi đồng thời hai lệnh xác nhận cho hai đơn này, đúng **1** đơn chuyển `confirmed` và đơn còn lại thất bại (`409`) hoặc tự chuyển `declined`; không bao giờ tồn tại hai đơn `confirmed` trùng đêm trong cơ sở dữ liệu.
- **AC-P0-5.3**: Sau khi đơn từ ngày `10` đến `12` được xác nhận, một khách khác vẫn gửi yêu cầu và được xác nhận thành công cho khoảng ngày `12` đến `14` (quy ước nửa mở `[check_in, check_out)`).
- **AC-P0-5.4**: Chủ nhà tự gửi yêu cầu đặt chỗ ở của chính mình, hoặc đặt vượt quá `max_guests`, hoặc ít hơn `min_nights`, hoặc trùng ngày trong `blocked_dates` đều bị từ chối (`400`/`409`).
- **AC-P0-5.5**: Sau khi đơn được tạo, nếu Chủ nhà tăng `nightly_price_cents` hoặc đổi `cancellation_policy` trên tin đăng, các trường `*_snapshot` và `total_price_cents` của đơn cũ vẫn giữ nguyên giá trị lúc đặt.
- **AC-P0-5.6**: Đơn `pending` quá mốc `expires_at` (24 giờ hoặc đã tới ngày `check_in`) tự chuyển sang `expired` khi tiến trình kiểm tra hết hạn chạy và không thể bấm xác nhận được nữa.

### P0-6 — Quản lý đơn đặt, hủy theo chính sách & hoàn tất lưu trú

- **AC-P0-6.1**: Hủy đơn `pending` luôn thành công với `status = cancelled_by_guest`, `cancel_penalty_type = free_cancel`, `cancel_penalty_cents = 0`.
- **AC-P0-6.2**: Kiểm thử đơn vị và tích hợp cho cả 3 mức chính sách (`flexible`, `moderate`, `strict`) xác nhận đúng kết quả `free_cancel` hay `late_cancel` và `cancel_penalty_cents` tương ứng theo khoảng cách thời gian tới `check_in`.
- **AC-P0-6.3**: Ngay sau khi đơn `confirmed` bị hủy bởi Guest hoặc Host (Host bắt buộc gửi `cancel_reason`), các đêm `[check_in, check_out)` được giải phóng ngay và một khách mới có thể đặt và được xác nhận trên đúng các đêm đó.
- **AC-P0-6.4**: Đơn `confirmed` có `check_out < ngày hiện tại` khi chạy bước đối chiếu hoàn tất sẽ chuyển sang `completed`; cố hủy đơn `completed`, `declined` hoặc `expired` bị từ chối (`409`).

### P0-7 — Nhắn tin Guest–Host & thông báo sự kiện

- **AC-P0-7.1**: Guest gửi tin nhắn trên một tin đăng tạo/dùng lại đúng một hội thoại `(listing_id, guest_id)`; Host trả lời được trong hội thoại đó và tin nhắn mới xuất hiện đồng bộ trên cả ba nền tảng; người dùng thứ ba đọc hoặc gửi vào hội thoại bị từ chối (`403`).
- **AC-P0-7.2**: Mỗi sự kiện tạo yêu cầu đặt, xác nhận, từ chối, hủy đơn, tin nhắn mới và đánh giá mới đều tạo bản ghi `notifications` chưa đọc cho đúng người nhận, cập nhật đúng số lượng chưa đọc, hỗ trợ đánh dấu đã đọc, và gửi email xác minh được trong hộp thư Mailpit cục bộ.

### P0-8 — Đánh giá sau lưu trú & danh sách yêu thích

- **AC-P0-8.1**: Thêm và bỏ chỗ ở vào danh sách yêu thích trả về danh sách khớp nhau khi đọc từ Web, iOS và Android; thêm trùng cùng chỗ ở là thao tác lũy đẳng (không tạo bản ghi trùng).
- **AC-P0-8.2**: Guest chỉ tạo được đánh giá (1–5 sao, nhận xét >= 10 ký tự) khi đơn có `status = completed`; gửi đánh giá khi đơn còn `pending`/`confirmed`/`cancelled` hoặc gửi đánh giá thứ hai cho cùng đơn bị từ chối (`400`/`409`).
- **AC-P0-8.3**: Sau khi đánh giá được tạo, `avg_rating` và `review_count` của tin đăng cập nhật chính xác ngay lập tức; chỉ chủ tin đăng mới gửi được `host_reply` dưới đánh giá đó (người khác bị từ chối `403`).

## 9. Phi chức năng tối thiểu

- **Ngôn ngữ giao diện**: Tiếng Anh (EN) cho toàn bộ giao diện người dùng trên Web, iOS và Android; tài liệu kỹ thuật viết tiếng Việt.
- **Định dạng tiền tệ & ngày giờ**: Tiền tệ USD (`$`, hiển thị ví dụ `$120 / night`, lưu nội bộ theo đơn vị cent nguyên); ngày lưu dạng ISO `YYYY-MM-DD`, hiển thị dạng `MMM D, YYYY` (vd `May 10, 2027`).
- **Riêng tư & lưu trữ dữ liệu**: Mọi cơ sở dữ liệu, xác thực, tệp ảnh tải lên và hộp thư email (Mailpit) chạy hoàn toàn trên máy cục bộ, không kết nối dịch vụ đám mây bên ngoài; `full_address` và `check_in_instructions` ẩn tới khi đơn `confirmed`; tin nhắn và thông báo chỉ hiển thị cho đúng người liên quan.
- **Bảo mật & toàn vẹn dữ liệu**: Mật khẩu được băm an toàn; mọi kiểm tra quyền thực thi ở máy chủ; chống trùng lịch được bảo đảm nguyên tử ở tầng dữ liệu dưới tải đồng thời.
- **Ngoại tuyến (Offline)**: Không hỗ trợ tạo/sửa ngoại tuyến ở bản đầu; khi mất kết nối tới máy chủ cục bộ, ứng dụng hiển thị thông báo rõ ràng kèm nút thử lại.
- **Kích thước màn hình chính**: Web responsive cho máy tính (`>= 1280px`) và di động (`375px`); iOS native cho iPhone hướng dọc tuân thủ Safe Area; Android native cho điện thoại Android hướng dọc.
- **Ràng buộc thương hiệu & công nghệ**: Không sao chép nhãn hiệu, logo hay nội dung có bản quyền của Airbnb; giữ đủ 3 ứng dụng khách Web, iOS native và Android native (không dùng React Native hay Flutter).

## 10. Ngoài phạm vi

- Thanh toán trực tuyến, thu hộ, hoàn tiền tự động, giữ tiền ký quỹ (escrow) và tính phí hoa hồng nền tảng.
- Thông báo đẩy thật qua APNs (iOS) và FCM (Android) tới thiết bị vật lý.
- Đăng nhập bằng mạng xã hội (Google, Apple, Facebook) và xác minh danh tính eKYC / giấy tờ tùy thân.
- Các mảng dịch vụ ngoài chỗ ở (tour/trải nghiệm, thuê xe, đưa đón, đặt nhà hàng).
- Đa ngôn ngữ giao diện và đa tiền tệ/quy đổi tỷ giá.
- Lưu trữ đám mây công cộng (Supabase Cloud, Cloudflare R2 thật), phát hành lên App Store / Google Play hoặc triển khai máy chủ công cộng.
- Mã giảm giá, quảng cáo, gọi thoại/video, trò chuyện nhóm và chế độ đặt phòng dài hạn theo hợp đồng tháng.
