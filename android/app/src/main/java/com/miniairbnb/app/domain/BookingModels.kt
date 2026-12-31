package com.miniairbnb.app.domain

import java.time.DateTimeException
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.util.Locale

const val MAX_GUEST_NOTE_LENGTH = 500
const val MAX_DECLINE_REASON_LENGTH = 500
const val MAX_CANCEL_REASON_LENGTH = 500
const val DEFAULT_BOOKING_NETWORK_ERROR_MESSAGE = "Unable to connect. Check your connection and try again."

private val UTC_TIMESTAMP_DISPLAY_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("MMM d, uuuu, HH:mm 'UTC'", Locale.US).withZone(ZoneOffset.UTC)

enum class BookingStatus(val apiValue: String, val displayLabel: String) {
    PENDING("pending", "Pending approval"),
    CONFIRMED("confirmed", "Confirmed"),
    DECLINED("declined", "Declined"),
    CANCELLED_BY_GUEST("cancelled_by_guest", "Cancelled by guest"),
    CANCELLED_BY_HOST("cancelled_by_host", "Cancelled by host"),
    EXPIRED("expired", "Expired"),
    COMPLETED("completed", "Completed");

    companion object {
        fun fromApiValue(value: String): BookingStatus? = entries.firstOrNull { it.apiValue == value }
    }
}

enum class BookingStatusGroup(val apiValue: String, val displayLabel: String) {
    PENDING("pending", "Pending"),
    UPCOMING("upcoming", "Upcoming"),
    COMPLETED("completed", "Completed"),
    CANCELLED("cancelled", "Cancelled");

    fun matches(status: BookingStatus): Boolean = when (this) {
        PENDING -> status == BookingStatus.PENDING
        UPCOMING -> status == BookingStatus.CONFIRMED
        COMPLETED -> status == BookingStatus.COMPLETED
        CANCELLED -> when (status) {
            BookingStatus.CANCELLED_BY_GUEST,
            BookingStatus.CANCELLED_BY_HOST,
            BookingStatus.DECLINED,
            BookingStatus.EXPIRED -> true
            BookingStatus.PENDING,
            BookingStatus.CONFIRMED,
            BookingStatus.COMPLETED -> false
        }
    }

    companion object {
        fun fromApiValue(value: String): BookingStatusGroup? = entries.firstOrNull { it.apiValue == value }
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
    val host: PublicListingHost,
    val hasReview: Boolean = false
) {
    val subtotalCents: Long
        get() = nights.toLong() * nightlyPriceSnapshotCents
}

// Guest booking detail unlocks fullAddress and checkInInstructions only when confirmed or completed.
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
    val updatedAt: String,
    val fullAddress: String? = null,
    val checkInInstructions: String? = null,
    val hasReview: Boolean = false,
    val review: ReviewItem? = null
) {
    val subtotalCents: Long
        get() = nights.toLong() * nightlyPriceSnapshotCents

    val hasUnlockedAddress: Boolean
        get() = (status == BookingStatus.CONFIRMED || status == BookingStatus.COMPLETED) && !fullAddress.isNullOrBlank()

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
        host = host,
        hasReview = hasReview || review != null
    )
}

data class CreateBookingRequest(
    val listingId: String,
    val checkIn: String,
    val checkOut: String,
    val guestsCount: Int,
    val guestNote: String? = null
)

data class HostBookingDetail(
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
    val guestNote: String?,
    val hostDeclineReason: String?,
    val cancelReason: String?,
    val cancelPenaltyType: CancelPenaltyType?,
    val cancelPenaltyCents: Long?,
    val expiresAt: String,
    val confirmedAt: String?,
    val cancelledAt: String?,
    val createdAt: String,
    val updatedAt: String,
    val listing: BookingListingSummary,
    val guest: PublicListingHost
) {
    val subtotalCents: Long
        get() = nights.toLong() * nightlyPriceSnapshotCents
}

data class ConfirmHostBookingOutcome(
    val booking: HostBookingDetail,
    val autoDeclinedCount: Int
)

data class DeclineHostBookingRequest(
    val hostDeclineReason: String? = null
)

data class CancelBookingPreview(
    val bookingId: String,
    val status: BookingStatus,
    val cancellationPolicy: CancellationPolicy,
    val cancelPenaltyType: CancelPenaltyType,
    val cancelPenaltyCents: Long,
    val totalPriceCents: Long,
    val nightlyPriceSnapshotCents: Long,
    val freeCancelDeadline: String?,
    val evaluatedAt: String
)

data class GuestCancelBookingRequest(
    val cancelReason: String? = null
)

data class HostCancelBookingRequest(
    val cancelReason: String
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
        val unavailableDates: List<String> = emptyList(),
        val code: String = "BOOKING_DATES_UNAVAILABLE"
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

fun normalizeDeclineReason(rawReason: String?): String? = rawReason?.trim()?.takeIf { it.isNotEmpty() }

fun validateDeclineReason(rawReason: String?): String? {
    if (rawReason == null) {
        return null
    }
    if (rawReason.contains('\u0000')) {
        return "Decline reason contains invalid characters."
    }
    return if (rawReason.trim().length > MAX_DECLINE_REASON_LENGTH) {
        "Decline reason must be $MAX_DECLINE_REASON_LENGTH characters or fewer."
    } else {
        null
    }
}

fun normalizeCancelReason(rawReason: String?): String? = rawReason?.trim()?.takeIf { it.isNotEmpty() }

fun validateGuestCancelReason(rawReason: String?): String? {
    if (rawReason == null) {
        return null
    }
    if (rawReason.contains('\u0000')) {
        return "Cancellation reason contains invalid characters."
    }
    return if (rawReason.trim().length > MAX_CANCEL_REASON_LENGTH) {
        "Cancellation reason must be $MAX_CANCEL_REASON_LENGTH characters or fewer."
    } else {
        null
    }
}

fun validateHostCancelReason(rawReason: String?): String? {
    if (rawReason == null) {
        return "Please provide a reason for cancelling this booking."
    }
    if (rawReason.contains('\u0000')) {
        return "Cancellation reason contains invalid characters."
    }
    val trimmed = rawReason.trim()
    return when {
        trimmed.isEmpty() -> "Please provide a reason for cancelling this booking."
        trimmed.length > MAX_CANCEL_REASON_LENGTH ->
            "Cancellation reason must be $MAX_CANCEL_REASON_LENGTH characters or fewer."
        else -> null
    }
}

// Identify pending bookings on the same listing whose half-open [checkIn, checkOut) ranges overlap.
fun findOverlappingPendingBookingIds(bookings: List<HostBookingDetail>): Set<String> {
    val pendingByListing = bookings
        .filter { it.status == BookingStatus.PENDING }
        .groupBy { it.listingId }

    val overlappingIds = linkedSetOf<String>()
    for (group in pendingByListing.values) {
        if (group.size < 2) {
            continue
        }
        for (firstIndex in group.indices) {
            val first = group[firstIndex]
            if (
                !isValidIsoCalendarDate(first.checkIn) ||
                !isValidIsoCalendarDate(first.checkOut) ||
                first.checkIn >= first.checkOut
            ) {
                continue
            }
            for (secondIndex in (firstIndex + 1) until group.size) {
                val second = group[secondIndex]
                if (
                    first.id == second.id ||
                    !isValidIsoCalendarDate(second.checkIn) ||
                    !isValidIsoCalendarDate(second.checkOut) ||
                    second.checkIn >= second.checkOut
                ) {
                    continue
                }
                if (first.checkIn < second.checkOut && second.checkIn < first.checkOut) {
                    overlappingIds.add(first.id)
                    overlappingIds.add(second.id)
                }
            }
        }
    }
    return overlappingIds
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
