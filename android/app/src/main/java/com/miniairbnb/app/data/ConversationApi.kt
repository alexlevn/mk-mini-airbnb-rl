package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path

interface ConversationApi {
    @POST("api/v1/conversations")
    suspend fun createOrOpenConversation(
        @Header("Authorization") authorization: String,
        @Body body: CreateOrOpenConversationRequestDto
    ): Response<ConversationResponseDto>

    @GET("api/v1/conversations")
    suspend fun listConversations(
        @Header("Authorization") authorization: String
    ): Response<ConversationsListResponseDto>

    @GET("api/v1/conversations/{conversationId}")
    suspend fun getConversationDetail(
        @Header("Authorization") authorization: String,
        @Path("conversationId") conversationId: String
    ): Response<ConversationDetailResponseDto>

    @POST("api/v1/conversations/{conversationId}/messages")
    suspend fun sendConversationMessage(
        @Header("Authorization") authorization: String,
        @Path("conversationId") conversationId: String,
        @Body body: SendConversationMessageRequestDto
    ): Response<SendConversationMessageResponseDto>

    @POST("api/v1/conversations/{conversationId}/read")
    suspend fun markConversationRead(
        @Header("Authorization") authorization: String,
        @Path("conversationId") conversationId: String
    ): Response<MarkConversationReadResponseDto>
}

// Nullable defaults allow kotlinx.serialization (encodeDefaults = false) to omit unused optional UUIDs.
@Serializable
data class CreateOrOpenConversationRequestDto(
    @SerialName("listing_id")
    val listingId: String? = null,
    @SerialName("booking_id")
    val bookingId: String? = null
)

@Serializable
data class SendConversationMessageRequestDto(
    @SerialName("body")
    val body: String
)

// Public counterpart profile for conversations; omits private email and phone.
@Serializable
data class ConversationParticipantDto(
    @SerialName("id")
    val id: String,
    @SerialName("full_name")
    val fullName: String,
    @SerialName("avatar_url")
    val avatarUrl: String? = null
)

@Serializable
data class ConversationBookingSummaryDto(
    @SerialName("id")
    val id: String,
    @SerialName("check_in")
    val checkIn: String,
    @SerialName("check_out")
    val checkOut: String,
    @SerialName("status")
    val status: String
)

@Serializable
data class ConversationLastMessageDto(
    @SerialName("id")
    val id: String,
    @SerialName("sender_id")
    val senderId: String,
    @SerialName("body")
    val body: String,
    @SerialName("created_at")
    val createdAt: String
)

// Privacy-safe conversation summary; omits full_address, check_in_instructions, email, and phone.
@Serializable
data class ConversationSummaryDto(
    @SerialName("id")
    val id: String,
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("booking_id")
    val bookingId: String? = null,
    @SerialName("guest_id")
    val guestId: String,
    @SerialName("host_id")
    val hostId: String,
    @SerialName("viewer_role")
    val viewerRole: String,
    @SerialName("listing")
    val listing: BookingListingSummaryDto,
    @SerialName("booking")
    val booking: ConversationBookingSummaryDto? = null,
    @SerialName("counterpart")
    val counterpart: ConversationParticipantDto,
    @SerialName("last_message")
    val lastMessage: ConversationLastMessageDto? = null,
    @SerialName("unread_count")
    val unreadCount: Int,
    @SerialName("last_message_at")
    val lastMessageAt: String? = null,
    @SerialName("created_at")
    val createdAt: String
)

@Serializable
data class ConversationMessageDto(
    @SerialName("id")
    val id: String,
    @SerialName("conversation_id")
    val conversationId: String,
    @SerialName("sender_id")
    val senderId: String,
    @SerialName("body")
    val body: String,
    @SerialName("read_at")
    val readAt: String? = null,
    @SerialName("created_at")
    val createdAt: String
)

@Serializable
data class ConversationResponseDto(
    @SerialName("conversation")
    val conversation: ConversationSummaryDto
)

@Serializable
data class ConversationsListResponseDto(
    @SerialName("conversations")
    val conversations: List<ConversationSummaryDto>
)

@Serializable
data class ConversationDetailResponseDto(
    @SerialName("conversation")
    val conversation: ConversationSummaryDto,
    @SerialName("messages")
    val messages: List<ConversationMessageDto>
)

@Serializable
data class SendConversationMessageResponseDto(
    @SerialName("message")
    val message: ConversationMessageDto,
    @SerialName("conversation")
    val conversation: ConversationSummaryDto
)

@Serializable
data class MarkConversationReadResponseDto(
    @SerialName("conversation_id")
    val conversationId: String,
    @SerialName("marked_count")
    val markedCount: Int,
    @SerialName("read_at")
    val readAt: String
)

@Serializable
data class ConversationErrorIssueDto(
    @SerialName("path")
    val path: String? = null,
    @SerialName("message")
    val message: String? = null
)

@Serializable
data class ConversationErrorDetailsDto(
    @SerialName("issues")
    val issues: List<ConversationErrorIssueDto>? = null,
    @SerialName("field")
    val field: String? = null
)

@Serializable
data class ConversationErrorDetailDto(
    @SerialName("code")
    val code: String,
    @SerialName("message")
    val message: String,
    @SerialName("details")
    val details: ConversationErrorDetailsDto? = null
)

@Serializable
data class ConversationErrorEnvelopeDto(
    @SerialName("error")
    val error: ConversationErrorDetailDto
)
