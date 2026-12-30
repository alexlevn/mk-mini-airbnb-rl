package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface NotificationApi {
    @GET("api/v1/notifications")
    suspend fun listNotifications(
        @Header("Authorization") authorization: String,
        @Query("unread_only") unreadOnly: Boolean? = null,
        @Query("limit") limit: Int? = null
    ): Response<NotificationsListResponseDto>

    @GET("api/v1/notifications/unread-count")
    suspend fun getUnreadNotificationCount(
        @Header("Authorization") authorization: String
    ): Response<UnreadNotificationCountResponseDto>

    @POST("api/v1/notifications/{notificationId}/read")
    suspend fun markNotificationRead(
        @Header("Authorization") authorization: String,
        @Path("notificationId") notificationId: String
    ): Response<MarkNotificationReadResponseDto>

    @POST("api/v1/notifications/read-all")
    suspend fun markAllNotificationsRead(
        @Header("Authorization") authorization: String
    ): Response<MarkAllNotificationsReadResponseDto>
}

// Privacy-safe notification payload matching OpenAPI; omits private fields.
@Serializable
data class NotificationItemDto(
    @SerialName("id")
    val id: String,
    @SerialName("user_id")
    val userId: String,
    @SerialName("type")
    val type: String,
    @SerialName("title")
    val title: String,
    @SerialName("body")
    val body: String,
    @SerialName("reference_type")
    val referenceType: String,
    @SerialName("reference_id")
    val referenceId: String,
    @SerialName("target_role")
    val targetRole: String? = null,
    @SerialName("read_at")
    val readAt: String? = null,
    @SerialName("created_at")
    val createdAt: String
)

@Serializable
data class NotificationsListResponseDto(
    @SerialName("notifications")
    val notifications: List<NotificationItemDto>,
    @SerialName("unread_count")
    val unreadCount: Int
)

@Serializable
data class UnreadNotificationCountResponseDto(
    @SerialName("unread_count")
    val unreadCount: Int
)

@Serializable
data class MarkNotificationReadResponseDto(
    @SerialName("notification")
    val notification: NotificationItemDto,
    @SerialName("unread_count")
    val unreadCount: Int
)

@Serializable
data class MarkAllNotificationsReadResponseDto(
    @SerialName("marked_count")
    val markedCount: Int,
    @SerialName("unread_count")
    val unreadCount: Int,
    @SerialName("read_at")
    val readAt: String
)
