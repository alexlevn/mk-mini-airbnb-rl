package com.miniairbnb.app.data

import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.BookingStatusGroup
import com.miniairbnb.app.domain.CancelBookingPreview
import com.miniairbnb.app.domain.CancelPenaltyType
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.CreateBookingRequest
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.domain.GuestBookingSummary
import com.miniairbnb.app.domain.MAX_SEARCH_GUESTS
import com.miniairbnb.app.domain.MAX_STAY_NIGHTS
import com.miniairbnb.app.domain.MIN_SEARCH_GUESTS
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.calculateStayNights
import com.miniairbnb.app.domain.calculateStayQuoteCents
import com.miniairbnb.app.domain.isValidIsoCalendarDate
import com.miniairbnb.app.domain.normalizeCancelReason
import com.miniairbnb.app.domain.normalizeGuestNote
import com.miniairbnb.app.domain.resolveMediaUrl as resolveDomainMediaUrl
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import retrofit2.Response

interface BookingRepository {
    fun resolveMediaUrl(path: String?): String?

    suspend fun createBookingRequest(request: CreateBookingRequest): BookingResult<GuestBookingDetail>

    suspend fun fetchGuestTrips(group: BookingStatusGroup? = null): BookingResult<List<GuestBookingSummary>>

    suspend fun fetchGuestBookingDetail(bookingId: String): BookingResult<GuestBookingDetail>

    suspend fun fetchGuestBookingCancelPreview(bookingId: String): BookingResult<CancelBookingPreview>

    suspend fun cancelGuestBooking(bookingId: String, reason: String? = null): BookingResult<GuestBookingDetail>
}

class RemoteBookingRepository(
    private val api: BookingApi,
    private val tokenStore: TokenStore,
    private val json: Json,
    private val apiBaseUrl: String
) : BookingRepository {
    override fun resolveMediaUrl(path: String?): String? =
        path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

    override suspend fun createBookingRequest(request: CreateBookingRequest): BookingResult<GuestBookingDetail> {
        val token = readValidBookingTokenOrClear(tokenStore) ?: return BookingResult.Unauthorized
        val body = CreateBookingRequestDto(
            listingId = request.listingId.trim(),
            checkIn = request.checkIn.trim(),
            checkOut = request.checkOut.trim(),
            guestsCount = request.guestsCount,
            guestNote = normalizeGuestNote(request.guestNote)
        )

        return when (
            val call = executeBookingRequest {
                api.createBookingRequest(
                    authorization = bookingBearerHeader(token),
                    body = body
                )
            }
        ) {
            BookingRawCallResult.NetworkFailure -> BookingResult.NetworkError()
            BookingRawCallResult.InvalidPayload -> invalidBookingResponseError()
            is BookingRawCallResult.Http -> handleCreateBookingResponse(call.response)
        }
    }

    override suspend fun fetchGuestTrips(group: BookingStatusGroup?): BookingResult<List<GuestBookingSummary>> {
        val token = readValidBookingTokenOrClear(tokenStore) ?: return BookingResult.Unauthorized

        return when (
            val call = executeBookingRequest {
                api.listGuestTrips(
                    authorization = bookingBearerHeader(token),
                    group = group?.apiValue
                )
            }
        ) {
            BookingRawCallResult.NetworkFailure -> BookingResult.NetworkError()
            BookingRawCallResult.InvalidPayload -> invalidBookingResponseError()
            is BookingRawCallResult.Http -> handleGuestTripsResponse(call.response)
        }
    }

    override suspend fun fetchGuestBookingDetail(bookingId: String): BookingResult<GuestBookingDetail> {
        val token = readValidBookingTokenOrClear(tokenStore) ?: return BookingResult.Unauthorized
        val trimmedId = sanitizeBookingPathId(bookingId) ?: return invalidBookingIdError()

        return when (
            val call = executeBookingRequest {
                api.getGuestBookingDetail(
                    authorization = bookingBearerHeader(token),
                    bookingId = trimmedId
                )
            }
        ) {
            BookingRawCallResult.NetworkFailure -> BookingResult.NetworkError()
            BookingRawCallResult.InvalidPayload -> invalidBookingResponseError()
            is BookingRawCallResult.Http -> handleBookingDetailResponse(call.response)
        }
    }

    override suspend fun fetchGuestBookingCancelPreview(bookingId: String): BookingResult<CancelBookingPreview> {
        val token = readValidBookingTokenOrClear(tokenStore) ?: return BookingResult.Unauthorized
        val trimmedId = sanitizeBookingPathId(bookingId) ?: return invalidBookingIdError()

        return when (
            val call = executeBookingRequest {
                api.previewGuestBookingCancellation(
                    authorization = bookingBearerHeader(token),
                    bookingId = trimmedId
                )
            }
        ) {
            BookingRawCallResult.NetworkFailure -> BookingResult.NetworkError()
            BookingRawCallResult.InvalidPayload -> invalidBookingResponseError()
            is BookingRawCallResult.Http -> handleCancelPreviewResponse(call.response)
        }
    }

    override suspend fun cancelGuestBooking(bookingId: String, reason: String?): BookingResult<GuestBookingDetail> {
        val token = readValidBookingTokenOrClear(tokenStore) ?: return BookingResult.Unauthorized
        val trimmedId = sanitizeBookingPathId(bookingId) ?: return invalidBookingIdError()
        val body = GuestCancelBookingRequestDto(
            cancelReason = normalizeCancelReason(reason)
        )

        return when (
            val call = executeBookingRequest {
                api.cancelGuestBooking(
                    authorization = bookingBearerHeader(token),
                    bookingId = trimmedId,
                    body = body
                )
            }
        ) {
            BookingRawCallResult.NetworkFailure -> BookingResult.NetworkError()
            BookingRawCallResult.InvalidPayload -> invalidBookingResponseError()
            is BookingRawCallResult.Http -> handleCancelBookingResponse(call.response)
        }
    }

    private fun handleCreateBookingResponse(
        response: Response<BookingRequestResponseDto>
    ): BookingResult<GuestBookingDetail> {
        if (response.code() == BOOKING_HTTP_CREATED) {
            val mapped = response.body()?.booking?.toDomainOrNull() ?: return invalidBookingResponseError()
            return BookingResult.Success(mapped)
        }
        return mapBookingHttpError(
            response = response,
            json = json,
            allowNotFound = true,
            defaultConflictMessage = DEFAULT_CONFLICT_MESSAGE
        )
    }

    private fun handleGuestTripsResponse(
        response: Response<GuestTripsResponseDto>
    ): BookingResult<List<GuestBookingSummary>> {
        if (response.code() == BOOKING_HTTP_OK) {
            val dtoList = response.body()?.trips ?: return invalidBookingResponseError()
            val mapped = dtoList.map { dto -> dto.toDomainOrNull() ?: return invalidBookingResponseError() }
            return BookingResult.Success(mapped)
        }
        // Collection trips route does not define 404 NotFound; surface unexpected 404s as ApiError.
        return mapBookingHttpError(
            response = response,
            json = json,
            allowNotFound = false,
            defaultConflictMessage = DEFAULT_CONFLICT_MESSAGE
        )
    }

    private fun handleBookingDetailResponse(
        response: Response<BookingRequestResponseDto>
    ): BookingResult<GuestBookingDetail> {
        if (response.code() == BOOKING_HTTP_OK) {
            val mapped = response.body()?.booking?.toDomainOrNull() ?: return invalidBookingResponseError()
            return BookingResult.Success(mapped)
        }
        return mapBookingHttpError(
            response = response,
            json = json,
            allowNotFound = true,
            defaultConflictMessage = DEFAULT_CONFLICT_MESSAGE
        )
    }

    private fun handleCancelPreviewResponse(
        response: Response<CancelBookingPreviewResponseDto>
    ): BookingResult<CancelBookingPreview> {
        if (response.code() == BOOKING_HTTP_OK) {
            val mapped = response.body()?.preview?.toDomainOrNull() ?: return invalidBookingResponseError()
            return BookingResult.Success(mapped)
        }
        return mapBookingHttpError(
            response = response,
            json = json,
            allowNotFound = true,
            defaultConflictMessage = DEFAULT_CANCELLATION_CONFLICT_MESSAGE
        )
    }

    private fun handleCancelBookingResponse(
        response: Response<BookingRequestResponseDto>
    ): BookingResult<GuestBookingDetail> {
        if (response.code() == BOOKING_HTTP_OK) {
            val mapped = response.body()?.booking?.toDomainOrNull() ?: return invalidBookingResponseError()
            return BookingResult.Success(mapped)
        }
        return mapBookingHttpError(
            response = response,
            json = json,
            allowNotFound = true,
            defaultConflictMessage = DEFAULT_CANCELLATION_CONFLICT_MESSAGE
        )
    }

    private fun CancelBookingPreviewDto.toDomainOrNull(): CancelBookingPreview? {
        val parsedStatus = BookingStatus.fromApiValue(status) ?: return null
        val parsedPolicy = CancellationPolicy.fromWireValue(cancellationPolicy) ?: return null
        val parsedPenaltyType = CancelPenaltyType.fromApiValue(cancelPenaltyType) ?: return null

        if (
            bookingId.isBlank() ||
            (parsedStatus != BookingStatus.PENDING && parsedStatus != BookingStatus.CONFIRMED) ||
            cancelPenaltyCents < 0L ||
            totalPriceCents <= 0L ||
            nightlyPriceSnapshotCents <= 0L ||
            evaluatedAt.isBlank() ||
            (freeCancelDeadline != null && freeCancelDeadline.isBlank())
        ) {
            return null
        }

        return CancelBookingPreview(
            bookingId = bookingId,
            status = parsedStatus,
            cancellationPolicy = parsedPolicy,
            cancelPenaltyType = parsedPenaltyType,
            cancelPenaltyCents = cancelPenaltyCents,
            totalPriceCents = totalPriceCents,
            nightlyPriceSnapshotCents = nightlyPriceSnapshotCents,
            freeCancelDeadline = freeCancelDeadline?.trim()?.takeIf { it.isNotEmpty() },
            evaluatedAt = evaluatedAt
        )
    }

    private fun GuestBookingSummaryDto.toDomainOrNull(): GuestBookingSummary? {
        val parsedPolicy = CancellationPolicy.fromWireValue(cancellationPolicySnapshot) ?: return null
        val parsedStatus = BookingStatus.fromApiValue(status) ?: return null
        val parsedListing = listing.toBookingListingDomainOrNull() ?: return null
        val parsedHost = host.toBookingUserDomainOrNull() ?: return null

        if (
            !hasValidCoreBookingFields(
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
                expiresAt = expiresAt,
                createdAt = createdAt
            )
        ) {
            return null
        }

        return GuestBookingSummary(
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
            cancellationPolicySnapshot = parsedPolicy,
            status = parsedStatus,
            expiresAt = expiresAt,
            createdAt = createdAt,
            listing = parsedListing,
            host = parsedHost,
            hasReview = hasReview
        )
    }

    private fun GuestBookingDetailDto.toDomainOrNull(): GuestBookingDetail? {
        val parsedPolicy = CancellationPolicy.fromWireValue(cancellationPolicySnapshot) ?: return null
        val parsedStatus = BookingStatus.fromApiValue(status) ?: return null
        val parsedListing = listing.toBookingListingDomainOrNull() ?: return null
        val parsedHost = host.toBookingUserDomainOrNull() ?: return null
        val parsedPenaltyType = cancelPenaltyType?.let { CancelPenaltyType.fromApiValue(it) ?: return null }
        val parsedReview = review?.let { it.toDomainOrNull() ?: return null }

        if (
            updatedAt.isBlank() ||
            (cancelPenaltyCents != null && cancelPenaltyCents < 0L) ||
            !hasValidCoreBookingFields(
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
                expiresAt = expiresAt,
                createdAt = createdAt
            )
        ) {
            return null
        }

        val canUnlockAddress = parsedStatus == BookingStatus.CONFIRMED || parsedStatus == BookingStatus.COMPLETED
        // Reject leaked private address or check-in instructions before confirmation / AC-P0-4.3.
        if (!canUnlockAddress && (fullAddress != null || checkInInstructions != null)) {
            return null
        }
        if (fullAddress != null && fullAddress.isBlank()) {
            return null
        }
        val normalizedFullAddress = if (canUnlockAddress) {
            fullAddress?.trim()?.takeIf { it.isNotEmpty() }
        } else {
            null
        }
        val normalizedCheckInInstructions = if (canUnlockAddress) {
            checkInInstructions?.trim()?.takeIf { it.isNotEmpty() }
        } else {
            null
        }
        // Check-in instructions are never unlocked without the full address.
        if (normalizedFullAddress == null && normalizedCheckInInstructions != null) {
            return null
        }

        return GuestBookingDetail(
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
            cancellationPolicySnapshot = parsedPolicy,
            status = parsedStatus,
            expiresAt = expiresAt,
            createdAt = createdAt,
            listing = parsedListing,
            host = parsedHost,
            guestNote = guestNote?.trim()?.takeIf { it.isNotEmpty() },
            hostDeclineReason = hostDeclineReason?.trim()?.takeIf { it.isNotEmpty() },
            cancelReason = cancelReason?.trim()?.takeIf { it.isNotEmpty() },
            cancelPenaltyType = parsedPenaltyType,
            cancelPenaltyCents = cancelPenaltyCents,
            confirmedAt = confirmedAt?.trim()?.takeIf { it.isNotEmpty() },
            cancelledAt = cancelledAt?.trim()?.takeIf { it.isNotEmpty() },
            updatedAt = updatedAt,
            fullAddress = normalizedFullAddress,
            checkInInstructions = normalizedCheckInInstructions,
            hasReview = hasReview || parsedReview != null,
            review = parsedReview
        )
    }

    private companion object {
        const val DEFAULT_CONFLICT_MESSAGE = "Selected dates are no longer available."
        const val DEFAULT_CANCELLATION_CONFLICT_MESSAGE = "This booking can no longer be cancelled."
    }
}

internal const val BOOKING_HTTP_OK = 200
internal const val BOOKING_HTTP_CREATED = 201
private const val BOOKING_HTTP_UNAUTHORIZED = 401
private const val BOOKING_HTTP_FORBIDDEN = 403
private const val BOOKING_HTTP_NOT_FOUND = 404
private const val BOOKING_HTTP_CONFLICT = 409
private const val BOOKING_VALIDATION_ERROR_CODE = "VALIDATION_ERROR"
private const val BOOKING_INVALID_RESPONSE_CODE = "INVALID_RESPONSE"

internal sealed interface BookingRawCallResult<out T> {
    data class Http<T>(val response: Response<T>) : BookingRawCallResult<T>

    data object NetworkFailure : BookingRawCallResult<Nothing>

    data object InvalidPayload : BookingRawCallResult<Nothing>
}

internal suspend fun <T> executeBookingRequest(call: suspend () -> Response<T>): BookingRawCallResult<T> = try {
    BookingRawCallResult.Http(call())
} catch (e: CancellationException) {
    throw e
} catch (_: IOException) {
    BookingRawCallResult.NetworkFailure
} catch (_: SerializationException) {
    BookingRawCallResult.InvalidPayload
} catch (_: IllegalArgumentException) {
    BookingRawCallResult.InvalidPayload
}

internal suspend fun readValidBookingTokenOrClear(tokenStore: TokenStore): String? {
    val rawToken = tokenStore.readToken() ?: return null
    val trimmed = rawToken.trim()
    if (trimmed.isEmpty() || !isSafeBookingHeaderToken(trimmed)) {
        tokenStore.clearToken()
        return null
    }
    return trimmed
}

internal fun bookingBearerHeader(token: String): String = "Bearer $token"

private fun isSafeBookingHeaderToken(token: String): Boolean = token.none { it == '\r' || it == '\n' || it == '\u0000' }

internal fun mapBookingHttpError(
    response: Response<*>,
    json: Json,
    allowNotFound: Boolean,
    defaultConflictMessage: String
): BookingResult<Nothing> {
    val statusCode = response.code()
    val rawBody = readRawBookingErrorBody(response)
    val decoded = decodeBookingErrorEnvelope(rawBody = rawBody, json = json)
    val fallbackError = if (decoded == null) {
        decodeFallbackBookingErrorEnvelope(rawBody = rawBody, json = json)
    } else {
        null
    }
    val rawCode = decoded?.error?.code ?: fallbackError?.error?.code
    val rawMessage = decoded?.error?.message ?: fallbackError?.error?.message
    val code = rawCode?.trim()?.takeIf { it.isNotEmpty() } ?: "HTTP_$statusCode"
    val message = rawMessage?.trim().orEmpty()
    val details = decoded?.error?.details

    return when (statusCode) {
        BOOKING_HTTP_UNAUTHORIZED -> BookingResult.Unauthorized
        BOOKING_HTTP_FORBIDDEN -> BookingResult.Forbidden(message = message, code = code)
        BOOKING_HTTP_NOT_FOUND -> {
            if (allowNotFound) {
                BookingResult.NotFound(message = message)
            } else {
                BookingResult.ApiError(
                    code = code,
                    message = message,
                    fieldErrors = extractBookingFieldErrors(details = details, fallbackMessage = message)
                )
            }
        }
        BOOKING_HTTP_CONFLICT -> BookingResult.Conflict(
            message = message.ifBlank { defaultConflictMessage },
            unavailableDates = extractBookingUnavailableDates(details = details),
            code = code
        )
        else -> BookingResult.ApiError(
            code = code,
            message = message,
            fieldErrors = extractBookingFieldErrors(details = details, fallbackMessage = message)
        )
    }
}

private fun decodeBookingErrorEnvelope(rawBody: String?, json: Json): BookingErrorEnvelopeDto? {
    if (rawBody.isNullOrBlank()) {
        return null
    }
    return try {
        json.decodeFromString<BookingErrorEnvelopeDto>(rawBody)
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }
}

// Preserve top-level code and message even if a future server error changes details shape.
private fun decodeFallbackBookingErrorEnvelope(rawBody: String?, json: Json): ErrorResponseDto? {
    if (rawBody.isNullOrBlank()) {
        return null
    }
    return try {
        json.decodeFromString<ErrorResponseDto>(rawBody)
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }
}

private fun extractBookingFieldErrors(details: BookingErrorDetailsDto?, fallbackMessage: String): Map<String, String> {
    if (details == null) {
        return emptyMap()
    }

    val errors = linkedMapOf<String, String>()
    details.issues?.forEach { issue ->
        val path = issue.path?.trim()
        val issueMessage = issue.message?.trim()
        if (!path.isNullOrEmpty() && !issueMessage.isNullOrEmpty() && !errors.containsKey(path)) {
            errors[path] = issueMessage
        }
    }

    val field = details.field?.trim()
    if (!field.isNullOrEmpty() && fallbackMessage.isNotEmpty() && !errors.containsKey(field)) {
        errors[field] = fallbackMessage
    }

    return errors
}

private fun extractBookingUnavailableDates(details: BookingErrorDetailsDto?): List<String> {
    val rawDates = details?.unavailableDates ?: return emptyList()
    val unique = linkedSetOf<String>()
    for (rawDate in rawDates) {
        val trimmed = rawDate.trim()
        if (trimmed.isNotEmpty()) {
            unique.add(trimmed)
        }
    }
    return unique.toList()
}

private fun readRawBookingErrorBody(response: Response<*>): String? = try {
    response.errorBody()?.use { it.string() }
} catch (_: IOException) {
    null
}

internal fun BookingListingSummaryDto.toBookingListingDomainOrNull(): BookingListingSummary? {
    val parsedPropertyType = PropertyType.fromWireValue(propertyType) ?: return null
    if (id.isBlank() || title.isBlank() || city.isBlank() || neighborhood.isBlank()) {
        return null
    }
    return BookingListingSummary(
        id = id,
        title = title,
        propertyType = parsedPropertyType,
        city = city,
        neighborhood = neighborhood,
        coverPhotoUrl = coverPhotoUrl?.trim()?.takeIf { it.isNotEmpty() }
    )
}

internal fun PublicListingHostDto.toBookingUserDomainOrNull(): PublicListingHost? {
    if (id.isBlank() || fullName.isBlank()) {
        return null
    }
    return PublicListingHost(
        id = id,
        fullName = fullName,
        avatarUrl = avatarUrl?.trim()?.takeIf { it.isNotEmpty() }
    )
}

internal fun hasValidCoreBookingFields(
    id: String,
    listingId: String,
    guestId: String,
    checkIn: String,
    checkOut: String,
    nights: Int,
    guestsCount: Int,
    nightlyPriceSnapshotCents: Long,
    cleaningFeeSnapshotCents: Long,
    totalPriceCents: Long,
    expiresAt: String,
    createdAt: String
): Boolean {
    if (
        id.isBlank() ||
        listingId.isBlank() ||
        guestId.isBlank() ||
        expiresAt.isBlank() ||
        createdAt.isBlank() ||
        !isValidIsoCalendarDate(checkIn) ||
        !isValidIsoCalendarDate(checkOut)
    ) {
        return false
    }

    val expectedNights = calculateStayNights(checkIn = checkIn, checkOut = checkOut) ?: return false
    if (nights != expectedNights || nights > MAX_STAY_NIGHTS) {
        return false
    }
    if (guestsCount !in MIN_SEARCH_GUESTS..MAX_SEARCH_GUESTS) {
        return false
    }

    val expectedQuote = calculateStayQuoteCents(
        nightlyPriceCents = nightlyPriceSnapshotCents,
        cleaningFeeCents = cleaningFeeSnapshotCents,
        nights = nights
    ) ?: return false

    return expectedQuote.second == totalPriceCents
}

// Reject path traversal or delimiter characters before interpolating into URL path segments.
internal fun sanitizeBookingPathId(rawId: String): String? {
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

internal fun invalidBookingIdError(): BookingResult.ApiError = BookingResult.ApiError(
    code = BOOKING_VALIDATION_ERROR_CODE,
    message = "Booking ID is invalid."
)

internal fun invalidBookingResponseError(): BookingResult.ApiError = BookingResult.ApiError(
    code = BOOKING_INVALID_RESPONSE_CODE,
    message = ""
)
