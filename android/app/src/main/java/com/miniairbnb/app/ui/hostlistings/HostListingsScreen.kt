package com.miniairbnb.app.ui.hostlistings

import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.compose.AsyncImagePainter
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.HostListing
import com.miniairbnb.app.domain.HostMutableListingStatus
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingFieldKey
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.MAX_LISTING_PHOTOS
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.formatNightlyRate
import com.miniairbnb.app.domain.publishFieldLabel
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

@Composable
fun HostListingsScreen(
    uiState: HostListingsUiState,
    resolveCoverUrl: (HostListing) -> String?,
    onCreateListing: () -> Unit,
    onEditListing: (HostListing) -> Unit,
    onOpenCalendar: (HostListing) -> Unit,
    onRefresh: () -> Unit,
    onRetry: () -> Unit,
    onChangeStatus: (listingId: String, targetStatus: HostMutableListingStatus) -> Unit,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier
) {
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
                HostListingsHeader(
                    isLoading = uiState.isLoading,
                    onCreateListing = onCreateListing,
                    onRefresh = onRefresh
                )
            }

            uiState.infoMessage?.let { info ->
                item(key = "info_banner", contentType = "info_banner") {
                    ListingInfoBanner(message = info)
                }
            }

            uiState.bannerError?.let { error ->
                item(key = "error_banner", contentType = "error_banner") {
                    ListingErrorBanner(
                        message = error,
                        isNetworkError = uiState.isNetworkError,
                        showRetry = uiState.canRetry,
                        isRetrying = uiState.isLoading || uiState.updatingListingIds.isNotEmpty(),
                        missingPublishFields = uiState.missingPublishFields,
                        onRetry = onRetry
                    )
                }
            }

            if (uiState.isLoading && uiState.listings.isEmpty()) {
                item(key = "loading", contentType = "loading") {
                    HostListingsLoadingCard()
                }
            } else if (!uiState.isLoading && uiState.listings.isEmpty() && uiState.bannerError == null) {
                item(key = "empty", contentType = "empty") {
                    HostListingsEmptyCard(onCreateListing = onCreateListing)
                }
            } else {
                items(
                    items = uiState.listings,
                    key = { it.id },
                    contentType = { "listing" }
                ) { listing ->
                    HostListingCard(
                        listing = listing,
                        coverUrl = resolveCoverUrl(listing),
                        isUpdatingStatus = listing.id in uiState.updatingListingIds,
                        onOpenEditor = { onEditListing(listing) },
                        onOpenCalendar = { onOpenCalendar(listing) },
                        onChangeStatus = { target -> onChangeStatus(listing.id, target) }
                    )
                }
            }

            item(key = "local_api_status", contentType = "footer") {
                ListingCard {
                    OutlinedButton(
                        onClick = onOpenHealthStatus,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                    ) {
                        Text(text = stringResource(R.string.auth_action_local_api_status))
                    }
                }
            }
        }
    }
}

@Composable
private fun HostListingsHeader(isLoading: Boolean, onCreateListing: () -> Unit, onRefresh: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = stringResource(R.string.shell_listings_heading),
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onBackground
            )
            Text(
                text = stringResource(R.string.shell_listings_description),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Button(
                onClick = onCreateListing,
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = 48.dp)
            ) {
                Icon(
                    imageVector = Icons.Filled.Add,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = stringResource(R.string.host_listings_action_create),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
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
                    text = stringResource(R.string.host_listings_action_refresh),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun HostListingsLoadingCard() {
    ListingCard {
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
                text = stringResource(R.string.host_listings_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun HostListingsEmptyCard(onCreateListing: () -> Unit) {
    ListingCard {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                text = stringResource(R.string.host_listings_empty_title),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = stringResource(R.string.host_listings_empty_description),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        Button(
            onClick = onCreateListing,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(text = stringResource(R.string.host_listings_action_create))
        }
    }
}

@Composable
private fun HostListingCard(
    listing: HostListing,
    coverUrl: String?,
    isUpdatingStatus: Boolean,
    onOpenEditor: () -> Unit,
    onOpenCalendar: () -> Unit,
    onChangeStatus: (HostMutableListingStatus) -> Unit
) {
    val photoCountText = pluralStringResource(
        id = R.plurals.host_listings_photo_count,
        count = listing.photos.size,
        listing.photos.size,
        MAX_LISTING_PHOTOS
    )
    val guestsText = pluralStringResource(
        id = R.plurals.host_listings_guests_count,
        count = listing.maxGuests,
        listing.maxGuests
    )
    val bedroomsText = pluralStringResource(
        id = R.plurals.host_listings_bedrooms_count,
        count = listing.bedrooms,
        listing.bedrooms
    )
    val capacitySummary = stringResource(
        R.string.host_listings_capacity_summary,
        stringResource(propertyTypeLabelRes(listing.propertyType)),
        guestsText,
        bedroomsText
    )

    Card(
        onClick = onOpenEditor,
        enabled = !isUpdatingStatus,
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            ListingCoverPreview(
                title = listing.title,
                coverUrl = coverUrl
            )

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    ListingStatusBadge(status = listing.status)
                    Text(
                        text = photoCountText,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                Text(
                    text = listing.title,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )

                Text(
                    text = stringResource(R.string.host_listings_location, listing.city, listing.neighborhood),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )

                Text(
                    text = capacitySummary,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )

                Text(
                    text = formatNightlyRate(listing.nightlyPriceCents),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.primary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedButton(
                        onClick = onOpenEditor,
                        enabled = !isUpdatingStatus,
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 48.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.host_listings_action_edit),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }

                    OutlinedButton(
                        onClick = onOpenCalendar,
                        enabled = !isUpdatingStatus,
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 48.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.host_listings_action_calendar),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                if (listing.status != ListingStatus.SUSPENDED) {
                    val targetStatus = if (listing.status == ListingStatus.PUBLISHED) {
                        HostMutableListingStatus.UNLISTED
                    } else {
                        HostMutableListingStatus.PUBLISHED
                    }
                    val actionLabel = when {
                        isUpdatingStatus -> stringResource(R.string.host_listings_action_updating)
                        targetStatus == HostMutableListingStatus.UNLISTED -> {
                            stringResource(R.string.host_listings_action_unlist)
                        }

                        else -> stringResource(R.string.host_listings_action_publish)
                    }

                    if (targetStatus == HostMutableListingStatus.PUBLISHED) {
                        Button(
                            onClick = { onChangeStatus(targetStatus) },
                            enabled = !isUpdatingStatus,
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                        ) {
                            if (isUpdatingStatus) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(16.dp),
                                    strokeWidth = 2.dp
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                            }
                            Text(
                                text = actionLabel,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    } else {
                        OutlinedButton(
                            onClick = { onChangeStatus(targetStatus) },
                            enabled = !isUpdatingStatus,
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                        ) {
                            if (isUpdatingStatus) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(16.dp),
                                    strokeWidth = 2.dp
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                            }
                            Text(
                                text = actionLabel,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ListingCoverPreview(title: String, coverUrl: String?) {
    val coverDescription = stringResource(R.string.host_listings_content_desc_cover, title)
    var imageState by remember(coverUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(168.dp)
            .clip(MaterialTheme.shapes.small)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(1.dp, MaterialTheme.colorScheme.outline, MaterialTheme.shapes.small)
            .semantics { contentDescription = coverDescription },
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
                    text = stringResource(R.string.host_listings_no_photo_placeholder),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        if (coverUrl != null) {
            AsyncImage(
                model = coverUrl,
                contentDescription = null,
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
internal fun ListingCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            content = content
        )
    }
}

@Composable
internal fun ListingStatusBadge(status: ListingStatus, modifier: Modifier = Modifier) {
    val containerColor = when (status) {
        ListingStatus.PUBLISHED -> MaterialTheme.colorScheme.secondaryContainer
        ListingStatus.DRAFT -> MaterialTheme.colorScheme.surfaceVariant
        ListingStatus.UNLISTED -> MaterialTheme.colorScheme.primaryContainer
        ListingStatus.SUSPENDED -> MaterialTheme.colorScheme.errorContainer
    }
    val contentColor = when (status) {
        ListingStatus.PUBLISHED -> MaterialTheme.colorScheme.onSecondaryContainer
        ListingStatus.DRAFT -> MaterialTheme.colorScheme.onSurfaceVariant
        ListingStatus.UNLISTED -> MaterialTheme.colorScheme.onPrimaryContainer
        ListingStatus.SUSPENDED -> MaterialTheme.colorScheme.onErrorContainer
    }

    Surface(
        modifier = modifier,
        shape = MaterialTheme.shapes.small,
        color = containerColor,
        contentColor = contentColor
    ) {
        Text(
            text = stringResource(listingStatusLabelRes(status)),
            style = MaterialTheme.typography.labelMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
        )
    }
}

@Composable
internal fun ListingInfoBanner(message: String, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier.fillMaxWidth(),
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
                text = stringResource(R.string.auth_banner_info_title),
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
internal fun ListingErrorBanner(
    message: String,
    isNetworkError: Boolean,
    showRetry: Boolean,
    isRetrying: Boolean,
    missingPublishFields: List<String>,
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

            if (missingPublishFields.isNotEmpty()) {
                Column(
                    modifier = Modifier.semantics(mergeDescendants = true) {},
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = stringResource(R.string.listing_publish_missing_heading),
                        style = MaterialTheme.typography.labelLarge
                    )
                    missingPublishFields.forEach { field ->
                        Text(
                            text = stringResource(R.string.listing_publish_missing_item, publishFieldLabel(field)),
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                }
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

@StringRes
internal fun listingStatusLabelRes(status: ListingStatus): Int = when (status) {
    ListingStatus.DRAFT -> R.string.listing_status_draft
    ListingStatus.PUBLISHED -> R.string.listing_status_published
    ListingStatus.UNLISTED -> R.string.listing_status_unlisted
    ListingStatus.SUSPENDED -> R.string.listing_status_suspended
}

@StringRes
internal fun propertyTypeLabelRes(type: PropertyType): Int = when (type) {
    PropertyType.APARTMENT -> R.string.listing_property_type_apartment
    PropertyType.HOUSE -> R.string.listing_property_type_house
    PropertyType.VILLA -> R.string.listing_property_type_villa
    PropertyType.STUDIO -> R.string.listing_property_type_studio
    PropertyType.PRIVATE_ROOM -> R.string.listing_property_type_private_room
}

@StringRes
internal fun listingAmenityLabelRes(amenity: ListingAmenity): Int = when (amenity) {
    ListingAmenity.WIFI -> R.string.listing_amenity_wifi
    ListingAmenity.KITCHEN -> R.string.listing_amenity_kitchen
    ListingAmenity.AC -> R.string.listing_amenity_ac
    ListingAmenity.WASHER -> R.string.listing_amenity_washer
    ListingAmenity.PARKING -> R.string.listing_amenity_parking
    ListingAmenity.POOL -> R.string.listing_amenity_pool
    ListingAmenity.WORKSPACE -> R.string.listing_amenity_workspace
    ListingAmenity.TV -> R.string.listing_amenity_tv
    ListingAmenity.PET_FRIENDLY -> R.string.listing_amenity_pet_friendly
    ListingAmenity.SELF_CHECKIN -> R.string.listing_amenity_self_checkin
}

@StringRes
internal fun cancellationPolicyLabelRes(policy: CancellationPolicy): Int = when (policy) {
    CancellationPolicy.FLEXIBLE -> R.string.listing_policy_flexible
    CancellationPolicy.MODERATE -> R.string.listing_policy_moderate
    CancellationPolicy.STRICT -> R.string.listing_policy_strict
}

private fun samplePreviewListings(): List<HostListing> = listOf(
    HostListing(
        id = "lst-1",
        hostId = "usr-1",
        title = "Sunlit Loft Near South Congress",
        description = "Bright loft with fast Wi-Fi and walkability to coffee shops.",
        propertyType = PropertyType.APARTMENT,
        city = "Austin",
        neighborhood = "South Congress",
        fullAddress = "1204 S Congress Ave, Apt 4B",
        checkInInstructions = "Keypad code sent 24 hours before arrival.",
        houseRules = "Quiet hours after 10 PM.",
        maxGuests = 4,
        bedrooms = 2,
        beds = 2,
        bathrooms = 1.5,
        amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN, ListingAmenity.AC),
        nightlyPriceCents = 14_500L,
        cleaningFeeCents = 3_500L,
        minNights = 2,
        cancellationPolicy = CancellationPolicy.MODERATE,
        status = ListingStatus.PUBLISHED,
        avgRating = 4.9,
        reviewCount = 12,
        photos = listOf(
            ListingPhoto(
                id = "ph-1",
                listingId = "lst-1",
                url = "/uploads/listings/sample-1.jpg",
                sortOrder = 0,
                createdAt = "2026-12-29T12:00:00.000Z"
            )
        ),
        createdAt = "2026-12-29T12:00:00.000Z",
        updatedAt = "2026-12-29T12:30:00.000Z"
    ),
    HostListing(
        id = "lst-2",
        hostId = "usr-1",
        title = "Quiet Garden Studio",
        description = "",
        propertyType = PropertyType.STUDIO,
        city = "Portland",
        neighborhood = "Hawthorne",
        fullAddress = "",
        checkInInstructions = null,
        houseRules = null,
        maxGuests = 2,
        bedrooms = 0,
        beds = 1,
        bathrooms = 1.0,
        amenities = listOf(ListingAmenity.WIFI),
        nightlyPriceCents = 9_500L,
        cleaningFeeCents = 0L,
        minNights = 1,
        cancellationPolicy = CancellationPolicy.FLEXIBLE,
        status = ListingStatus.DRAFT,
        avgRating = null,
        reviewCount = 0,
        photos = emptyList(),
        createdAt = "2026-12-29T10:00:00.000Z",
        updatedAt = "2026-12-29T10:00:00.000Z"
    )
)

@Preview(showBackground = true)
@Composable
private fun HostListingsScreenLightPreview() {
    MiniAirbnbTheme {
        Surface(color = MaterialTheme.colorScheme.background) {
            HostListingsScreen(
                uiState = HostListingsUiState(
                    listings = samplePreviewListings(),
                    hasLoaded = true,
                    infoMessage = HostListingsViewModel.LISTING_PUBLISHED_MESSAGE
                ),
                resolveCoverUrl = { null },
                onCreateListing = {},
                onEditListing = {},
                onOpenCalendar = {},
                onRefresh = {},
                onRetry = {},
                onChangeStatus = { _, _ -> },
                onOpenHealthStatus = {}
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun HostListingsScreenDarkErrorPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        Surface(color = MaterialTheme.colorScheme.background) {
            HostListingsScreen(
                uiState = HostListingsUiState(
                    listings = emptyList(),
                    hasLoaded = true,
                    bannerError = HostListingsViewModel.NETWORK_ERROR_MESSAGE,
                    isNetworkError = true,
                    canRetry = true,
                    missingPublishFields = listOf(ListingFieldKey.DESCRIPTION, ListingFieldKey.PHOTOS)
                ),
                resolveCoverUrl = { null },
                onCreateListing = {},
                onEditListing = {},
                onOpenCalendar = {},
                onRefresh = {},
                onRetry = {},
                onChangeStatus = { _, _ -> },
                onOpenHealthStatus = {}
            )
        }
    }
}
