package com.miniairbnb.app.domain

import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

const val MAX_STAY_NIGHTS = 365
const val MAX_SEARCH_QUERY_LENGTH = 100
const val MIN_SEARCH_GUESTS = 1
const val MAX_SEARCH_GUESTS = 50

private val PUBLIC_CALENDAR_ISO_DATE_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("uuuu-MM-dd", Locale.US)

enum class PublicListingSort(val wireValue: String, val displayLabel: String) {
    NEWEST("newest", "Newest"),
    PRICE_ASC("price_asc", "Price: Low to High"),
    PRICE_DESC("price_desc", "Price: High to Low"),
    RATING_DESC("rating_desc", "Top rated");

    companion object {
        fun fromWireValue(value: String): PublicListingSort? = entries.firstOrNull { it.wireValue == value }
    }
}

// Public host projection intentionally omits email and phone.
data class PublicListingHost(
    val id: String,
    val fullName: String,
    val avatarUrl: String? = null
)

// Public detail projection unlocks fullAddress and checkInInstructions only for the host or confirmed guests.
data class PublicListingDetail(
    val id: String,
    val hostId: String,
    val title: String,
    val description: String,
    val propertyType: PropertyType,
    val city: String,
    val neighborhood: String,
    val houseRules: String?,
    val maxGuests: Int,
    val bedrooms: Int,
    val beds: Int,
    val bathrooms: Double,
    val amenities: List<ListingAmenity>,
    val nightlyPriceCents: Long,
    val cleaningFeeCents: Long,
    val minNights: Int,
    val cancellationPolicy: CancellationPolicy,
    val status: ListingStatus,
    val avgRating: Double?,
    val reviewCount: Int,
    val photos: List<ListingPhoto>,
    val createdAt: String,
    val updatedAt: String,
    val host: PublicListingHost,
    val fullAddress: String? = null,
    val checkInInstructions: String? = null,
    val isFavorited: Boolean = false
) {
    val hasUnlockedAddress: Boolean
        get() = !fullAddress.isNullOrBlank()
    val sortedPhotos: List<ListingPhoto>
        get() = photos.sortedWith(
            compareBy<ListingPhoto> { it.sortOrder }
                .thenBy { it.createdAt }
                .thenBy { it.id }
        )

    val coverPhoto: ListingPhoto?
        get() = sortedPhotos.firstOrNull()
}

// Public calendar projection intentionally omits host block reasons.
data class PublicListingCalendarMonth(
    val month: String,
    val unavailableDates: List<String>
)

data class PublicListingDetailPayload(
    val listing: PublicListingDetail,
    val calendar: PublicListingCalendarMonth,
    val reviews: List<ReviewItem> = emptyList()
)

enum class QuoteReasonCode(val wireValue: String) {
    DATES_UNAVAILABLE("DATES_UNAVAILABLE"),
    BELOW_MIN_NIGHTS("BELOW_MIN_NIGHTS"),
    EXCEEDS_MAX_GUESTS("EXCEEDS_MAX_GUESTS");

    companion object {
        fun fromWireValue(value: String): QuoteReasonCode? = entries.firstOrNull { it.wireValue == value }
    }
}

data class QuoteValidationReason(
    val code: QuoteReasonCode,
    val message: String
)

data class ListingQuote(
    val listingId: String,
    val checkIn: String,
    val checkOut: String,
    val guests: Int,
    val nights: Int,
    val nightlyPriceCents: Long,
    val subtotalCents: Long,
    val cleaningFeeCents: Long,
    val totalPriceCents: Long,
    val available: Boolean,
    val unavailableDates: List<String>,
    val reasons: List<QuoteValidationReason>
)

data class ListingSearchQuery(
    val query: String? = null,
    val checkIn: String? = null,
    val checkOut: String? = null,
    val guests: Int? = null,
    val minPriceCents: Long? = null,
    val maxPriceCents: Long? = null,
    val propertyType: PropertyType? = null,
    val amenities: List<ListingAmenity> = emptyList(),
    val sort: PublicListingSort = PublicListingSort.NEWEST
) {
    val activeFilterCount: Int
        get() {
            var count = 0
            if (!query.isNullOrBlank()) {
                count += 1
            }
            if (!checkIn.isNullOrBlank() || !checkOut.isNullOrBlank()) {
                count += 1
            }
            if (guests != null) {
                count += 1
            }
            if (minPriceCents != null || maxPriceCents != null) {
                count += 1
            }
            if (propertyType != null) {
                count += 1
            }
            count += deduplicateListingAmenities(amenities).size
            return count
        }

    val hasActiveFilters: Boolean
        get() = activeFilterCount > 0
}

sealed interface ExploreResult<out T> {
    data class Success<out T>(val data: T) : ExploreResult<T>

    data object NetworkError : ExploreResult<Nothing>

    data object NotFound : ExploreResult<Nothing>

    data class ApiError(
        val statusCode: Int,
        val code: String,
        val message: String,
        val fieldErrors: Map<String, String> = emptyMap()
    ) : ExploreResult<Nothing>
}

data class PublicCalendarDay(
    val date: String,
    val isUnavailable: Boolean
) {
    val displayLabel: String
        get() = if (isUnavailable) "Unavailable" else "Available"
}

// Compute half-open stay length [checkIn, checkOut) using pure UTC calendar days.
fun calculateStayNights(checkIn: String, checkOut: String): Int? {
    val start = parseIsoCalendarDate(checkIn.trim()) ?: return null
    val end = parseIsoCalendarDate(checkOut.trim()) ?: return null
    val nights = ChronoUnit.DAYS.between(start, end)
    if (nights <= 0L || nights > Int.MAX_VALUE.toLong()) {
        return null
    }
    return nights.toInt()
}

fun monthFromIsoDate(isoDate: String): String? {
    val trimmed = isoDate.trim()
    return if (isValidIsoCalendarDate(trimmed)) trimmed.substring(0, 7) else null
}

// Compute subtotal and total in overflow-checked integer cents (never Double).
fun calculateStayQuoteCents(nightlyPriceCents: Long, cleaningFeeCents: Long, nights: Int): Pair<Long, Long>? {
    if (nightlyPriceCents <= 0L || cleaningFeeCents < 0L || nights <= 0) {
        return null
    }
    val subtotalCents = try {
        Math.multiplyExact(nightlyPriceCents, nights.toLong())
    } catch (_: ArithmeticException) {
        return null
    }
    val totalPriceCents = try {
        Math.addExact(subtotalCents, cleaningFeeCents)
    } catch (_: ArithmeticException) {
        return null
    }
    return subtotalCents to totalPriceCents
}

fun buildPublicCalendarMonthCells(month: String, unavailableDates: List<String>): List<PublicCalendarDay?> {
    val yearMonth = parseCalendarMonth(month) ?: return emptyList()
    val unavailableSet = unavailableDates.toHashSet()

    // ISO DayOfWeek runs 1 (Mon) .. 7 (Sun), so mod 7 produces 0-indexed Sunday-first leading blanks.
    val leadingBlanks = yearMonth.atDay(1).dayOfWeek.value % 7
    val totalDays = yearMonth.lengthOfMonth()
    val cells = ArrayList<PublicCalendarDay?>(leadingBlanks + totalDays + 6)

    repeat(leadingBlanks) {
        cells.add(null)
    }

    for (dayOfMonth in 1..totalDays) {
        val isoDate = yearMonth.atDay(dayOfMonth).format(PUBLIC_CALENDAR_ISO_DATE_FORMATTER)
        cells.add(PublicCalendarDay(date = isoDate, isUnavailable = isoDate in unavailableSet))
    }

    val remainder = cells.size % 7
    if (remainder != 0) {
        repeat(7 - remainder) {
            cells.add(null)
        }
    }

    return cells
}
