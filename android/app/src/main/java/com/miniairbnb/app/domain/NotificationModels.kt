package com.miniairbnb.app.domain

const val NOTIFICATION_POLL_INTERVAL_MS = 5_000L
const val MIN_NOTIFICATIONS_LIMIT = 1
const val DEFAULT_NOTIFICATIONS_LIMIT = 50
const val MAX_NOTIFICATIONS_LIMIT = 100
const val MAX_NOTIFICATION_BADGE_COUNT = 99
const val DEFAULT_NOTIFICATION_NETWORK_ERROR_MESSAGE =
    "Unable to connect. Check your connection and try again."

private const val HTTP_FORBIDDEN = 403
private const val HTTP_NOT_FOUND = 404

enum class NotificationType(val wireValue: String, val displayLabel: String) {
    BOOKING_REQUESTED("booking_requested", "Booking request"),
    BOOKING_CONFIRMED("booking_confirmed", "Booking confirmed"),
    BOOKING_DECLINED("booking_declined", "Booking declined"),
    BOOKING_CANCELLED("booking_cancelled", "Booking cancelled"),
    BOOKING_EXPIRED("booking_expired", "Request expired"),
    BOOKING_COMPLETED("booking_completed", "Stay completed"),
    NEW_MESSAGE("new_message", "New message"),
    NEW_REVIEW("new_review", "New review");

    companion object {
        fun fromWireValue(value: String): NotificationType? = entries.firstOrNull { it.wireValue == value }
    }
}

enum class NotificationReferenceType(val wireValue: String) {
    BOOKING("booking"),
    CONVERSATION("conversation"),
    LISTING("listing");

    companion object {
        fun fromWireValue(value: String): NotificationReferenceType? = entries.firstOrNull { it.wireValue == value }
    }
}

enum class NotificationTargetRole(val wireValue: String) {
    GUEST("guest"),
    HOST("host");

    companion object {
        fun fromWireValue(value: String): NotificationTargetRole? = entries.firstOrNull { it.wireValue == value }
    }
}

// Privacy-safe in-app notification matching OpenAPI; omits private fields.
data class NotificationItem(
    val id: String,
    val userId: String,
    val type: NotificationType,
    val title: String,
    val body: String,
    val referenceType: NotificationReferenceType,
    val referenceId: String,
    val targetRole: NotificationTargetRole?,
    val readAt: String?,
    val createdAt: String
) {
    val isUnread: Boolean
        get() = readAt == null
}

data class NotificationsPage(
    val notifications: List<NotificationItem>,
    val unreadCount: Int
)

data class MarkNotificationReadResult(
    val notification: NotificationItem,
    val unreadCount: Int
)

data class MarkAllNotificationsReadResult(
    val markedCount: Int,
    val unreadCount: Int,
    val readAt: String
)

sealed interface NotificationNavigationTarget {
    data class Conversation(val conversationId: String) : NotificationNavigationTarget

    data class GuestTrip(val bookingId: String) : NotificationNavigationTarget

    data class HostBooking(val bookingId: String) : NotificationNavigationTarget

    data class Listing(val listingId: String) : NotificationNavigationTarget
}

sealed interface NotificationResult<out T> {
    data class Success<out T>(val data: T) : NotificationResult<T>

    data object Unauthorized : NotificationResult<Nothing>

    data class ApiError(
        val statusCode: Int,
        val code: String,
        val message: String
    ) : NotificationResult<Nothing> {
        val isForbidden: Boolean
            get() = statusCode == HTTP_FORBIDDEN

        val isNotFound: Boolean
            get() = statusCode == HTTP_NOT_FOUND
    }

    data class NetworkError(
        val message: String = DEFAULT_NOTIFICATION_NETWORK_ERROR_MESSAGE
    ) : NotificationResult<Nothing>
}

fun resolveNotificationNavigationTarget(item: NotificationItem): NotificationNavigationTarget =
    when (item.referenceType) {
        NotificationReferenceType.CONVERSATION ->
            NotificationNavigationTarget.Conversation(conversationId = item.referenceId)
        NotificationReferenceType.BOOKING ->
            when (item.targetRole) {
                NotificationTargetRole.HOST ->
                    NotificationNavigationTarget.HostBooking(bookingId = item.referenceId)
                NotificationTargetRole.GUEST ->
                    NotificationNavigationTarget.GuestTrip(bookingId = item.referenceId)
                null ->
                    // Fallback when a cancelled booking was removed or target_role is omitted.
                    if (item.type == NotificationType.BOOKING_REQUESTED) {
                        NotificationNavigationTarget.HostBooking(bookingId = item.referenceId)
                    } else {
                        NotificationNavigationTarget.GuestTrip(bookingId = item.referenceId)
                    }
            }
        NotificationReferenceType.LISTING ->
            NotificationNavigationTarget.Listing(listingId = item.referenceId)
    }

fun formatNotificationBadgeCount(unreadCount: Int): String? = when {
    unreadCount <= 0 -> null
    unreadCount > MAX_NOTIFICATION_BADGE_COUNT -> "${MAX_NOTIFICATION_BADGE_COUNT}+"
    else -> unreadCount.toString()
}
