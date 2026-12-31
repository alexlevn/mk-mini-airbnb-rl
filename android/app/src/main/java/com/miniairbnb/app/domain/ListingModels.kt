package com.miniairbnb.app.domain

import java.util.Locale

enum class PropertyType(val wireValue: String, val displayLabel: String) {
    APARTMENT("apartment", "Apartment"),
    HOUSE("house", "House"),
    VILLA("villa", "Villa"),
    STUDIO("studio", "Studio"),
    PRIVATE_ROOM("private_room", "Private room");

    companion object {
        fun fromWireValue(value: String): PropertyType? = entries.firstOrNull { it.wireValue == value }
    }
}

enum class ListingAmenity(val wireValue: String, val displayLabel: String) {
    WIFI("wifi", "Wi-Fi"),
    KITCHEN("kitchen", "Kitchen"),
    AC("ac", "Air conditioning"),
    WASHER("washer", "Washer"),
    PARKING("parking", "Parking"),
    POOL("pool", "Pool"),
    WORKSPACE("workspace", "Workspace"),
    TV("tv", "TV"),
    PET_FRIENDLY("pet_friendly", "Pet-friendly"),
    SELF_CHECKIN("self_checkin", "Self check-in");

    companion object {
        fun fromWireValue(value: String): ListingAmenity? = entries.firstOrNull { it.wireValue == value }
    }
}

enum class CancellationPolicy(val wireValue: String, val displayLabel: String) {
    FLEXIBLE("flexible", "Flexible"),
    MODERATE("moderate", "Moderate"),
    STRICT("strict", "Strict");

    companion object {
        fun fromWireValue(value: String): CancellationPolicy? = entries.firstOrNull { it.wireValue == value }
    }
}

enum class ListingStatus(val wireValue: String, val displayLabel: String) {
    DRAFT("draft", "Draft"),
    PUBLISHED("published", "Published"),
    UNLISTED("unlisted", "Unlisted"),
    SUSPENDED("suspended", "Suspended");

    companion object {
        fun fromWireValue(value: String): ListingStatus? = entries.firstOrNull { it.wireValue == value }
    }
}

enum class HostMutableListingStatus(val wireValue: String, val displayLabel: String) {
    DRAFT("draft", "Draft"),
    PUBLISHED("published", "Published"),
    UNLISTED("unlisted", "Unlisted");

    val listingStatus: ListingStatus
        get() = when (this) {
            DRAFT -> ListingStatus.DRAFT
            PUBLISHED -> ListingStatus.PUBLISHED
            UNLISTED -> ListingStatus.UNLISTED
        }

    companion object {
        fun fromWireValue(value: String): HostMutableListingStatus? = entries.firstOrNull { it.wireValue == value }
    }
}

data class ListingPhoto(
    val id: String,
    val listingId: String,
    val url: String,
    val sortOrder: Int,
    val createdAt: String
)

data class HostListing(
    val id: String,
    val hostId: String,
    val title: String,
    val description: String,
    val propertyType: PropertyType,
    val city: String,
    val neighborhood: String,
    val fullAddress: String,
    val checkInInstructions: String?,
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
    val updatedAt: String
) {
    val sortedPhotos: List<ListingPhoto>
        get() = photos.sortedWith(compareBy<ListingPhoto> { it.sortOrder }.thenBy { it.createdAt })

    val coverPhoto: ListingPhoto?
        get() = sortedPhotos.firstOrNull()
}

// Public projection intentionally omits full_address and check_in_instructions.
data class PublicListingSummary(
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
    val isFavorited: Boolean = false
) {
    val sortedPhotos: List<ListingPhoto>
        get() = photos.sortedWith(compareBy<ListingPhoto> { it.sortOrder }.thenBy { it.createdAt })

    val coverPhoto: ListingPhoto?
        get() = sortedPhotos.firstOrNull()
}

data class HostListingInput(
    val title: String,
    val description: String,
    val propertyType: PropertyType,
    val city: String,
    val neighborhood: String,
    val fullAddress: String,
    val checkInInstructions: String?,
    val houseRules: String?,
    val maxGuests: Int,
    val bedrooms: Int,
    val beds: Int,
    val bathrooms: Double,
    val amenities: List<ListingAmenity>,
    val nightlyPriceCents: Long,
    val cleaningFeeCents: Long,
    val minNights: Int,
    val cancellationPolicy: CancellationPolicy
)

data class UploadedListingPhoto(
    val listing: HostListing,
    val photo: ListingPhoto
)

data class ListingPhotoUploadPayload(
    val bytes: ByteArray,
    val filename: String,
    val mimeType: String
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) {
            return true
        }
        if (other !is ListingPhotoUploadPayload) {
            return false
        }
        return bytes.contentEquals(other.bytes) &&
            filename == other.filename &&
            mimeType == other.mimeType
    }

    override fun hashCode(): Int {
        var result = bytes.contentHashCode()
        result = 31 * result + filename.hashCode()
        result = 31 * result + mimeType.hashCode()
        return result
    }
}

sealed interface ListingResult<out T> {
    data class Success<out T>(val data: T) : ListingResult<T>

    data object NetworkError : ListingResult<Nothing>

    data class ApiError(
        val statusCode: Int,
        val code: String,
        val message: String,
        val fieldErrors: Map<String, String> = emptyMap(),
        val missingFields: List<String> = emptyList()
    ) : ListingResult<Nothing>
}

object ListingFieldKey {
    const val TITLE = "title"
    const val DESCRIPTION = "description"
    const val PROPERTY_TYPE = "property_type"
    const val CITY = "city"
    const val NEIGHBORHOOD = "neighborhood"
    const val FULL_ADDRESS = "full_address"
    const val CHECK_IN_INSTRUCTIONS = "check_in_instructions"
    const val HOUSE_RULES = "house_rules"
    const val MAX_GUESTS = "max_guests"
    const val BEDROOMS = "bedrooms"
    const val BEDS = "beds"
    const val BATHROOMS = "bathrooms"
    const val AMENITIES = "amenities"
    const val NIGHTLY_PRICE_CENTS = "nightly_price_cents"
    const val CLEANING_FEE_CENTS = "cleaning_fee_cents"
    const val MIN_NIGHTS = "min_nights"
    const val CANCELLATION_POLICY = "cancellation_policy"
    const val STATUS = "status"
    const val PHOTOS = "photos"
    const val PHOTO = "photo"

    val ALL_FORM_FIELDS: Set<String> = setOf(
        TITLE,
        DESCRIPTION,
        PROPERTY_TYPE,
        CITY,
        NEIGHBORHOOD,
        FULL_ADDRESS,
        CHECK_IN_INSTRUCTIONS,
        HOUSE_RULES,
        MAX_GUESTS,
        BEDROOMS,
        BEDS,
        BATHROOMS,
        AMENITIES,
        NIGHTLY_PRICE_CENTS,
        CLEANING_FEE_CENTS,
        MIN_NIGHTS,
        CANCELLATION_POLICY
    )
}

const val MAX_LISTING_PHOTOS = 15
const val MAX_LISTING_PHOTO_BYTES = 5 * 1024 * 1024
const val MAX_LISTING_PRICE_CENTS = 100_000_000L

val ALLOWED_LISTING_PHOTO_MIME_TYPES: Set<String> = setOf(
    "image/jpeg",
    "image/png",
    "image/webp"
)

private const val MIN_TITLE_LENGTH = 5
private const val MAX_TITLE_LENGTH = 120
private const val MAX_DESCRIPTION_LENGTH = 4_000
private const val MAX_LOCATION_LENGTH = 100
private const val MAX_ADDRESS_LENGTH = 250
private const val MAX_NOTES_LENGTH = 1_000
private const val MIN_GUESTS = 1
private const val MAX_GUESTS_LIMIT = 50
private const val MIN_BEDROOMS = 0
private const val MAX_BEDROOMS_LIMIT = 50
private const val MIN_BEDS = 1
private const val MAX_BEDS_LIMIT = 100
private const val MIN_BATHROOMS = 0.5
private const val MAX_BATHROOMS_LIMIT = 50.0
private const val MIN_NIGHTS_LIMIT = 1
private const val MAX_NIGHTS_LIMIT = 365
private const val MAX_WHOLE_DOLLARS_FOR_LONG = Long.MAX_VALUE / 100L

// Parse USD dollar text using integer digit splitting so floating-point drift never occurs.
fun parseUsdDollarsToCents(raw: String): Long? {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) {
        return null
    }

    val parts = trimmed.split('.')
    if (parts.size != 1 && parts.size != 2) {
        return null
    }

    val wholePart = parts[0]
    if (wholePart.isEmpty() || !isAllAsciiDigits(wholePart)) {
        return null
    }

    val fractionCents = if (parts.size == 2) {
        val fractionPart = parts[1]
        if (fractionPart.length !in 1..2 || !isAllAsciiDigits(fractionPart)) {
            return null
        }
        val padded = if (fractionPart.length == 1) "${fractionPart}0" else fractionPart
        padded.toLongOrNull() ?: return null
    } else {
        0L
    }

    val wholeDollars = wholePart.toLongOrNull() ?: return null
    if (wholeDollars > MAX_WHOLE_DOLLARS_FOR_LONG) {
        return null
    }
    val wholeCents = wholeDollars * 100L
    if (Long.MAX_VALUE - wholeCents < fractionCents) {
        return null
    }
    return wholeCents + fractionCents
}

fun formatCentsForInput(cents: Long): String {
    if (cents <= 0L) {
        return "0"
    }
    val wholeDollars = cents / 100L
    val remainderCents = cents % 100L
    if (remainderCents == 0L) {
        return wholeDollars.toString()
    }
    val paddedCents = remainderCents.toString().padStart(2, '0')
    return "$wholeDollars.$paddedCents"
}

fun normalizeOptionalListingText(rawValue: String?): String? {
    val trimmed = rawValue?.trim() ?: return null
    return trimmed.ifEmpty { null }
}

fun deduplicateListingAmenities(amenities: List<ListingAmenity>): List<ListingAmenity> {
    val seen = linkedSetOf<ListingAmenity>()
    for (amenity in amenities) {
        seen.add(amenity)
    }
    return seen.toList()
}

fun isValidBathroomCount(bathrooms: Double): Boolean {
    if (!bathrooms.isFinite() || bathrooms < MIN_BATHROOMS || bathrooms > MAX_BATHROOMS_LIMIT) {
        return false
    }
    val doubled = bathrooms * 2.0
    return kotlin.math.floor(doubled) == doubled
}

fun validateListingDraft(
    title: String,
    description: String,
    city: String,
    neighborhood: String,
    fullAddress: String,
    checkInInstructions: String?,
    houseRules: String?,
    maxGuests: Int,
    bedrooms: Int,
    beds: Int,
    bathrooms: Double,
    nightlyPriceInput: String,
    cleaningFeeInput: String,
    minNights: Int
): Map<String, String> = buildMap {
    validateListingTitle(title)?.let { put(ListingFieldKey.TITLE, it) }
    validateListingDescription(description)?.let { put(ListingFieldKey.DESCRIPTION, it) }
    validateLocationField(city, "City")?.let { put(ListingFieldKey.CITY, it) }
    validateLocationField(neighborhood, "Neighborhood")?.let { put(ListingFieldKey.NEIGHBORHOOD, it) }
    validateFullAddress(fullAddress)?.let { put(ListingFieldKey.FULL_ADDRESS, it) }
    validateOptionalNote(checkInInstructions, "Check-in instructions")?.let {
        put(ListingFieldKey.CHECK_IN_INSTRUCTIONS, it)
    }
    validateOptionalNote(houseRules, "House rules")?.let {
        put(ListingFieldKey.HOUSE_RULES, it)
    }
    validateNumericCounts(maxGuests, bedrooms, beds, bathrooms, minNights).forEach { (key, message) ->
        put(key, message)
    }
    validatePriceInputs(nightlyPriceInput, cleaningFeeInput).forEach { (key, message) ->
        put(key, message)
    }
}

fun validateListingPhotoUpload(bytes: ByteArray, mimeType: String, currentPhotoCount: Int = 0): String? {
    if (currentPhotoCount >= MAX_LISTING_PHOTOS) {
        return "Listings can have at most $MAX_LISTING_PHOTOS photos."
    }
    if (bytes.isEmpty()) {
        return "Photo file is required."
    }
    if (bytes.size > MAX_LISTING_PHOTO_BYTES) {
        return "Image file must be at most 5 MB."
    }
    val normalizedMime = mimeType.trim().lowercase(Locale.US)
    if (normalizedMime !in ALLOWED_LISTING_PHOTO_MIME_TYPES) {
        return "Only JPEG, PNG, and WebP images are supported."
    }
    return null
}

fun evaluatePublishRequirements(listing: HostListing): List<String> = buildList {
    val trimmedTitle = listing.title.trim()
    if (trimmedTitle.length !in MIN_TITLE_LENGTH..MAX_TITLE_LENGTH) {
        add(ListingFieldKey.TITLE)
    }

    val trimmedDescription = listing.description.trim()
    if (trimmedDescription.isEmpty() || trimmedDescription.length > MAX_DESCRIPTION_LENGTH) {
        add(ListingFieldKey.DESCRIPTION)
    }

    val trimmedCity = listing.city.trim()
    if (trimmedCity.isEmpty() || trimmedCity.length > MAX_LOCATION_LENGTH) {
        add(ListingFieldKey.CITY)
    }

    val trimmedNeighborhood = listing.neighborhood.trim()
    if (trimmedNeighborhood.isEmpty() || trimmedNeighborhood.length > MAX_LOCATION_LENGTH) {
        add(ListingFieldKey.NEIGHBORHOOD)
    }

    val trimmedAddress = listing.fullAddress.trim()
    if (trimmedAddress.isEmpty() || trimmedAddress.length > MAX_ADDRESS_LENGTH) {
        add(ListingFieldKey.FULL_ADDRESS)
    }

    if (listing.maxGuests !in MIN_GUESTS..MAX_GUESTS_LIMIT) {
        add(ListingFieldKey.MAX_GUESTS)
    }

    if (listing.bedrooms !in MIN_BEDROOMS..MAX_BEDROOMS_LIMIT) {
        add(ListingFieldKey.BEDROOMS)
    }

    if (listing.beds !in MIN_BEDS..MAX_BEDS_LIMIT) {
        add(ListingFieldKey.BEDS)
    }

    if (!isValidBathroomCount(listing.bathrooms)) {
        add(ListingFieldKey.BATHROOMS)
    }

    if (listing.nightlyPriceCents <= 0L || listing.nightlyPriceCents > MAX_LISTING_PRICE_CENTS) {
        add(ListingFieldKey.NIGHTLY_PRICE_CENTS)
    }

    if (listing.cleaningFeeCents < 0L || listing.cleaningFeeCents > MAX_LISTING_PRICE_CENTS) {
        add(ListingFieldKey.CLEANING_FEE_CENTS)
    }

    if (listing.minNights !in MIN_NIGHTS_LIMIT..MAX_NIGHTS_LIMIT) {
        add(ListingFieldKey.MIN_NIGHTS)
    }

    if (listing.photos.isEmpty()) {
        add(ListingFieldKey.PHOTOS)
    }
}

fun publishFieldLabel(field: String): String = when (field) {
    ListingFieldKey.TITLE -> "Title (5–120 characters)"
    ListingFieldKey.DESCRIPTION -> "Description"
    ListingFieldKey.PROPERTY_TYPE -> "Property type"
    ListingFieldKey.CITY -> "City"
    ListingFieldKey.NEIGHBORHOOD -> "Neighborhood"
    ListingFieldKey.FULL_ADDRESS -> "Full street address"
    ListingFieldKey.MAX_GUESTS -> "Max guests (at least 1)"
    ListingFieldKey.BEDROOMS -> "Bedrooms (0 or more)"
    ListingFieldKey.BEDS -> "Beds (at least 1)"
    ListingFieldKey.BATHROOMS -> "Bathrooms (at least 0.5, in 0.5 increments)"
    ListingFieldKey.NIGHTLY_PRICE_CENTS -> "Nightly price (greater than \$0)"
    ListingFieldKey.CLEANING_FEE_CENTS -> "Cleaning fee (\$0 or more)"
    ListingFieldKey.MIN_NIGHTS -> "Minimum nights (at least 1)"
    ListingFieldKey.PHOTOS -> "At least 1 listing photo"
    else -> field.replace('_', ' ').replaceFirstChar { ch ->
        if (ch.isLowerCase()) ch.titlecase(Locale.US) else ch.toString()
    }
}

private fun validateListingTitle(raw: String): String? {
    if (raw.contains('\u0000')) {
        return "Title contains invalid characters."
    }
    val trimmed = raw.trim()
    return when {
        trimmed.length < MIN_TITLE_LENGTH -> "Title must be at least $MIN_TITLE_LENGTH characters."
        trimmed.length > MAX_TITLE_LENGTH -> "Title must be at most $MAX_TITLE_LENGTH characters."
        else -> null
    }
}

private fun validateListingDescription(raw: String): String? {
    if (raw.contains('\u0000')) {
        return "Description contains invalid characters."
    }
    return if (raw.trim().length > MAX_DESCRIPTION_LENGTH) {
        "Description must be at most $MAX_DESCRIPTION_LENGTH characters."
    } else {
        null
    }
}

private fun validateLocationField(raw: String, label: String): String? {
    if (raw.contains('\u0000')) {
        return "$label contains invalid characters."
    }
    val trimmed = raw.trim()
    return when {
        trimmed.isEmpty() -> "$label is required."
        trimmed.length > MAX_LOCATION_LENGTH -> "$label must be at most $MAX_LOCATION_LENGTH characters."
        else -> null
    }
}

private fun validateFullAddress(raw: String): String? {
    if (raw.contains('\u0000')) {
        return "Full street address contains invalid characters."
    }
    return if (raw.trim().length > MAX_ADDRESS_LENGTH) {
        "Full street address must be at most $MAX_ADDRESS_LENGTH characters."
    } else {
        null
    }
}

private fun validateOptionalNote(raw: String?, label: String): String? {
    if (raw == null) {
        return null
    }
    if (raw.contains('\u0000')) {
        return "$label contain invalid characters."
    }
    return if (raw.trim().length > MAX_NOTES_LENGTH) {
        "$label must be at most $MAX_NOTES_LENGTH characters."
    } else {
        null
    }
}

private fun validateNumericCounts(
    maxGuests: Int,
    bedrooms: Int,
    beds: Int,
    bathrooms: Double,
    minNights: Int
): Map<String, String> = buildMap {
    if (maxGuests !in MIN_GUESTS..MAX_GUESTS_LIMIT) {
        put(ListingFieldKey.MAX_GUESTS, "Max guests must be between $MIN_GUESTS and $MAX_GUESTS_LIMIT.")
    }
    if (bedrooms !in MIN_BEDROOMS..MAX_BEDROOMS_LIMIT) {
        put(ListingFieldKey.BEDROOMS, "Bedrooms must be between $MIN_BEDROOMS and $MAX_BEDROOMS_LIMIT.")
    }
    if (beds !in MIN_BEDS..MAX_BEDS_LIMIT) {
        put(ListingFieldKey.BEDS, "Beds must be between $MIN_BEDS and $MAX_BEDS_LIMIT.")
    }
    if (!isValidBathroomCount(bathrooms)) {
        put(ListingFieldKey.BATHROOMS, "Bathrooms must be between 0.5 and 50 in 0.5 increments.")
    }
    if (minNights !in MIN_NIGHTS_LIMIT..MAX_NIGHTS_LIMIT) {
        put(ListingFieldKey.MIN_NIGHTS, "Minimum nights must be between $MIN_NIGHTS_LIMIT and $MAX_NIGHTS_LIMIT.")
    }
}

private fun validatePriceInputs(nightlyPriceInput: String, cleaningFeeInput: String): Map<String, String> = buildMap {
    val trimmedNightly = nightlyPriceInput.trim()
    if (trimmedNightly.isEmpty()) {
        put(ListingFieldKey.NIGHTLY_PRICE_CENTS, "Nightly price is required.")
    } else {
        val cents = parseUsdDollarsToCents(trimmedNightly)
        if (cents == null) {
            put(ListingFieldKey.NIGHTLY_PRICE_CENTS, "Enter a valid USD amount (e.g. 120 or 120.50).")
        } else if (cents > MAX_LISTING_PRICE_CENTS) {
            put(ListingFieldKey.NIGHTLY_PRICE_CENTS, "Nightly price must be at most \$1,000,000.")
        }
    }

    val trimmedCleaning = cleaningFeeInput.trim()
    if (trimmedCleaning.isNotEmpty()) {
        val cents = parseUsdDollarsToCents(trimmedCleaning)
        if (cents == null) {
            put(ListingFieldKey.CLEANING_FEE_CENTS, "Enter a valid USD amount (e.g. 0 or 35.50).")
        } else if (cents > MAX_LISTING_PRICE_CENTS) {
            put(ListingFieldKey.CLEANING_FEE_CENTS, "Cleaning fee must be at most \$1,000,000.")
        }
    }
}

private fun isAllAsciiDigits(value: String): Boolean = value.all { ch -> ch in '0'..'9' }
