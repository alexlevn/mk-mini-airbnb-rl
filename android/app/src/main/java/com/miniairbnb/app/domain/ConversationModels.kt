package com.miniairbnb.app.domain

const val MAX_MESSAGE_BODY_LENGTH = 2_000
const val CONVERSATION_POLL_INTERVAL_MS = 5_000L
const val DEFAULT_CONVERSATION_NETWORK_ERROR_MESSAGE =
    "Unable to connect. Check your connection and try again."

private const val HTTP_FORBIDDEN = 403
private const val HTTP_NOT_FOUND = 404

enum class ConversationRole(val apiValue: String, val displayLabel: String) {
    GUEST("guest", "As Guest"),
    HOST("host", "As Host");

    companion object {
        fun fromApiValue(value: String): ConversationRole? = entries.firstOrNull { it.apiValue == value }
    }
}

// Public counterpart profile for conversations; omits private email and phone.
data class ConversationParticipant(
    val id: String,
    val fullName: String,
    val avatarUrl: String?
)

data class ConversationBookingSummary(
    val id: String,
    val checkIn: String,
    val checkOut: String,
    val status: BookingStatus
)

data class ConversationLastMessage(
    val id: String,
    val senderId: String,
    val body: String,
    val createdAt: String
)

// Privacy-safe conversation summary; omits full_address, check_in_instructions, email, and phone.
data class ConversationSummary(
    val id: String,
    val listingId: String,
    val bookingId: String?,
    val guestId: String,
    val hostId: String,
    val viewerRole: ConversationRole,
    val listing: BookingListingSummary,
    val booking: ConversationBookingSummary?,
    val counterpart: ConversationParticipant,
    val lastMessage: ConversationLastMessage?,
    val unreadCount: Int,
    val lastMessageAt: String?,
    val createdAt: String
)

data class ConversationMessage(
    val id: String,
    val conversationId: String,
    val senderId: String,
    val body: String,
    val readAt: String?,
    val createdAt: String
)

data class MarkConversationReadResult(
    val conversationId: String,
    val markedCount: Int,
    val readAt: String
)

data class ConversationDetail(
    val conversation: ConversationSummary,
    val messages: List<ConversationMessage>
)

data class SendMessageResult(
    val message: ConversationMessage,
    val conversation: ConversationSummary
)

data class CreateOrOpenConversationRequest(
    val listingId: String? = null,
    val bookingId: String? = null
)

sealed interface MessageBodyValidationResult {
    data class Valid(val trimmedBody: String) : MessageBodyValidationResult

    data class Invalid(val message: String) : MessageBodyValidationResult
}

sealed interface ConversationResult<out T> {
    data class Success<out T>(val data: T) : ConversationResult<T>

    data object Unauthorized : ConversationResult<Nothing>

    data class ApiError(
        val statusCode: Int,
        val code: String,
        val message: String,
        val fieldErrors: Map<String, String> = emptyMap()
    ) : ConversationResult<Nothing> {
        val isForbidden: Boolean
            get() = statusCode == HTTP_FORBIDDEN

        val isNotFound: Boolean
            get() = statusCode == HTTP_NOT_FOUND
    }

    data class NetworkError(
        val message: String = DEFAULT_CONVERSATION_NETWORK_ERROR_MESSAGE
    ) : ConversationResult<Nothing>
}

// Mirror backend NUL-byte and length guards so client validation matches server schemas.
fun validateMessageBody(raw: String): MessageBodyValidationResult {
    if (raw.contains('\u0000')) {
        return MessageBodyValidationResult.Invalid("Message contains invalid characters.")
    }
    val trimmed = raw.trim()
    return when {
        trimmed.isEmpty() -> MessageBodyValidationResult.Invalid("Message cannot be empty.")
        trimmed.length > MAX_MESSAGE_BODY_LENGTH ->
            MessageBodyValidationResult.Invalid("Message must be $MAX_MESSAGE_BODY_LENGTH characters or fewer.")
        else -> MessageBodyValidationResult.Valid(trimmed)
    }
}
