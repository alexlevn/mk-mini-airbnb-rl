package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path

interface BookingApi {
    @POST("api/v1/bookings")
    suspend fun createBookingRequest(
        @Header("Authorization") authorization: String,
        @Body body: CreateBookingRequestDto
    ): Response<BookingRequestResponseDto>

    @GET("api/v1/bookings/trips")
    suspend fun listGuestTrips(@Header("Authorization") authorization: String): Response<GuestTripsResponseDto>

    @GET("api/v1/bookings/{bookingId}")
    suspend fun getGuestBookingDetail(
        @Header("Authorization") authorization: String,
        @Path("bookingId") bookingId: String
    ): Response<BookingRequestResponseDto>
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
    val host: PublicListingHostDto
)

// Guest booking detail omits full_address and check_in_instructions while pending.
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
    val updatedAt: String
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
