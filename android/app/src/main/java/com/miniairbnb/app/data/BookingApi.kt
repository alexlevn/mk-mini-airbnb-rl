package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface BookingApi {
    @POST("api/v1/bookings")
    suspend fun createBookingRequest(
        @Header("Authorization") authorization: String,
        @Body body: CreateBookingRequestDto
    ): Response<BookingRequestResponseDto>

    @GET("api/v1/bookings/trips")
    suspend fun listGuestTrips(
        @Header("Authorization") authorization: String,
        @Query("status") status: String? = null,
        @Query("group") group: String? = null
    ): Response<GuestTripsResponseDto>

    @GET("api/v1/bookings/{bookingId}")
    suspend fun getGuestBookingDetail(
        @Header("Authorization") authorization: String,
        @Path("bookingId") bookingId: String
    ): Response<BookingRequestResponseDto>

    @GET("api/v1/bookings/{bookingId}/cancel-preview")
    suspend fun previewGuestBookingCancellation(
        @Header("Authorization") authorization: String,
        @Path("bookingId") bookingId: String
    ): Response<CancelBookingPreviewResponseDto>

    @POST("api/v1/bookings/{bookingId}/cancel")
    suspend fun cancelGuestBooking(
        @Header("Authorization") authorization: String,
        @Path("bookingId") bookingId: String,
        @Body body: GuestCancelBookingRequestDto
    ): Response<BookingRequestResponseDto>
}

interface HostBookingApi {
    @GET("api/v1/host/bookings")
    suspend fun listHostBookings(
        @Header("Authorization") authorization: String,
        @Query("status") status: String? = null,
        @Query("group") group: String? = null
    ): Response<HostBookingsResponseDto>

    @GET("api/v1/host/bookings/{bookingId}")
    suspend fun getHostBookingDetail(
        @Header("Authorization") authorization: String,
        @Path("bookingId") bookingId: String
    ): Response<HostBookingResponseDto>

    @POST("api/v1/host/bookings/{bookingId}/confirm")
    suspend fun confirmHostBooking(
        @Header("Authorization") authorization: String,
        @Path("bookingId") bookingId: String
    ): Response<ConfirmHostBookingResponseDto>

    @POST("api/v1/host/bookings/{bookingId}/decline")
    suspend fun declineHostBooking(
        @Header("Authorization") authorization: String,
        @Path("bookingId") bookingId: String,
        @Body body: DeclineHostBookingRequestDto
    ): Response<HostBookingResponseDto>

    @POST("api/v1/host/bookings/{bookingId}/cancel")
    suspend fun cancelHostBooking(
        @Header("Authorization") authorization: String,
        @Path("bookingId") bookingId: String,
        @Body body: HostCancelBookingRequestDto
    ): Response<HostBookingResponseDto>
}

// Omit default on guestNote so kotlinx.serialization sends explicit null when no note is attached.
@Serializable
data class CreateBookingRequestDto(
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("check_in")
    val checkIn: String,
    @SerialName("check_out")
    val checkOut: String,
    @SerialName("guests_count")
    val guestsCount: Int,
    @SerialName("guest_note")
    val guestNote: String?
)

// Public stay summary embedded in guest bookings omits full_address and check_in_instructions.
@Serializable
data class BookingListingSummaryDto(
    @SerialName("id")
    val id: String,
    @SerialName("title")
    val title: String,
    @SerialName("property_type")
    val propertyType: String,
    @SerialName("city")
    val city: String,
    @SerialName("neighborhood")
    val neighborhood: String,
    @SerialName("cover_photo_url")
    val coverPhotoUrl: String? = null
)

@Serializable
data class GuestBookingSummaryDto(
    @SerialName("id")
    val id: String,
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("guest_id")
    val guestId: String,
    @SerialName("check_in")
    val checkIn: String,
    @SerialName("check_out")
    val checkOut: String,
    @SerialName("nights")
    val nights: Int,
    @SerialName("guests_count")
    val guestsCount: Int,
    @SerialName("nightly_price_snapshot_cents")
    val nightlyPriceSnapshotCents: Long,
    @SerialName("cleaning_fee_snapshot_cents")
    val cleaningFeeSnapshotCents: Long,
    @SerialName("total_price_cents")
    val totalPriceCents: Long,
    @SerialName("cancellation_policy_snapshot")
    val cancellationPolicySnapshot: String,
    @SerialName("status")
    val status: String,
    @SerialName("expires_at")
    val expiresAt: String,
    @SerialName("created_at")
    val createdAt: String,
    @SerialName("listing")
    val listing: BookingListingSummaryDto,
    @SerialName("host")
    val host: PublicListingHostDto,
    @SerialName("has_review")
    val hasReview: Boolean = false
)

// Guest booking detail unlocks full_address and check_in_instructions only when confirmed or completed.
@Serializable
data class GuestBookingDetailDto(
    @SerialName("id")
    val id: String,
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("guest_id")
    val guestId: String,
    @SerialName("check_in")
    val checkIn: String,
    @SerialName("check_out")
    val checkOut: String,
    @SerialName("nights")
    val nights: Int,
    @SerialName("guests_count")
    val guestsCount: Int,
    @SerialName("nightly_price_snapshot_cents")
    val nightlyPriceSnapshotCents: Long,
    @SerialName("cleaning_fee_snapshot_cents")
    val cleaningFeeSnapshotCents: Long,
    @SerialName("total_price_cents")
    val totalPriceCents: Long,
    @SerialName("cancellation_policy_snapshot")
    val cancellationPolicySnapshot: String,
    @SerialName("status")
    val status: String,
    @SerialName("expires_at")
    val expiresAt: String,
    @SerialName("created_at")
    val createdAt: String,
    @SerialName("listing")
    val listing: BookingListingSummaryDto,
    @SerialName("host")
    val host: PublicListingHostDto,
    @SerialName("guest_note")
    val guestNote: String? = null,
    @SerialName("host_decline_reason")
    val hostDeclineReason: String? = null,
    @SerialName("cancel_reason")
    val cancelReason: String? = null,
    @SerialName("cancel_penalty_type")
    val cancelPenaltyType: String? = null,
    @SerialName("cancel_penalty_cents")
    val cancelPenaltyCents: Long? = null,
    @SerialName("confirmed_at")
    val confirmedAt: String? = null,
    @SerialName("cancelled_at")
    val cancelledAt: String? = null,
    @SerialName("updated_at")
    val updatedAt: String,
    @SerialName("full_address")
    val fullAddress: String? = null,
    @SerialName("check_in_instructions")
    val checkInInstructions: String? = null,
    @SerialName("has_review")
    val hasReview: Boolean = false,
    @SerialName("review")
    val review: ReviewItemDto? = null
)

@Serializable
data class HostBookingDetailDto(
    @SerialName("id")
    val id: String,
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("guest_id")
    val guestId: String,
    @SerialName("check_in")
    val checkIn: String,
    @SerialName("check_out")
    val checkOut: String,
    @SerialName("nights")
    val nights: Int,
    @SerialName("guests_count")
    val guestsCount: Int,
    @SerialName("nightly_price_snapshot_cents")
    val nightlyPriceSnapshotCents: Long,
    @SerialName("cleaning_fee_snapshot_cents")
    val cleaningFeeSnapshotCents: Long,
    @SerialName("total_price_cents")
    val totalPriceCents: Long,
    @SerialName("cancellation_policy_snapshot")
    val cancellationPolicySnapshot: String,
    @SerialName("status")
    val status: String,
    @SerialName("guest_note")
    val guestNote: String? = null,
    @SerialName("host_decline_reason")
    val hostDeclineReason: String? = null,
    @SerialName("cancel_reason")
    val cancelReason: String? = null,
    @SerialName("cancel_penalty_type")
    val cancelPenaltyType: String? = null,
    @SerialName("cancel_penalty_cents")
    val cancelPenaltyCents: Long? = null,
    @SerialName("expires_at")
    val expiresAt: String,
    @SerialName("confirmed_at")
    val confirmedAt: String? = null,
    @SerialName("cancelled_at")
    val cancelledAt: String? = null,
    @SerialName("created_at")
    val createdAt: String,
    @SerialName("updated_at")
    val updatedAt: String,
    @SerialName("listing")
    val listing: BookingListingSummaryDto,
    @SerialName("guest")
    val guest: PublicListingHostDto
)

@Serializable
data class HostBookingsResponseDto(
    @SerialName("bookings")
    val bookings: List<HostBookingDetailDto>
)

@Serializable
data class HostBookingResponseDto(
    @SerialName("booking")
    val booking: HostBookingDetailDto
)

@Serializable
data class ConfirmHostBookingResponseDto(
    @SerialName("booking")
    val booking: HostBookingDetailDto,
    @SerialName("auto_declined_count")
    val autoDeclinedCount: Int
)

// Omit default on hostDeclineReason so kotlinx.serialization sends explicit null when no reason is provided.
@Serializable
data class DeclineHostBookingRequestDto(
    @SerialName("host_decline_reason")
    val hostDeclineReason: String?
)

@Serializable
data class CancelBookingPreviewDto(
    @SerialName("booking_id")
    val bookingId: String,
    @SerialName("status")
    val status: String,
    @SerialName("cancellation_policy")
    val cancellationPolicy: String,
    @SerialName("cancel_penalty_type")
    val cancelPenaltyType: String,
    @SerialName("cancel_penalty_cents")
    val cancelPenaltyCents: Long,
    @SerialName("total_price_cents")
    val totalPriceCents: Long,
    @SerialName("nightly_price_snapshot_cents")
    val nightlyPriceSnapshotCents: Long,
    @SerialName("free_cancel_deadline")
    val freeCancelDeadline: String? = null,
    @SerialName("evaluated_at")
    val evaluatedAt: String
)

@Serializable
data class CancelBookingPreviewResponseDto(
    @SerialName("preview")
    val preview: CancelBookingPreviewDto
)

// Omit default on cancelReason so kotlinx.serialization sends explicit null when no reason is provided.
@Serializable
data class GuestCancelBookingRequestDto(
    @SerialName("cancel_reason")
    val cancelReason: String?
)

@Serializable
data class HostCancelBookingRequestDto(
    @SerialName("cancel_reason")
    val cancelReason: String
)

@Serializable
data class BookingRequestResponseDto(
    @SerialName("booking")
    val booking: GuestBookingDetailDto
)

@Serializable
data class GuestTripsResponseDto(
    @SerialName("trips")
    val trips: List<GuestBookingSummaryDto>
)

@Serializable
data class BookingErrorIssueDto(
    @SerialName("path")
    val path: String? = null,
    @SerialName("message")
    val message: String? = null
)

@Serializable
data class BookingErrorDetailsDto(
    @SerialName("unavailable_dates")
    val unavailableDates: List<String>? = null,
    @SerialName("issues")
    val issues: List<BookingErrorIssueDto>? = null,
    @SerialName("field")
    val field: String? = null
)

@Serializable
data class BookingErrorDetailDto(
    @SerialName("code")
    val code: String,
    @SerialName("message")
    val message: String,
    @SerialName("details")
    val details: BookingErrorDetailsDto? = null
)

@Serializable
data class BookingErrorEnvelopeDto(
    @SerialName("error")
    val error: BookingErrorDetailDto
)
