package com.miniairbnb.app.data

import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.BookingStatus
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

    suspend fun fetchGuestTrips(): BookingResult<List<GuestBookingSummary>>

    suspend fun fetchGuestBookingDetail(bookingId: String): BookingResult<GuestBookingDetail>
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
        val token = readValidTokenOrClear() ?: return BookingResult.Unauthorized
        val body = CreateBookingRequestDto(
            listingId = request.listingId.trim(),
            checkIn = request.checkIn.trim(),
            checkOut = request.checkOut.trim(),
            guestsCount = request.guestsCount,
            guestNote = normalizeGuestNote(request.guestNote)
        )

        return when (
            val call = executeRequest {
                api.createBookingRequest(
                    authorization = bearerHeader(token),
                    body = body
                )
            }
        ) {
            RawCallResult.NetworkFailure -> BookingResult.NetworkError()
            RawCallResult.InvalidPayload -> invalidResponseError()
            is RawCallResult.Http -> handleCreateBookingResponse(call.response)
        }
    }

    override suspend fun fetchGuestTrips(): BookingResult<List<GuestBookingSummary>> {
        val token = readValidTokenOrClear() ?: return BookingResult.Unauthorized

        return when (
            val call = executeRequest {
                api.listGuestTrips(authorization = bearerHeader(token))
            }
        ) {
            RawCallResult.NetworkFailure -> BookingResult.NetworkError()
            RawCallResult.InvalidPayload -> invalidResponseError()
            is RawCallResult.Http -> handleGuestTripsResponse(call.response)
        }
    }

    override suspend fun fetchGuestBookingDetail(bookingId: String): BookingResult<GuestBookingDetail> {
        val token = readValidTokenOrClear() ?: return BookingResult.Unauthorized
        val trimmedId = sanitizePathId(bookingId) ?: return invalidBookingIdError()

        return when (
            val call = executeRequest {
                api.getGuestBookingDetail(
                    authorization = bearerHeader(token),
                    bookingId = trimmedId
                )
            }
        ) {
            RawCallResult.NetworkFailure -> BookingResult.NetworkError()
            RawCallResult.InvalidPayload -> invalidResponseError()
            is RawCallResult.Http -> handleBookingDetailResponse(call.response)
        }
    }

    private fun handleCreateBookingResponse(
        response: Response<BookingRequestResponseDto>
    ): BookingResult<GuestBookingDetail> {
        if (response.code() == HTTP_CREATED) {
            val mapped = response.body()?.booking?.toDomainOrNull() ?: return invalidResponseError()
            return BookingResult.Success(mapped)
        }
        return mapHttpError(response = response, allowNotFound = true)
    }

    private fun handleGuestTripsResponse(
        response: Response<GuestTripsResponseDto>
    ): BookingResult<List<GuestBookingSummary>> {
        if (response.code() == HTTP_OK) {
            val dtoList = response.body()?.trips ?: return invalidResponseError()
            val mapped = dtoList.map { dto -> dto.toDomainOrNull() ?: return invalidResponseError() }
            return BookingResult.Success(mapped)
        }
        // Collection trips route does not define 404 NotFound; surface unexpected 404s as ApiError.
        return mapHttpError(response = response, allowNotFound = false)
    }

    private fun handleBookingDetailResponse(
        response: Response<BookingRequestResponseDto>
    ): BookingResult<GuestBookingDetail> {
        if (response.code() == HTTP_OK) {
            val mapped = response.body()?.booking?.toDomainOrNull() ?: return invalidResponseError()
            return BookingResult.Success(mapped)
        }
        return mapHttpError(response = response, allowNotFound = true)
    }

    private fun mapHttpError(response: Response<*>, allowNotFound: Boolean): BookingResult<Nothing> {
        val statusCode = response.code()
        val rawBody = readRawErrorBody(response)
        val decoded = decodeErrorEnvelope(rawBody)
        val fallbackError = if (decoded == null) decodeFallbackErrorEnvelope(rawBody) else null
        val rawCode = decoded?.error?.code ?: fallbackError?.error?.code
        val rawMessage = decoded?.error?.message ?: fallbackError?.error?.message
        val code = rawCode?.trim()?.takeIf { it.isNotEmpty() } ?: "HTTP_$statusCode"
        val message = rawMessage?.trim().orEmpty()
        val details = decoded?.error?.details

        return when (statusCode) {
            HTTP_UNAUTHORIZED -> BookingResult.Unauthorized
            HTTP_FORBIDDEN -> BookingResult.Forbidden(message = message, code = code)
            HTTP_NOT_FOUND -> {
                if (allowNotFound) {
                    BookingResult.NotFound(message = message)
                } else {
                    BookingResult.ApiError(
                        code = code,
                        message = message,
                        fieldErrors = extractFieldErrors(details = details, fallbackMessage = message)
                    )
                }
            }
            HTTP_CONFLICT -> BookingResult.Conflict(
                message = message.ifBlank { DEFAULT_CONFLICT_MESSAGE },
                unavailableDates = extractUnavailableDates(details = details)
            )
            else -> BookingResult.ApiError(
                code = code,
                message = message,
                fieldErrors = extractFieldErrors(details = details, fallbackMessage = message)
            )
        }
    }

    private fun decodeErrorEnvelope(rawBody: String?): BookingErrorEnvelopeDto? {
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
    private fun decodeFallbackErrorEnvelope(rawBody: String?): ErrorResponseDto? {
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

    private fun extractFieldErrors(details: BookingErrorDetailsDto?, fallbackMessage: String): Map<String, String> {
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

    private fun extractUnavailableDates(details: BookingErrorDetailsDto?): List<String> {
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

    private suspend fun readValidTokenOrClear(): String? {
        val rawToken = tokenStore.readToken() ?: return null
        val trimmed = rawToken.trim()
        if (trimmed.isEmpty() || !isSafeHeaderToken(trimmed)) {
            tokenStore.clearToken()
            return null
        }
        return trimmed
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

    private fun BookingListingSummaryDto.toDomainOrNull(): BookingListingSummary? {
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

    private fun GuestBookingSummaryDto.toDomainOrNull(): GuestBookingSummary? {
        val parsedPolicy = CancellationPolicy.fromWireValue(cancellationPolicySnapshot) ?: return null
        val parsedStatus = BookingStatus.fromApiValue(status) ?: return null
        val parsedListing = listing.toDomainOrNull() ?: return null
        val parsedHost = host.toDomainOrNull() ?: return null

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
            host = parsedHost
        )
    }

    private fun GuestBookingDetailDto.toDomainOrNull(): GuestBookingDetail? {
        val parsedPolicy = CancellationPolicy.fromWireValue(cancellationPolicySnapshot) ?: return null
        val parsedStatus = BookingStatus.fromApiValue(status) ?: return null
        val parsedListing = listing.toDomainOrNull() ?: return null
        val parsedHost = host.toDomainOrNull() ?: return null
        val parsedPenaltyType = cancelPenaltyType?.let { CancelPenaltyType.fromApiValue(it) ?: return null }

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
            updatedAt = updatedAt
        )
    }

    private fun hasValidCoreBookingFields(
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

    private fun bearerHeader(token: String): String = "Bearer $token"

    private fun isSafeHeaderToken(token: String): Boolean = token.none { it == '\r' || it == '\n' || it == '\u0000' }

    private fun invalidBookingIdError(): BookingResult.ApiError = BookingResult.ApiError(
        code = VALIDATION_ERROR_CODE,
        message = "Booking ID is invalid."
    )

    private fun invalidResponseError(): BookingResult.ApiError = BookingResult.ApiError(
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
        const val HTTP_CREATED = 201
        const val HTTP_UNAUTHORIZED = 401
        const val HTTP_FORBIDDEN = 403
        const val HTTP_NOT_FOUND = 404
        const val HTTP_CONFLICT = 409
        const val VALIDATION_ERROR_CODE = "VALIDATION_ERROR"
        const val INVALID_RESPONSE_CODE = "INVALID_RESPONSE"
        const val DEFAULT_CONFLICT_MESSAGE = "Selected dates are no longer available."
    }
}
