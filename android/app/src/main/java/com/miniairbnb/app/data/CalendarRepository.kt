package com.miniairbnb.app.data

import com.miniairbnb.app.domain.BlockDatesResult
import com.miniairbnb.app.domain.BlockedDateRecord
import com.miniairbnb.app.domain.CalendarDay
import com.miniairbnb.app.domain.CalendarDayStatus
import com.miniairbnb.app.domain.CalendarResult
import com.miniairbnb.app.domain.HostCalendarMonth
import com.miniairbnb.app.domain.UnblockDatesResult
import com.miniairbnb.app.domain.isValidCalendarMonth
import com.miniairbnb.app.domain.isValidIsoCalendarDate
import com.miniairbnb.app.domain.normalizeCalendarReason
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import retrofit2.Response

interface CalendarRepository {
    suspend fun fetchHostListingCalendar(listingId: String, month: String? = null): CalendarResult<HostCalendarMonth>

    suspend fun blockHostListingDates(
        listingId: String,
        startDate: String,
        endDate: String,
        reason: String? = null
    ): CalendarResult<BlockDatesResult>

    suspend fun unblockHostListingDates(
        listingId: String,
        startDate: String,
        endDate: String
    ): CalendarResult<UnblockDatesResult>
}

class RemoteCalendarRepository(
    private val api: CalendarApi,
    private val tokenStore: TokenStore,
    private val json: Json
) : CalendarRepository {
    override suspend fun fetchHostListingCalendar(
        listingId: String,
        month: String?
    ): CalendarResult<HostCalendarMonth> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()

        return when (
            val call = executeRequest {
                api.getHostListingCalendar(
                    authorization = bearerHeader(token),
                    listingId = listingId,
                    month = month
                )
            }
        ) {
            RawCallResult.NetworkFailure -> CalendarResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleCalendarMonthResponse(call.response)
        }
    }

    override suspend fun blockHostListingDates(
        listingId: String,
        startDate: String,
        endDate: String,
        reason: String?
    ): CalendarResult<BlockDatesResult> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()
        val body = BlockDatesRequestDto(
            startDate = startDate,
            endDate = endDate,
            reason = normalizeCalendarReason(reason)
        )

        return when (
            val call = executeRequest {
                api.blockHostListingDates(
                    authorization = bearerHeader(token),
                    listingId = listingId,
                    body = body
                )
            }
        ) {
            RawCallResult.NetworkFailure -> CalendarResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleBlockDatesResponse(call.response)
        }
    }

    override suspend fun unblockHostListingDates(
        listingId: String,
        startDate: String,
        endDate: String
    ): CalendarResult<UnblockDatesResult> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()

        return when (
            val call = executeRequest {
                api.unblockHostListingDates(
                    authorization = bearerHeader(token),
                    listingId = listingId,
                    startDate = startDate,
                    endDate = endDate
                )
            }
        ) {
            RawCallResult.NetworkFailure -> CalendarResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleUnblockDatesResponse(call.response)
        }
    }

    private fun handleCalendarMonthResponse(
        response: Response<HostCalendarMonthResponseDto>
    ): CalendarResult<HostCalendarMonth> {
        if (response.code() == HTTP_OK) {
            val mapped = response.body()?.toDomainOrNull()
                ?: return invalidResponseError(response.code())
            return CalendarResult.Success(mapped)
        }
        return parseErrorEnvelope(statusCode = response.code(), rawBody = readRawErrorBody(response))
    }

    private fun handleBlockDatesResponse(response: Response<BlockDatesResponseDto>): CalendarResult<BlockDatesResult> {
        if (response.code() == HTTP_OK) {
            val mapped = response.body()?.toDomainOrNull()
                ?: return invalidResponseError(response.code())
            return CalendarResult.Success(mapped)
        }
        return parseErrorEnvelope(statusCode = response.code(), rawBody = readRawErrorBody(response))
    }

    private fun handleUnblockDatesResponse(
        response: Response<UnblockDatesResponseDto>
    ): CalendarResult<UnblockDatesResult> {
        if (response.code() == HTTP_OK) {
            val mapped = response.body()?.toDomainOrNull()
                ?: return invalidResponseError(response.code())
            return CalendarResult.Success(mapped)
        }
        return parseErrorEnvelope(statusCode = response.code(), rawBody = readRawErrorBody(response))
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

    private fun parseErrorEnvelope(statusCode: Int, rawBody: String?): CalendarResult.ApiError {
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
                return CalendarResult.ApiError(
                    statusCode = statusCode,
                    code = decoded.error.code,
                    message = decoded.error.message,
                    fieldErrors = extractFieldErrors(details = details, fallbackMessage = decoded.error.message),
                    conflictingDates = extractConflictingDates(details = details)
                )
            }
        }

        return CalendarResult.ApiError(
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

    private fun extractConflictingDates(details: JsonObject?): List<String> {
        val rawArray = details?.get("conflicting_dates") as? JsonArray ?: return emptyList()
        val unique = linkedSetOf<String>()
        for (element in rawArray) {
            val value = (element as? JsonPrimitive)?.contentOrNull?.trim()
            if (!value.isNullOrEmpty()) {
                unique.add(value)
            }
        }
        return unique.toList()
    }

    private fun CalendarDayDto.toDomainOrNull(): CalendarDay? {
        if (!isValidIsoCalendarDate(date)) {
            return null
        }
        val parsedStatus = CalendarDayStatus.fromWireValue(status) ?: return null
        return CalendarDay(
            date = date,
            status = parsedStatus,
            reason = reason
        )
    }

    private fun BlockedDateRecordDto.toDomainOrNull(): BlockedDateRecord? {
        if (id.isBlank() || listingId.isBlank() || !isValidIsoCalendarDate(blockedDate) || createdAt.isBlank()) {
            return null
        }
        return BlockedDateRecord(
            id = id,
            listingId = listingId,
            blockedDate = blockedDate,
            reason = reason,
            createdAt = createdAt
        )
    }

    private fun HostCalendarMonthResponseDto.toDomainOrNull(): HostCalendarMonth? {
        if (listingId.isBlank() || !isValidCalendarMonth(month) || days.isEmpty()) {
            return null
        }
        val monthPrefix = "$month-"
        val parsedDays = days.map { dto ->
            val parsed = dto.toDomainOrNull() ?: return null
            if (!parsed.date.startsWith(monthPrefix)) {
                return null
            }
            parsed
        }
        return HostCalendarMonth(
            listingId = listingId,
            month = month,
            days = parsedDays
        )
    }

    private fun BlockDatesResponseDto.toDomainOrNull(): BlockDatesResult? {
        if (listingId.isBlank()) {
            return null
        }
        val parsedRecords = blockedDates.map { dto -> dto.toDomainOrNull() ?: return null }
        return BlockDatesResult(
            listingId = listingId,
            blockedDates = parsedRecords
        )
    }

    private fun UnblockDatesResponseDto.toDomainOrNull(): UnblockDatesResult? {
        if (listingId.isBlank()) {
            return null
        }
        if (unblockedDates.any { !isValidIsoCalendarDate(it) }) {
            return null
        }
        return UnblockDatesResult(
            listingId = listingId,
            unblockedDates = unblockedDates
        )
    }

    private fun bearerHeader(token: String): String = "Bearer $token"

    private fun isSafeHeaderToken(token: String): Boolean = token.none { it == '\r' || it == '\n' || it == '\u0000' }

    private fun unauthorizedError(): CalendarResult.ApiError = CalendarResult.ApiError(
        statusCode = HTTP_UNAUTHORIZED,
        code = UNAUTHORIZED_CODE,
        message = UNAUTHORIZED_MESSAGE
    )

    private fun invalidResponseError(statusCode: Int): CalendarResult.ApiError = CalendarResult.ApiError(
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
        const val HTTP_UNAUTHORIZED = 401
        const val UNAUTHORIZED_CODE = "UNAUTHORIZED"
        const val UNAUTHORIZED_MESSAGE = "Authentication is required."
        const val INVALID_RESPONSE_CODE = "INVALID_RESPONSE"
    }
}
