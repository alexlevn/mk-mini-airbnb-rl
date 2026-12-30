package com.miniairbnb.app.domain

import java.time.DateTimeException
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.util.Locale

const val MAX_GUEST_NOTE_LENGTH = 500
const val DEFAULT_BOOKING_NETWORK_ERROR_MESSAGE = "Unable to connect. Check your connection and try again."

private val UTC_TIMESTAMP_DISPLAY_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("MMM d, uuuu, HH:mm 'UTC'", Locale.US).withZone(ZoneOffset.UTC)

enum class BookingStatus(val apiValue: String, val displayLabel: String) {
    PENDING("pending", "Pending approval"),
    CONFIRMED("confirmed", "Confirmed"),
    DECLINED("declined", "Declined"),
    CANCELLED_BY_GUEST("cancelled_by_guest", "Cancelled"),
    CANCELLED_BY_HOST("cancelled_by_host", "Cancelled"),
    EXPIRED("expired", "Expired"),
    COMPLETED("completed", "Completed");

    companion object {
        fun fromApiValue(value: String): BookingStatus? = entries.firstOrNull { it.apiValue == value }
    }
}

enum class CancelPenaltyType(val apiValue: String, val displayLabel: String) {
    FREE_CANCEL("free_cancel", "Free cancellation"),
    LATE_CANCEL("late_cancel", "Late cancellation");

    companion object {
        fun fromApiValue(value: String): CancelPenaltyType? = entries.firstOrNull { it.apiValue == value }
    }
}

// Public stay summary embedded in guest bookings omits full_address and check_in_instructions.
data class BookingListingSummary(
    val id: String,
    val title: String,
    val propertyType: PropertyType,
    val city: String,
    val neighborhood: String,
    val coverPhotoUrl: String?
)

data class GuestBookingSummary(
    val id: String,
    val listingId: String,
    val guestId: String,
    val checkIn: String,
    val checkOut: String,
    val nights: Int,
    val guestsCount: Int,
    val nightlyPriceSnapshotCents: Long,
    val cleaningFeeSnapshotCents: Long,
    val totalPriceCents: Long,
    val cancellationPolicySnapshot: CancellationPolicy,
    val status: BookingStatus,
    val expiresAt: String,
    val createdAt: String,
    val listing: BookingListingSummary,
    val host: PublicListingHost
) {
    val subtotalCents: Long
        get() = nights.toLong() * nightlyPriceSnapshotCents
}

// Guest booking detail omits full_address and check_in_instructions while pending.
data class GuestBookingDetail(
    val id: String,
    val listingId: String,
    val guestId: String,
    val checkIn: String,
    val checkOut: String,
    val nights: Int,
    val guestsCount: Int,
    val nightlyPriceSnapshotCents: Long,
    val cleaningFeeSnapshotCents: Long,
    val totalPriceCents: Long,
    val cancellationPolicySnapshot: CancellationPolicy,
    val status: BookingStatus,
    val expiresAt: String,
    val createdAt: String,
    val listing: BookingListingSummary,
    val host: PublicListingHost,
    val guestNote: String?,
    val hostDeclineReason: String?,
    val cancelReason: String?,
    val cancelPenaltyType: CancelPenaltyType?,
    val cancelPenaltyCents: Long?,
    val confirmedAt: String?,
    val cancelledAt: String?,
    val updatedAt: String
) {
    val subtotalCents: Long
        get() = nights.toLong() * nightlyPriceSnapshotCents

    fun toSummary(): GuestBookingSummary = GuestBookingSummary(
        id = id,
        listingId = listingId,
        guestId = guestId,
        checkIn = checkIn,
        checkOut = checkOut,
        nights = nights,
        guestsCount = guestsCount,
        nightlyPriceSnapshotCents = nightlyPriceSnapshotCents,
        cleaningFeeSnapshotCents = cleaningFeeSnapshotCents,
        totalPriceCents = totalPriceCents,
        cancellationPolicySnapshot = cancellationPolicySnapshot,
        status = status,
        expiresAt = expiresAt,
        createdAt = createdAt,
        listing = listing,
        host = host
    )
}

data class CreateBookingRequest(
    val listingId: String,
    val checkIn: String,
    val checkOut: String,
    val guestsCount: Int,
    val guestNote: String? = null
)

sealed interface BookingResult<out T> {
    data class Success<out T>(val data: T) : BookingResult<T>

    data object Unauthorized : BookingResult<Nothing>

    data class Forbidden(
        val message: String = "",
        val code: String = "FORBIDDEN"
    ) : BookingResult<Nothing>

    data class NotFound(
        val message: String = ""
    ) : BookingResult<Nothing>

    data class Conflict(
        val message: String,
        val unavailableDates: List<String> = emptyList()
    ) : BookingResult<Nothing>

    data class ApiError(
        val code: String,
        val message: String,
        val fieldErrors: Map<String, String> = emptyMap()
    ) : BookingResult<Nothing>

    data class NetworkError(
        val message: String = DEFAULT_BOOKING_NETWORK_ERROR_MESSAGE
    ) : BookingResult<Nothing>
}

fun normalizeGuestNote(rawNote: String?): String? = rawNote?.trim()?.takeIf { it.isNotEmpty() }

fun validateGuestNote(rawNote: String?): String? {
    if (rawNote == null) {
        return null
    }
    if (rawNote.contains('\u0000')) {
        return "Message contains invalid characters."
    }
    return if (rawNote.trim().length > MAX_GUEST_NOTE_LENGTH) {
        "Message must be $MAX_GUEST_NOTE_LENGTH characters or fewer."
    } else {
        null
    }
}

fun formatUtcTimestamp(isoTimestamp: String): String? {
    val trimmed = isoTimestamp.trim()
    if (trimmed.isEmpty()) {
        return null
    }

    return try {
        UTC_TIMESTAMP_DISPLAY_FORMATTER.format(Instant.parse(trimmed))
    } catch (_: DateTimeParseException) {
        null
    } catch (_: DateTimeException) {
        null
    }
}
