// Shared API contract types mirrored from contracts/openapi.yaml.

export interface MailerStatus {
  configured: boolean;
  host: string;
  port: number;
}

export interface HealthResponse {
  status: "ok";
  database: "connected";
  mailer: MailerStatus;
  timestamp: string;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiErrorEnvelope {
  error: ApiErrorDetail;
}

export type UserActiveMode = "guest" | "host";

export type UserRole = "user" | "admin";

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  bio: string | null;
  active_mode: UserActiveMode;
  role: UserRole;
  created_at: string;
}

export interface AuthSessionResponse {
  user: AuthUser;
  token: string;
}

export interface AuthMeResponse {
  user: AuthUser;
}

export interface ProfileResponse {
  user: AuthUser;
}

export interface UpdateProfileInput {
  full_name?: string;
  phone?: string | null;
  bio?: string | null;
}

export interface UpdateModeInput {
  active_mode: UserActiveMode;
}

export interface MessageResponse {
  message: string;
}

export interface OkResponse {
  ok: true;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export type FieldErrors = Partial<Record<string, string>>;

export type PropertyType =
  | "apartment"
  | "house"
  | "villa"
  | "studio"
  | "private_room";

export type ListingAmenity =
  | "wifi"
  | "kitchen"
  | "ac"
  | "washer"
  | "parking"
  | "pool"
  | "workspace"
  | "tv"
  | "pet_friendly"
  | "self_checkin";

export type CancellationPolicy = "flexible" | "moderate" | "strict";

export type ListingStatus = "draft" | "published" | "unlisted" | "suspended";

export type HostMutableListingStatus = "draft" | "published" | "unlisted";

export interface ListingPhoto {
  id: string;
  listing_id: string;
  url: string;
  sort_order: number;
  created_at: string;
}

export interface HostListing {
  id: string;
  host_id: string;
  title: string;
  description: string;
  property_type: PropertyType;
  city: string;
  neighborhood: string;
  full_address: string;
  check_in_instructions: string | null;
  house_rules: string | null;
  max_guests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  amenities: ListingAmenity[];
  nightly_price_cents: number;
  cleaning_fee_cents: number;
  min_nights: number;
  cancellation_policy: CancellationPolicy;
  status: ListingStatus;
  avg_rating: number | null;
  review_count: number;
  photos: ListingPhoto[];
  created_at: string;
  updated_at: string;
}

export interface PublicListingSummary {
  id: string;
  host_id: string;
  title: string;
  description: string;
  property_type: PropertyType;
  city: string;
  neighborhood: string;
  house_rules: string | null;
  max_guests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  amenities: ListingAmenity[];
  nightly_price_cents: number;
  cleaning_fee_cents: number;
  min_nights: number;
  cancellation_policy: CancellationPolicy;
  status: ListingStatus;
  avg_rating: number | null;
  review_count: number;
  is_favorited: boolean;
  photos: ListingPhoto[];
  created_at: string;
  updated_at: string;
}

export interface CreateHostListingInput {
  title: string;
  description?: string;
  property_type: PropertyType;
  city: string;
  neighborhood: string;
  full_address?: string;
  check_in_instructions?: string | null;
  house_rules?: string | null;
  max_guests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  amenities?: ListingAmenity[];
  nightly_price_cents: number;
  cleaning_fee_cents?: number;
  min_nights?: number;
  cancellation_policy?: CancellationPolicy;
}

export interface UpdateHostListingInput {
  title?: string;
  description?: string;
  property_type?: PropertyType;
  city?: string;
  neighborhood?: string;
  full_address?: string;
  check_in_instructions?: string | null;
  house_rules?: string | null;
  max_guests?: number;
  bedrooms?: number;
  beds?: number;
  bathrooms?: number;
  amenities?: ListingAmenity[];
  nightly_price_cents?: number;
  cleaning_fee_cents?: number;
  min_nights?: number;
  cancellation_policy?: CancellationPolicy;
}

export interface HostListingResponse {
  listing: HostListing;
}

export interface HostListingsResponse {
  listings: HostListing[];
}

export interface ListingPhotoCreatedResponse {
  listing: HostListing;
  photo: ListingPhoto;
}

export interface PublicListingsResponse {
  listings: PublicListingSummary[];
}

export type CalendarDayStatus = "available" | "blocked" | "confirmed";

export interface CalendarDay {
  date: string;
  status: CalendarDayStatus;
  reason: string | null;
}

export interface BlockedDateRecord {
  id: string;
  listing_id: string;
  blocked_date: string;
  reason: string | null;
  created_at: string;
}

export interface HostCalendarMonthResponse {
  listing_id: string;
  month: string;
  days: CalendarDay[];
}

export interface BlockDatesInput {
  start_date: string;
  end_date: string;
  reason?: string | null;
}

export interface BlockDatesResponse {
  listing_id: string;
  blocked_dates: BlockedDateRecord[];
}

export interface UnblockDatesResponse {
  listing_id: string;
  unblocked_dates: string[];
}

export type PublicListingSort =
  | "newest"
  | "price_asc"
  | "price_desc"
  | "rating_desc";

export interface PublicListingHost {
  id: string;
  full_name: string;
  avatar_url: string | null;
}

export interface PublicListingDetail extends PublicListingSummary {
  host: PublicListingHost;
  full_address?: string;
  check_in_instructions?: string | null;
}

export interface PublicListingCalendarMonth {
  month: string;
  unavailable_dates: string[];
}

export interface PublicListingDetailResponse {
  listing: PublicListingDetail;
  calendar: PublicListingCalendarMonth;
  reviews: ReviewItem[];
}

export type QuoteReasonCode =
  | "DATES_UNAVAILABLE"
  | "BELOW_MIN_NIGHTS"
  | "EXCEEDS_MAX_GUESTS";

export interface QuoteValidationReason {
  code: QuoteReasonCode;
  message: string;
}

export interface ListingQuote {
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  nights: number;
  nightly_price_cents: number;
  subtotal_cents: number;
  cleaning_fee_cents: number;
  total_price_cents: number;
  available: boolean;
  unavailable_dates: string[];
  reasons: QuoteValidationReason[];
}

export interface ListingQuoteResponse {
  quote: ListingQuote;
}

export interface PublicListingSearchFilters {
  q?: string;
  check_in?: string;
  check_out?: string;
  guests?: number;
  min_price_cents?: number;
  max_price_cents?: number;
  property_type?: PropertyType;
  amenities?: ListingAmenity[];
  sort?: PublicListingSort;
}

export type BookingStatus =
  | "pending"
  | "confirmed"
  | "declined"
  | "cancelled_by_guest"
  | "cancelled_by_host"
  | "expired"
  | "completed";

export type BookingStatusGroup =
  | "pending"
  | "upcoming"
  | "completed"
  | "cancelled";

export type CancelPenaltyType = "free_cancel" | "late_cancel";

export interface CancelBookingPreview {
  booking_id: string;
  status: "pending" | "confirmed";
  cancellation_policy: CancellationPolicy;
  cancel_penalty_type: CancelPenaltyType;
  cancel_penalty_cents: number;
  total_price_cents: number;
  nightly_price_snapshot_cents: number;
  free_cancel_deadline: string | null;
  evaluated_at: string;
}

export interface CancelBookingPreviewResponse {
  preview: CancelBookingPreview;
}

export interface GuestCancelBookingInput {
  cancel_reason?: string | null;
}

export interface HostCancelBookingInput {
  cancel_reason: string;
}

export interface BookingListingSummary {
  id: string;
  title: string;
  property_type: PropertyType;
  city: string;
  neighborhood: string;
  cover_photo_url: string | null;
}

export interface GuestBookingSummary {
  id: string;
  listing_id: string;
  guest_id: string;
  check_in: string;
  check_out: string;
  nights: number;
  guests_count: number;
  nightly_price_snapshot_cents: number;
  cleaning_fee_snapshot_cents: number;
  total_price_cents: number;
  cancellation_policy_snapshot: CancellationPolicy;
  status: BookingStatus;
  expires_at: string;
  created_at: string;
  has_review: boolean;
  listing: BookingListingSummary;
  host: PublicListingHost;
}

export interface GuestBookingDetail extends GuestBookingSummary {
  guest_note: string | null;
  host_decline_reason: string | null;
  cancel_reason: string | null;
  cancel_penalty_type: CancelPenaltyType | null;
  cancel_penalty_cents: number | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  updated_at: string;
  review: ReviewItem | null;
  full_address?: string;
  check_in_instructions?: string | null;
}

export interface CreateBookingInput {
  listing_id: string;
  check_in: string;
  check_out: string;
  guests_count: number;
  guest_note?: string | null;
}

export interface BookingRequestResponse {
  booking: GuestBookingDetail;
}

export interface GuestTripsResponse {
  trips: GuestBookingSummary[];
}

export interface BookingGuestSummary {
  id: string;
  full_name: string;
  avatar_url: string | null;
}

export interface HostBookingDetail {
  id: string;
  listing_id: string;
  guest_id: string;
  check_in: string;
  check_out: string;
  nights: number;
  guests_count: number;
  nightly_price_snapshot_cents: number;
  cleaning_fee_snapshot_cents: number;
  total_price_cents: number;
  cancellation_policy_snapshot: CancellationPolicy;
  status: BookingStatus;
  guest_note: string | null;
  host_decline_reason: string | null;
  cancel_reason: string | null;
  cancel_penalty_type: CancelPenaltyType | null;
  cancel_penalty_cents: number | null;
  expires_at: string;
  confirmed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
  listing: BookingListingSummary;
  guest: BookingGuestSummary;
}

export interface HostBookingsResponse {
  bookings: HostBookingDetail[];
}

export interface HostBookingResponse {
  booking: HostBookingDetail;
}

export interface ConfirmHostBookingResponse {
  booking: HostBookingDetail;
  auto_declined_count: number;
}

export interface DeclineHostBookingInput {
  host_decline_reason?: string | null;
}

export type ConversationRole = "guest" | "host";

export interface ConversationParticipant {
  id: string;
  full_name: string;
  avatar_url: string | null;
}

export interface ConversationBookingSummary {
  id: string;
  check_in: string;
  check_out: string;
  status: BookingStatus;
}

export interface ConversationLastMessage {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

export interface ConversationSummary {
  id: string;
  listing_id: string;
  booking_id: string | null;
  guest_id: string;
  host_id: string;
  viewer_role: ConversationRole;
  listing: BookingListingSummary;
  booking: ConversationBookingSummary | null;
  counterpart: ConversationParticipant;
  last_message: ConversationLastMessage | null;
  unread_count: number;
  last_message_at: string | null;
  created_at: string;
}

export interface ConversationMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface CreateOrOpenConversationInput {
  listing_id?: string | null;
  booking_id?: string | null;
}

export interface SendConversationMessageInput {
  body: string;
}

export interface ConversationResponse {
  conversation: ConversationSummary;
}

export interface ConversationsListResponse {
  conversations: ConversationSummary[];
}

export interface ConversationDetailResponse {
  conversation: ConversationSummary;
  messages: ConversationMessage[];
}

export interface SendConversationMessageResponse {
  message: ConversationMessage;
  conversation: ConversationSummary;
}

export interface MarkConversationReadResponse {
  conversation_id: string;
  marked_count: number;
  read_at: string;
}

export type NotificationType =
  | "booking_requested"
  | "booking_confirmed"
  | "booking_declined"
  | "booking_cancelled"
  | "booking_expired"
  | "booking_completed"
  | "new_message"
  | "new_review";

export type NotificationReferenceType = "booking" | "conversation" | "listing";

export type NotificationTargetRole = "guest" | "host";

export interface NotificationItem {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  reference_type: NotificationReferenceType;
  reference_id: string;
  target_role: NotificationTargetRole | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationsListResponse {
  notifications: NotificationItem[];
  unread_count: number;
}

export interface UnreadNotificationCountResponse {
  unread_count: number;
}

export interface MarkNotificationReadResponse {
  notification: NotificationItem;
  unread_count: number;
}

export interface MarkAllNotificationsReadResponse {
  marked_count: number;
  unread_count: number;
  read_at: string;
}

export interface ReviewAuthor {
  id: string;
  full_name: string;
  avatar_url: string | null;
}

export interface ReviewItem {
  id: string;
  booking_id: string;
  listing_id: string;
  guest_id: string;
  rating: number;
  comment: string;
  host_reply: string | null;
  host_replied_at: string | null;
  created_at: string;
  guest: ReviewAuthor;
}

export interface HostReviewListingSummary {
  id: string;
  title: string;
  city: string;
  neighborhood: string;
  cover_photo_url: string | null;
}

export interface HostReviewItem extends ReviewItem {
  listing: HostReviewListingSummary;
}

export interface ListingRatingSummary {
  listing_id: string;
  avg_rating: number | null;
  review_count: number;
}

export interface CreateBookingReviewInput {
  rating: number;
  comment: string;
}

export interface CreateBookingReviewResponse {
  review: ReviewItem;
  listing_rating: ListingRatingSummary;
}

export interface ReplyToReviewInput {
  host_reply: string;
}

export interface ReplyToReviewResponse {
  review: ReviewItem;
}

export interface HostReviewsResponse {
  reviews: HostReviewItem[];
}

export interface FavoriteItem {
  listing: PublicListingSummary;
  favorited_at: string;
}

export interface FavoritesListResponse {
  favorites: FavoriteItem[];
}

export interface AddFavoriteResponse {
  favorite: FavoriteItem;
  is_favorited: true;
}

export interface RemoveFavoriteResponse {
  listing_id: string;
  is_favorited: false;
}
