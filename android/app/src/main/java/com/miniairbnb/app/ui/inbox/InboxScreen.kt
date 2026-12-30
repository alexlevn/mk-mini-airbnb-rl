package com.miniairbnb.app.ui.inbox

import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.DateRange
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.compose.AsyncImagePainter
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.ConversationBookingSummary
import com.miniairbnb.app.domain.ConversationLastMessage
import com.miniairbnb.app.domain.ConversationParticipant
import com.miniairbnb.app.domain.ConversationRole
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.domain.formatUtcTimestamp
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import java.util.Locale

@Composable
fun InboxScreen(
    uiState: InboxUiState,
    currentUserId: String,
    resolveMediaUrl: (String?) -> String?,
    onSelectConversation: (ConversationSummary) -> Unit,
    onRefresh: () -> Unit,
    onRetry: () -> Unit,
    onExploreStays: () -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
        contentAlignment = Alignment.TopCenter
    ) {
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .widthIn(max = 600.dp),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            item(key = "header", contentType = "header") {
                InboxHeader(
                    isLoading = uiState.isLoading || uiState.isRefreshing,
                    isRefreshing = uiState.isRefreshing,
                    onRefresh = onRefresh
                )
            }

            uiState.bannerError?.let { error ->
                item(key = "error_banner", contentType = "error_banner") {
                    InboxErrorBanner(
                        message = error,
                        isNetworkError = uiState.isNetworkError,
                        showRetry = uiState.canRetry || uiState.isNetworkError,
                        isRetrying = uiState.isLoading || uiState.isRefreshing,
                        onRetry = onRetry
                    )
                }
            }

            val showLoading = uiState.conversations.isEmpty() &&
                (uiState.isLoading || (!uiState.hasLoaded && uiState.bannerError == null))
            val showEmpty = uiState.conversations.isEmpty() &&
                uiState.hasLoaded &&
                !uiState.isLoading &&
                uiState.bannerError == null

            if (showLoading) {
                item(key = "loading", contentType = "loading") {
                    InboxLoadingCard()
                }
            } else if (showEmpty) {
                item(key = "empty", contentType = "empty") {
                    InboxEmptyCard(onExploreStays = onExploreStays)
                }
            } else {
                items(
                    items = uiState.conversations,
                    key = { it.id },
                    contentType = { "conversation" }
                ) { conversation ->
                    InboxConversationCard(
                        conversation = conversation,
                        currentUserId = currentUserId,
                        avatarUrl = remember(conversation.counterpart.avatarUrl, resolveMediaUrl) {
                            resolveMediaUrl(conversation.counterpart.avatarUrl)
                        },
                        onClick = { onSelectConversation(conversation) }
                    )
                }
            }
        }
    }
}

@Composable
private fun InboxHeader(isLoading: Boolean, isRefreshing: Boolean, onRefresh: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = stringResource(R.string.inbox_heading),
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onBackground
            )
            Text(
                text = stringResource(R.string.inbox_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        OutlinedButton(
            onClick = onRefresh,
            enabled = !isLoading,
            modifier = Modifier.heightIn(min = 48.dp)
        ) {
            if (isLoading) {
                CircularProgressIndicator(
                    modifier = Modifier.size(16.dp),
                    strokeWidth = 2.dp
                )
            } else {
                Icon(
                    imageVector = Icons.Outlined.Refresh,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
            }
            Spacer(modifier = Modifier.width(6.dp))
            Text(
                text = stringResource(
                    if (isRefreshing) R.string.inbox_action_refreshing else R.string.inbox_action_refresh
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun InboxLoadingCard() {
    InboxCardContainer {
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
                text = stringResource(R.string.inbox_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun InboxEmptyCard(onExploreStays: () -> Unit) {
    InboxCardContainer {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Icon(
                    imageVector = Icons.Outlined.Email,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = stringResource(R.string.inbox_empty_title),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            Text(
                text = stringResource(R.string.inbox_empty_description),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        Button(
            onClick = onExploreStays,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Icon(
                imageVector = Icons.Outlined.Search,
                contentDescription = null,
                modifier = Modifier.size(18.dp)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = stringResource(R.string.inbox_action_explore_stays),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun InboxConversationCard(
    conversation: ConversationSummary,
    currentUserId: String,
    avatarUrl: String?,
    onClick: () -> Unit
) {
    val activityTimestamp = remember(conversation.lastMessageAt, conversation.createdAt) {
        val raw = conversation.lastMessageAt ?: conversation.createdAt
        formatUtcTimestamp(raw) ?: raw
    }
    val locationText = stringResource(
        R.string.inbox_listing_location,
        conversation.listing.neighborhood,
        conversation.listing.city
    )
    val booking = conversation.booking
    val bookingDateRange = remember(booking?.checkIn, booking?.checkOut) {
        booking?.let { item ->
            val checkIn = formatIsoDate(item.checkIn) ?: item.checkIn
            val checkOut = formatIsoDate(item.checkOut) ?: item.checkOut
            checkIn to checkOut
        }
    }
    val lastMessage = conversation.lastMessage
    val normalizedPreviewBody = remember(lastMessage?.body) {
        lastMessage?.body?.trim()?.replace(WHITESPACE_REGEX, " ")
    }
    val previewText = when {
        lastMessage == null || normalizedPreviewBody.isNullOrEmpty() ->
            stringResource(R.string.inbox_no_messages_preview)

        lastMessage.senderId == currentUserId ->
            stringResource(R.string.inbox_preview_you, normalizedPreviewBody)

        else -> normalizedPreviewBody
    }

    Card(
        onClick = onClick,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                CounterpartAvatar(
                    fullName = conversation.counterpart.fullName,
                    avatarUrl = avatarUrl,
                    size = 44.dp
                )

                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(2.dp)
                ) {
                    Text(
                        text = conversation.counterpart.fullName,
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = activityTimestamp,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                ConversationRoleBadge(role = conversation.viewerRole)
                if (conversation.unreadCount > 0) {
                    UnreadCountBadge(count = conversation.unreadCount)
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = conversation.listing.title,
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = locationText,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            if (booking != null && bookingDateRange != null) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    ConversationBookingStatusBadge(
                        status = booking.status,
                        modifier = Modifier.align(Alignment.CenterVertically)
                    )
                    Row(
                        modifier = Modifier.align(Alignment.CenterVertically),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.DateRange,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = stringResource(
                                R.string.inbox_booking_date_range,
                                bookingDateRange.first,
                                bookingDateRange.second
                            ),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    text = previewText,
                    style = if (conversation.unreadCount > 0) {
                        MaterialTheme.typography.labelLarge
                    } else {
                        MaterialTheme.typography.bodyMedium
                    },
                    color = if (conversation.unreadCount > 0 && lastMessage != null) {
                        MaterialTheme.colorScheme.onSurface
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )

                Icon(
                    imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(20.dp)
                )
            }
        }
    }
}

@Composable
internal fun CounterpartAvatar(fullName: String, avatarUrl: String?, size: Dp, modifier: Modifier = Modifier) {
    val initials = remember(fullName) { avatarInitials(fullName) }
    val avatarDescription = stringResource(R.string.inbox_counterpart_avatar_desc, fullName)
    var imageState by remember(avatarUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
            .clearAndSetSemantics { contentDescription = avatarDescription },
        contentAlignment = Alignment.Center
    ) {
        if (avatarUrl == null || imageState !is AsyncImagePainter.State.Success) {
            Text(
                text = initials,
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1
            )
        }

        if (avatarUrl != null) {
            AsyncImage(
                model = avatarUrl,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onState = { imageState = it },
                modifier = Modifier.fillMaxSize()
            )
        }

        if (avatarUrl != null && imageState is AsyncImagePainter.State.Loading) {
            CircularProgressIndicator(
                modifier = Modifier.size(16.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@Composable
internal fun ConversationRoleBadge(role: ConversationRole, modifier: Modifier = Modifier) {
    val labelRes = when (role) {
        ConversationRole.GUEST -> R.string.inbox_role_guest
        ConversationRole.HOST -> R.string.inbox_role_host
    }
    val icon = when (role) {
        ConversationRole.GUEST -> Icons.Outlined.Person
        ConversationRole.HOST -> Icons.Outlined.Home
    }
    val containerColor = when (role) {
        ConversationRole.GUEST -> MaterialTheme.colorScheme.secondaryContainer
        ConversationRole.HOST -> MaterialTheme.colorScheme.primaryContainer
    }
    val contentColor = when (role) {
        ConversationRole.GUEST -> MaterialTheme.colorScheme.onSecondaryContainer
        ConversationRole.HOST -> MaterialTheme.colorScheme.onPrimaryContainer
    }
    val roleLabel = stringResource(labelRes)
    val roleContentDescription = stringResource(R.string.inbox_role_content_desc, roleLabel)

    Surface(
        modifier = modifier.clearAndSetSemantics {
            contentDescription = roleContentDescription
        },
        shape = MaterialTheme.shapes.small,
        color = containerColor,
        contentColor = contentColor
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                modifier = Modifier.size(14.dp)
            )
            Text(
                text = roleLabel,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun UnreadCountBadge(count: Int, modifier: Modifier = Modifier) {
    val badgeText = pluralStringResource(
        id = R.plurals.inbox_unread_badge,
        count = count,
        count
    )
    val accessibleText = pluralStringResource(
        id = R.plurals.inbox_unread_content_desc,
        count = count,
        count
    )

    Surface(
        modifier = modifier.clearAndSetSemantics {
            contentDescription = accessibleText
        },
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(
                imageVector = Icons.Outlined.Email,
                contentDescription = null,
                modifier = Modifier.size(14.dp)
            )
            Text(
                text = badgeText,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
internal fun ConversationBookingStatusBadge(status: BookingStatus, modifier: Modifier = Modifier) {
    val presentation = conversationBookingStatusPresentation(status)
    val statusLabel = stringResource(presentation.labelRes)
    val statusContentDescription = stringResource(R.string.trips_status_content_desc, statusLabel)

    Surface(
        modifier = modifier.clearAndSetSemantics {
            contentDescription = statusContentDescription
        },
        shape = MaterialTheme.shapes.small,
        color = presentation.containerColor,
        contentColor = presentation.contentColor
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(
                imageVector = presentation.icon,
                contentDescription = null,
                modifier = Modifier.size(14.dp)
            )
            Text(
                text = statusLabel,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

private data class ConversationBookingStatusPresentation(
    @StringRes val labelRes: Int,
    val icon: ImageVector,
    val containerColor: Color,
    val contentColor: Color
)

@Composable
private fun conversationBookingStatusPresentation(status: BookingStatus): ConversationBookingStatusPresentation =
    when (status) {
        BookingStatus.PENDING -> ConversationBookingStatusPresentation(
            labelRes = R.string.trips_status_pending,
            icon = Icons.Outlined.Info,
            containerColor = MaterialTheme.colorScheme.primaryContainer,
            contentColor = MaterialTheme.colorScheme.onPrimaryContainer
        )

        BookingStatus.CONFIRMED -> ConversationBookingStatusPresentation(
            labelRes = R.string.trips_status_confirmed,
            icon = Icons.Filled.Check,
            containerColor = MaterialTheme.colorScheme.secondaryContainer,
            contentColor = MaterialTheme.colorScheme.onSecondaryContainer
        )

        BookingStatus.DECLINED -> ConversationBookingStatusPresentation(
            labelRes = R.string.trips_status_declined,
            icon = Icons.Filled.Close,
            containerColor = MaterialTheme.colorScheme.errorContainer,
            contentColor = MaterialTheme.colorScheme.onErrorContainer
        )

        BookingStatus.CANCELLED_BY_GUEST -> ConversationBookingStatusPresentation(
            labelRes = R.string.trips_status_cancelled_by_guest,
            icon = Icons.Filled.Close,
            containerColor = MaterialTheme.colorScheme.surfaceVariant,
            contentColor = MaterialTheme.colorScheme.onSurfaceVariant
        )

        BookingStatus.CANCELLED_BY_HOST -> ConversationBookingStatusPresentation(
            labelRes = R.string.trips_status_cancelled_by_host,
            icon = Icons.Filled.Close,
            containerColor = MaterialTheme.colorScheme.errorContainer,
            contentColor = MaterialTheme.colorScheme.onErrorContainer
        )

        BookingStatus.EXPIRED -> ConversationBookingStatusPresentation(
            labelRes = R.string.trips_status_expired,
            icon = Icons.Outlined.Info,
            containerColor = MaterialTheme.colorScheme.surfaceVariant,
            contentColor = MaterialTheme.colorScheme.onSurfaceVariant
        )

        BookingStatus.COMPLETED -> ConversationBookingStatusPresentation(
            labelRes = R.string.trips_status_completed,
            icon = Icons.Filled.Check,
            containerColor = MaterialTheme.colorScheme.secondaryContainer,
            contentColor = MaterialTheme.colorScheme.onSecondaryContainer
        )
    }

@Composable
internal fun InboxErrorBanner(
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
                        )
                    )
                }
            }
        }
    }
}

@Composable
internal fun InboxCardContainer(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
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

@StringRes
internal fun conversationPropertyTypeLabelRes(propertyType: PropertyType): Int = when (propertyType) {
    PropertyType.APARTMENT -> R.string.listing_property_type_apartment
    PropertyType.HOUSE -> R.string.listing_property_type_house
    PropertyType.VILLA -> R.string.listing_property_type_villa
    PropertyType.STUDIO -> R.string.listing_property_type_studio
    PropertyType.PRIVATE_ROOM -> R.string.listing_property_type_private_room
}

private val WHITESPACE_REGEX = Regex("\\s+")

private fun avatarInitials(fullName: String): String {
    val parts = fullName.trim().split(WHITESPACE_REGEX).filter { it.isNotEmpty() }
    return when {
        parts.isEmpty() -> "?"
        parts.size == 1 -> parts.first().take(2).uppercase(Locale.US)
        else -> "${parts.first().first()}${parts.last().first()}".uppercase(Locale.US)
    }
}

private fun sampleInboxConversations(): List<ConversationSummary> = listOf(
    ConversationSummary(
        id = "conv-1",
        listingId = "lst-1",
        bookingId = "bkg-1",
        guestId = "usr-me",
        hostId = "usr-host-1",
        viewerRole = ConversationRole.GUEST,
        listing = BookingListingSummary(
            id = "lst-1",
            title = "Sunlit Loft near South Congress",
            propertyType = PropertyType.APARTMENT,
            city = "Austin",
            neighborhood = "South Congress",
            coverPhotoUrl = null
        ),
        booking = ConversationBookingSummary(
            id = "bkg-1",
            checkIn = "2027-05-10",
            checkOut = "2027-05-13",
            status = BookingStatus.CONFIRMED
        ),
        counterpart = ConversationParticipant(
            id = "usr-host-1",
            fullName = "Jordan Lee",
            avatarUrl = null
        ),
        lastMessage = ConversationLastMessage(
            id = "msg-2",
            senderId = "usr-host-1",
            body = "Early luggage drop-off at 1 PM works well. Let me know when you land.",
            createdAt = "2027-05-01T14:25:00.000Z"
        ),
        unreadCount = 2,
        lastMessageAt = "2027-05-01T14:25:00.000Z",
        createdAt = "2027-05-01T12:00:00.000Z"
    ),
    ConversationSummary(
        id = "conv-2",
        listingId = "lst-2",
        bookingId = null,
        guestId = "usr-guest-2",
        hostId = "usr-me",
        viewerRole = ConversationRole.HOST,
        listing = BookingListingSummary(
            id = "lst-2",
            title = "Quiet Courtyard Studio",
            propertyType = PropertyType.STUDIO,
            city = "Portland",
            neighborhood = "Pearl District",
            coverPhotoUrl = null
        ),
        booking = null,
        counterpart = ConversationParticipant(
            id = "usr-guest-2",
            fullName = "Sam Rivera",
            avatarUrl = null
        ),
        lastMessage = ConversationLastMessage(
            id = "msg-1",
            senderId = "usr-me",
            body = "Yes, the desk has high-speed Wi-Fi and an external monitor.",
            createdAt = "2027-04-28T09:10:00.000Z"
        ),
        unreadCount = 0,
        lastMessageAt = "2027-04-28T09:10:00.000Z",
        createdAt = "2027-04-28T08:45:00.000Z"
    )
)

@Preview(showBackground = true)
@Composable
private fun InboxScreenLightPreview() {
    MiniAirbnbTheme {
        InboxScreen(
            uiState = InboxUiState(
                conversations = sampleInboxConversations(),
                hasLoaded = true
            ),
            currentUserId = "usr-me",
            resolveMediaUrl = { null },
            onSelectConversation = {},
            onRefresh = {},
            onRetry = {},
            onExploreStays = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun InboxScreenDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        InboxScreen(
            uiState = InboxUiState(
                conversations = sampleInboxConversations(),
                hasLoaded = true,
                bannerError = "Unable to connect. Check your connection and try again.",
                isNetworkError = true,
                canRetry = true
            ),
            currentUserId = "usr-me",
            resolveMediaUrl = { null },
            onSelectConversation = {},
            onRefresh = {},
            onRetry = {},
            onExploreStays = {}
        )
    }
}
