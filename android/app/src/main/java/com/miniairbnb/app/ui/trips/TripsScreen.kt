package com.miniairbnb.app.ui.trips

import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.DateRange
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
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
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.GuestBookingSummary
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.domain.formatUsdCents
import com.miniairbnb.app.domain.formatUtcTimestamp
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

@Composable
fun TripsScreen(
    uiState: TripsUiState,
    resolveMediaUrl: (String?) -> String?,
    onSelectFilter: (TripsFilter) -> Unit,
    onSelectTrip: (GuestBookingSummary) -> Unit,
    onRefresh: () -> Unit,
    onRetry: () -> Unit,
    onExploreStays: () -> Unit,
    modifier: Modifier = Modifier
) {
    val filteredTrips = remember(uiState.trips, uiState.selectedFilter) { uiState.filteredTrips }

    Box(
        modifier = modifier.fillMaxSize(),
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
                TripsHeader(
                    isLoading = uiState.isLoading || uiState.isRefreshing,
                    isRefreshing = uiState.isRefreshing,
                    onRefresh = onRefresh
                )
            }

            uiState.bannerError?.let { error ->
                item(key = "error_banner", contentType = "error_banner") {
                    TripsErrorBanner(
                        message = error,
                        isNetworkError = uiState.isNetworkError,
                        showRetry = uiState.canRetry || uiState.isNetworkError,
                        isRetrying = uiState.isLoading || uiState.isRefreshing,
                        onRetry = onRetry
                    )
                }
            }

            if (uiState.hasLoaded || uiState.trips.isNotEmpty()) {
                item(key = "filters", contentType = "filters") {
                    TripsFilterRow(
                        selectedFilter = uiState.selectedFilter,
                        pendingCount = uiState.pendingCount,
                        upcomingCount = uiState.upcomingCount,
                        completedCount = uiState.completedCount,
                        cancelledCount = uiState.cancelledCount,
                        onSelectFilter = onSelectFilter
                    )
                }
            }

            val showLoading = uiState.trips.isEmpty() &&
                (uiState.isLoading || (!uiState.hasLoaded && uiState.bannerError == null))
            val showEmptyAll = uiState.trips.isEmpty() &&
                uiState.hasLoaded &&
                !uiState.isLoading &&
                uiState.bannerError == null
            val showEmptyFiltered = uiState.trips.isNotEmpty() && filteredTrips.isEmpty()

            if (showLoading) {
                item(key = "loading", contentType = "loading") {
                    TripsLoadingCard()
                }
            } else if (showEmptyAll) {
                item(key = "empty", contentType = "empty") {
                    TripsEmptyCard(onExploreStays = onExploreStays)
                }
            } else if (showEmptyFiltered) {
                item(key = "empty_filtered", contentType = "empty") {
                    TripsFilteredEmptyCard(
                        filter = uiState.selectedFilter,
                        onShowAll = { onSelectFilter(TripsFilter.ALL) }
                    )
                }
            } else {
                items(
                    items = filteredTrips,
                    key = { it.id },
                    contentType = { "trip" }
                ) { trip ->
                    TripSummaryCard(
                        trip = trip,
                        coverUrl = remember(trip.listing.coverPhotoUrl, resolveMediaUrl) {
                            resolveMediaUrl(trip.listing.coverPhotoUrl)
                        },
                        onClick = { onSelectTrip(trip) }
                    )
                }
            }
        }
    }
}

@Composable
private fun TripsFilterRow(
    selectedFilter: TripsFilter,
    pendingCount: Int,
    upcomingCount: Int,
    completedCount: Int,
    cancelledCount: Int,
    onSelectFilter: (TripsFilter) -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        TripsFilter.entries.forEach { filter ->
            val isSelected = selectedFilter == filter
            val label = when (filter) {
                TripsFilter.ALL -> stringResource(R.string.trips_filter_all)
                TripsFilter.PENDING -> stringResource(R.string.trips_filter_pending, pendingCount)
                TripsFilter.UPCOMING -> stringResource(R.string.trips_filter_upcoming, upcomingCount)
                TripsFilter.COMPLETED -> stringResource(R.string.trips_filter_completed, completedCount)
                TripsFilter.CANCELLED -> stringResource(R.string.trips_filter_cancelled, cancelledCount)
            }

            FilterChip(
                selected = isSelected,
                onClick = { onSelectFilter(filter) },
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

@Composable
private fun TripsHeader(isLoading: Boolean, isRefreshing: Boolean, onRefresh: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = stringResource(R.string.trips_heading),
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onBackground
            )
            Text(
                text = stringResource(R.string.trips_subtitle),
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
                    if (isRefreshing) R.string.trips_action_refreshing else R.string.trips_action_refresh
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun TripsLoadingCard() {
    TripCardContainer {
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
                text = stringResource(R.string.trips_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun TripsEmptyCard(onExploreStays: () -> Unit) {
    TripCardContainer {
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
                    text = stringResource(R.string.trips_empty_title),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            Text(
                text = stringResource(R.string.trips_empty_description),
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
                text = stringResource(R.string.trips_action_explore_stays),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun TripsFilteredEmptyCard(filter: TripsFilter, onShowAll: () -> Unit) {
    val emptyTitleRes = when (filter) {
        TripsFilter.ALL -> R.string.trips_empty_title
        TripsFilter.PENDING -> R.string.trips_filtered_empty_pending
        TripsFilter.UPCOMING -> R.string.trips_filtered_empty_upcoming
        TripsFilter.COMPLETED -> R.string.trips_filtered_empty_completed
        TripsFilter.CANCELLED -> R.string.trips_filtered_empty_cancelled
    }

    TripCardContainer {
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
                    text = stringResource(emptyTitleRes),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            Text(
                text = stringResource(R.string.trips_filtered_empty_description),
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
                text = stringResource(R.string.trips_action_show_all),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TripSummaryCard(trip: GuestBookingSummary, coverUrl: String?, onClick: () -> Unit) {
    val formattedCheckIn = remember(trip.checkIn) { formatIsoDate(trip.checkIn) ?: trip.checkIn }
    val formattedCheckOut = remember(trip.checkOut) { formatIsoDate(trip.checkOut) ?: trip.checkOut }
    val dateRangeText = stringResource(R.string.trips_date_range, formattedCheckIn, formattedCheckOut)
    val nightsText = pluralStringResource(
        id = R.plurals.listing_detail_nights_count,
        count = trip.nights,
        trip.nights
    )
    val guestsText = pluralStringResource(
        id = R.plurals.explore_guests_selected,
        count = trip.guestsCount,
        trip.guestsCount
    )
    val staySummaryText = stringResource(R.string.trips_stay_summary, nightsText, guestsText)
    val propertyTypeLabel = stringResource(tripPropertyTypeLabelRes(trip.listing.propertyType))
    val propertyAndLocationText = stringResource(
        R.string.trips_property_and_location,
        propertyTypeLabel,
        trip.listing.neighborhood,
        trip.listing.city
    )
    val formattedExpiry = remember(trip.status, trip.expiresAt) {
        if (trip.status == BookingStatus.PENDING) {
            formatUtcTimestamp(trip.expiresAt) ?: trip.expiresAt
        } else {
            null
        }
    }
    val totalPriceText = remember(trip.totalPriceCents) { formatUsdCents(trip.totalPriceCents) }
    val policyLabel = stringResource(tripCancellationPolicyLabelRes(trip.cancellationPolicySnapshot))
    val policySummaryText = stringResource(R.string.trips_cancellation_summary, policyLabel)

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
            TripCoverPhoto(
                coverUrl = coverUrl,
                title = trip.listing.title,
                height = 176.dp
            )

            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                BookingStatusBadge(status = trip.status)
                if (trip.status == BookingStatus.COMPLETED) {
                    TripReviewStatusBadge(hasReview = trip.hasReview)
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = trip.listing.title,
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

            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(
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
                    Row(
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
                            text = stringResource(R.string.trips_expires_at, formattedExpiry),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                }
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(2.dp)
                ) {
                    Text(
                        text = totalPriceText,
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.primary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = policySummaryText,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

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
private fun TripReviewStatusBadge(hasReview: Boolean, modifier: Modifier = Modifier) {
    val label = stringResource(
        if (hasReview) R.string.trips_review_status_reviewed else R.string.trips_review_status_write
    )
    val containerColor = if (hasReview) {
        MaterialTheme.colorScheme.secondaryContainer
    } else {
        MaterialTheme.colorScheme.primaryContainer
    }
    val contentColor = if (hasReview) {
        MaterialTheme.colorScheme.onSecondaryContainer
    } else {
        MaterialTheme.colorScheme.onPrimaryContainer
    }

    Surface(
        modifier = modifier,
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
                imageVector = if (hasReview) Icons.Filled.Check else Icons.Filled.Star,
                contentDescription = null,
                modifier = Modifier.size(14.dp)
            )
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
internal fun BookingStatusBadge(status: BookingStatus, modifier: Modifier = Modifier) {
    val presentation = bookingStatusPresentation(status)
    val statusLabel = stringResource(presentation.labelRes)
    val statusContentDescription = stringResource(R.string.trips_status_content_desc, statusLabel)

    Surface(
        // Use clearAndSetSemantics instead of a nested merge boundary so clickable trip cards merge cleanly.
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

private data class BookingStatusPresentation(
    @StringRes val labelRes: Int,
    val icon: ImageVector,
    val containerColor: Color,
    val contentColor: Color
)

@Composable
private fun bookingStatusPresentation(status: BookingStatus): BookingStatusPresentation = when (status) {
    BookingStatus.PENDING -> BookingStatusPresentation(
        labelRes = R.string.trips_status_pending,
        icon = Icons.Outlined.Info,
        containerColor = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onPrimaryContainer
    )

    BookingStatus.CONFIRMED -> BookingStatusPresentation(
        labelRes = R.string.trips_status_confirmed,
        icon = Icons.Filled.Check,
        containerColor = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer
    )

    BookingStatus.DECLINED -> BookingStatusPresentation(
        labelRes = R.string.trips_status_declined,
        icon = Icons.Filled.Close,
        containerColor = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer
    )

    BookingStatus.CANCELLED_BY_GUEST -> BookingStatusPresentation(
        labelRes = R.string.trips_status_cancelled_by_guest,
        icon = Icons.Filled.Close,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        contentColor = MaterialTheme.colorScheme.onSurfaceVariant
    )

    BookingStatus.CANCELLED_BY_HOST -> BookingStatusPresentation(
        labelRes = R.string.trips_status_cancelled_by_host,
        icon = Icons.Filled.Close,
        containerColor = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer
    )

    BookingStatus.EXPIRED -> BookingStatusPresentation(
        labelRes = R.string.trips_status_expired,
        icon = Icons.Outlined.Info,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        contentColor = MaterialTheme.colorScheme.onSurfaceVariant
    )

    BookingStatus.COMPLETED -> BookingStatusPresentation(
        labelRes = R.string.trips_status_completed,
        icon = Icons.Filled.Check,
        containerColor = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer
    )
}

@Composable
internal fun TripCoverPhoto(coverUrl: String?, title: String, height: Dp, modifier: Modifier = Modifier) {
    val coverDescription = stringResource(R.string.trips_content_desc_cover, title)
    var imageState by remember(coverUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .clip(MaterialTheme.shapes.small)
            .background(MaterialTheme.colorScheme.surfaceVariant),
        contentAlignment = Alignment.Center
    ) {
        if (coverUrl == null || imageState !is AsyncImagePainter.State.Success) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    imageVector = Icons.Outlined.Home,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(28.dp)
                )
                Text(
                    text = stringResource(R.string.trips_no_photo_placeholder),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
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
                modifier = Modifier.size(24.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@Composable
internal fun TripsErrorBanner(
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
internal fun TripCardContainer(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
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
internal fun tripPropertyTypeLabelRes(propertyType: PropertyType): Int = when (propertyType) {
    PropertyType.APARTMENT -> R.string.listing_property_type_apartment
    PropertyType.HOUSE -> R.string.listing_property_type_house
    PropertyType.VILLA -> R.string.listing_property_type_villa
    PropertyType.STUDIO -> R.string.listing_property_type_studio
    PropertyType.PRIVATE_ROOM -> R.string.listing_property_type_private_room
}

@StringRes
internal fun tripCancellationPolicyLabelRes(policy: CancellationPolicy): Int = when (policy) {
    CancellationPolicy.FLEXIBLE -> R.string.listing_policy_flexible
    CancellationPolicy.MODERATE -> R.string.listing_policy_moderate
    CancellationPolicy.STRICT -> R.string.listing_policy_strict
}

@StringRes
internal fun tripCancellationPolicyDescriptionRes(policy: CancellationPolicy): Int = when (policy) {
    CancellationPolicy.FLEXIBLE -> R.string.listing_detail_policy_flexible_desc
    CancellationPolicy.MODERATE -> R.string.listing_detail_policy_moderate_desc
    CancellationPolicy.STRICT -> R.string.listing_detail_policy_strict_desc
}

@Preview(showBackground = true)
@Composable
private fun TripsScreenLightPreview() {
    val sampleTrip = GuestBookingSummary(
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
        )
    )

    MiniAirbnbTheme {
        TripsScreen(
            uiState = TripsUiState(
                trips = listOf(sampleTrip),
                hasLoaded = true
            ),
            resolveMediaUrl = { null },
            onSelectFilter = {},
            onSelectTrip = {},
            onRefresh = {},
            onRetry = {},
            onExploreStays = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun TripsScreenDarkEmptyPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        TripsScreen(
            uiState = TripsUiState(
                trips = emptyList(),
                hasLoaded = true
            ),
            resolveMediaUrl = { null },
            onSelectFilter = {},
            onSelectTrip = {},
            onRefresh = {},
            onRetry = {},
            onExploreStays = {}
        )
    }
}
