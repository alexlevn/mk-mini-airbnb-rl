package com.miniairbnb.app.data

import com.miniairbnb.app.domain.DEFAULT_NOTIFICATIONS_LIMIT
import com.miniairbnb.app.domain.MAX_NOTIFICATIONS_LIMIT
import com.miniairbnb.app.domain.MIN_NOTIFICATIONS_LIMIT
import com.miniairbnb.app.domain.MarkAllNotificationsReadResult
import com.miniairbnb.app.domain.MarkNotificationReadResult
import com.miniairbnb.app.domain.NotificationItem
import com.miniairbnb.app.domain.NotificationReferenceType
import com.miniairbnb.app.domain.NotificationResult
import com.miniairbnb.app.domain.NotificationTargetRole
import com.miniairbnb.app.domain.NotificationType
import com.miniairbnb.app.domain.NotificationsPage
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import retrofit2.Response

interface NotificationRepository {
    suspend fun fetchNotifications(
        unreadOnly: Boolean = false,
        limit: Int = DEFAULT_NOTIFICATIONS_LIMIT
    ): NotificationResult<NotificationsPage>

    suspend fun fetchUnreadCount(): NotificationResult<Int>

    suspend fun markNotificationRead(notificationId: String): NotificationResult<MarkNotificationReadResult>

    suspend fun markAllNotificationsRead(): NotificationResult<MarkAllNotificationsReadResult>
}

class RemoteNotificationRepository(
    private val api: NotificationApi,
    private val tokenStore: TokenStore,
    private val json: Json
) : NotificationRepository {
    override suspend fun fetchNotifications(unreadOnly: Boolean, limit: Int): NotificationResult<NotificationsPage> {
        val token = readValidNotificationTokenOrClear(tokenStore) ?: return NotificationResult.Unauthorized
        if (limit !in MIN_NOTIFICATIONS_LIMIT..MAX_NOTIFICATIONS_LIMIT) {
            return NotificationResult.ApiError(
                statusCode = HTTP_BAD_REQUEST,
                code = NOTIFICATION_VALIDATION_ERROR_CODE,
                message = "Limit must be between $MIN_NOTIFICATIONS_LIMIT and $MAX_NOTIFICATIONS_LIMIT."
            )
        }

        return when (
            val call = executeNotificationRequest {
                api.listNotifications(
                    authorization = notificationBearerHeader(token),
                    unreadOnly = unreadOnly,
                    limit = limit
                )
            }
        ) {
            NotificationRawCallResult.NetworkFailure -> NotificationResult.NetworkError()
            NotificationRawCallResult.InvalidPayload -> invalidNotificationResponseError()
            is NotificationRawCallResult.Http -> handleListNotificationsResponse(call.response)
        }
    }

    override suspend fun fetchUnreadCount(): NotificationResult<Int> {
        val token = readValidNotificationTokenOrClear(tokenStore) ?: return NotificationResult.Unauthorized

        return when (
            val call = executeNotificationRequest {
                api.getUnreadNotificationCount(authorization = notificationBearerHeader(token))
            }
        ) {
            NotificationRawCallResult.NetworkFailure -> NotificationResult.NetworkError()
            NotificationRawCallResult.InvalidPayload -> invalidNotificationResponseError()
            is NotificationRawCallResult.Http -> handleUnreadCountResponse(call.response)
        }
    }

    override suspend fun markNotificationRead(notificationId: String): NotificationResult<MarkNotificationReadResult> {
        val token = readValidNotificationTokenOrClear(tokenStore) ?: return NotificationResult.Unauthorized
        val trimmedId = sanitizeNotificationPathId(notificationId) ?: return invalidNotificationIdError()

        return when (
            val call = executeNotificationRequest {
                api.markNotificationRead(
                    authorization = notificationBearerHeader(token),
                    notificationId = trimmedId
                )
            }
        ) {
            NotificationRawCallResult.NetworkFailure -> NotificationResult.NetworkError()
            NotificationRawCallResult.InvalidPayload -> invalidNotificationResponseError()
            is NotificationRawCallResult.Http -> handleMarkReadResponse(call.response)
        }
    }

    override suspend fun markAllNotificationsRead(): NotificationResult<MarkAllNotificationsReadResult> {
        val token = readValidNotificationTokenOrClear(tokenStore) ?: return NotificationResult.Unauthorized

        return when (
            val call = executeNotificationRequest {
                api.markAllNotificationsRead(authorization = notificationBearerHeader(token))
            }
        ) {
            NotificationRawCallResult.NetworkFailure -> NotificationResult.NetworkError()
            NotificationRawCallResult.InvalidPayload -> invalidNotificationResponseError()
            is NotificationRawCallResult.Http -> handleMarkAllReadResponse(call.response)
        }
    }

    private fun handleListNotificationsResponse(
        response: Response<NotificationsListResponseDto>
    ): NotificationResult<NotificationsPage> {
        if (response.code() == HTTP_OK) {
            val payload = response.body()
                ?: return invalidNotificationResponseError(statusCode = response.code())
            if (payload.unreadCount < 0) {
                return invalidNotificationResponseError(statusCode = response.code())
            }
            val items = payload.notifications.map { dto ->
                dto.toDomainOrNull() ?: return invalidNotificationResponseError(statusCode = response.code())
            }
            return NotificationResult.Success(
                NotificationsPage(
                    notifications = items,
                    unreadCount = payload.unreadCount
                )
            )
        }
        return mapNotificationHttpError(response = response, json = json)
    }

    private fun handleUnreadCountResponse(
        response: Response<UnreadNotificationCountResponseDto>
    ): NotificationResult<Int> {
        if (response.code() == HTTP_OK) {
            val payload = response.body()
                ?: return invalidNotificationResponseError(statusCode = response.code())
            if (payload.unreadCount < 0) {
                return invalidNotificationResponseError(statusCode = response.code())
            }
            return NotificationResult.Success(payload.unreadCount)
        }
        return mapNotificationHttpError(response = response, json = json)
    }

    private fun handleMarkReadResponse(
        response: Response<MarkNotificationReadResponseDto>
    ): NotificationResult<MarkNotificationReadResult> {
        if (response.code() == HTTP_OK) {
            val payload = response.body()
                ?: return invalidNotificationResponseError(statusCode = response.code())
            if (payload.unreadCount < 0) {
                return invalidNotificationResponseError(statusCode = response.code())
            }
            val notification = payload.notification.toDomainOrNull()
                ?: return invalidNotificationResponseError(statusCode = response.code())
            return NotificationResult.Success(
                MarkNotificationReadResult(
                    notification = notification,
                    unreadCount = payload.unreadCount
                )
            )
        }
        return mapNotificationHttpError(response = response, json = json)
    }

    private fun handleMarkAllReadResponse(
        response: Response<MarkAllNotificationsReadResponseDto>
    ): NotificationResult<MarkAllNotificationsReadResult> {
        if (response.code() == HTTP_OK) {
            val payload = response.body()
                ?: return invalidNotificationResponseError(statusCode = response.code())
            if (payload.markedCount < 0 || payload.unreadCount < 0 || payload.readAt.isBlank()) {
                return invalidNotificationResponseError(statusCode = response.code())
            }
            return NotificationResult.Success(
                MarkAllNotificationsReadResult(
                    markedCount = payload.markedCount,
                    unreadCount = payload.unreadCount,
                    readAt = payload.readAt
                )
            )
        }
        return mapNotificationHttpError(response = response, json = json)
    }
}

private const val HTTP_OK = 200
private const val HTTP_BAD_REQUEST = 400
private const val HTTP_UNAUTHORIZED = 401
private const val NOTIFICATION_VALIDATION_ERROR_CODE = "VALIDATION_ERROR"
private const val NOTIFICATION_INVALID_RESPONSE_CODE = "INVALID_RESPONSE"

private sealed interface NotificationRawCallResult<out T> {
    data class Http<T>(val response: Response<T>) : NotificationRawCallResult<T>

    data object NetworkFailure : NotificationRawCallResult<Nothing>

    data object InvalidPayload : NotificationRawCallResult<Nothing>
}

// Preserve code and message even if a server error returns a non-object details field.
@Serializable
private data class NotificationMinimalErrorDetailDto(
    @SerialName("code")
    val code: String,
    @SerialName("message")
    val message: String
)

@Serializable
private data class NotificationMinimalErrorEnvelopeDto(
    @SerialName("error")
    val error: NotificationMinimalErrorDetailDto
)

private suspend fun <T> executeNotificationRequest(call: suspend () -> Response<T>): NotificationRawCallResult<T> =
    try {
        NotificationRawCallResult.Http(call())
    } catch (e: CancellationException) {
        throw e
    } catch (_: IOException) {
        NotificationRawCallResult.NetworkFailure
    } catch (_: SerializationException) {
        NotificationRawCallResult.InvalidPayload
    } catch (_: IllegalArgumentException) {
        NotificationRawCallResult.InvalidPayload
    }

private suspend fun readValidNotificationTokenOrClear(tokenStore: TokenStore): String? {
    val rawToken = tokenStore.readToken() ?: return null
    val trimmed = rawToken.trim()
    if (trimmed.isEmpty() || !isSafeNotificationHeaderToken(trimmed)) {
        tokenStore.clearToken()
        return null
    }
    return trimmed
}

private fun notificationBearerHeader(token: String): String = "Bearer $token"

private fun isSafeNotificationHeaderToken(token: String): Boolean =
    token.none { it == '\r' || it == '\n' || it == '\u0000' }

private fun mapNotificationHttpError(response: Response<*>, json: Json): NotificationResult<Nothing> {
    val statusCode = response.code()
    if (statusCode == HTTP_UNAUTHORIZED) {
        return NotificationResult.Unauthorized
    }

    val rawBody = readRawNotificationErrorBody(response)
    val decoded = decodeNotificationErrorEnvelope(rawBody = rawBody, json = json)
    val fallback = if (decoded == null) {
        decodeMinimalNotificationErrorEnvelope(rawBody = rawBody, json = json)
    } else {
        null
    }
    val rawCode = decoded?.error?.code ?: fallback?.error?.code
    val rawMessage = decoded?.error?.message ?: fallback?.error?.message
    val code = rawCode?.trim()?.takeIf { it.isNotEmpty() } ?: "HTTP_$statusCode"
    val message = rawMessage?.trim().orEmpty()

    return NotificationResult.ApiError(
        statusCode = statusCode,
        code = code,
        message = message
    )
}

private fun decodeNotificationErrorEnvelope(rawBody: String?, json: Json): ErrorResponseDto? {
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

private fun decodeMinimalNotificationErrorEnvelope(rawBody: String?, json: Json): NotificationMinimalErrorEnvelopeDto? {
    if (rawBody.isNullOrBlank()) {
        return null
    }
    return try {
        json.decodeFromString<NotificationMinimalErrorEnvelopeDto>(rawBody)
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }
}

private fun readRawNotificationErrorBody(response: Response<*>): String? = try {
    response.errorBody()?.use { it.string() }
} catch (_: IOException) {
    null
}

private fun NotificationItemDto.toDomainOrNull(): NotificationItem? {
    val parsedType = NotificationType.fromWireValue(type) ?: return null
    val parsedReferenceType = NotificationReferenceType.fromWireValue(referenceType) ?: return null
    val parsedTargetRole = if (targetRole == null) {
        null
    } else {
        NotificationTargetRole.fromWireValue(targetRole) ?: return null
    }

    if (
        id.isBlank() ||
        userId.isBlank() ||
        title.isBlank() ||
        body.isBlank() ||
        referenceId.isBlank() ||
        createdAt.isBlank() ||
        (readAt != null && readAt.isBlank())
    ) {
        return null
    }

    return NotificationItem(
        id = id,
        userId = userId,
        type = parsedType,
        title = title,
        body = body,
        referenceType = parsedReferenceType,
        referenceId = referenceId,
        targetRole = parsedTargetRole,
        readAt = readAt?.trim()?.takeIf { it.isNotEmpty() },
        createdAt = createdAt
    )
}

// Reject path traversal or delimiter characters before interpolating into URL path segments.
private fun sanitizeNotificationPathId(rawId: String): String? {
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

private fun invalidNotificationIdError(): NotificationResult.ApiError = NotificationResult.ApiError(
    statusCode = HTTP_BAD_REQUEST,
    code = NOTIFICATION_VALIDATION_ERROR_CODE,
    message = "Notification ID is invalid."
)

private fun invalidNotificationResponseError(statusCode: Int = 0): NotificationResult.ApiError =
    NotificationResult.ApiError(
        statusCode = statusCode,
        code = NOTIFICATION_INVALID_RESPONSE_CODE,
        message = ""
    )
