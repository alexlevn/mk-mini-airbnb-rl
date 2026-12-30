package com.miniairbnb.app.data

import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.ConversationBookingSummary
import com.miniairbnb.app.domain.ConversationDetail
import com.miniairbnb.app.domain.ConversationLastMessage
import com.miniairbnb.app.domain.ConversationMessage
import com.miniairbnb.app.domain.ConversationParticipant
import com.miniairbnb.app.domain.ConversationResult
import com.miniairbnb.app.domain.ConversationRole
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.CreateOrOpenConversationRequest
import com.miniairbnb.app.domain.MarkConversationReadResult
import com.miniairbnb.app.domain.SendMessageResult
import com.miniairbnb.app.domain.isValidIsoCalendarDate
import com.miniairbnb.app.domain.resolveMediaUrl as resolveDomainMediaUrl
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import retrofit2.Response

interface ConversationRepository {
    fun resolveMediaUrl(path: String?): String?

    suspend fun createOrOpenConversation(
        listingId: String? = null,
        bookingId: String? = null
    ): ConversationResult<ConversationSummary>

    suspend fun fetchConversations(): ConversationResult<List<ConversationSummary>>

    suspend fun fetchConversationDetail(conversationId: String): ConversationResult<ConversationDetail>

    suspend fun sendMessage(conversationId: String, body: String): ConversationResult<SendMessageResult>

    suspend fun markConversationRead(conversationId: String): ConversationResult<MarkConversationReadResult>
}

suspend fun ConversationRepository.createOrOpenConversation(
    request: CreateOrOpenConversationRequest
): ConversationResult<ConversationSummary> = createOrOpenConversation(
    listingId = request.listingId,
    bookingId = request.bookingId
)

class RemoteConversationRepository(
    private val api: ConversationApi,
    private val tokenStore: TokenStore,
    private val json: Json,
    private val apiBaseUrl: String
) : ConversationRepository {
    override fun resolveMediaUrl(path: String?): String? =
        path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

    override suspend fun createOrOpenConversation(
        listingId: String?,
        bookingId: String?
    ): ConversationResult<ConversationSummary> {
        val token = readValidConversationTokenOrClear(tokenStore) ?: return ConversationResult.Unauthorized
        val normalizedListingId = listingId?.trim()?.takeIf { it.isNotEmpty() }
        val normalizedBookingId = bookingId?.trim()?.takeIf { it.isNotEmpty() }
        if (normalizedListingId == null && normalizedBookingId == null) {
            return ConversationResult.ApiError(
                statusCode = HTTP_BAD_REQUEST,
                code = CONVERSATION_VALIDATION_ERROR_CODE,
                message = "Either listing_id or booking_id is required."
            )
        }

        val requestDto = CreateOrOpenConversationRequestDto(
            listingId = normalizedListingId,
            bookingId = normalizedBookingId
        )

        return when (
            val call = executeConversationRequest {
                api.createOrOpenConversation(
                    authorization = conversationBearerHeader(token),
                    body = requestDto
                )
            }
        ) {
            ConversationRawCallResult.NetworkFailure -> ConversationResult.NetworkError()
            ConversationRawCallResult.InvalidPayload -> invalidConversationResponseError()
            is ConversationRawCallResult.Http -> handleCreateOrOpenResponse(call.response)
        }
    }

    override suspend fun fetchConversations(): ConversationResult<List<ConversationSummary>> {
        val token = readValidConversationTokenOrClear(tokenStore) ?: return ConversationResult.Unauthorized

        return when (
            val call = executeConversationRequest {
                api.listConversations(authorization = conversationBearerHeader(token))
            }
        ) {
            ConversationRawCallResult.NetworkFailure -> ConversationResult.NetworkError()
            ConversationRawCallResult.InvalidPayload -> invalidConversationResponseError()
            is ConversationRawCallResult.Http -> handleListConversationsResponse(call.response)
        }
    }

    override suspend fun fetchConversationDetail(conversationId: String): ConversationResult<ConversationDetail> {
        val token = readValidConversationTokenOrClear(tokenStore) ?: return ConversationResult.Unauthorized
        val trimmedId = sanitizeConversationPathId(conversationId) ?: return invalidConversationIdError()

        return when (
            val call = executeConversationRequest {
                api.getConversationDetail(
                    authorization = conversationBearerHeader(token),
                    conversationId = trimmedId
                )
            }
        ) {
            ConversationRawCallResult.NetworkFailure -> ConversationResult.NetworkError()
            ConversationRawCallResult.InvalidPayload -> invalidConversationResponseError()
            is ConversationRawCallResult.Http -> handleConversationDetailResponse(call.response)
        }
    }

    override suspend fun sendMessage(conversationId: String, body: String): ConversationResult<SendMessageResult> {
        val token = readValidConversationTokenOrClear(tokenStore) ?: return ConversationResult.Unauthorized
        val trimmedId = sanitizeConversationPathId(conversationId) ?: return invalidConversationIdError()
        val requestDto = SendConversationMessageRequestDto(body = body)

        return when (
            val call = executeConversationRequest {
                api.sendConversationMessage(
                    authorization = conversationBearerHeader(token),
                    conversationId = trimmedId,
                    body = requestDto
                )
            }
        ) {
            ConversationRawCallResult.NetworkFailure -> ConversationResult.NetworkError()
            ConversationRawCallResult.InvalidPayload -> invalidConversationResponseError()
            is ConversationRawCallResult.Http -> handleSendMessageResponse(call.response)
        }
    }

    override suspend fun markConversationRead(conversationId: String): ConversationResult<MarkConversationReadResult> {
        val token = readValidConversationTokenOrClear(tokenStore) ?: return ConversationResult.Unauthorized
        val trimmedId = sanitizeConversationPathId(conversationId) ?: return invalidConversationIdError()

        return when (
            val call = executeConversationRequest {
                api.markConversationRead(
                    authorization = conversationBearerHeader(token),
                    conversationId = trimmedId
                )
            }
        ) {
            ConversationRawCallResult.NetworkFailure -> ConversationResult.NetworkError()
            ConversationRawCallResult.InvalidPayload -> invalidConversationResponseError()
            is ConversationRawCallResult.Http -> handleMarkReadResponse(call.response)
        }
    }

    private fun handleCreateOrOpenResponse(
        response: Response<ConversationResponseDto>
    ): ConversationResult<ConversationSummary> {
        if (response.code() == HTTP_OK || response.code() == HTTP_CREATED) {
            val mapped = response.body()?.conversation?.toDomainOrNull()
                ?: return invalidConversationResponseError(statusCode = response.code())
            return ConversationResult.Success(mapped)
        }
        return mapConversationHttpError(response = response, json = json)
    }

    private fun handleListConversationsResponse(
        response: Response<ConversationsListResponseDto>
    ): ConversationResult<List<ConversationSummary>> {
        if (response.code() == HTTP_OK) {
            val dtoList = response.body()?.conversations
                ?: return invalidConversationResponseError(statusCode = response.code())
            val mapped = dtoList.map { dto ->
                dto.toDomainOrNull() ?: return invalidConversationResponseError(statusCode = response.code())
            }
            return ConversationResult.Success(mapped)
        }
        return mapConversationHttpError(response = response, json = json)
    }

    private fun handleConversationDetailResponse(
        response: Response<ConversationDetailResponseDto>
    ): ConversationResult<ConversationDetail> {
        if (response.code() == HTTP_OK) {
            val payload = response.body()
                ?: return invalidConversationResponseError(statusCode = response.code())
            val conversation = payload.conversation.toDomainOrNull()
                ?: return invalidConversationResponseError(statusCode = response.code())
            val messages = payload.messages.map { dto ->
                dto.toDomainOrNull() ?: return invalidConversationResponseError(statusCode = response.code())
            }
            return ConversationResult.Success(
                ConversationDetail(
                    conversation = conversation,
                    messages = messages
                )
            )
        }
        return mapConversationHttpError(response = response, json = json)
    }

    private fun handleSendMessageResponse(
        response: Response<SendConversationMessageResponseDto>
    ): ConversationResult<SendMessageResult> {
        if (response.code() == HTTP_CREATED) {
            val payload = response.body()
                ?: return invalidConversationResponseError(statusCode = response.code())
            val message = payload.message.toDomainOrNull()
                ?: return invalidConversationResponseError(statusCode = response.code())
            val conversation = payload.conversation.toDomainOrNull()
                ?: return invalidConversationResponseError(statusCode = response.code())
            return ConversationResult.Success(
                SendMessageResult(
                    message = message,
                    conversation = conversation
                )
            )
        }
        return mapConversationHttpError(response = response, json = json)
    }

    private fun handleMarkReadResponse(
        response: Response<MarkConversationReadResponseDto>
    ): ConversationResult<MarkConversationReadResult> {
        if (response.code() == HTTP_OK) {
            val mapped = response.body()?.toDomainOrNull()
                ?: return invalidConversationResponseError(statusCode = response.code())
            return ConversationResult.Success(mapped)
        }
        return mapConversationHttpError(response = response, json = json)
    }
}

private const val HTTP_OK = 200
private const val HTTP_CREATED = 201
private const val HTTP_BAD_REQUEST = 400
private const val HTTP_UNAUTHORIZED = 401
private const val CONVERSATION_VALIDATION_ERROR_CODE = "VALIDATION_ERROR"
private const val CONVERSATION_INVALID_RESPONSE_CODE = "INVALID_RESPONSE"

private sealed interface ConversationRawCallResult<out T> {
    data class Http<T>(val response: Response<T>) : ConversationRawCallResult<T>

    data object NetworkFailure : ConversationRawCallResult<Nothing>

    data object InvalidPayload : ConversationRawCallResult<Nothing>
}

private suspend fun <T> executeConversationRequest(call: suspend () -> Response<T>): ConversationRawCallResult<T> =
    try {
        ConversationRawCallResult.Http(call())
    } catch (e: CancellationException) {
        throw e
    } catch (_: IOException) {
        ConversationRawCallResult.NetworkFailure
    } catch (_: SerializationException) {
        ConversationRawCallResult.InvalidPayload
    } catch (_: IllegalArgumentException) {
        ConversationRawCallResult.InvalidPayload
    }

private suspend fun readValidConversationTokenOrClear(tokenStore: TokenStore): String? {
    val rawToken = tokenStore.readToken() ?: return null
    val trimmed = rawToken.trim()
    if (trimmed.isEmpty() || !isSafeConversationHeaderToken(trimmed)) {
        tokenStore.clearToken()
        return null
    }
    return trimmed
}

private fun conversationBearerHeader(token: String): String = "Bearer $token"

private fun isSafeConversationHeaderToken(token: String): Boolean =
    token.none { it == '\r' || it == '\n' || it == '\u0000' }

private fun mapConversationHttpError(response: Response<*>, json: Json): ConversationResult<Nothing> {
    val statusCode = response.code()
    if (statusCode == HTTP_UNAUTHORIZED) {
        return ConversationResult.Unauthorized
    }

    val rawBody = readRawConversationErrorBody(response)
    val decoded = decodeConversationErrorEnvelope(rawBody = rawBody, json = json)
    val fallbackError = if (decoded == null) {
        decodeFallbackConversationErrorEnvelope(rawBody = rawBody, json = json)
    } else {
        null
    }
    val rawCode = decoded?.error?.code ?: fallbackError?.error?.code
    val rawMessage = decoded?.error?.message ?: fallbackError?.error?.message
    val code = rawCode?.trim()?.takeIf { it.isNotEmpty() } ?: "HTTP_$statusCode"
    val message = rawMessage?.trim().orEmpty()
    val fieldErrors = extractConversationFieldErrors(
        details = decoded?.error?.details,
        fallbackMessage = message
    )

    return ConversationResult.ApiError(
        statusCode = statusCode,
        code = code,
        message = message,
        fieldErrors = fieldErrors
    )
}

private fun decodeConversationErrorEnvelope(rawBody: String?, json: Json): ConversationErrorEnvelopeDto? {
    if (rawBody.isNullOrBlank()) {
        return null
    }
    return try {
        json.decodeFromString<ConversationErrorEnvelopeDto>(rawBody)
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }
}

// Preserve top-level code and message even if a future server error changes details shape.
private fun decodeFallbackConversationErrorEnvelope(rawBody: String?, json: Json): ErrorResponseDto? {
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

private fun extractConversationFieldErrors(
    details: ConversationErrorDetailsDto?,
    fallbackMessage: String
): Map<String, String> {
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

private fun readRawConversationErrorBody(response: Response<*>): String? = try {
    response.errorBody()?.use { it.string() }
} catch (_: IOException) {
    null
}

private fun ConversationParticipantDto.toDomainOrNull(): ConversationParticipant? {
    if (id.isBlank() || fullName.isBlank()) {
        return null
    }
    return ConversationParticipant(
        id = id,
        fullName = fullName,
        avatarUrl = avatarUrl?.trim()?.takeIf { it.isNotEmpty() }
    )
}

private fun ConversationBookingSummaryDto.toDomainOrNull(): ConversationBookingSummary? {
    val parsedStatus = BookingStatus.fromApiValue(status) ?: return null
    if (
        id.isBlank() ||
        !isValidIsoCalendarDate(checkIn) ||
        !isValidIsoCalendarDate(checkOut) ||
        checkIn >= checkOut
    ) {
        return null
    }
    return ConversationBookingSummary(
        id = id,
        checkIn = checkIn,
        checkOut = checkOut,
        status = parsedStatus
    )
}

private fun ConversationLastMessageDto.toDomainOrNull(): ConversationLastMessage? {
    if (id.isBlank() || senderId.isBlank() || body.isBlank() || createdAt.isBlank()) {
        return null
    }
    return ConversationLastMessage(
        id = id,
        senderId = senderId,
        body = body,
        createdAt = createdAt
    )
}

private fun ConversationMessageDto.toDomainOrNull(): ConversationMessage? {
    if (
        id.isBlank() ||
        conversationId.isBlank() ||
        senderId.isBlank() ||
        body.isBlank() ||
        createdAt.isBlank() ||
        (readAt != null && readAt.isBlank())
    ) {
        return null
    }
    return ConversationMessage(
        id = id,
        conversationId = conversationId,
        senderId = senderId,
        body = body,
        readAt = readAt?.trim()?.takeIf { it.isNotEmpty() },
        createdAt = createdAt
    )
}

private fun ConversationSummaryDto.toDomainOrNull(): ConversationSummary? {
    val parsedRole = ConversationRole.fromApiValue(viewerRole) ?: return null
    val parsedListing = listing.toBookingListingDomainOrNull() ?: return null
    val parsedBooking = booking?.let { it.toDomainOrNull() ?: return null }
    val parsedCounterpart = counterpart.toDomainOrNull() ?: return null
    val parsedLastMessage = lastMessage?.let { it.toDomainOrNull() ?: return null }

    if (
        id.isBlank() ||
        listingId.isBlank() ||
        guestId.isBlank() ||
        hostId.isBlank() ||
        guestId == hostId ||
        unreadCount < 0 ||
        createdAt.isBlank() ||
        (bookingId != null && bookingId.isBlank()) ||
        (lastMessageAt != null && lastMessageAt.isBlank())
    ) {
        return null
    }

    val normalizedBookingId = bookingId?.trim()?.takeIf { it.isNotEmpty() }
    if (parsedBooking != null && normalizedBookingId != null && normalizedBookingId != parsedBooking.id) {
        return null
    }

    return ConversationSummary(
        id = id,
        listingId = listingId,
        bookingId = normalizedBookingId,
        guestId = guestId,
        hostId = hostId,
        viewerRole = parsedRole,
        listing = parsedListing,
        booking = parsedBooking,
        counterpart = parsedCounterpart,
        lastMessage = parsedLastMessage,
        unreadCount = unreadCount,
        lastMessageAt = lastMessageAt?.trim()?.takeIf { it.isNotEmpty() },
        createdAt = createdAt
    )
}

private fun MarkConversationReadResponseDto.toDomainOrNull(): MarkConversationReadResult? {
    if (conversationId.isBlank() || markedCount < 0 || readAt.isBlank()) {
        return null
    }
    return MarkConversationReadResult(
        conversationId = conversationId,
        markedCount = markedCount,
        readAt = readAt
    )
}

// Reject path traversal or delimiter characters before interpolating into URL path segments.
private fun sanitizeConversationPathId(rawId: String): String? {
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

private fun invalidConversationIdError(): ConversationResult.ApiError = ConversationResult.ApiError(
    statusCode = HTTP_BAD_REQUEST,
    code = CONVERSATION_VALIDATION_ERROR_CODE,
    message = "Conversation ID is invalid."
)

private fun invalidConversationResponseError(statusCode: Int = 0): ConversationResult.ApiError =
    ConversationResult.ApiError(
        statusCode = statusCode,
        code = CONVERSATION_INVALID_RESPONSE_CODE,
        message = ""
    )
