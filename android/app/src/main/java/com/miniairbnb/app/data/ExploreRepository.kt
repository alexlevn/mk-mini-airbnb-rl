package com.miniairbnb.app.data

import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.ExploreResult
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingQuote
import com.miniairbnb.app.domain.ListingSearchQuery
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.MAX_SEARCH_GUESTS
import com.miniairbnb.app.domain.MAX_STAY_NIGHTS
import com.miniairbnb.app.domain.MIN_SEARCH_GUESTS
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingCalendarMonth
import com.miniairbnb.app.domain.PublicListingDetail
import com.miniairbnb.app.domain.PublicListingDetailPayload
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.PublicListingSort
import com.miniairbnb.app.domain.PublicListingSummary
import com.miniairbnb.app.domain.QuoteReasonCode
import com.miniairbnb.app.domain.QuoteValidationReason
import com.miniairbnb.app.domain.calculateStayNights
import com.miniairbnb.app.domain.deduplicateListingAmenities
import com.miniairbnb.app.domain.isValidCalendarMonth
import com.miniairbnb.app.domain.isValidIsoCalendarDate
import com.miniairbnb.app.domain.resolveMediaUrl as resolveDomainMediaUrl
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import retrofit2.Response

interface ExploreRepository {
    suspend fun searchListings(
        query: ListingSearchQuery = ListingSearchQuery()
    ): ExploreResult<List<PublicListingSummary>>

    suspend fun fetchListingDetail(listingId: String, month: String? = null): ExploreResult<PublicListingDetailPayload>

    suspend fun fetchListingQuote(
        listingId: String,
        checkIn: String,
        checkOut: String,
        guests: Int
    ): ExploreResult<ListingQuote>

    fun resolveMediaUrl(path: String?): String?
}

class RemoteExploreRepository(
    private val api: ExploreApi,
    private val json: Json,
    private val apiBaseUrl: String,
    private val tokenStore: TokenStore? = null
) : ExploreRepository {
    override suspend fun searchListings(query: ListingSearchQuery): ExploreResult<List<PublicListingSummary>> {
        val trimmedQuery = query.query?.trim()?.takeIf { it.isNotEmpty() }
        val trimmedCheckIn = query.checkIn?.trim()?.takeIf { it.isNotEmpty() }
        val trimmedCheckOut = query.checkOut?.trim()?.takeIf { it.isNotEmpty() }
        val amenitiesCsv = deduplicateListingAmenities(query.amenities)
            .takeIf { it.isNotEmpty() }
            ?.joinToString(separator = ",") { it.wireValue }
        val sortParam = query.sort.takeIf { it != PublicListingSort.NEWEST }?.wireValue
        val authorization = readOptionalBearerHeader()

        return when (
            val call = executeRequest {
                api.searchPublicListings(
                    q = trimmedQuery,
                    checkIn = trimmedCheckIn,
                    checkOut = trimmedCheckOut,
                    guests = query.guests,
                    minPriceCents = query.minPriceCents,
                    maxPriceCents = query.maxPriceCents,
                    propertyType = query.propertyType?.wireValue,
                    amenities = amenitiesCsv,
                    sort = sortParam,
                    authorization = authorization
                )
            }
        ) {
            RawCallResult.NetworkFailure -> ExploreResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleSearchResponse(call.response)
        }
    }

    override suspend fun fetchListingDetail(
        listingId: String,
        month: String?
    ): ExploreResult<PublicListingDetailPayload> {
        val trimmedId = sanitizePathId(listingId) ?: return invalidListingIdError()
        val trimmedMonth = month?.trim()?.takeIf { it.isNotEmpty() }
        val authorization = readOptionalBearerHeader()

        return when (
            val call = executeRequest {
                api.getPublicListingDetail(
                    listingId = trimmedId,
                    month = trimmedMonth,
                    authorization = authorization
                )
            }
        ) {
            RawCallResult.NetworkFailure -> ExploreResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleDetailResponse(call.response)
        }
    }

    override suspend fun fetchListingQuote(
        listingId: String,
        checkIn: String,
        checkOut: String,
        guests: Int
    ): ExploreResult<ListingQuote> {
        val trimmedId = sanitizePathId(listingId) ?: return invalidListingIdError()

        return when (
            val call = executeRequest {
                api.getListingQuote(
                    listingId = trimmedId,
                    checkIn = checkIn.trim(),
                    checkOut = checkOut.trim(),
                    guests = guests
                )
            }
        ) {
            RawCallResult.NetworkFailure -> ExploreResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleQuoteResponse(call.response)
        }
    }

    override fun resolveMediaUrl(path: String?): String? =
        path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

    private fun handleSearchResponse(
        response: Response<PublicListingsResponseDto>
    ): ExploreResult<List<PublicListingSummary>> {
        if (response.code() == HTTP_OK) {
            val dtoList = response.body()?.listings ?: return invalidResponseError(response.code())
            val mapped = dtoList.map { dto ->
                dto.toPublicListingSummaryDomainOrNull() ?: return invalidResponseError(response.code())
            }
            return ExploreResult.Success(mapped)
        }
        // Collection search does not define 404 NotFound; surface unexpected 404s as ApiError.
        return parseErrorEnvelope(statusCode = response.code(), rawBody = readRawErrorBody(response))
    }

    private fun handleDetailResponse(
        response: Response<PublicListingDetailResponseDto>
    ): ExploreResult<PublicListingDetailPayload> {
        if (response.code() == HTTP_OK) {
            val mapped = response.body()?.toDomainOrNull() ?: return invalidResponseError(response.code())
            return ExploreResult.Success(mapped)
        }
        return mapHttpError(response)
    }

    private fun handleQuoteResponse(response: Response<ListingQuoteResponseDto>): ExploreResult<ListingQuote> {
        if (response.code() == HTTP_OK) {
            val mapped = response.body()?.quote?.toDomainOrNull() ?: return invalidResponseError(response.code())
            return ExploreResult.Success(mapped)
        }
        return mapHttpError(response)
    }

    private fun mapHttpError(response: Response<*>): ExploreResult<Nothing> {
        if (response.code() == HTTP_NOT_FOUND) {
            return ExploreResult.NotFound
        }
        return parseErrorEnvelope(statusCode = response.code(), rawBody = readRawErrorBody(response))
    }

    private suspend fun <T> executeRequest(call: suspend () -> Response<T>): RawCallResult<T> = try {
        RawCallResult.Http(call())
    } catch (e: CancellationException) {
        throw e
    } catch (_: IOException) {
        RawCallResult.NetworkFailure
    } catch (_: SerializationException) {
        RawCallResult.InvalidPayload
    } catch (_: IllegalArgumentException) {
        RawCallResult.InvalidPayload
    }

    private fun readRawErrorBody(response: Response<*>): String? = try {
        response.errorBody()?.use { it.string() }
    } catch (_: IOException) {
        null
    }

    private fun parseErrorEnvelope(statusCode: Int, rawBody: String?): ExploreResult.ApiError {
        if (!rawBody.isNullOrBlank()) {
            val decoded = try {
                json.decodeFromString<ErrorResponseDto>(rawBody)
            } catch (_: SerializationException) {
                null
            } catch (_: IllegalArgumentException) {
                null
            }

            if (decoded != null && decoded.error.code.isNotBlank() && decoded.error.message.isNotBlank()) {
                val details = decoded.error.details
                return ExploreResult.ApiError(
                    statusCode = statusCode,
                    code = decoded.error.code,
                    message = decoded.error.message,
                    fieldErrors = extractFieldErrors(details = details, fallbackMessage = decoded.error.message)
                )
            }
        }

        return ExploreResult.ApiError(
            statusCode = statusCode,
            code = "HTTP_$statusCode",
            message = ""
        )
    }

    private fun extractFieldErrors(details: JsonObject?, fallbackMessage: String): Map<String, String> {
        if (details == null) {
            return emptyMap()
        }

        val errors = linkedMapOf<String, String>()
        val issues = details["issues"] as? JsonArray
        if (issues != null) {
            for (element in issues) {
                val issueObj = element as? JsonObject ?: continue
                val path = (issueObj["path"] as? JsonPrimitive)?.contentOrNull?.trim()
                val issueMessage = (issueObj["message"] as? JsonPrimitive)?.contentOrNull?.trim()
                if (!path.isNullOrEmpty() && !issueMessage.isNullOrEmpty() && !errors.containsKey(path)) {
                    errors[path] = issueMessage
                }
            }
        }

        val field = (details["field"] as? JsonPrimitive)?.contentOrNull?.trim()
        if (!field.isNullOrEmpty() && !errors.containsKey(field)) {
            errors[field] = fallbackMessage
        }

        return errors
    }

    private fun PublicListingHostDto.toDomainOrNull(): PublicListingHost? {
        if (id.isBlank() || fullName.isBlank()) {
            return null
        }
        return PublicListingHost(
            id = id,
            fullName = fullName,
            avatarUrl = avatarUrl?.trim()?.takeIf { it.isNotEmpty() }
        )
    }

    private fun PublicListingDetailDto.toDomainOrNull(): PublicListingDetail? {
        val parsedPropertyType = PropertyType.fromWireValue(propertyType) ?: return null
        val parsedPolicy = CancellationPolicy.fromWireValue(cancellationPolicy) ?: return null
        val parsedStatus = ListingStatus.fromWireValue(status) ?: return null
        val parsedAmenities = amenities.map { raw -> ListingAmenity.fromWireValue(raw) ?: return null }
        val parsedPhotos = photos.map { dto -> dto.toPublicListingPhotoDomainOrNull() ?: return null }
        val parsedHost = host.toDomainOrNull() ?: return null

        if (
            !hasValidPublicListingFields(
                id = id,
                hostId = hostId,
                title = title,
                city = city,
                neighborhood = neighborhood,
                createdAt = createdAt,
                updatedAt = updatedAt,
                maxGuests = maxGuests,
                bedrooms = bedrooms,
                beds = beds,
                bathrooms = bathrooms,
                nightlyPriceCents = nightlyPriceCents,
                cleaningFeeCents = cleaningFeeCents,
                minNights = minNights,
                reviewCount = reviewCount,
                avgRating = avgRating
            )
        ) {
            return null
        }

        if (fullAddress != null && fullAddress.isBlank()) {
            return null
        }
        val normalizedFullAddress = fullAddress?.trim()?.takeIf { it.isNotEmpty() }
        val normalizedCheckInInstructions = checkInInstructions?.trim()?.takeIf { it.isNotEmpty() }
        // Check-in instructions are never unlocked without the full address.
        if (normalizedFullAddress == null && normalizedCheckInInstructions != null) {
            return null
        }

        return PublicListingDetail(
            id = id,
            hostId = hostId,
            title = title,
            description = description,
            propertyType = parsedPropertyType,
            city = city,
            neighborhood = neighborhood,
            houseRules = houseRules,
            maxGuests = maxGuests,
            bedrooms = bedrooms,
            beds = beds,
            bathrooms = bathrooms,
            amenities = deduplicateListingAmenities(parsedAmenities),
            nightlyPriceCents = nightlyPriceCents,
            cleaningFeeCents = cleaningFeeCents,
            minNights = minNights,
            cancellationPolicy = parsedPolicy,
            status = parsedStatus,
            avgRating = avgRating,
            reviewCount = reviewCount,
            photos = parsedPhotos,
            createdAt = createdAt,
            updatedAt = updatedAt,
            host = parsedHost,
            fullAddress = normalizedFullAddress,
            checkInInstructions = normalizedCheckInInstructions,
            isFavorited = isFavorited
        )
    }

    private fun PublicListingCalendarMonthDto.toDomainOrNull(): PublicListingCalendarMonth? {
        if (!isValidCalendarMonth(month)) {
            return null
        }
        val monthPrefix = "$month-"
        for (date in unavailableDates) {
            if (!isValidIsoCalendarDate(date) || !date.startsWith(monthPrefix)) {
                return null
            }
        }
        return PublicListingCalendarMonth(
            month = month,
            unavailableDates = unavailableDates.distinct().sorted()
        )
    }

    private fun PublicListingDetailResponseDto.toDomainOrNull(): PublicListingDetailPayload? {
        val mappedListing = listing.toDomainOrNull() ?: return null
        val mappedCalendar = calendar.toDomainOrNull() ?: return null
        val mappedReviews = reviews.map { dto -> dto.toDomainOrNull() ?: return null }
        return PublicListingDetailPayload(
            listing = mappedListing,
            calendar = mappedCalendar,
            reviews = mappedReviews
        )
    }

    private fun QuoteValidationReasonDto.toDomainOrNull(): QuoteValidationReason? {
        val parsedCode = QuoteReasonCode.fromWireValue(code) ?: return null
        if (message.isBlank()) {
            return null
        }
        return QuoteValidationReason(
            code = parsedCode,
            message = message
        )
    }

    private fun ListingQuoteDto.toDomainOrNull(): ListingQuote? {
        if (
            listingId.isBlank() ||
            !isValidIsoCalendarDate(checkIn) ||
            !isValidIsoCalendarDate(checkOut)
        ) {
            return null
        }
        val expectedNights = calculateStayNights(checkIn = checkIn, checkOut = checkOut) ?: return null
        if (
            nights != expectedNights ||
            nights > MAX_STAY_NIGHTS ||
            guests !in MIN_SEARCH_GUESTS..MAX_SEARCH_GUESTS ||
            nightlyPriceCents <= 0L ||
            cleaningFeeCents < 0L ||
            subtotalCents <= 0L ||
            totalPriceCents <= 0L
        ) {
            return null
        }
        if (unavailableDates.any { !isValidIsoCalendarDate(it) }) {
            return null
        }
        val parsedReasons = reasons.map { dto -> dto.toDomainOrNull() ?: return null }
        return ListingQuote(
            listingId = listingId,
            checkIn = checkIn,
            checkOut = checkOut,
            guests = guests,
            nights = nights,
            nightlyPriceCents = nightlyPriceCents,
            subtotalCents = subtotalCents,
            cleaningFeeCents = cleaningFeeCents,
            totalPriceCents = totalPriceCents,
            available = available,
            unavailableDates = unavailableDates.distinct().sorted(),
            reasons = parsedReasons
        )
    }

    private suspend fun readOptionalBearerHeader(): String? {
        val store = tokenStore ?: return null
        val rawToken = store.readToken() ?: return null
        val trimmed = rawToken.trim()
        if (trimmed.isEmpty() || !isSafeHeaderToken(trimmed)) {
            store.clearToken()
            return null
        }
        return "Bearer $trimmed"
    }

    private fun isSafeHeaderToken(token: String): Boolean = token.none { it == '\r' || it == '\n' || it == '\u0000' }

    // Reject path traversal or delimiter characters before interpolating into URL path segments.
    private fun sanitizePathId(rawId: String): String? {
        val trimmed = rawId.trim()
        if (
            trimmed.isEmpty() ||
            trimmed == "." ||
            trimmed == ".." ||
            trimmed.any { ch ->
                ch == '/' || ch == '\\' || ch == '?' || ch == '#' || ch == '\r' || ch == '\n' || ch == '\u0000'
            }
        ) {
            return null
        }
        return trimmed
    }

    private fun invalidListingIdError(): ExploreResult.ApiError = ExploreResult.ApiError(
        statusCode = HTTP_BAD_REQUEST,
        code = VALIDATION_ERROR_CODE,
        message = "Listing ID is invalid."
    )

    private fun invalidResponseError(statusCode: Int): ExploreResult.ApiError = ExploreResult.ApiError(
        statusCode = statusCode,
        code = INVALID_RESPONSE_CODE,
        message = ""
    )

    private sealed interface RawCallResult<out T> {
        data class Http<T>(val response: Response<T>) : RawCallResult<T>

        data object NetworkFailure : RawCallResult<Nothing>

        data object InvalidPayload : RawCallResult<Nothing>
    }

    private companion object {
        const val HTTP_OK = 200
        const val HTTP_BAD_REQUEST = 400
        const val HTTP_NOT_FOUND = 404
        const val VALIDATION_ERROR_CODE = "VALIDATION_ERROR"
        const val INVALID_RESPONSE_CODE = "INVALID_RESPONSE"
    }
}

private const val PUBLIC_LISTING_MIN_BATHROOMS = 0.5
private const val PUBLIC_LISTING_MIN_AVG_RATING = 1.0
private const val PUBLIC_LISTING_MAX_AVG_RATING = 5.0

private fun ListingPhotoDto.toPublicListingPhotoDomainOrNull(): ListingPhoto? {
    if (id.isBlank() || listingId.isBlank() || url.isBlank() || sortOrder < 0 || createdAt.isBlank()) {
        return null
    }
    return ListingPhoto(
        id = id,
        listingId = listingId,
        url = url,
        sortOrder = sortOrder,
        createdAt = createdAt
    )
}

internal fun PublicListingSummaryDto.toPublicListingSummaryDomainOrNull(): PublicListingSummary? {
    val parsedPropertyType = PropertyType.fromWireValue(propertyType) ?: return null
    val parsedPolicy = CancellationPolicy.fromWireValue(cancellationPolicy) ?: return null
    val parsedStatus = ListingStatus.fromWireValue(status) ?: return null
    val parsedAmenities = amenities.map { raw -> ListingAmenity.fromWireValue(raw) ?: return null }
    val parsedPhotos = photos.map { dto -> dto.toPublicListingPhotoDomainOrNull() ?: return null }

    if (
        !hasValidPublicListingFields(
            id = id,
            hostId = hostId,
            title = title,
            city = city,
            neighborhood = neighborhood,
            createdAt = createdAt,
            updatedAt = updatedAt,
            maxGuests = maxGuests,
            bedrooms = bedrooms,
            beds = beds,
            bathrooms = bathrooms,
            nightlyPriceCents = nightlyPriceCents,
            cleaningFeeCents = cleaningFeeCents,
            minNights = minNights,
            reviewCount = reviewCount,
            avgRating = avgRating
        )
    ) {
        return null
    }

    return PublicListingSummary(
        id = id,
        hostId = hostId,
        title = title,
        description = description,
        propertyType = parsedPropertyType,
        city = city,
        neighborhood = neighborhood,
        houseRules = houseRules,
        maxGuests = maxGuests,
        bedrooms = bedrooms,
        beds = beds,
        bathrooms = bathrooms,
        amenities = deduplicateListingAmenities(parsedAmenities),
        nightlyPriceCents = nightlyPriceCents,
        cleaningFeeCents = cleaningFeeCents,
        minNights = minNights,
        cancellationPolicy = parsedPolicy,
        status = parsedStatus,
        avgRating = avgRating,
        reviewCount = reviewCount,
        photos = parsedPhotos,
        createdAt = createdAt,
        updatedAt = updatedAt,
        isFavorited = isFavorited
    )
}

private fun hasValidPublicListingFields(
    id: String,
    hostId: String,
    title: String,
    city: String,
    neighborhood: String,
    createdAt: String,
    updatedAt: String,
    maxGuests: Int,
    bedrooms: Int,
    beds: Int,
    bathrooms: Double,
    nightlyPriceCents: Long,
    cleaningFeeCents: Long,
    minNights: Int,
    reviewCount: Int,
    avgRating: Double?
): Boolean = id.isNotBlank() &&
    hostId.isNotBlank() &&
    title.isNotBlank() &&
    city.isNotBlank() &&
    neighborhood.isNotBlank() &&
    createdAt.isNotBlank() &&
    updatedAt.isNotBlank() &&
    maxGuests >= MIN_SEARCH_GUESTS &&
    bedrooms >= 0 &&
    beds >= 1 &&
    bathrooms.isFinite() &&
    bathrooms >= PUBLIC_LISTING_MIN_BATHROOMS &&
    nightlyPriceCents > 0L &&
    cleaningFeeCents >= 0L &&
    minNights >= 1 &&
    reviewCount >= 0 &&
    (
        avgRating == null ||
            (avgRating.isFinite() && avgRating in PUBLIC_LISTING_MIN_AVG_RATING..PUBLIC_LISTING_MAX_AVG_RATING)
        )
