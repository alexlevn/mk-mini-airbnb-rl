package com.miniairbnb.app.ui.notifications

import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.DateRange
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.NotificationItem
import com.miniairbnb.app.domain.NotificationReferenceType
import com.miniairbnb.app.domain.NotificationTargetRole
import com.miniairbnb.app.domain.NotificationType
import com.miniairbnb.app.domain.formatUtcTimestamp
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsScreen(
    uiState: NotificationsUiState,
    onNavigateBack: () -> Unit,
    onSelectFilter: (NotificationsFilter) -> Unit,
    onOpenNotification: (NotificationItem) -> Unit,
    onMarkAsRead: (String) -> Unit,
    onMarkAllAsRead: () -> Unit,
    onRefresh: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    isOpeningNotification: Boolean = false
) {
    val isAnyMutationInFlight = uiState.isMarkingAllRead || uiState.markingReadIds.isNotEmpty() || isOpeningNotification
    val isBusy = uiState.isLoading || uiState.isRefreshing || isAnyMutationInFlight
    val filteredItems = remember(uiState.notifications, uiState.selectedFilter) {
        uiState.filteredNotifications
    }
    val canMarkAllRead = uiState.hasUnread && !uiState.isMarkingAllRead && !isAnyMutationInFlight

    Scaffold(
        modifier = modifier.fillMaxSize(),
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            Column {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = MaterialTheme.colorScheme.surface,
                        titleContentColor = MaterialTheme.colorScheme.onSurface
                    ),
                    navigationIcon = {
                        IconButton(onClick = onNavigateBack) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                                contentDescription = stringResource(R.string.notifications_action_back)
                            )
                        }
                    },
                    title = {
                        Text(
                            text = stringResource(R.string.notifications_title),
                            style = MaterialTheme.typography.titleMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    },
                    actions = {
                        val refreshDescription = stringResource(
                            if (uiState.isRefreshing) {
                                R.string.notifications_action_refreshing
                            } else {
                                R.string.notifications_action_refresh
                            }
                        )
                        IconButton(
                            onClick = onRefresh,
                            enabled = !isBusy,
                            modifier = Modifier.semantics { contentDescription = refreshDescription }
                        ) {
                            if (uiState.isRefreshing) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(18.dp),
                                    strokeWidth = 2.dp,
                                    color = MaterialTheme.colorScheme.primary
                                )
                            } else {
                                Icon(
                                    imageVector = Icons.Outlined.Refresh,
                                    contentDescription = null
                                )
                            }
                        }
                    }
                )
                HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .consumeWindowInsets(innerPadding),
            contentAlignment = Alignment.TopCenter
        ) {
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .widthIn(max = 600.dp),
                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (uiState.hasLoaded || uiState.notifications.isNotEmpty()) {
                    item(key = "controls", contentType = "controls") {
                        NotificationsControlsSection(
                            selectedFilter = uiState.selectedFilter,
                            totalCount = uiState.notifications.size,
                            unreadCount = uiState.unreadCount,
                            isMarkingAllRead = uiState.isMarkingAllRead,
                            canMarkAllRead = canMarkAllRead,
                            onSelectFilter = onSelectFilter,
                            onMarkAllAsRead = onMarkAllAsRead
                        )
                    }
                }

                uiState.bannerError?.let { errorMessage ->
                    item(key = "error_banner", contentType = "error_banner") {
                        NotificationsErrorBanner(
                            message = errorMessage,
                            isNetworkError = uiState.isNetworkError,
                            showRetry = uiState.canRetry || uiState.isNetworkError,
                            isRetrying = isBusy,
                            onRetry = onRetry
                        )
                    }
                }

                val showLoading = uiState.notifications.isEmpty() &&
                    (uiState.isLoading || (!uiState.hasLoaded && uiState.bannerError == null))
                val showEmpty = filteredItems.isEmpty() &&
                    uiState.hasLoaded &&
                    !uiState.isLoading &&
                    (uiState.notifications.isNotEmpty() || uiState.bannerError == null)

                if (showLoading) {
                    item(key = "loading", contentType = "loading") {
                        NotificationsLoadingCard()
                    }
                } else if (showEmpty) {
                    item(key = "empty_${uiState.selectedFilter.name}", contentType = "empty") {
                        NotificationsEmptyCard(
                            selectedFilter = uiState.selectedFilter,
                            onShowAll = { onSelectFilter(NotificationsFilter.ALL) }
                        )
                    }
                } else {
                    items(
                        items = filteredItems,
                        key = { it.id },
                        contentType = { "notification" }
                    ) { item ->
                        NotificationCard(
                            item = item,
                            isMarkingRead = item.id in uiState.markingReadIds,
                            isActionsDisabled = uiState.isMarkingAllRead || isOpeningNotification,
                            onOpen = { onOpenNotification(item) },
                            onMarkRead = { onMarkAsRead(item.id) }
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NotificationsControlsSection(
    selectedFilter: NotificationsFilter,
    totalCount: Int,
    unreadCount: Int,
    isMarkingAllRead: Boolean,
    canMarkAllRead: Boolean,
    onSelectFilter: (NotificationsFilter) -> Unit,
    onMarkAllAsRead: () -> Unit
) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            FilterChip(
                selected = selectedFilter == NotificationsFilter.ALL,
                onClick = { onSelectFilter(NotificationsFilter.ALL) },
                modifier = Modifier.heightIn(min = 48.dp),
                leadingIcon = if (selectedFilter == NotificationsFilter.ALL) {
                    {
                        Icon(
                            imageVector = Icons.Filled.Check,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                } else {
                    null
                },
                label = {
                    Text(
                        text = stringResource(R.string.notifications_filter_all, totalCount),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            )

            FilterChip(
                selected = selectedFilter == NotificationsFilter.UNREAD,
                onClick = { onSelectFilter(NotificationsFilter.UNREAD) },
                modifier = Modifier.heightIn(min = 48.dp),
                leadingIcon = if (selectedFilter == NotificationsFilter.UNREAD) {
                    {
                        Icon(
                            imageVector = Icons.Filled.Check,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                } else {
                    null
                },
                label = {
                    Text(
                        text = stringResource(R.string.notifications_filter_unread, unreadCount),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            )
        }

        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                text = if (unreadCount > 0) {
                    pluralStringResource(R.plurals.notifications_unread_summary, unreadCount, unreadCount)
                } else {
                    stringResource(R.string.notifications_all_caught_up)
                },
                style = MaterialTheme.typography.labelLarge,
                color = if (unreadCount > 0) {
                    MaterialTheme.colorScheme.onBackground
                } else {
                    MaterialTheme.colorScheme.onSurfaceVariant
                },
                modifier = Modifier.align(Alignment.CenterVertically)
            )

            OutlinedButton(
                onClick = onMarkAllAsRead,
                enabled = canMarkAllRead,
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                if (isMarkingAllRead) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp
                    )
                } else {
                    Icon(
                        imageVector = Icons.Filled.Check,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                }
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = stringResource(
                        if (isMarkingAllRead) {
                            R.string.notifications_action_marking_all_read
                        } else {
                            R.string.notifications_action_mark_all_read
                        }
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NotificationCard(
    item: NotificationItem,
    isMarkingRead: Boolean,
    isActionsDisabled: Boolean,
    onOpen: () -> Unit,
    onMarkRead: () -> Unit
) {
    val presentation = notificationTypePresentation(item.type)
    val timestampLabel = remember(item.createdAt) {
        formatUtcTimestamp(item.createdAt) ?: item.createdAt
    }
    val openCueRes = when (item.referenceType) {
        NotificationReferenceType.BOOKING -> R.string.notifications_open_booking
        NotificationReferenceType.CONVERSATION -> R.string.notifications_open_conversation
        NotificationReferenceType.LISTING -> R.string.notifications_open_listing
    }
    val cardContainerColor = if (item.isUnread) {
        MaterialTheme.colorScheme.surfaceVariant
    } else {
        MaterialTheme.colorScheme.surface
    }
    val cardBorder = if (item.isUnread) {
        BorderStroke(1.5.dp, MaterialTheme.colorScheme.primary)
    } else {
        BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    }

    Card(
        onClick = onOpen,
        enabled = !isMarkingRead && !isActionsDisabled,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = cardContainerColor),
        border = cardBorder
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.Top,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(presentation.iconContainerColor),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = presentation.icon,
                            contentDescription = null,
                            tint = presentation.iconContentColor,
                            modifier = Modifier.size(20.dp)
                        )
                    }

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text(
                                text = stringResource(presentation.labelRes),
                                style = MaterialTheme.typography.labelLarge,
                                color = presentation.labelColor,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.align(Alignment.CenterVertically)
                            )
                            if (item.isUnread) {
                                UnreadPillBadge(modifier = Modifier.align(Alignment.CenterVertically))
                            }
                        }

                        Text(
                            text = timestampLabel,
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                Text(
                    text = item.title,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )

                Text(
                    text = item.body,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis
                )
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(
                    modifier = Modifier
                        .align(Alignment.CenterVertically)
                        .semantics(mergeDescendants = true) {},
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = stringResource(openCueRes),
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.primary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(18.dp)
                    )
                }

                if (item.isUnread) {
                    TextButton(
                        onClick = onMarkRead,
                        enabled = !isMarkingRead && !isActionsDisabled,
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) {
                        if (isMarkingRead) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(14.dp),
                                strokeWidth = 2.dp
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                        }
                        Text(
                            text = stringResource(
                                if (isMarkingRead) {
                                    R.string.notifications_action_marking_read
                                } else {
                                    R.string.notifications_action_mark_read
                                }
                            ),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun UnreadPillBadge(modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier,
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onPrimaryContainer
    ) {
        Text(
            text = stringResource(R.string.notifications_badge_unread),
            style = MaterialTheme.typography.labelMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
        )
    }
}

@Composable
private fun NotificationsLoadingCard() {
    NotificationsStateCard {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp)
                .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            CircularProgressIndicator(
                modifier = Modifier.size(24.dp),
                strokeWidth = 2.5.dp,
                color = MaterialTheme.colorScheme.primary
            )
            Text(
                text = stringResource(R.string.notifications_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun NotificationsEmptyCard(selectedFilter: NotificationsFilter, onShowAll: () -> Unit) {
    val isUnreadFilter = selectedFilter == NotificationsFilter.UNREAD
    val icon = if (isUnreadFilter) {
        Icons.Outlined.CheckCircle
    } else {
        Icons.Outlined.Notifications
    }
    val titleRes = if (isUnreadFilter) {
        R.string.notifications_empty_unread_title
    } else {
        R.string.notifications_empty_all_title
    }
    val descriptionRes = if (isUnreadFilter) {
        R.string.notifications_empty_unread_description
    } else {
        R.string.notifications_empty_all_description
    }

    NotificationsStateCard {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = stringResource(titleRes),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            Text(
                text = stringResource(descriptionRes),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        if (isUnreadFilter) {
            OutlinedButton(
                onClick = onShowAll,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
            ) {
                Text(
                    text = stringResource(R.string.notifications_action_show_all),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun NotificationsErrorBanner(
    message: String,
    isNetworkError: Boolean,
    showRetry: Boolean,
    isRetrying: Boolean,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier
) {
    val titleRes = if (isNetworkError) {
        R.string.auth_banner_network_title
    } else {
        R.string.auth_banner_error_title
    }

    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Column(
                modifier = Modifier.semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = stringResource(titleRes),
                    style = MaterialTheme.typography.labelLarge
                )
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium
                )
            }

            if (showRetry) {
                val borderColor = if (isRetrying) {
                    MaterialTheme.colorScheme.outline
                } else {
                    MaterialTheme.colorScheme.onErrorContainer
                }
                OutlinedButton(
                    onClick = onRetry,
                    enabled = !isRetrying,
                    border = BorderStroke(1.dp, borderColor),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = MaterialTheme.colorScheme.onErrorContainer
                    ),
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text(
                        text = stringResource(
                            if (isRetrying) R.string.auth_action_retrying else R.string.auth_action_retry
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

@Composable
private fun NotificationsStateCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            content = content
        )
    }
}

private data class NotificationTypePresentation(
    @StringRes val labelRes: Int,
    val icon: ImageVector,
    val iconContainerColor: Color,
    val iconContentColor: Color,
    val labelColor: Color
)

@Composable
private fun notificationTypePresentation(type: NotificationType): NotificationTypePresentation = when (type) {
    NotificationType.BOOKING_REQUESTED -> NotificationTypePresentation(
        labelRes = R.string.notifications_type_booking_requested,
        icon = Icons.Outlined.DateRange,
        iconContainerColor = MaterialTheme.colorScheme.primaryContainer,
        iconContentColor = MaterialTheme.colorScheme.onPrimaryContainer,
        labelColor = MaterialTheme.colorScheme.primary
    )

    NotificationType.BOOKING_CONFIRMED -> NotificationTypePresentation(
        labelRes = R.string.notifications_type_booking_confirmed,
        icon = Icons.Outlined.CheckCircle,
        iconContainerColor = MaterialTheme.colorScheme.secondaryContainer,
        iconContentColor = MaterialTheme.colorScheme.onSecondaryContainer,
        labelColor = MaterialTheme.colorScheme.secondary
    )

    NotificationType.BOOKING_DECLINED -> NotificationTypePresentation(
        labelRes = R.string.notifications_type_booking_declined,
        icon = Icons.Outlined.Info,
        iconContainerColor = MaterialTheme.colorScheme.errorContainer,
        iconContentColor = MaterialTheme.colorScheme.onErrorContainer,
        labelColor = MaterialTheme.colorScheme.error
    )

    NotificationType.BOOKING_CANCELLED -> NotificationTypePresentation(
        labelRes = R.string.notifications_type_booking_cancelled,
        icon = Icons.Outlined.Warning,
        iconContainerColor = MaterialTheme.colorScheme.errorContainer,
        iconContentColor = MaterialTheme.colorScheme.onErrorContainer,
        labelColor = MaterialTheme.colorScheme.error
    )

    NotificationType.BOOKING_EXPIRED -> NotificationTypePresentation(
        labelRes = R.string.notifications_type_booking_expired,
        icon = Icons.Outlined.Info,
        iconContainerColor = MaterialTheme.colorScheme.surfaceVariant,
        iconContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
        labelColor = MaterialTheme.colorScheme.onSurfaceVariant
    )

    NotificationType.BOOKING_COMPLETED -> NotificationTypePresentation(
        labelRes = R.string.notifications_type_booking_completed,
        icon = Icons.Outlined.CheckCircle,
        iconContainerColor = MaterialTheme.colorScheme.secondaryContainer,
        iconContentColor = MaterialTheme.colorScheme.onSecondaryContainer,
        labelColor = MaterialTheme.colorScheme.secondary
    )

    NotificationType.NEW_MESSAGE -> NotificationTypePresentation(
        labelRes = R.string.notifications_type_new_message,
        icon = Icons.Outlined.Email,
        iconContainerColor = MaterialTheme.colorScheme.primaryContainer,
        iconContentColor = MaterialTheme.colorScheme.onPrimaryContainer,
        labelColor = MaterialTheme.colorScheme.primary
    )

    NotificationType.NEW_REVIEW -> NotificationTypePresentation(
        labelRes = R.string.notifications_type_new_review,
        icon = Icons.Outlined.Home,
        iconContainerColor = MaterialTheme.colorScheme.secondaryContainer,
        iconContentColor = MaterialTheme.colorScheme.onSecondaryContainer,
        labelColor = MaterialTheme.colorScheme.secondary
    )
}

private fun sampleNotifications(): List<NotificationItem> = listOf(
    NotificationItem(
        id = "ntf-1",
        userId = "usr-1",
        type = NotificationType.BOOKING_REQUESTED,
        title = "New booking request for Sunlit Loft",
        body = "Alex requested May 10, 2027 to May 13, 2027 ($420 total). Review and respond within 24 hours.",
        referenceType = NotificationReferenceType.BOOKING,
        referenceId = "bkg-1",
        targetRole = NotificationTargetRole.HOST,
        readAt = null,
        createdAt = "2027-05-01T14:25:00.000Z"
    ),
    NotificationItem(
        id = "ntf-2",
        userId = "usr-1",
        type = NotificationType.NEW_MESSAGE,
        title = "New message from Jordan Lee",
        body = "Early luggage drop-off at 1 PM works well. Let me know when you arrive.",
        referenceType = NotificationReferenceType.CONVERSATION,
        referenceId = "conv-1",
        targetRole = null,
        readAt = null,
        createdAt = "2027-05-01T12:10:00.000Z"
    ),
    NotificationItem(
        id = "ntf-3",
        userId = "usr-1",
        type = NotificationType.BOOKING_CONFIRMED,
        title = "Booking confirmed for Harbor Studio",
        body = "Your stay from May 18, 2027 to May 20, 2027 is confirmed. Open your trip for check-in details.",
        referenceType = NotificationReferenceType.BOOKING,
        referenceId = "bkg-2",
        targetRole = NotificationTargetRole.GUEST,
        readAt = "2027-04-30T09:00:00.000Z",
        createdAt = "2027-04-30T08:45:00.000Z"
    )
)

@Preview(showBackground = true)
@Composable
private fun NotificationsScreenLightPreview() {
    MiniAirbnbTheme {
        NotificationsScreen(
            uiState = NotificationsUiState(
                notifications = sampleNotifications(),
                unreadCount = 2,
                hasLoaded = true
            ),
            onNavigateBack = {},
            onSelectFilter = {},
            onOpenNotification = {},
            onMarkAsRead = {},
            onMarkAllAsRead = {},
            onRefresh = {},
            onRetry = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun NotificationsScreenDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        NotificationsScreen(
            uiState = NotificationsUiState(
                notifications = sampleNotifications(),
                unreadCount = 2,
                hasLoaded = true,
                bannerError = "Unable to connect. Check your connection and try again.",
                isNetworkError = true,
                canRetry = true
            ),
            onNavigateBack = {},
            onSelectFilter = {},
            onOpenNotification = {},
            onMarkAsRead = {},
            onMarkAllAsRead = {},
            onRefresh = {},
            onRetry = {}
        )
    }
}
