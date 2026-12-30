package com.miniairbnb.app.ui.inbox

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.outlined.DateRange
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.compose.AsyncImagePainter
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.ConversationBookingSummary
import com.miniairbnb.app.domain.ConversationLastMessage
import com.miniairbnb.app.domain.ConversationMessage
import com.miniairbnb.app.domain.ConversationParticipant
import com.miniairbnb.app.domain.ConversationRole
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.MAX_MESSAGE_BODY_LENGTH
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.domain.formatUtcTimestamp
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(
    uiState: ChatUiState,
    currentUserId: String,
    resolveMediaUrl: (String?) -> String?,
    onNavigateBack: () -> Unit,
    onRefresh: () -> Unit,
    onRetry: () -> Unit,
    onDraftBodyChange: (String) -> Unit,
    onSendMessage: () -> Unit,
    modifier: Modifier = Modifier
) {
    val focusManager = LocalFocusManager.current
    val listState = rememberLazyListState()
    val conversation = uiState.conversation
    val isTerminalAccessError = uiState.isForbidden || uiState.isNotFound
    val isBusy = uiState.isLoading || uiState.isRefreshing || uiState.isSending
    val lastMessageId = uiState.messages.lastOrNull()?.id
    val headerItemCount = (if (conversation != null) 1 else 0) + (if (uiState.bannerError != null) 1 else 0)

    LaunchedEffect(lastMessageId) {
        if (lastMessageId != null && !isTerminalAccessError) {
            val targetIndex = headerItemCount + uiState.messages.lastIndex
            if (targetIndex >= 0) {
                listState.animateScrollToItem(targetIndex)
            }
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .imePadding()
    ) {
        // Parent shell Scaffold already consumes status bar insets; zero insets here avoids double padding.
        TopAppBar(
            windowInsets = WindowInsets(0, 0, 0, 0),
            colors = TopAppBarDefaults.topAppBarColors(
                containerColor = MaterialTheme.colorScheme.surface,
                titleContentColor = MaterialTheme.colorScheme.onSurface
            ),
            navigationIcon = {
                IconButton(onClick = onNavigateBack) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = stringResource(R.string.chat_action_back)
                    )
                }
            },
            title = {
                Text(
                    text = conversation?.counterpart?.fullName ?: stringResource(R.string.chat_title_fallback),
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            },
            actions = {
                if (!isTerminalAccessError) {
                    TextButton(
                        onClick = {
                            focusManager.clearFocus()
                            onRefresh()
                        },
                        enabled = !isBusy,
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) {
                        if (uiState.isRefreshing) {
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
                                if (uiState.isRefreshing) {
                                    R.string.inbox_action_refreshing
                                } else {
                                    R.string.inbox_action_refresh
                                }
                            ),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        )
        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            contentAlignment = Alignment.TopCenter
        ) {
            LazyColumn(
                state = listState,
                modifier = Modifier
                    .fillMaxSize()
                    .widthIn(max = 600.dp),
                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                when {
                    uiState.isForbidden -> {
                        item(key = "forbidden", contentType = "unavailable") {
                            ChatUnavailableCard(
                                icon = Icons.Outlined.Lock,
                                title = stringResource(R.string.chat_forbidden_title),
                                message = uiState.bannerError
                                    ?: stringResource(R.string.chat_forbidden_fallback),
                                onNavigateBack = onNavigateBack
                            )
                        }
                    }

                    uiState.isNotFound -> {
                        item(key = "not_found", contentType = "unavailable") {
                            ChatUnavailableCard(
                                icon = Icons.Outlined.Info,
                                title = stringResource(R.string.chat_not_found_title),
                                message = uiState.bannerError
                                    ?: stringResource(R.string.chat_not_found_fallback),
                                onNavigateBack = onNavigateBack
                            )
                        }
                    }

                    else -> {
                        if (conversation != null) {
                            item(key = "context", contentType = "context") {
                                ChatContextCard(
                                    conversation = conversation,
                                    avatarUrl = remember(conversation.counterpart.avatarUrl, resolveMediaUrl) {
                                        resolveMediaUrl(conversation.counterpart.avatarUrl)
                                    },
                                    coverPhotoUrl = remember(conversation.listing.coverPhotoUrl, resolveMediaUrl) {
                                        resolveMediaUrl(conversation.listing.coverPhotoUrl)
                                    }
                                )
                            }
                        }

                        uiState.bannerError?.let { error ->
                            item(key = "error_banner", contentType = "error_banner") {
                                InboxErrorBanner(
                                    message = error,
                                    isNetworkError = uiState.isNetworkError,
                                    showRetry = uiState.canRetry || uiState.isNetworkError,
                                    isRetrying = isBusy,
                                    onRetry = {
                                        focusManager.clearFocus()
                                        onRetry()
                                    }
                                )
                            }
                        }

                        val showLoading = !uiState.hasLoaded &&
                            uiState.messages.isEmpty() &&
                            uiState.bannerError == null
                        val showEmpty = uiState.hasLoaded && uiState.messages.isEmpty()

                        if (showLoading) {
                            item(key = "loading", contentType = "loading") {
                                ChatLoadingCard()
                            }
                        } else if (showEmpty) {
                            item(key = "empty", contentType = "empty") {
                                ChatEmptyThreadCard()
                            }
                        } else {
                            items(
                                items = uiState.messages,
                                key = { it.id },
                                contentType = { message ->
                                    if (message.senderId == currentUserId) {
                                        "outgoing_message"
                                    } else {
                                        "incoming_message"
                                    }
                                }
                            ) { message ->
                                ChatMessageBubble(
                                    message = message,
                                    isFromCurrentUser = message.senderId == currentUserId,
                                    counterpartName = conversation?.counterpart?.fullName
                                )
                            }
                        }
                    }
                }
            }
        }

        if (!isTerminalAccessError) {
            ChatComposerBar(
                draftBody = uiState.draftBody,
                validationError = uiState.validationError,
                isSending = uiState.isSending,
                onDraftBodyChange = onDraftBodyChange,
                onSend = {
                    focusManager.clearFocus()
                    onSendMessage()
                }
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChatContextCard(conversation: ConversationSummary, avatarUrl: String?, coverPhotoUrl: String?) {
    val roleSubtitle = stringResource(
        if (conversation.viewerRole == ConversationRole.GUEST) {
            R.string.chat_role_host_subtitle
        } else {
            R.string.chat_role_guest_subtitle
        }
    )
    val propertyTypeLabel = stringResource(conversationPropertyTypeLabelRes(conversation.listing.propertyType))
    val propertyAndLocation = stringResource(
        R.string.chat_property_and_location,
        propertyTypeLabel,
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

    InboxCardContainer {
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.align(Alignment.CenterVertically),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                CounterpartAvatar(
                    fullName = conversation.counterpart.fullName,
                    avatarUrl = avatarUrl,
                    size = 44.dp
                )
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        text = conversation.counterpart.fullName,
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = roleSubtitle,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            ConversationRoleBadge(
                role = conversation.viewerRole,
                modifier = Modifier.align(Alignment.CenterVertically)
            )
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            ChatListingThumbnail(
                coverUrl = coverPhotoUrl,
                title = conversation.listing.title
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = conversation.listing.title,
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = propertyAndLocation,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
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
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

@Composable
private fun ChatListingThumbnail(coverUrl: String?, title: String) {
    val coverDescription = stringResource(R.string.chat_listing_cover_desc, title)
    var imageState by remember(coverUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .size(56.dp)
            .clip(MaterialTheme.shapes.small)
            .background(MaterialTheme.colorScheme.surfaceVariant),
        contentAlignment = Alignment.Center
    ) {
        if (coverUrl == null || imageState !is AsyncImagePainter.State.Success) {
            Icon(
                imageVector = Icons.Outlined.Home,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(24.dp)
            )
        }

        if (coverUrl != null) {
            AsyncImage(
                model = coverUrl,
                contentDescription = coverDescription,
                contentScale = ContentScale.Crop,
                onState = { imageState = it },
                modifier = Modifier.fillMaxSize()
            )
        }

        if (coverUrl != null && imageState is AsyncImagePainter.State.Loading) {
            CircularProgressIndicator(
                modifier = Modifier.size(18.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChatMessageBubble(message: ConversationMessage, isFromCurrentUser: Boolean, counterpartName: String?) {
    val senderLabel = if (isFromCurrentUser) {
        stringResource(R.string.chat_sender_you)
    } else {
        counterpartName?.takeIf { it.isNotBlank() } ?: stringResource(R.string.chat_sender_counterpart)
    }
    val formattedTimestamp = remember(message.createdAt) {
        formatUtcTimestamp(message.createdAt) ?: message.createdAt
    }
    val containerColor = if (isFromCurrentUser) {
        MaterialTheme.colorScheme.primaryContainer
    } else {
        MaterialTheme.colorScheme.surface
    }
    val contentColor = if (isFromCurrentUser) {
        MaterialTheme.colorScheme.onPrimaryContainer
    } else {
        MaterialTheme.colorScheme.onSurface
    }
    val secondaryColor = if (isFromCurrentUser) {
        MaterialTheme.colorScheme.onPrimaryContainer
    } else {
        MaterialTheme.colorScheme.onSurfaceVariant
    }
    val bubbleBorder = if (isFromCurrentUser) {
        null
    } else {
        BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(
                start = if (isFromCurrentUser) 32.dp else 0.dp,
                end = if (isFromCurrentUser) 0.dp else 32.dp
            ),
        horizontalArrangement = if (isFromCurrentUser) Arrangement.End else Arrangement.Start
    ) {
        Surface(
            modifier = Modifier.widthIn(max = 440.dp),
            shape = MaterialTheme.shapes.medium,
            color = containerColor,
            contentColor = contentColor,
            border = bubbleBorder
        ) {
            Column(
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = senderLabel,
                    style = MaterialTheme.typography.labelMedium,
                    color = secondaryColor,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )

                SelectionContainer {
                    Text(
                        text = message.body,
                        style = MaterialTheme.typography.bodyMedium,
                        color = contentColor
                    )
                }

                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = formattedTimestamp,
                        style = MaterialTheme.typography.labelMedium,
                        color = secondaryColor,
                        modifier = Modifier.align(Alignment.CenterVertically)
                    )

                    if (isFromCurrentUser && message.readAt != null) {
                        Row(
                            modifier = Modifier.align(Alignment.CenterVertically),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(3.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Check,
                                contentDescription = null,
                                tint = secondaryColor,
                                modifier = Modifier.size(14.dp)
                            )
                            Text(
                                text = stringResource(R.string.chat_message_read),
                                style = MaterialTheme.typography.labelMedium,
                                color = secondaryColor
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ChatLoadingCard() {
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
                text = stringResource(R.string.chat_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun ChatEmptyThreadCard() {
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
                    text = stringResource(R.string.chat_empty_title),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            Text(
                text = stringResource(R.string.chat_empty_description),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun ChatUnavailableCard(icon: ImageVector, title: String, message: String, onNavigateBack: () -> Unit) {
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
                    imageVector = icon,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.error
                )
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        OutlinedButton(
            onClick = onNavigateBack,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(
                text = stringResource(R.string.chat_action_back),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun ChatComposerBar(
    draftBody: String,
    validationError: String?,
    isSending: Boolean,
    onDraftBodyChange: (String) -> Unit,
    onSend: () -> Unit
) {
    val characterCount = draftBody.length
    val isOverLimit = characterCount > MAX_MESSAGE_BODY_LENGTH
    val canSend = !isSending && draftBody.trim().isNotEmpty() && !isOverLimit
    val inlineError = validationError ?: if (isOverLimit) {
        pluralStringResource(
            id = R.plurals.chat_composer_too_long,
            count = MAX_MESSAGE_BODY_LENGTH,
            MAX_MESSAGE_BODY_LENGTH
        )
    } else {
        null
    }
    val counterText = stringResource(R.string.chat_composer_counter, characterCount, MAX_MESSAGE_BODY_LENGTH)
    val counterDesc = pluralStringResource(
        id = R.plurals.chat_composer_counter_desc,
        count = characterCount,
        characterCount,
        MAX_MESSAGE_BODY_LENGTH
    )

    HorizontalDivider(color = MaterialTheme.colorScheme.outline)
    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surface
    ) {
        Box(
            modifier = Modifier.fillMaxWidth(),
            contentAlignment = Alignment.Center
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 600.dp)
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = draftBody,
                    onValueChange = onDraftBodyChange,
                    enabled = !isSending,
                    isError = inlineError != null,
                    label = { Text(stringResource(R.string.chat_composer_label)) },
                    placeholder = { Text(stringResource(R.string.chat_composer_placeholder)) },
                    minLines = 1,
                    maxLines = 4,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.fillMaxWidth()
                )

                if (inlineError != null) {
                    Text(
                        text = inlineError,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.error
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = counterText,
                        style = MaterialTheme.typography.labelMedium,
                        color = if (isOverLimit) {
                            MaterialTheme.colorScheme.error
                        } else {
                            MaterialTheme.colorScheme.onSurfaceVariant
                        },
                        modifier = Modifier.semantics { contentDescription = counterDesc }
                    )

                    Button(
                        onClick = onSend,
                        enabled = canSend,
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) {
                        if (isSending) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.onPrimary
                            )
                        } else {
                            Icon(
                                imageVector = Icons.AutoMirrored.Filled.Send,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = stringResource(
                                if (isSending) R.string.chat_action_sending else R.string.chat_action_send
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

private fun sampleChatConversation(): ConversationSummary = ConversationSummary(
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
        body = "Early luggage drop-off at 1 PM works well.",
        createdAt = "2027-05-01T14:25:00.000Z"
    ),
    unreadCount = 0,
    lastMessageAt = "2027-05-01T14:25:00.000Z",
    createdAt = "2027-05-01T12:00:00.000Z"
)

private fun sampleChatMessages(): List<ConversationMessage> = listOf(
    ConversationMessage(
        id = "msg-1",
        conversationId = "conv-1",
        senderId = "usr-me",
        body = "Hi Jordan, could we drop off our bags around 1 PM on check-in day?",
        readAt = "2027-05-01T14:20:00.000Z",
        createdAt = "2027-05-01T14:10:00.000Z"
    ),
    ConversationMessage(
        id = "msg-2",
        conversationId = "conv-1",
        senderId = "usr-host-1",
        body = "Early luggage drop-off at 1 PM works well. Let me know when you land.",
        readAt = "2027-05-01T14:26:00.000Z",
        createdAt = "2027-05-01T14:25:00.000Z"
    )
)

@Preview(showBackground = true)
@Composable
private fun ChatScreenLightPreview() {
    MiniAirbnbTheme {
        ChatScreen(
            uiState = ChatUiState(
                conversationId = "conv-1",
                conversation = sampleChatConversation(),
                messages = sampleChatMessages(),
                draftBody = "Thanks! Our flight lands around noon.",
                hasLoaded = true
            ),
            currentUserId = "usr-me",
            resolveMediaUrl = { null },
            onNavigateBack = {},
            onRefresh = {},
            onRetry = {},
            onDraftBodyChange = {},
            onSendMessage = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun ChatScreenDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        ChatScreen(
            uiState = ChatUiState(
                conversationId = "conv-1",
                conversation = sampleChatConversation(),
                messages = sampleChatMessages(),
                hasLoaded = true,
                bannerError = "Unable to connect. Check your connection and try again.",
                isNetworkError = true,
                canRetry = true
            ),
            currentUserId = "usr-me",
            resolveMediaUrl = { null },
            onNavigateBack = {},
            onRefresh = {},
            onRetry = {},
            onDraftBodyChange = {},
            onSendMessage = {}
        )
    }
}
