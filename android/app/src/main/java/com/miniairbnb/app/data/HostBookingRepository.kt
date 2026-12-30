package com.miniairbnb.app.data

import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.BookingStatusGroup
import com.miniairbnb.app.domain.CancelPenaltyType
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.ConfirmHostBookingOutcome
import com.miniairbnb.app.domain.HostBookingDetail
import com.miniairbnb.app.domain.normalizeDeclineReason
import com.miniairbnb.app.domain.resolveMediaUrl as resolveDomainMediaUrl
import kotlinx.serialization.json.Json
import retrofit2.Response

interface HostBookingRepository {
    fun resolveMediaUrl(path: String?): String?

    suspend fun fetchHostBookings(
        status: BookingStatus? = null,
        group: BookingStatusGroup? = null
    ): BookingResult<List<HostBookingDetail>>

    suspend fun fetchHostBookingDetail(bookingId: String): BookingResult<HostBookingDetail>

    suspend fun confirmHostBooking(bookingId: String): BookingResult<ConfirmHostBookingOutcome>

    suspend fun declineHostBooking(bookingId: String, reason: String? = null): BookingResult<HostBookingDetail>

    suspend fun cancelHostBooking(bookingId: String, reason: String): BookingResult<HostBookingDetail>
}

class RemoteHostBookingRepository(
    private val api: HostBookingApi,
    private val tokenStore: TokenStore,
    private val json: Json,
    private val apiBaseUrl: String
) : HostBookingRepository {
    override fun resolveMediaUrl(path: String?): String? =
        path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

    override suspend fun fetchHostBookings(
        status: BookingStatus?,
        group: BookingStatusGroup?
    ): BookingResult<List<HostBookingDetail>> {
        val token = readValidBookingTokenOrClear(tokenStore) ?: return BookingResult.Unauthorized

        return when (
            val call = executeBookingRequest {
                api.listHostBookings(
                    authorization = bookingBearerHeader(token),
                    status = status?.apiValue,
                    group = group?.apiValue
                )
            }
        ) {
            BookingRawCallResult.NetworkFailure -> BookingResult.NetworkError()
            BookingRawCallResult.InvalidPayload -> invalidBookingResponseError()
            is BookingRawCallResult.Http -> handleHostBookingsResponse(call.response)
        }
    }

    override suspend fun fetchHostBookingDetail(bookingId: String): BookingResult<HostBookingDetail> {
        val token = readValidBookingTokenOrClear(tokenStore) ?: return BookingResult.Unauthorized
        val trimmedId = sanitizeBookingPathId(bookingId) ?: return invalidBookingIdError()

        return when (
            val call = executeBookingRequest {
                api.getHostBookingDetail(
                    authorization = bookingBearerHeader(token),
                    bookingId = trimmedId
                )
            }
        ) {
            BookingRawCallResult.NetworkFailure -> BookingResult.NetworkError()
            BookingRawCallResult.InvalidPayload -> invalidBookingResponseError()
            is BookingRawCallResult.Http -> handleHostBookingResponse(call.response)
        }
    }

    override suspend fun confirmHostBooking(bookingId: String): BookingResult<ConfirmHostBookingOutcome> {
        val token = readValidBookingTokenOrClear(tokenStore) ?: return BookingResult.Unauthorized
        val trimmedId = sanitizeBookingPathId(bookingId) ?: return invalidBookingIdError()

        return when (
            val call = executeBookingRequest {
                api.confirmHostBooking(
                    authorization = bookingBearerHeader(token),
                    bookingId = trimmedId
                )
            }
        ) {
            BookingRawCallResult.NetworkFailure -> BookingResult.NetworkError()
            BookingRawCallResult.InvalidPayload -> invalidBookingResponseError()
            is BookingRawCallResult.Http -> handleConfirmResponse(call.response)
        }
    }

    override suspend fun declineHostBooking(bookingId: String, reason: String?): BookingResult<HostBookingDetail> {
        val token = readValidBookingTokenOrClear(tokenStore) ?: return BookingResult.Unauthorized
        val trimmedId = sanitizeBookingPathId(bookingId) ?: return invalidBookingIdError()
        val body = DeclineHostBookingRequestDto(
            hostDeclineReason = normalizeDeclineReason(reason)
        )

        return when (
            val call = executeBookingRequest {
                api.declineHostBooking(
                    authorization = bookingBearerHeader(token),
                    bookingId = trimmedId,
                    body = body
                )
            }
        ) {
            BookingRawCallResult.NetworkFailure -> BookingResult.NetworkError()
            BookingRawCallResult.InvalidPayload -> invalidBookingResponseError()
            is BookingRawCallResult.Http -> handleHostBookingResponse(call.response)
        }
    }

    override suspend fun cancelHostBooking(bookingId: String, reason: String): BookingResult<HostBookingDetail> {
        val token = readValidBookingTokenOrClear(tokenStore) ?: return BookingResult.Unauthorized
        val trimmedId = sanitizeBookingPathId(bookingId) ?: return invalidBookingIdError()
        val body = HostCancelBookingRequestDto(
            cancelReason = reason.trim()
        )

        return when (
            val call = executeBookingRequest {
                api.cancelHostBooking(
                    authorization = bookingBearerHeader(token),
                    bookingId = trimmedId,
                    body = body
                )
            }
        ) {
            BookingRawCallResult.NetworkFailure -> BookingResult.NetworkError()
            BookingRawCallResult.InvalidPayload -> invalidBookingResponseError()
            is BookingRawCallResult.Http -> handleHostBookingResponse(call.response)
        }
    }

    private fun handleHostBookingsResponse(
        response: Response<HostBookingsResponseDto>
    ): BookingResult<List<HostBookingDetail>> {
        if (response.code() == BOOKING_HTTP_OK) {
            val dtoList = response.body()?.bookings ?: return invalidBookingResponseError()
            val mapped = dtoList.map { dto -> dto.toDomainOrNull() ?: return invalidBookingResponseError() }
            return BookingResult.Success(mapped)
        }
        // Collection host bookings route does not define 404 NotFound; surface unexpected 404s as ApiError.
        return mapBookingHttpError(
            response = response,
            json = json,
            allowNotFound = false,
            defaultConflictMessage = DEFAULT_CONFLICT_MESSAGE
        )
    }

    private fun handleHostBookingResponse(
        response: Response<HostBookingResponseDto>
    ): BookingResult<HostBookingDetail> {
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

    private fun handleConfirmResponse(
        response: Response<ConfirmHostBookingResponseDto>
    ): BookingResult<ConfirmHostBookingOutcome> {
        if (response.code() == BOOKING_HTTP_OK) {
            val body = response.body() ?: return invalidBookingResponseError()
            if (body.autoDeclinedCount < 0) {
                return invalidBookingResponseError()
            }
            val mapped = body.booking.toDomainOrNull() ?: return invalidBookingResponseError()
            return BookingResult.Success(
                ConfirmHostBookingOutcome(
                    booking = mapped,
                    autoDeclinedCount = body.autoDeclinedCount
                )
            )
        }
        return mapBookingHttpError(
            response = response,
            json = json,
            allowNotFound = true,
            defaultConflictMessage = DEFAULT_CONFLICT_MESSAGE
        )
    }

    private fun HostBookingDetailDto.toDomainOrNull(): HostBookingDetail? {
        val parsedPolicy = CancellationPolicy.fromWireValue(cancellationPolicySnapshot) ?: return null
        val parsedStatus = BookingStatus.fromApiValue(status) ?: return null
        val parsedListing = listing.toBookingListingDomainOrNull() ?: return null
        val parsedGuest = guest.toBookingUserDomainOrNull() ?: return null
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

        return HostBookingDetail(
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
            guestNote = guestNote?.trim()?.takeIf { it.isNotEmpty() },
            hostDeclineReason = hostDeclineReason?.trim()?.takeIf { it.isNotEmpty() },
            cancelReason = cancelReason?.trim()?.takeIf { it.isNotEmpty() },
            cancelPenaltyType = parsedPenaltyType,
            cancelPenaltyCents = cancelPenaltyCents,
            expiresAt = expiresAt,
            confirmedAt = confirmedAt?.trim()?.takeIf { it.isNotEmpty() },
            cancelledAt = cancelledAt?.trim()?.takeIf { it.isNotEmpty() },
            createdAt = createdAt,
            updatedAt = updatedAt,
            listing = parsedListing,
            guest = parsedGuest
        )
    }

    private companion object {
        const val DEFAULT_CONFLICT_MESSAGE = "This booking request can no longer be updated."
    }
}
