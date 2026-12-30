package com.miniairbnb.app.ui.hostbookings

import androidx.annotation.PluralsRes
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.DateRange
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import com.miniairbnb.app.domain.CancelPenaltyType
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.HostBookingDetail
import com.miniairbnb.app.domain.MAX_CANCEL_REASON_LENGTH
import com.miniairbnb.app.domain.MAX_DECLINE_REASON_LENGTH
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.domain.formatUsdCents
import com.miniairbnb.app.domain.formatUtcTimestamp
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import com.miniairbnb.app.ui.trips.BookingStatusBadge
import com.miniairbnb.app.ui.trips.TripCoverPhoto
import com.miniairbnb.app.ui.trips.tripCancellationPolicyLabelRes
import com.miniairbnb.app.ui.trips.tripPropertyTypeLabelRes
import java.util.Locale

@Composable
fun HostBookingsScreen(
    uiState: HostBookingsUiState,
    resolveMediaUrl: (String?) -> String?,
    onSelectFilter: (HostBookingsFilter) -> Unit,
    onRefresh: () -> Unit,
    onRetry: () -> Unit,
    onConfirmBooking: (String) -> Unit,
    onBeginDecline: (String) -> Unit,
    onDeclineReasonChange: (String) -> Unit,
    onCancelDecline: () -> Unit,
    onSubmitDecline: () -> Unit,
    onBeginCancel: (String) -> Unit,
    onCancelReasonChange: (String) -> Unit,
    onDismissCancel: () -> Unit,
    onSubmitCancel: () -> Unit,
    modifier: Modifier = Modifier,
    openingConversationBookingId: String? = null,
    messageGuestErrorBookingId: String? = null,
    messageGuestError: String? = null,
    isMessageGuestNetworkError: Boolean = false,
    canRetryMessageGuest: Boolean = false,
    onMessageGuest: (String) -> Unit = {}
) {
    val focusManager = LocalFocusManager.current
    val isAnyMutationInFlight = uiState.processingBookingId != null
    val isOpeningAnyConversation = openingConversationBookingId != null
    val isBusy = uiState.isLoading || uiState.isRefreshing || isAnyMutationInFlight
    val overlappingIds = remember(uiState.bookings) { uiState.overlappingPendingIds }
    val filteredBookings = remember(uiState.bookings, uiState.selectedFilter) { uiState.filteredBookings }

    Box(
        modifier = modifier
            .fillMaxSize()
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
            item(key = "header", contentType = "header") {
                HostBookingsHeader(
                    isBusy = isBusy || isOpeningAnyConversation,
                    isRefreshing = uiState.isRefreshing,
                    onRefresh = {
                        focusManager.clearFocus()
                        onRefresh()
                    }
                )
            }

            uiState.infoMessage?.let { info ->
                item(key = "info_banner", contentType = "info_banner") {
                    HostBookingsInfoBanner(message = info)
                }
            }

            uiState.bannerError?.let { error ->
                item(key = "error_banner", contentType = "error_banner") {
                    HostBookingsErrorBanner(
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

            if (uiState.hasLoaded || uiState.bookings.isNotEmpty()) {
                item(key = "filters", contentType = "filters") {
                    HostBookingsFilterRow(
                        selectedFilter = uiState.selectedFilter,
                        pendingCount = uiState.pendingCount,
                        upcomingCount = uiState.upcomingCount,
                        completedCount = uiState.completedCount,
                        cancelledCount = uiState.cancelledCount,
                        isEnabled = !isAnyMutationInFlight,
                        onSelectFilter = { filter ->
                            focusManager.clearFocus()
                            onSelectFilter(filter)
                        }
                    )
                }
            }

            val showLoading = uiState.bookings.isEmpty() &&
                (uiState.isLoading || (!uiState.hasLoaded && uiState.bannerError == null))
            val showEmptyAll = uiState.bookings.isEmpty() &&
                uiState.hasLoaded &&
                !uiState.isLoading &&
                uiState.bannerError == null
            val showEmptyFiltered = uiState.bookings.isNotEmpty() && filteredBookings.isEmpty()

            if (showLoading) {
                item(key = "loading", contentType = "loading") {
                    HostBookingsLoadingCard()
                }
            } else if (showEmptyAll) {
                item(key = "empty_all", contentType = "empty") {
                    HostBookingsEmptyCard()
                }
            } else if (showEmptyFiltered) {
                item(key = "empty_filtered", contentType = "empty") {
                    HostBookingsFilteredEmptyCard(
                        filter = uiState.selectedFilter,
                        onShowAll = { onSelectFilter(HostBookingsFilter.ALL) }
                    )
                }
            } else {
                items(
                    items = filteredBookings,
                    key = { it.id },
                    contentType = { "host_booking" }
                ) { booking ->
                    val coverUrl = remember(booking.listing.coverPhotoUrl, resolveMediaUrl) {
                        resolveMediaUrl(booking.listing.coverPhotoUrl)
                    }
                    val guestAvatarUrl = remember(booking.guest.avatarUrl, resolveMediaUrl) {
                        resolveMediaUrl(booking.guest.avatarUrl)
                    }
                    val isDecliningThisBooking =
                        booking.status == BookingStatus.PENDING && uiState.decliningBookingId == booking.id
                    val isCancellingThisBooking =
                        booking.status == BookingStatus.CONFIRMED && uiState.cancellingBookingId == booking.id
                    val isProcessingThisBooking = uiState.processingBookingId == booking.id
                    val isOpeningThisConversation = openingConversationBookingId == booking.id
                    val cardMessageError = messageGuestError.takeIf { messageGuestErrorBookingId == booking.id }

                    HostBookingCard(
                        booking = booking,
                        coverUrl = coverUrl,
                        guestAvatarUrl = guestAvatarUrl,
                        hasOverlappingPendingDates = booking.id in overlappingIds,
                        isDecliningThisBooking = isDecliningThisBooking,
                        isCancellingThisBooking = isCancellingThisBooking,
                        isProcessingThisBooking = isProcessingThisBooking,
                        isAnyActionDisabled = isBusy || isOpeningAnyConversation,
                        isOpeningConversation = isOpeningThisConversation,
                        isMessageActionDisabled = isOpeningAnyConversation || isAnyMutationInFlight,
                        messageGuestError = cardMessageError,
                        isMessageGuestNetworkError = isMessageGuestNetworkError && cardMessageError != null,
                        canRetryMessageGuest = canRetryMessageGuest && cardMessageError != null,
                        declineReasonInput = if (isDecliningThisBooking) uiState.declineReasonInput else "",
                        declineValidationError = if (isDecliningThisBooking) uiState.declineValidationError else null,
                        cancelReasonInput = if (isCancellingThisBooking) uiState.cancelReasonInput else "",
                        cancelValidationError = if (isCancellingThisBooking) uiState.cancelValidationError else null,
                        onConfirm = {
                            focusManager.clearFocus()
                            onConfirmBooking(booking.id)
                        },
                        onBeginDecline = {
                            focusManager.clearFocus()
                            onBeginDecline(booking.id)
                        },
                        onDeclineReasonChange = onDeclineReasonChange,
                        onCancelDecline = {
                            focusManager.clearFocus()
                            onCancelDecline()
                        },
                        onSubmitDecline = {
                            focusManager.clearFocus()
                            onSubmitDecline()
                        },
                        onBeginCancel = {
                            focusManager.clearFocus()
                            onBeginCancel(booking.id)
                        },
                        onCancelReasonChange = onCancelReasonChange,
                        onDismissCancel = {
                            focusManager.clearFocus()
                            onDismissCancel()
                        },
                        onSubmitCancel = {
                            focusManager.clearFocus()
                            onSubmitCancel()
                        },
                        onMessageGuest = {
                            focusManager.clearFocus()
                            onMessageGuest(booking.id)
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun HostBookingsHeader(isBusy: Boolean, isRefreshing: Boolean, onRefresh: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = stringResource(R.string.host_bookings_heading),
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onBackground
            )
            Text(
                text = stringResource(R.string.host_bookings_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        OutlinedButton(
            onClick = onRefresh,
            enabled = !isBusy,
            modifier = Modifier.heightIn(min = 48.dp)
        ) {
            if (isRefreshing) {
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
                    if (isRefreshing) {
                        R.string.host_bookings_action_refreshing
                    } else {
                        R.string.host_bookings_action_refresh
                    }
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HostBookingsFilterRow(
    selectedFilter: HostBookingsFilter,
    pendingCount: Int,
    upcomingCount: Int,
    completedCount: Int,
    cancelledCount: Int,
    isEnabled: Boolean,
    onSelectFilter: (HostBookingsFilter) -> Unit
) {
    FlowRow(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        HostBookingsFilter.entries.forEach { filter ->
            val isSelected = selectedFilter == filter
            val label = when (filter) {
                HostBookingsFilter.ALL -> stringResource(R.string.host_bookings_filter_all)
                HostBookingsFilter.PENDING -> stringResource(R.string.host_bookings_filter_pending, pendingCount)
                HostBookingsFilter.UPCOMING -> stringResource(R.string.host_bookings_filter_upcoming, upcomingCount)
                HostBookingsFilter.COMPLETED -> stringResource(R.string.host_bookings_filter_completed, completedCount)
                HostBookingsFilter.CANCELLED -> stringResource(R.string.host_bookings_filter_cancelled, cancelledCount)
            }

            FilterChip(
                selected = isSelected,
                onClick = { onSelectFilter(filter) },
                enabled = isEnabled,
                leadingIcon = if (isSelected) {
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
                        text = label,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                },
                modifier = Modifier.heightIn(min = 48.dp)
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HostBookingCard(
    booking: HostBookingDetail,
    coverUrl: String?,
    guestAvatarUrl: String?,
    hasOverlappingPendingDates: Boolean,
    isDecliningThisBooking: Boolean,
    isCancellingThisBooking: Boolean,
    isProcessingThisBooking: Boolean,
    isAnyActionDisabled: Boolean,
    isOpeningConversation: Boolean,
    isMessageActionDisabled: Boolean,
    messageGuestError: String?,
    isMessageGuestNetworkError: Boolean,
    canRetryMessageGuest: Boolean,
    declineReasonInput: String,
    declineValidationError: String?,
    cancelReasonInput: String,
    cancelValidationError: String?,
    onConfirm: () -> Unit,
    onBeginDecline: () -> Unit,
    onDeclineReasonChange: (String) -> Unit,
    onCancelDecline: () -> Unit,
    onSubmitDecline: () -> Unit,
    onBeginCancel: () -> Unit,
    onCancelReasonChange: (String) -> Unit,
    onDismissCancel: () -> Unit,
    onSubmitCancel: () -> Unit,
    onMessageGuest: () -> Unit
) {
    val formattedCheckIn = remember(booking.checkIn) { formatIsoDate(booking.checkIn) ?: booking.checkIn }
    val formattedCheckOut = remember(booking.checkOut) { formatIsoDate(booking.checkOut) ?: booking.checkOut }
    val dateRangeText = stringResource(R.string.trips_date_range, formattedCheckIn, formattedCheckOut)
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
    val staySummaryText = stringResource(R.string.trips_stay_summary, nightsText, guestsText)
    val propertyTypeLabel = stringResource(tripPropertyTypeLabelRes(booking.listing.propertyType))
    val propertyAndLocationText = stringResource(
        R.string.trips_property_and_location,
        propertyTypeLabel,
        booking.listing.neighborhood,
        booking.listing.city
    )
    val formattedExpiry = remember(booking.status, booking.expiresAt) {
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
    val nightlyPriceText = remember(booking.nightlyPriceSnapshotCents) {
        formatUsdCents(booking.nightlyPriceSnapshotCents)
    }
    val cleaningFeeText = remember(booking.cleaningFeeSnapshotCents) {
        formatUsdCents(booking.cleaningFeeSnapshotCents)
    }
    val priceBreakdownText = stringResource(
        R.string.host_bookings_price_breakdown,
        nightlyPriceText,
        nightsText,
        cleaningFeeText
    )
    val totalPriceText = remember(booking.totalPriceCents) { formatUsdCents(booking.totalPriceCents) }
    val policyLabel = stringResource(tripCancellationPolicyLabelRes(booking.cancellationPolicySnapshot))
    val policySummaryText = stringResource(R.string.trips_cancellation_summary, policyLabel)
    val normalizedGuestNote = remember(booking.guestNote) {
        booking.guestNote?.trim()?.takeIf { it.isNotEmpty() }
    }
    val normalizedDeclineReason = remember(booking.hostDeclineReason) {
        booking.hostDeclineReason?.trim()?.takeIf { it.isNotEmpty() }
    }
    val normalizedCancelReason = remember(booking.cancelReason) {
        booking.cancelReason?.trim()?.takeIf { it.isNotEmpty() }
    }

    HostBookingCardContainer {
        TripCoverPhoto(
            coverUrl = coverUrl,
            title = booking.listing.title,
            height = 168.dp
        )

        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            BookingStatusBadge(status = booking.status)
            if (hasOverlappingPendingDates) {
                OverlapPendingBadge()
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = booking.listing.title,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = propertyAndLocationText,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            HostBookingGuestAvatar(
                fullName = booking.guest.fullName,
                avatarUrl = guestAvatarUrl
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(
                    text = stringResource(R.string.host_bookings_label_guest),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    text = booking.guest.fullName,
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                modifier = Modifier.semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    imageVector = Icons.Outlined.DateRange,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(16.dp)
                )
                Text(
                    text = dateRangeText,
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }

            Text(
                text = staySummaryText,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            if (formattedExpiry != null) {
                HostBookingTimestampRow(
                    icon = Icons.Outlined.Info,
                    text = stringResource(R.string.trips_expires_at, formattedExpiry),
                    color = MaterialTheme.colorScheme.primary
                )
            }

            if (formattedConfirmedAt != null) {
                HostBookingTimestampRow(
                    icon = Icons.Filled.Check,
                    text = stringResource(R.string.host_bookings_confirmed_at, formattedConfirmedAt),
                    color = MaterialTheme.colorScheme.secondary
                )
            }

            if (formattedCancelledAt != null) {
                HostBookingTimestampRow(
                    icon = Icons.Filled.Close,
                    text = stringResource(R.string.host_bookings_cancelled_at, formattedCancelledAt),
                    color = MaterialTheme.colorScheme.error
                )
            }
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = stringResource(R.string.host_bookings_label_total_price),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(end = 12.dp)
                )
                Text(
                    text = totalPriceText,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.primary
                )
            }
            Text(
                text = priceBreakdownText,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Text(
                text = policySummaryText,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        booking.cancelPenaltyType?.let { penaltyType ->
            HostBookingCancelPenaltyBadge(
                penaltyType = penaltyType,
                penaltyCents = booking.cancelPenaltyCents ?: 0L
            )
        }

        normalizedGuestNote?.let { note ->
            HostBookingNoteBox(
                label = stringResource(R.string.host_bookings_label_guest_note),
                body = note
            )
        }

        normalizedDeclineReason?.let { reason ->
            HostBookingNoteBox(
                label = stringResource(R.string.host_bookings_label_decline_reason),
                body = reason
            )
        }

        normalizedCancelReason?.let { reason ->
            HostBookingNoteBox(
                label = stringResource(R.string.host_bookings_label_cancel_reason),
                body = reason
            )
        }

        if (booking.status == BookingStatus.PENDING) {
            if (hasOverlappingPendingDates) {
                Text(
                    text = stringResource(R.string.host_bookings_overlap_helper),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            if (isDecliningThisBooking) {
                DeclineReasonComposer(
                    declineReasonInput = declineReasonInput,
                    declineValidationError = declineValidationError,
                    isSubmitting = isProcessingThisBooking,
                    isDisabled = isAnyActionDisabled,
                    onDeclineReasonChange = onDeclineReasonChange,
                    onCancelDecline = onCancelDecline,
                    onSubmitDecline = onSubmitDecline
                )
            } else {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Button(
                        onClick = onConfirm,
                        enabled = !isAnyActionDisabled,
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 48.dp)
                    ) {
                        if (isProcessingThisBooking) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.onPrimary
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                        }
                        Text(
                            text = stringResource(
                                if (isProcessingThisBooking) {
                                    R.string.host_bookings_action_confirming
                                } else {
                                    R.string.host_bookings_action_confirm
                                }
                            ),
                            textAlign = TextAlign.Center,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }

                    OutlinedButton(
                        onClick = onBeginDecline,
                        enabled = !isAnyActionDisabled,
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 48.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.host_bookings_action_decline),
                            textAlign = TextAlign.Center,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        } else if (booking.status == BookingStatus.CONFIRMED) {
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            if (isCancellingThisBooking) {
                CancelConfirmedBookingComposer(
                    cancelReasonInput = cancelReasonInput,
                    cancelValidationError = cancelValidationError,
                    isSubmitting = isProcessingThisBooking,
                    isDisabled = isAnyActionDisabled,
                    onCancelReasonChange = onCancelReasonChange,
                    onDismissCancel = onDismissCancel,
                    onSubmitCancel = onSubmitCancel
                )
            } else {
                val borderColor = if (isAnyActionDisabled) {
                    MaterialTheme.colorScheme.outline
                } else {
                    MaterialTheme.colorScheme.error
                }
                OutlinedButton(
                    onClick = onBeginCancel,
                    enabled = !isAnyActionDisabled,
                    border = BorderStroke(1.dp, borderColor),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = MaterialTheme.colorScheme.error
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                ) {
                    Text(
                        text = stringResource(R.string.host_bookings_action_cancel),
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }

        if (booking.status != BookingStatus.PENDING && booking.status != BookingStatus.CONFIRMED) {
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
        }

        OutlinedButton(
            onClick = onMessageGuest,
            enabled = !isOpeningConversation && !isMessageActionDisabled,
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
                        R.string.host_bookings_action_message_guest
                    }
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        messageGuestError?.let { error ->
            HostBookingsErrorBanner(
                message = error,
                isNetworkError = isMessageGuestNetworkError,
                showRetry = canRetryMessageGuest || isMessageGuestNetworkError,
                isRetrying = isOpeningConversation,
                isRetryEnabled = !isOpeningConversation && !isMessageActionDisabled,
                onRetry = onMessageGuest
            )
        }
    }
}

@Composable
private fun HostBookingTimestampRow(icon: ImageVector, text: String, color: Color) {
    Row(
        modifier = Modifier.semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = color,
            modifier = Modifier.size(16.dp)
        )
        Text(
            text = text,
            style = MaterialTheme.typography.labelMedium,
            color = color
        )
    }
}

@Composable
private fun HostBookingReasonTextField(
    value: String,
    onValueChange: (String) -> Unit,
    isEnabled: Boolean,
    maxLength: Int,
    inlineError: String?,
    @StringRes labelRes: Int,
    @StringRes placeholderRes: Int,
    @PluralsRes helperPluralsRes: Int
) {
    val trimmedLength = value.trim().length
    val counterDescription = pluralStringResource(
        id = R.plurals.booking_request_note_counter_desc,
        count = trimmedLength,
        trimmedLength,
        maxLength
    )

    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        enabled = isEnabled,
        modifier = Modifier.fillMaxWidth(),
        label = {
            Text(text = stringResource(labelRes))
        },
        placeholder = {
            Text(text = stringResource(placeholderRes))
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
                        id = helperPluralsRes,
                        count = maxLength,
                        maxLength
                    ),
                    modifier = Modifier.weight(1f)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = stringResource(
                        R.string.booking_request_note_counter,
                        trimmedLength,
                        maxLength
                    ),
                    modifier = Modifier.semantics { contentDescription = counterDescription },
                    maxLines = 1
                )
            }
        }
    )
}

@Composable
private fun HostBookingCancelPenaltyBadge(penaltyType: CancelPenaltyType, penaltyCents: Long) {
    val formattedPenalty = remember(penaltyCents) { formatUsdCents(penaltyCents) }
    val isFree = penaltyType == CancelPenaltyType.FREE_CANCEL
    val summaryText = if (isFree) {
        stringResource(R.string.host_bookings_penalty_free_summary, formattedPenalty)
    } else {
        stringResource(R.string.host_bookings_penalty_late_summary, formattedPenalty)
    }
    val containerColor = if (isFree) {
        MaterialTheme.colorScheme.secondaryContainer
    } else {
        MaterialTheme.colorScheme.errorContainer
    }
    val contentColor = if (isFree) {
        MaterialTheme.colorScheme.onSecondaryContainer
    } else {
        MaterialTheme.colorScheme.onErrorContainer
    }
    val icon = if (isFree) Icons.Filled.Check else Icons.Outlined.Warning

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = containerColor,
        contentColor = contentColor
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 8.dp)
                .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                modifier = Modifier.size(16.dp)
            )
            Text(
                text = summaryText,
                style = MaterialTheme.typography.labelLarge
            )
        }
    }
}

@Composable
private fun CancelConfirmedBookingComposer(
    cancelReasonInput: String,
    cancelValidationError: String?,
    isSubmitting: Boolean,
    isDisabled: Boolean,
    onCancelReasonChange: (String) -> Unit,
    onDismissCancel: () -> Unit,
    onSubmitCancel: () -> Unit
) {
    val trimmedLength = cancelReasonInput.trim().length
    val hasInvalidChars = cancelReasonInput.contains('\u0000')
    val isOverLimit = trimmedLength > MAX_CANCEL_REASON_LENGTH
    val inlineError = when {
        cancelValidationError != null -> cancelValidationError
        hasInvalidChars -> stringResource(R.string.host_bookings_cancel_reason_invalid_chars)
        isOverLimit -> pluralStringResource(
            id = R.plurals.host_bookings_cancel_reason_too_long,
            count = MAX_CANCEL_REASON_LENGTH,
            MAX_CANCEL_REASON_LENGTH
        )
        else -> null
    }

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = stringResource(R.string.host_bookings_cancel_title),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = stringResource(R.string.host_bookings_cancel_warning),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        HostBookingReasonTextField(
            value = cancelReasonInput,
            onValueChange = onCancelReasonChange,
            isEnabled = !isDisabled,
            maxLength = MAX_CANCEL_REASON_LENGTH,
            inlineError = inlineError,
            labelRes = R.string.host_bookings_cancel_reason_label,
            placeholderRes = R.string.host_bookings_cancel_reason_placeholder,
            helperPluralsRes = R.plurals.host_bookings_cancel_reason_helper
        )

        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Button(
                onClick = onSubmitCancel,
                enabled = !isDisabled && !isOverLimit && !hasInvalidChars,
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
                            R.string.host_bookings_action_cancelling
                        } else {
                            R.string.host_bookings_action_confirm_cancel
                        }
                    ),
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }

            OutlinedButton(
                onClick = onDismissCancel,
                enabled = !isDisabled,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
            ) {
                Text(
                    text = stringResource(R.string.host_bookings_action_keep_booking),
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun DeclineReasonComposer(
    declineReasonInput: String,
    declineValidationError: String?,
    isSubmitting: Boolean,
    isDisabled: Boolean,
    onDeclineReasonChange: (String) -> Unit,
    onCancelDecline: () -> Unit,
    onSubmitDecline: () -> Unit
) {
    val trimmedLength = declineReasonInput.trim().length
    val hasInvalidChars = declineReasonInput.contains('\u0000')
    val isOverLimit = trimmedLength > MAX_DECLINE_REASON_LENGTH
    val inlineError = when {
        declineValidationError != null -> declineValidationError
        hasInvalidChars -> stringResource(R.string.host_bookings_decline_reason_invalid_chars)
        isOverLimit -> pluralStringResource(
            id = R.plurals.host_bookings_decline_reason_too_long,
            count = MAX_DECLINE_REASON_LENGTH,
            MAX_DECLINE_REASON_LENGTH
        )
        else -> null
    }

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        HostBookingReasonTextField(
            value = declineReasonInput,
            onValueChange = onDeclineReasonChange,
            isEnabled = !isDisabled,
            maxLength = MAX_DECLINE_REASON_LENGTH,
            inlineError = inlineError,
            labelRes = R.string.host_bookings_decline_reason_label,
            placeholderRes = R.string.host_bookings_decline_reason_placeholder,
            helperPluralsRes = R.plurals.host_bookings_decline_reason_helper
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Button(
                onClick = onSubmitDecline,
                enabled = !isDisabled && !isOverLimit && !hasInvalidChars,
                colors = ButtonDefaults.buttonColors(
                    containerColor = MaterialTheme.colorScheme.error,
                    contentColor = MaterialTheme.colorScheme.onError
                ),
                modifier = Modifier
                    .weight(1f)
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
                            R.string.host_bookings_action_declining
                        } else {
                            R.string.host_bookings_action_confirm_decline
                        }
                    ),
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }

            OutlinedButton(
                onClick = onCancelDecline,
                enabled = !isDisabled,
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text(
                    text = stringResource(R.string.host_bookings_action_cancel_decline),
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun OverlapPendingBadge(modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier.semantics(mergeDescendants = true) {},
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.error)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(
                imageVector = Icons.Outlined.Warning,
                contentDescription = null,
                modifier = Modifier.size(14.dp)
            )
            Text(
                text = stringResource(R.string.host_bookings_overlap_badge),
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun HostBookingNoteBox(label: String, body: String) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surfaceVariant,
        contentColor = MaterialTheme.colorScheme.onSurfaceVariant
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp)
                .semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Text(
                text = body,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
        }
    }
}

@Composable
private fun HostBookingGuestAvatar(fullName: String, avatarUrl: String?) {
    val initials = remember(fullName) { guestAvatarInitials(fullName) }
    val avatarDescription = stringResource(R.string.host_bookings_guest_avatar_desc, fullName)
    var imageState by remember(avatarUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .size(44.dp)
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
                modifier = Modifier.size(16.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@Composable
private fun HostBookingsInfoBanner(message: String) {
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
                text = stringResource(R.string.host_bookings_banner_success_title),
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
private fun HostBookingsErrorBanner(
    message: String,
    isNetworkError: Boolean,
    showRetry: Boolean,
    isRetrying: Boolean,
    onRetry: () -> Unit,
    isRetryEnabled: Boolean = !isRetrying
) {
    val titleRes = if (isNetworkError) {
        R.string.auth_banner_network_title
    } else {
        R.string.auth_banner_error_title
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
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
                val borderColor = if (!isRetryEnabled) {
                    MaterialTheme.colorScheme.outline
                } else {
                    MaterialTheme.colorScheme.onErrorContainer
                }
                OutlinedButton(
                    onClick = onRetry,
                    enabled = isRetryEnabled,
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
private fun HostBookingsLoadingCard() {
    HostBookingCardContainer {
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
                text = stringResource(R.string.host_bookings_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun HostBookingsEmptyCard() {
    HostBookingCardContainer {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Icon(
                    imageVector = Icons.Outlined.DateRange,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = stringResource(R.string.host_bookings_empty_title),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            Text(
                text = stringResource(R.string.host_bookings_empty_description),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun HostBookingsFilteredEmptyCard(filter: HostBookingsFilter, onShowAll: () -> Unit) {
    HostBookingCardContainer {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                text = stringResource(filteredEmptyTitleRes(filter)),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = stringResource(R.string.host_bookings_filtered_empty_description),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        OutlinedButton(
            onClick = onShowAll,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(
                text = stringResource(R.string.host_bookings_action_show_all),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun HostBookingCardContainer(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            content = content
        )
    }
}

@StringRes
private fun filteredEmptyTitleRes(filter: HostBookingsFilter): Int = when (filter) {
    HostBookingsFilter.ALL -> R.string.host_bookings_empty_title
    HostBookingsFilter.PENDING -> R.string.host_bookings_filtered_empty_pending
    HostBookingsFilter.UPCOMING -> R.string.host_bookings_filtered_empty_upcoming
    HostBookingsFilter.COMPLETED -> R.string.host_bookings_filtered_empty_completed
    HostBookingsFilter.CANCELLED -> R.string.host_bookings_filtered_empty_cancelled
}

private fun guestAvatarInitials(fullName: String): String {
    val tokens = fullName
        .trim()
        .split(Regex("\\s+"))
        .filter { it.isNotEmpty() }
    val letters = when {
        tokens.isEmpty() -> "?"
        tokens.size == 1 -> tokens[0].take(2)
        else -> "${tokens.first().first()}${tokens.last().first()}"
    }
    return letters.uppercase(Locale.US)
}

private fun sampleHostBookingsForPreview(): List<HostBookingDetail> {
    val loft = BookingListingSummary(
        id = "lst-loft",
        title = "Sunlit Loft near South Congress",
        propertyType = PropertyType.APARTMENT,
        city = "Austin",
        neighborhood = "South Congress",
        coverPhotoUrl = null
    )
    return listOf(
        HostBookingDetail(
            id = "bkg-pending-1",
            listingId = "lst-loft",
            guestId = "usr-guest-1",
            checkIn = "2027-05-10",
            checkOut = "2027-05-13",
            nights = 3,
            guestsCount = 2,
            nightlyPriceSnapshotCents = 14_500L,
            cleaningFeeSnapshotCents = 3_500L,
            totalPriceCents = 47_000L,
            cancellationPolicySnapshot = CancellationPolicy.MODERATE,
            status = BookingStatus.PENDING,
            guestNote = "Arriving around 4 PM after our flight lands.",
            hostDeclineReason = null,
            cancelReason = null,
            cancelPenaltyType = null,
            cancelPenaltyCents = null,
            expiresAt = "2027-05-09T15:30:00.000Z",
            confirmedAt = null,
            cancelledAt = null,
            createdAt = "2027-05-08T15:30:00.000Z",
            updatedAt = "2027-05-08T15:30:00.000Z",
            listing = loft,
            guest = PublicListingHost(
                id = "usr-guest-1",
                fullName = "Alex Morgan",
                avatarUrl = null
            )
        ),
        HostBookingDetail(
            id = "bkg-pending-2",
            listingId = "lst-loft",
            guestId = "usr-guest-2",
            checkIn = "2027-05-11",
            checkOut = "2027-05-14",
            nights = 3,
            guestsCount = 1,
            nightlyPriceSnapshotCents = 14_500L,
            cleaningFeeSnapshotCents = 3_500L,
            totalPriceCents = 47_000L,
            cancellationPolicySnapshot = CancellationPolicy.MODERATE,
            status = BookingStatus.PENDING,
            guestNote = null,
            hostDeclineReason = null,
            cancelReason = null,
            cancelPenaltyType = null,
            cancelPenaltyCents = null,
            expiresAt = "2027-05-09T18:00:00.000Z",
            confirmedAt = null,
            cancelledAt = null,
            createdAt = "2027-05-08T18:00:00.000Z",
            updatedAt = "2027-05-08T18:00:00.000Z",
            listing = loft,
            guest = PublicListingHost(
                id = "usr-guest-2",
                fullName = "Sam Rivera",
                avatarUrl = null
            )
        ),
        HostBookingDetail(
            id = "bkg-confirmed-1",
            listingId = "lst-cabin",
            guestId = "usr-guest-3",
            checkIn = "2027-06-02",
            checkOut = "2027-06-05",
            nights = 3,
            guestsCount = 4,
            nightlyPriceSnapshotCents = 18_000L,
            cleaningFeeSnapshotCents = 4_000L,
            totalPriceCents = 58_000L,
            cancellationPolicySnapshot = CancellationPolicy.FLEXIBLE,
            status = BookingStatus.CONFIRMED,
            guestNote = "Looking forward to a quiet weekend stay.",
            hostDeclineReason = null,
            cancelReason = null,
            cancelPenaltyType = null,
            cancelPenaltyCents = null,
            expiresAt = "2027-05-20T12:00:00.000Z",
            confirmedAt = "2027-05-19T14:20:00.000Z",
            cancelledAt = null,
            createdAt = "2027-05-19T12:00:00.000Z",
            updatedAt = "2027-05-19T14:20:00.000Z",
            listing = BookingListingSummary(
                id = "lst-cabin",
                title = "Cedar Ridge Cabin",
                propertyType = PropertyType.HOUSE,
                city = "Asheville",
                neighborhood = "West Asheville",
                coverPhotoUrl = null
            ),
            guest = PublicListingHost(
                id = "usr-guest-3",
                fullName = "Taylor Chen",
                avatarUrl = null
            )
        ),
        HostBookingDetail(
            id = "bkg-completed-1",
            listingId = "lst-loft",
            guestId = "usr-guest-4",
            checkIn = "2027-04-02",
            checkOut = "2027-04-05",
            nights = 3,
            guestsCount = 2,
            nightlyPriceSnapshotCents = 14_500L,
            cleaningFeeSnapshotCents = 3_500L,
            totalPriceCents = 47_000L,
            cancellationPolicySnapshot = CancellationPolicy.MODERATE,
            status = BookingStatus.COMPLETED,
            guestNote = null,
            hostDeclineReason = null,
            cancelReason = null,
            cancelPenaltyType = null,
            cancelPenaltyCents = null,
            expiresAt = "2027-03-20T10:00:00.000Z",
            confirmedAt = "2027-03-19T12:15:00.000Z",
            cancelledAt = null,
            createdAt = "2027-03-19T10:00:00.000Z",
            updatedAt = "2027-04-06T00:05:00.000Z",
            listing = loft,
            guest = PublicListingHost(
                id = "usr-guest-4",
                fullName = "Jordan Patel",
                avatarUrl = null
            )
        ),
        HostBookingDetail(
            id = "bkg-cancelled-1",
            listingId = "lst-loft",
            guestId = "usr-guest-5",
            checkIn = "2027-05-20",
            checkOut = "2027-05-23",
            nights = 3,
            guestsCount = 2,
            nightlyPriceSnapshotCents = 14_500L,
            cleaningFeeSnapshotCents = 3_500L,
            totalPriceCents = 47_000L,
            cancellationPolicySnapshot = CancellationPolicy.MODERATE,
            status = BookingStatus.CANCELLED_BY_GUEST,
            guestNote = null,
            hostDeclineReason = null,
            cancelReason = "Flight schedule changed unexpectedly.",
            cancelPenaltyType = CancelPenaltyType.LATE_CANCEL,
            cancelPenaltyCents = 23_500L,
            expiresAt = "2027-05-10T10:00:00.000Z",
            confirmedAt = "2027-05-09T11:30:00.000Z",
            cancelledAt = "2027-05-18T09:45:00.000Z",
            createdAt = "2027-05-09T10:00:00.000Z",
            updatedAt = "2027-05-18T09:45:00.000Z",
            listing = loft,
            guest = PublicListingHost(
                id = "usr-guest-5",
                fullName = "Casey Brooks",
                avatarUrl = null
            )
        )
    )
}

@Preview(showBackground = true)
@Composable
private fun HostBookingsScreenLightPreview() {
    MiniAirbnbTheme {
        HostBookingsScreen(
            uiState = HostBookingsUiState(
                bookings = sampleHostBookingsForPreview(),
                hasLoaded = true
            ),
            resolveMediaUrl = { null },
            onSelectFilter = {},
            onRefresh = {},
            onRetry = {},
            onConfirmBooking = {},
            onBeginDecline = {},
            onDeclineReasonChange = {},
            onCancelDecline = {},
            onSubmitDecline = {},
            onBeginCancel = {},
            onCancelReasonChange = {},
            onDismissCancel = {},
            onSubmitCancel = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun HostBookingsScreenDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        HostBookingsScreen(
            uiState = HostBookingsUiState(
                bookings = sampleHostBookingsForPreview(),
                selectedFilter = HostBookingsFilter.UPCOMING,
                hasLoaded = true,
                cancellingBookingId = "bkg-confirmed-1",
                cancelReasonInput = "Emergency plumbing repair requires closing the cabin."
            ),
            resolveMediaUrl = { null },
            onSelectFilter = {},
            onRefresh = {},
            onRetry = {},
            onConfirmBooking = {},
            onBeginDecline = {},
            onDeclineReasonChange = {},
            onCancelDecline = {},
            onSubmitDecline = {},
            onBeginCancel = {},
            onCancelReasonChange = {},
            onDismissCancel = {},
            onSubmitCancel = {}
        )
    }
}
