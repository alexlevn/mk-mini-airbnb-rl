package com.miniairbnb.app.ui.notifications

import com.miniairbnb.app.domain.NotificationItem
import com.miniairbnb.app.domain.formatNotificationBadgeCount

enum class NotificationsFilter {
    ALL,
    UNREAD
}

data class NotificationsUiState(
    val notifications: List<NotificationItem> = emptyList(),
    val unreadCount: Int = 0,
    val selectedFilter: NotificationsFilter = NotificationsFilter.ALL,
    val isLoading: Boolean = false,
    val isRefreshing: Boolean = false,
    val hasLoaded: Boolean = false,
    val isMarkingAllRead: Boolean = false,
    val markingReadIds: Set<String> = emptySet(),
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false,
    val isUnauthorized: Boolean = false
) {
    val filteredNotifications: List<NotificationItem>
        get() = when (selectedFilter) {
            NotificationsFilter.ALL -> notifications
            NotificationsFilter.UNREAD -> notifications.filter { it.isUnread }
        }

    val badgeText: String?
        get() = formatNotificationBadgeCount(unreadCount)

    val hasUnread: Boolean
        get() = unreadCount > 0
}
