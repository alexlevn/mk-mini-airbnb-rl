package com.miniairbnb.app.ui.trips

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.compose.AsyncImagePainter
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.CancelBookingPreview
import com.miniairbnb.app.domain.CancelPenaltyType
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.domain.MAX_CANCEL_REASON_LENGTH
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.domain.formatUsdCents
import com.miniairbnb.app.domain.formatUtcTimestamp
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TripDetailScreen(
    uiState: TripDetailUiState,
    justCreated: Boolean,
    resolveMediaUrl: (String?) -> String?,
    onNavigateBack: () -> Unit,
    onRefresh: () -> Unit,
    onRetry: () -> Unit,
    onBeginCancel: () -> Unit,
    onCancelReasonChange: (String) -> Unit,
    onDismissCancel: () -> Unit,
    onSubmitCancel: () -> Unit,
    onRetryCancel: () -> Unit,
    modifier: Modifier = Modifier,
    isOpeningConversation: Boolean = false,
    messageHostError: String? = null,
    isMessageHostNetworkError: Boolean = false,
    canRetryMessageHost: Boolean = false,
    onMessageHost: () -> Unit = {},
    reviewSection: (@Composable () -> Unit)? = null
) {
    val focusManager = LocalFocusManager.current
    val booking = uiState.booking
    val isBusy = uiState.isLoading || uiState.isRefreshing || uiState.isSubmittingCancel
    val unlockedAddress = remember(booking?.status, booking?.fullAddress) {
        if (booking?.hasUnlockedAddress == true) {
            booking.fullAddress?.trim()?.takeIf { it.isNotEmpty() }
        } else {
            null
        }
    }

    Column(modifier = modifier.fillMaxSize()) {
        // Parent shell Scaffold already consumes status bar insets; zero insets here prevents double padding.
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
                        contentDescription = stringResource(R.string.trips_detail_action_back)
                    )
                }
            },
            title = {
                Text(
                    text = stringResource(R.string.trips_detail_title),
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            },
            actions = {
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
                                R.string.trips_action_refreshing
                            } else {
                                R.string.trips_action_refresh
                            }
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        )
        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .imePadding(),
            contentAlignment = Alignment.TopCenter
        ) {
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .widthIn(max = 600.dp),
                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 20.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                when {
                    uiState.isNotFound -> {
                        item(key = "not_found", contentType = "unavailable") {
                            TripDetailUnavailableCard(
                                title = stringResource(R.string.trips_detail_not_found_title),
                                message = uiState.bannerError
                                    ?: stringResource(R.string.trips_detail_not_found_fallback),
                                onNavigateBack = onNavigateBack
                            )
                        }
                    }

                    uiState.isForbidden -> {
                        item(key = "forbidden", contentType = "unavailable") {
                            TripDetailUnavailableCard(
                                title = stringResource(R.string.trips_detail_forbidden_title),
                                message = uiState.bannerError
                                    ?: stringResource(R.string.trips_detail_forbidden_fallback),
                                onNavigateBack = onNavigateBack
                            )
                        }
                    }

                    booking != null -> {
                        val infoMessage = uiState.infoMessage
                        if (infoMessage != null) {
                            item(key = "info_banner", contentType = "banner") {
                                TripDetailCancelSuccessBanner(message = infoMessage)
                            }
                        } else if (justCreated) {
                            item(key = "created_banner", contentType = "banner") {
                                TripDetailCreatedBanner()
                            }
                        }

                        uiState.bannerError?.let { error ->
                            item(key = "error_banner", contentType = "error_banner") {
                                TripsErrorBanner(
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

                        val closedCancelError = uiState.cancelBannerError
                        if (closedCancelError != null && !uiState.isCancelSectionVisible) {
                            item(key = "cancel_error_banner", contentType = "error_banner") {
                                TripsErrorBanner(
                                    message = closedCancelError,
                                    isNetworkError = uiState.isCancelNetworkError,
                                    showRetry = uiState.canRetryCancel || uiState.isCancelNetworkError,
                                    isRetrying = uiState.isLoadingCancelPreview || uiState.isSubmittingCancel,
                                    onRetry = {
                                        focusManager.clearFocus()
                                        onRetryCancel()
                                    }
                                )
                            }
                        }

                        item(key = "status", contentType = "status") {
                            TripDetailStatusCard(booking = booking)
                        }

                        booking.cancelPenaltyType?.let { penaltyType ->
                            item(key = "cancellation_outcome", contentType = "cancellation_outcome") {
                                TripDetailCancellationOutcomeCard(
                                    penaltyType = penaltyType,
                                    penaltyCents = booking.cancelPenaltyCents ?: 0L,
                                    policy = booking.cancellationPolicySnapshot
                                )
                            }
                        }

                        item(key = "stay", contentType = "stay") {
                            TripDetailStayCard(
                                booking = booking,
                                coverUrl = remember(booking.listing.coverPhotoUrl, resolveMediaUrl) {
                                    resolveMediaUrl(booking.listing.coverPhotoUrl)
                                }
                            )
                        }

                        if (unlockedAddress != null) {
                            item(key = "unlocked_address", contentType = "unlocked_address") {
                                TripDetailUnlockedAddressCard(
                                    fullAddress = unlockedAddress,
                                    checkInInstructions = booking.checkInInstructions
                                )
                            }
                        } else if (booking.status != BookingStatus.CONFIRMED &&
                            booking.status != BookingStatus.COMPLETED
                        ) {
                            item(key = "privacy", contentType = "privacy") {
                                TripDetailPrivacyCard()
                            }
                        }

                        if (reviewSection != null) {
                            item(key = "review_section", contentType = "review_section") {
                                reviewSection()
                            }
                        }

                        item(key = "host", contentType = "host") {
                            TripDetailHostCard(
                                host = booking.host,
                                avatarUrl = remember(booking.host.avatarUrl, resolveMediaUrl) {
                                    resolveMediaUrl(booking.host.avatarUrl)
                                },
                                isOpeningConversation = isOpeningConversation,
                                isMessageHostDisabled = uiState.isSubmittingCancel,
                                messageHostError = messageHostError,
                                isMessageHostNetworkError = isMessageHostNetworkError,
                                canRetryMessageHost = canRetryMessageHost,
                                onMessageHost = {
                                    focusManager.clearFocus()
                                    onMessageHost()
                                }
                            )
                        }

                        item(key = "schedule", contentType = "schedule") {
                            TripDetailScheduleCard(booking = booking)
                        }

                        item(key = "price", contentType = "price") {
                            TripDetailPriceBreakdownCard(booking = booking)
                        }

                        item(key = "policy", contentType = "policy") {
                            TripDetailCancellationPolicyCard(
                                policy = booking.cancellationPolicySnapshot
                            )
                        }

                        if (uiState.canCancelBooking) {
                            item(key = "cancel_section", contentType = "cancel_section") {
                                if (uiState.isCancelSectionVisible) {
                                    TripDetailCancelFlowCard(
                                        uiState = uiState,
                                        isInteractionLocked = isOpeningConversation,
                                        onCancelReasonChange = onCancelReasonChange,
                                        onDismissCancel = {
                                            focusManager.clearFocus()
                                            onDismissCancel()
                                        },
                                        onSubmitCancel = {
                                            focusManager.clearFocus()
                                            onSubmitCancel()
                                        },
                                        onRetryCancel = {
                                            focusManager.clearFocus()
                                            onRetryCancel()
                                        }
                                    )
                                } else {
                                    TripDetailCancelTriggerCard(
                                        isEnabled = !isBusy && !isOpeningConversation,
                                        onBeginCancel = {
                                            focusManager.clearFocus()
                                            onBeginCancel()
                                        }
                                    )
                                }
                            }
                        }
                    }

                    uiState.isLoading -> {
                        item(key = "loading", contentType = "loading") {
                            TripDetailLoadingCard()
                        }
                    }

                    uiState.bannerError != null -> {
                        item(key = "error_only", contentType = "error_banner") {
                            TripsErrorBanner(
                                message = uiState.bannerError,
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

                    else -> {
                        item(key = "loading_fallback", contentType = "loading") {
                            TripDetailLoadingCard()
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TripDetailLoadingCard() {
    TripCardContainer {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp)
                .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            CircularProgressIndicator(
                modifier = Modifier.size(24.dp),
                strokeWidth = 2.5.dp,
                color = MaterialTheme.colorScheme.primary
            )
            Text(
                text = stringResource(R.string.trips_detail_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun TripDetailUnavailableCard(title: String, message: String, onNavigateBack: () -> Unit) {
    TripCardContainer {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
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
            Text(text = stringResource(R.string.trips_detail_action_back))
        }
    }
}

@Composable
private fun TripDetailCreatedBanner() {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp)
                .semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = stringResource(R.string.trips_detail_created_title),
                style = MaterialTheme.typography.labelLarge
            )
            Text(
                text = stringResource(R.string.trips_detail_created_message),
                style = MaterialTheme.typography.bodyMedium
            )
        }
    }
}

@Composable
private fun TripDetailCancelSuccessBanner(message: String) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp)
                .semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = stringResource(R.string.trips_detail_cancel_success_title),
                style = MaterialTheme.typography.labelLarge
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium
            )
        }
    }
}

@Composable
private fun TripDetailStatusCard(booking: GuestBookingDetail) {
    val formattedCreatedAt = remember(booking.createdAt) {
        formatUtcTimestamp(booking.createdAt) ?: booking.createdAt
    }
    val formattedExpiresAt = remember(booking.status, booking.expiresAt) {
        if (booking.status == BookingStatus.PENDING) {
            formatUtcTimestamp(booking.expiresAt) ?: booking.expiresAt
        } else {
            null
        }
    }
    val formattedConfirmedAt = remember(booking.confirmedAt) {
        booking.confirmedAt?.trim()?.takeIf { it.isNotEmpty() }?.let { raw ->
            formatUtcTimestamp(raw) ?: raw
        }
    }
    val formattedCancelledAt = remember(booking.cancelledAt) {
        booking.cancelledAt?.trim()?.takeIf { it.isNotEmpty() }?.let { raw ->
            formatUtcTimestamp(raw) ?: raw
        }
    }

    TripCardContainer {
        BookingStatusBadge(status = booking.status)

        Text(
            text = stringResource(R.string.trips_detail_requested_at, formattedCreatedAt),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        if (formattedExpiresAt != null) {
            Row(
                modifier = Modifier.semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    imageVector = Icons.Outlined.Info,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(16.dp)
                )
                Text(
                    text = stringResource(R.string.trips_expires_at, formattedExpiresAt),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.primary
                )
            }
        }

        if (formattedConfirmedAt != null) {
            Row(
                modifier = Modifier.semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    imageVector = Icons.Filled.Check,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.secondary,
                    modifier = Modifier.size(16.dp)
                )
                Text(
                    text = stringResource(R.string.trips_detail_confirmed_at, formattedConfirmedAt),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.secondary
                )
            }
        }

        if (formattedCancelledAt != null) {
            Row(
                modifier = Modifier.semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    imageVector = Icons.Filled.Close,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.error,
                    modifier = Modifier.size(16.dp)
                )
                Text(
                    text = stringResource(R.string.trips_detail_cancelled_at, formattedCancelledAt),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.error
                )
            }
        }
    }
}

@Composable
private fun TripDetailCancellationOutcomeCard(
    penaltyType: CancelPenaltyType,
    penaltyCents: Long,
    policy: CancellationPolicy
) {
    val formattedPenalty = remember(penaltyCents) { formatUsdCents(penaltyCents) }
    val policyLabelLower = stringResource(tripCancellationPolicyLabelRes(policy)).lowercase(Locale.US)
    val isFree = penaltyType == CancelPenaltyType.FREE_CANCEL
    val summaryText = if (isFree) {
        stringResource(R.string.trips_detail_penalty_free_summary, formattedPenalty)
    } else {
        stringResource(R.string.trips_detail_penalty_late_summary, formattedPenalty)
    }
    val detailNote = if (isFree) {
        stringResource(R.string.trips_detail_penalty_free_note)
    } else {
        stringResource(R.string.trips_detail_penalty_late_note, policyLabelLower)
    }
    val panelContainerColor = if (isFree) {
        MaterialTheme.colorScheme.secondaryContainer
    } else {
        MaterialTheme.colorScheme.errorContainer
    }
    val panelContentColor = if (isFree) {
        MaterialTheme.colorScheme.onSecondaryContainer
    } else {
        MaterialTheme.colorScheme.onErrorContainer
    }
    val icon = if (isFree) Icons.Filled.Check else Icons.Outlined.Warning

    TripCardContainer {
        Text(
            text = stringResource(R.string.trips_detail_penalty_section_title),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.small,
            color = panelContainerColor,
            contentColor = panelContentColor
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 10.dp)
                    .semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Text(
                    text = summaryText,
                    style = MaterialTheme.typography.labelLarge
                )
            }
        }

        Text(
            text = detailNote,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun TripDetailStayCard(booking: GuestBookingDetail, coverUrl: String?) {
    TripCardContainer {
        TripCoverPhoto(
            coverUrl = coverUrl,
            title = booking.listing.title,
            height = 200.dp
        )

        Surface(
            shape = MaterialTheme.shapes.small,
            color = MaterialTheme.colorScheme.secondaryContainer,
            contentColor = MaterialTheme.colorScheme.onSecondaryContainer
        ) {
            Text(
                text = stringResource(tripPropertyTypeLabelRes(booking.listing.propertyType)),
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
            )
        }

        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = booking.listing.title,
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = stringResource(
                    R.string.explore_listing_location,
                    booking.listing.neighborhood,
                    booking.listing.city
                ),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun TripDetailUnlockedAddressCard(fullAddress: String, checkInInstructions: String?) {
    val normalizedInstructions = remember(checkInInstructions) {
        checkInInstructions?.trim()?.takeIf { it.isNotEmpty() }
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.secondary)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics(mergeDescendants = true) {},
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Outlined.LocationOn,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSecondaryContainer,
                    modifier = Modifier.size(20.dp)
                )
                Text(
                    text = stringResource(R.string.trips_detail_address_unlocked_title),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSecondaryContainer
                )
            }

            SelectionContainer {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Column(
                        modifier = Modifier.semantics(mergeDescendants = true) {},
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.trips_detail_address_label),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                        Text(
                            text = fullAddress,
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                    }

                    HorizontalDivider(color = MaterialTheme.colorScheme.outline)

                    Column(
                        modifier = Modifier.semantics(mergeDescendants = true) {},
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.trips_detail_checkin_instructions_label),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                        Text(
                            text = normalizedInstructions
                                ?: stringResource(R.string.trips_detail_checkin_instructions_empty),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun TripDetailPrivacyCard() {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceVariant,
        contentColor = MaterialTheme.colorScheme.onSurfaceVariant,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp)
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.Top
        ) {
            Icon(
                imageVector = Icons.Outlined.Lock,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(20.dp)
            )
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = stringResource(R.string.trips_detail_privacy_title),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = stringResource(R.string.trips_detail_privacy_notice),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun TripDetailHostCard(
    host: PublicListingHost,
    avatarUrl: String?,
    isOpeningConversation: Boolean,
    isMessageHostDisabled: Boolean,
    messageHostError: String?,
    isMessageHostNetworkError: Boolean,
    canRetryMessageHost: Boolean,
    onMessageHost: () -> Unit
) {
    TripCardContainer {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            TripHostAvatar(
                fullName = host.fullName,
                avatarUrl = avatarUrl
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(
                    text = stringResource(R.string.listing_detail_hosted_by),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    text = host.fullName,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }

        OutlinedButton(
            onClick = onMessageHost,
            enabled = !isOpeningConversation && !isMessageHostDisabled,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            if (isOpeningConversation) {
                CircularProgressIndicator(
                    modifier = Modifier.size(16.dp),
                    strokeWidth = 2.dp
                )
            } else {
                Icon(
                    imageVector = Icons.Outlined.Email,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
            }
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = stringResource(
                    if (isOpeningConversation) {
                        R.string.listing_detail_opening_conversation
                    } else {
                        R.string.trips_action_message_host
                    }
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        messageHostError?.let { error ->
            TripsErrorBanner(
                message = error,
                isNetworkError = isMessageHostNetworkError,
                showRetry = canRetryMessageHost || isMessageHostNetworkError,
                isRetrying = isOpeningConversation,
                onRetry = onMessageHost
            )
        }
    }
}

@Composable
private fun TripHostAvatar(fullName: String, avatarUrl: String?) {
    val initials = remember(fullName) { tripHostInitials(fullName) }
    val avatarDescription = stringResource(R.string.listing_detail_host_avatar_desc, fullName)
    var imageState by remember(avatarUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .size(48.dp)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
            .semantics { contentDescription = avatarDescription },
        contentAlignment = Alignment.Center
    ) {
        if (avatarUrl == null || imageState !is AsyncImagePainter.State.Success) {
            Text(
                text = initials,
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant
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
                modifier = Modifier.size(18.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@Composable
private fun TripDetailScheduleCard(booking: GuestBookingDetail) {
    val formattedCheckIn = remember(booking.checkIn) { formatIsoDate(booking.checkIn) ?: booking.checkIn }
    val formattedCheckOut = remember(booking.checkOut) { formatIsoDate(booking.checkOut) ?: booking.checkOut }
    val nightsText = pluralStringResource(
        id = R.plurals.listing_detail_nights_count,
        count = booking.nights,
        booking.nights
    )
    val guestsText = pluralStringResource(
        id = R.plurals.explore_guests_selected,
        count = booking.guestsCount,
        booking.guestsCount
    )
    val normalizedNote = remember(booking.guestNote) { booking.guestNote?.trim()?.takeIf { it.isNotEmpty() } }
    val normalizedDeclineReason = remember(booking.hostDeclineReason) {
        booking.hostDeclineReason?.trim()?.takeIf { it.isNotEmpty() }
    }
    val normalizedCancelReason = remember(booking.cancelReason) {
        booking.cancelReason?.trim()?.takeIf { it.isNotEmpty() }
    }

    TripCardContainer {
        Text(
            text = stringResource(R.string.trips_detail_section_schedule),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        TripDetailKeyValueRow(
            label = stringResource(R.string.explore_label_check_in),
            value = formattedCheckIn
        )
        TripDetailKeyValueRow(
            label = stringResource(R.string.explore_label_check_out),
            value = formattedCheckOut
        )
        TripDetailKeyValueRow(
            label = stringResource(R.string.trips_detail_label_nights),
            value = nightsText
        )
        TripDetailKeyValueRow(
            label = stringResource(R.string.explore_label_guests),
            value = guestsText
        )

        if (normalizedNote != null) {
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            TripDetailNoteBlock(
                heading = stringResource(R.string.trips_detail_label_guest_note),
                body = normalizedNote
            )
        }

        if (normalizedDeclineReason != null) {
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            TripDetailNoteBlock(
                heading = stringResource(R.string.trips_detail_label_decline_reason),
                body = normalizedDeclineReason
            )
        }

        if (normalizedCancelReason != null) {
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            TripDetailNoteBlock(
                heading = stringResource(R.string.trips_detail_label_cancel_reason),
                body = normalizedCancelReason
            )
        }
    }
}

@Composable
private fun TripDetailNoteBlock(heading: String, body: String) {
    Column(
        modifier = Modifier.semantics(mergeDescendants = true) {},
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Text(
            text = heading,
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurface
        )
        Text(
            text = body,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun TripDetailPriceBreakdownCard(booking: GuestBookingDetail) {
    val nightsText = pluralStringResource(
        id = R.plurals.listing_detail_nights_count,
        count = booking.nights,
        booking.nights
    )
    val nightlyFormatted = remember(booking.nightlyPriceSnapshotCents) {
        formatUsdCents(booking.nightlyPriceSnapshotCents)
    }
    val subtotalFormatted = remember(booking.subtotalCents) {
        formatUsdCents(booking.subtotalCents)
    }
    val cleaningFeeFormatted = remember(booking.cleaningFeeSnapshotCents) {
        formatUsdCents(booking.cleaningFeeSnapshotCents)
    }
    val totalFormatted = remember(booking.totalPriceCents) {
        formatUsdCents(booking.totalPriceCents)
    }
    val nightsFormulaLabel = stringResource(
        R.string.listing_detail_quote_nights_line,
        nightlyFormatted,
        nightsText
    )

    TripCardContainer {
        Text(
            text = stringResource(R.string.trips_detail_section_price),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        TripDetailKeyValueRow(
            label = nightsFormulaLabel,
            value = subtotalFormatted
        )
        TripDetailKeyValueRow(
            label = stringResource(R.string.listing_detail_quote_cleaning_fee),
            value = cleaningFeeFormatted
        )

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = stringResource(R.string.listing_detail_quote_total),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.weight(1f)
            )
            Spacer(modifier = Modifier.width(12.dp))
            Text(
                text = totalFormatted,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.primary,
                textAlign = TextAlign.End
            )
        }
    }
}

@Composable
private fun TripDetailCancellationPolicyCard(policy: CancellationPolicy) {
    TripCardContainer {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                text = stringResource(R.string.trips_detail_section_cancellation),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = stringResource(tripCancellationPolicyLabelRes(policy)),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.primary
            )
            Text(
                text = stringResource(tripCancellationPolicyDescriptionRes(policy)),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun TripDetailCancelTriggerCard(isEnabled: Boolean, onBeginCancel: () -> Unit) {
    TripCardContainer {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = stringResource(R.string.trips_detail_cancel_card_title),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = stringResource(R.string.trips_detail_cancel_card_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        val borderColor = if (isEnabled) {
            MaterialTheme.colorScheme.error
        } else {
            MaterialTheme.colorScheme.outline
        }
        OutlinedButton(
            onClick = onBeginCancel,
            enabled = isEnabled,
            border = BorderStroke(1.dp, borderColor),
            colors = ButtonDefaults.outlinedButtonColors(
                contentColor = MaterialTheme.colorScheme.error
            ),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(
                text = stringResource(R.string.trips_detail_cancel_action_open),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun TripDetailCancelFlowCard(
    uiState: TripDetailUiState,
    isInteractionLocked: Boolean,
    onCancelReasonChange: (String) -> Unit,
    onDismissCancel: () -> Unit,
    onSubmitCancel: () -> Unit,
    onRetryCancel: () -> Unit
) {
    val preview = uiState.cancelPreview
    val isSubmitting = uiState.isSubmittingCancel
    val isLoadingPreview = uiState.isLoadingCancelPreview

    TripCardContainer {
        Text(
            text = stringResource(R.string.trips_detail_cancel_card_title),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        if (isLoadingPreview) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 4.dp)
                    .semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                CircularProgressIndicator(
                    modifier = Modifier.size(20.dp),
                    strokeWidth = 2.dp,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = stringResource(R.string.trips_detail_cancel_preview_loading),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        uiState.cancelBannerError?.let { error ->
            TripsErrorBanner(
                message = error,
                isNetworkError = uiState.isCancelNetworkError,
                showRetry = uiState.canRetryCancel || uiState.isCancelNetworkError,
                isRetrying = isLoadingPreview || isSubmitting,
                onRetry = onRetryCancel
            )
        }

        if (preview != null) {
            TripDetailCancelPreviewSummary(preview = preview)

            val trimmedLength = uiState.cancelReasonInput.trim().length
            val hasInvalidChars = uiState.cancelReasonInput.contains('\u0000')
            val isOverLimit = trimmedLength > MAX_CANCEL_REASON_LENGTH
            val inlineError = when {
                uiState.cancelValidationError != null -> uiState.cancelValidationError
                hasInvalidChars -> stringResource(R.string.trips_detail_cancel_reason_invalid_chars)
                isOverLimit -> pluralStringResource(
                    id = R.plurals.trips_detail_cancel_reason_too_long,
                    count = MAX_CANCEL_REASON_LENGTH,
                    MAX_CANCEL_REASON_LENGTH
                )
                else -> null
            }
            val counterDescription = pluralStringResource(
                id = R.plurals.booking_request_note_counter_desc,
                count = trimmedLength,
                trimmedLength,
                MAX_CANCEL_REASON_LENGTH
            )

            OutlinedTextField(
                value = uiState.cancelReasonInput,
                onValueChange = onCancelReasonChange,
                enabled = !isSubmitting && !isInteractionLocked,
                modifier = Modifier.fillMaxWidth(),
                label = {
                    Text(text = stringResource(R.string.trips_detail_cancel_reason_label))
                },
                placeholder = {
                    Text(text = stringResource(R.string.trips_detail_cancel_reason_placeholder))
                },
                isError = inlineError != null,
                minLines = 2,
                maxLines = 4,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                supportingText = {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.Top
                    ) {
                        Text(
                            text = inlineError ?: pluralStringResource(
                                id = R.plurals.trips_detail_cancel_reason_helper,
                                count = MAX_CANCEL_REASON_LENGTH,
                                MAX_CANCEL_REASON_LENGTH
                            ),
                            modifier = Modifier.weight(1f)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = stringResource(
                                R.string.booking_request_note_counter,
                                trimmedLength,
                                MAX_CANCEL_REASON_LENGTH
                            ),
                            modifier = Modifier.semantics { contentDescription = counterDescription },
                            maxLines = 1
                        )
                    }
                }
            )

            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Button(
                    onClick = onSubmitCancel,
                    enabled = !isSubmitting && !isLoadingPreview && !isInteractionLocked && !isOverLimit &&
                        !hasInvalidChars,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.error,
                        contentColor = MaterialTheme.colorScheme.onError
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                ) {
                    if (isSubmitting) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.onError
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                    }
                    Text(
                        text = stringResource(
                            if (isSubmitting) {
                                R.string.trips_detail_cancel_action_submitting
                            } else {
                                R.string.trips_detail_cancel_action_confirm
                            }
                        ),
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                OutlinedButton(
                    onClick = onDismissCancel,
                    enabled = !isSubmitting,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                ) {
                    Text(
                        text = stringResource(R.string.trips_detail_cancel_action_keep),
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        } else {
            OutlinedButton(
                onClick = onDismissCancel,
                enabled = !isSubmitting,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
            ) {
                Text(
                    text = stringResource(R.string.trips_detail_cancel_action_keep),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TripDetailCancelPreviewSummary(preview: CancelBookingPreview) {
    val isFree = preview.cancelPenaltyType == CancelPenaltyType.FREE_CANCEL
    val formattedPenalty = remember(preview.cancelPenaltyCents) {
        formatUsdCents(preview.cancelPenaltyCents)
    }
    val formattedTotal = remember(preview.totalPriceCents) {
        formatUsdCents(preview.totalPriceCents)
    }
    val policyLabelLower = stringResource(
        tripCancellationPolicyLabelRes(preview.cancellationPolicy)
    ).lowercase(Locale.US)
    val feeSummary = if (isFree) {
        formattedPenalty
    } else {
        stringResource(
            R.string.trips_detail_cancel_preview_fee_of_total,
            formattedPenalty,
            formattedTotal
        )
    }
    val explanationText = when {
        preview.status == BookingStatus.PENDING ->
            stringResource(R.string.trips_detail_cancel_preview_pending_note)
        isFree ->
            stringResource(R.string.trips_detail_cancel_preview_free_note, policyLabelLower)
        else ->
            stringResource(
                R.string.trips_detail_cancel_preview_late_note,
                formattedPenalty,
                formattedTotal,
                policyLabelLower
            )
    }
    val formattedDeadline = remember(preview.freeCancelDeadline) {
        preview.freeCancelDeadline?.trim()?.takeIf { it.isNotEmpty() }?.let { raw ->
            formatUtcTimestamp(raw) ?: raw
        }
    }
    val formattedEvaluatedAt = remember(preview.evaluatedAt) {
        formatUtcTimestamp(preview.evaluatedAt) ?: preview.evaluatedAt
    }
    val panelContainerColor = if (isFree) {
        MaterialTheme.colorScheme.secondaryContainer
    } else {
        MaterialTheme.colorScheme.errorContainer
    }
    val panelContentColor = if (isFree) {
        MaterialTheme.colorScheme.onSecondaryContainer
    } else {
        MaterialTheme.colorScheme.onErrorContainer
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = panelContainerColor,
        contentColor = panelContentColor
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp)
                .semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(
                        imageVector = if (isFree) Icons.Filled.Check else Icons.Outlined.Warning,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                    Text(
                        text = stringResource(
                            if (isFree) {
                                R.string.trips_detail_cancel_preview_free_title
                            } else {
                                R.string.trips_detail_cancel_preview_late_title
                            }
                        ),
                        style = MaterialTheme.typography.labelLarge
                    )
                }
                Text(
                    text = feeSummary,
                    style = MaterialTheme.typography.titleMedium
                )
            }

            Text(
                text = explanationText,
                style = MaterialTheme.typography.bodyMedium
            )

            if (formattedDeadline != null) {
                Text(
                    text = stringResource(
                        R.string.trips_detail_cancel_preview_deadline,
                        formattedDeadline
                    ),
                    style = MaterialTheme.typography.labelMedium
                )
            }

            Text(
                text = stringResource(
                    R.string.trips_detail_cancel_preview_evaluated_at,
                    formattedEvaluatedAt
                ),
                style = MaterialTheme.typography.labelMedium
            )
        }
    }
}

@Composable
private fun TripDetailKeyValueRow(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {},
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.Top
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f)
        )
        Spacer(modifier = Modifier.width(12.dp))
        Text(
            text = value,
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurface,
            textAlign = TextAlign.End,
            modifier = Modifier.weight(1f, fill = false)
        )
    }
}

private fun tripHostInitials(fullName: String): String {
    val parts = fullName.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
    if (parts.isEmpty()) {
        return "?"
    }
    return parts.take(2)
        .map { part -> part.first().uppercaseChar() }
        .joinToString(separator = "")
        .uppercase(Locale.US)
}

@Preview(showBackground = true)
@Composable
private fun TripDetailScreenLightPreview() {
    val sampleBooking = GuestBookingDetail(
        id = "bkg-1",
        listingId = "lst-1",
        guestId = "usr-1",
        checkIn = "2027-04-10",
        checkOut = "2027-04-13",
        nights = 3,
        guestsCount = 2,
        nightlyPriceSnapshotCents = 14_500L,
        cleaningFeeSnapshotCents = 3_500L,
        totalPriceCents = 47_000L,
        cancellationPolicySnapshot = CancellationPolicy.MODERATE,
        status = BookingStatus.PENDING,
        expiresAt = "2027-04-08T15:30:00.000Z",
        createdAt = "2027-04-07T15:30:00.000Z",
        listing = BookingListingSummary(
            id = "lst-1",
            title = "Sunlit Loft near South Congress",
            propertyType = PropertyType.APARTMENT,
            city = "Austin",
            neighborhood = "South Congress",
            coverPhotoUrl = null
        ),
        host = PublicListingHost(
            id = "usr-host-1",
            fullName = "Jordan Lee",
            avatarUrl = null
        ),
        guestNote = "Arriving around 4 PM by train. Looking forward to staying!",
        hostDeclineReason = null,
        cancelReason = null,
        cancelPenaltyType = null,
        cancelPenaltyCents = null,
        confirmedAt = null,
        cancelledAt = null,
        updatedAt = "2027-04-07T15:30:00.000Z"
    )

    MiniAirbnbTheme {
        TripDetailScreen(
            uiState = TripDetailUiState(
                bookingId = sampleBooking.id,
                booking = sampleBooking,
                hasLoaded = true
            ),
            justCreated = true,
            resolveMediaUrl = { null },
            onNavigateBack = {},
            onRefresh = {},
            onRetry = {},
            onBeginCancel = {},
            onCancelReasonChange = {},
            onDismissCancel = {},
            onSubmitCancel = {},
            onRetryCancel = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun TripDetailScreenDarkPreview() {
    val sampleBooking = GuestBookingDetail(
        id = "bkg-2",
        listingId = "lst-2",
        guestId = "usr-1",
        checkIn = "2027-05-01",
        checkOut = "2027-05-05",
        nights = 4,
        guestsCount = 3,
        nightlyPriceSnapshotCents = 18_000L,
        cleaningFeeSnapshotCents = 4_000L,
        totalPriceCents = 76_000L,
        cancellationPolicySnapshot = CancellationPolicy.FLEXIBLE,
        status = BookingStatus.PENDING,
        expiresAt = "2027-04-29T18:00:00.000Z",
        createdAt = "2027-04-28T18:00:00.000Z",
        listing = BookingListingSummary(
            id = "lst-2",
            title = "Cedar Ridge Cabin",
            propertyType = PropertyType.HOUSE,
            city = "Asheville",
            neighborhood = "West Asheville",
            coverPhotoUrl = null
        ),
        host = PublicListingHost(
            id = "usr-host-2",
            fullName = "Taylor Reed",
            avatarUrl = null
        ),
        guestNote = null,
        hostDeclineReason = null,
        cancelReason = null,
        cancelPenaltyType = null,
        cancelPenaltyCents = null,
        confirmedAt = null,
        cancelledAt = null,
        updatedAt = "2027-04-28T18:00:00.000Z"
    )

    MiniAirbnbTheme(darkTheme = true) {
        TripDetailScreen(
            uiState = TripDetailUiState(
                bookingId = sampleBooking.id,
                booking = sampleBooking,
                hasLoaded = true
            ),
            justCreated = false,
            resolveMediaUrl = { null },
            onNavigateBack = {},
            onRefresh = {},
            onRetry = {},
            onBeginCancel = {},
            onCancelReasonChange = {},
            onDismissCancel = {},
            onSubmitCancel = {},
            onRetryCancel = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun TripDetailScreenConfirmedPreview() {
    val sampleBooking = GuestBookingDetail(
        id = "bkg-3",
        listingId = "lst-1",
        guestId = "usr-1",
        checkIn = "2027-06-10",
        checkOut = "2027-06-13",
        nights = 3,
        guestsCount = 2,
        nightlyPriceSnapshotCents = 14_500L,
        cleaningFeeSnapshotCents = 3_500L,
        totalPriceCents = 47_000L,
        cancellationPolicySnapshot = CancellationPolicy.MODERATE,
        status = BookingStatus.CONFIRMED,
        expiresAt = "2027-06-08T15:30:00.000Z",
        createdAt = "2027-06-07T15:30:00.000Z",
        listing = BookingListingSummary(
            id = "lst-1",
            title = "Sunlit Loft near South Congress",
            propertyType = PropertyType.APARTMENT,
            city = "Austin",
            neighborhood = "South Congress",
            coverPhotoUrl = null
        ),
        host = PublicListingHost(
            id = "usr-host-1",
            fullName = "Jordan Lee",
            avatarUrl = null
        ),
        guestNote = "Arriving around 4 PM by train.",
        hostDeclineReason = null,
        cancelReason = null,
        cancelPenaltyType = null,
        cancelPenaltyCents = null,
        confirmedAt = "2027-06-07T18:15:00.000Z",
        cancelledAt = null,
        updatedAt = "2027-06-07T18:15:00.000Z",
        fullAddress = "1420 South Congress Ave, Unit 4B, Austin, TX 78704",
        checkInInstructions = "Keypad code 4829# at the side gate. Check-in starts at 3:00 PM."
    )

    MiniAirbnbTheme {
        TripDetailScreen(
            uiState = TripDetailUiState(
                bookingId = sampleBooking.id,
                booking = sampleBooking,
                hasLoaded = true
            ),
            justCreated = false,
            resolveMediaUrl = { null },
            onNavigateBack = {},
            onRefresh = {},
            onRetry = {},
            onBeginCancel = {},
            onCancelReasonChange = {},
            onDismissCancel = {},
            onSubmitCancel = {},
            onRetryCancel = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun TripDetailScreenCancelPreviewLightPreview() {
    val sampleBooking = GuestBookingDetail(
        id = "bkg-4",
        listingId = "lst-1",
        guestId = "usr-1",
        checkIn = "2027-06-10",
        checkOut = "2027-06-13",
        nights = 3,
        guestsCount = 2,
        nightlyPriceSnapshotCents = 14_500L,
        cleaningFeeSnapshotCents = 3_500L,
        totalPriceCents = 47_000L,
        cancellationPolicySnapshot = CancellationPolicy.MODERATE,
        status = BookingStatus.CONFIRMED,
        expiresAt = "2027-06-08T15:30:00.000Z",
        createdAt = "2027-06-07T15:30:00.000Z",
        listing = BookingListingSummary(
            id = "lst-1",
            title = "Sunlit Loft near South Congress",
            propertyType = PropertyType.APARTMENT,
            city = "Austin",
            neighborhood = "South Congress",
            coverPhotoUrl = null
        ),
        host = PublicListingHost(
            id = "usr-host-1",
            fullName = "Jordan Lee",
            avatarUrl = null
        ),
        guestNote = null,
        hostDeclineReason = null,
        cancelReason = null,
        cancelPenaltyType = null,
        cancelPenaltyCents = null,
        confirmedAt = "2027-06-07T18:15:00.000Z",
        cancelledAt = null,
        updatedAt = "2027-06-07T18:15:00.000Z",
        fullAddress = "1420 South Congress Ave, Unit 4B, Austin, TX 78704",
        checkInInstructions = null
    )
    val samplePreview = CancelBookingPreview(
        bookingId = sampleBooking.id,
        status = BookingStatus.CONFIRMED,
        cancellationPolicy = CancellationPolicy.MODERATE,
        cancelPenaltyType = CancelPenaltyType.LATE_CANCEL,
        cancelPenaltyCents = 23_500L,
        totalPriceCents = 47_000L,
        nightlyPriceSnapshotCents = 14_500L,
        freeCancelDeadline = "2027-06-05T00:00:00.000Z",
        evaluatedAt = "2027-06-08T12:00:00.000Z"
    )

    MiniAirbnbTheme {
        TripDetailScreen(
            uiState = TripDetailUiState(
                bookingId = sampleBooking.id,
                booking = sampleBooking,
                hasLoaded = true,
                isCancelSectionVisible = true,
                cancelPreview = samplePreview,
                cancelReasonInput = "Flight rescheduled by airline."
            ),
            justCreated = false,
            resolveMediaUrl = { null },
            onNavigateBack = {},
            onRefresh = {},
            onRetry = {},
            onBeginCancel = {},
            onCancelReasonChange = {},
            onDismissCancel = {},
            onSubmitCancel = {},
            onRetryCancel = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun TripDetailScreenCancelledDarkPreview() {
    val sampleBooking = GuestBookingDetail(
        id = "bkg-5",
        listingId = "lst-1",
        guestId = "usr-1",
        checkIn = "2027-06-10",
        checkOut = "2027-06-13",
        nights = 3,
        guestsCount = 2,
        nightlyPriceSnapshotCents = 14_500L,
        cleaningFeeSnapshotCents = 3_500L,
        totalPriceCents = 47_000L,
        cancellationPolicySnapshot = CancellationPolicy.FLEXIBLE,
        status = BookingStatus.CANCELLED_BY_GUEST,
        expiresAt = "2027-06-08T15:30:00.000Z",
        createdAt = "2027-06-01T15:30:00.000Z",
        listing = BookingListingSummary(
            id = "lst-1",
            title = "Sunlit Loft near South Congress",
            propertyType = PropertyType.APARTMENT,
            city = "Austin",
            neighborhood = "South Congress",
            coverPhotoUrl = null
        ),
        host = PublicListingHost(
            id = "usr-host-1",
            fullName = "Jordan Lee",
            avatarUrl = null
        ),
        guestNote = null,
        hostDeclineReason = null,
        cancelReason = "Travel plans changed.",
        cancelPenaltyType = CancelPenaltyType.FREE_CANCEL,
        cancelPenaltyCents = 0L,
        confirmedAt = "2027-06-01T18:15:00.000Z",
        cancelledAt = "2027-06-03T09:00:00.000Z",
        updatedAt = "2027-06-03T09:00:00.000Z"
    )

    MiniAirbnbTheme(darkTheme = true) {
        TripDetailScreen(
            uiState = TripDetailUiState(
                bookingId = sampleBooking.id,
                booking = sampleBooking,
                hasLoaded = true,
                infoMessage = "Booking cancelled. Free cancellation · $0 reference fee."
            ),
            justCreated = false,
            resolveMediaUrl = { null },
            onNavigateBack = {},
            onRefresh = {},
            onRetry = {},
            onBeginCancel = {},
            onCancelReasonChange = {},
            onDismissCancel = {},
            onSubmitCancel = {},
            onRetryCancel = {}
        )
    }
}
