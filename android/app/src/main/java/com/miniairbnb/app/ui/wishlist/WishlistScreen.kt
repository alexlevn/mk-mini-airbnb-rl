package com.miniairbnb.app.ui.wishlist

import android.content.res.Configuration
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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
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
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.compose.AsyncImagePainter
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.FavoriteItem
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingSummary
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.domain.formatNightlyRate
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import java.time.DateTimeException
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.util.Locale

private val WISHLIST_SAVED_DATE_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("MMM d, uuuu", Locale.US).withZone(ZoneOffset.UTC)

@Composable
fun WishlistScreen(
    uiState: WishlistUiState,
    resolveMediaUrl: (String?) -> String?,
    onSelectListing: (String) -> Unit,
    onToggleFavorite: (String) -> Unit,
    onRefresh: () -> Unit,
    onRetry: () -> Unit,
    onExploreStays: () -> Unit,
    modifier: Modifier = Modifier
) {
    val isRefreshing = uiState.isLoading && uiState.hasLoaded
    val isBusy = uiState.isLoading || uiState.togglingListingIds.isNotEmpty()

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
                WishlistHeader(
                    savedCount = uiState.favorites.size,
                    hasLoaded = uiState.hasLoaded,
                    isBusy = isBusy,
                    isRefreshing = isRefreshing,
                    onRefresh = onRefresh
                )
            }

            uiState.bannerError?.let { error ->
                item(key = "error_banner", contentType = "error_banner") {
                    WishlistErrorBanner(
                        message = error,
                        isNetworkError = uiState.isNetworkError,
                        showRetry = uiState.canRetry || uiState.isNetworkError,
                        isRetrying = isBusy,
                        onRetry = onRetry
                    )
                }
            }

            val showLoading = uiState.favorites.isEmpty() &&
                (uiState.isLoading || (!uiState.hasLoaded && uiState.bannerError == null))
            val showEmpty = uiState.favorites.isEmpty() &&
                uiState.hasLoaded &&
                !uiState.isLoading &&
                uiState.bannerError == null

            if (showLoading) {
                item(key = "loading", contentType = "loading") {
                    WishlistLoadingCard()
                }
            } else if (showEmpty) {
                item(key = "empty", contentType = "empty") {
                    WishlistEmptyCard(onExploreStays = onExploreStays)
                }
            } else {
                items(
                    items = uiState.favorites,
                    key = { it.id },
                    contentType = { "favorite_listing" }
                ) { favorite ->
                    val coverPath = remember(favorite.listing.photos) {
                        favorite.listing.coverPhoto?.url
                    }
                    val coverUrl = remember(coverPath, resolveMediaUrl) {
                        resolveMediaUrl(coverPath)
                    }
                    WishlistListingCard(
                        favorite = favorite,
                        coverUrl = coverUrl,
                        isFavorited = uiState.isFavorited(favorite.listing.id),
                        isToggling = uiState.isToggling(favorite.listing.id),
                        onSelectListing = { onSelectListing(favorite.listing.id) },
                        onToggleFavorite = { onToggleFavorite(favorite.listing.id) }
                    )
                }
            }
        }
    }
}

@Composable
private fun WishlistHeader(
    savedCount: Int,
    hasLoaded: Boolean,
    isBusy: Boolean,
    isRefreshing: Boolean,
    onRefresh: () -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = stringResource(R.string.wishlist_heading),
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onBackground
            )
            Text(
                text = stringResource(R.string.wishlist_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            if (hasLoaded && savedCount > 0) {
                Text(
                    text = pluralStringResource(
                        id = R.plurals.wishlist_saved_count,
                        count = savedCount,
                        savedCount
                    ),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.primary
                )
            }
        }

        OutlinedButton(
            onClick = onRefresh,
            enabled = !isBusy,
            modifier = Modifier.heightIn(min = 48.dp)
        ) {
            if (isRefreshing) {
                CircularProgressIndicator(
                    modifier = Modifier.size(16.dp),
                    strokeWidth = 2.dp,
                    color = MaterialTheme.colorScheme.primary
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
                    if (isRefreshing) R.string.wishlist_action_refreshing else R.string.wishlist_action_refresh
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun WishlistErrorBanner(
    message: String,
    isNetworkError: Boolean,
    showRetry: Boolean,
    isRetrying: Boolean,
    onRetry: () -> Unit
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
private fun WishlistLoadingCard() {
    WishlistCardContainer {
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
                text = stringResource(R.string.wishlist_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun WishlistEmptyCard(onExploreStays: () -> Unit) {
    WishlistCardContainer {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Icon(
                    imageVector = Icons.Outlined.FavoriteBorder,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = stringResource(R.string.wishlist_empty_title),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            Text(
                text = stringResource(R.string.wishlist_empty_description),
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
                text = stringResource(R.string.wishlist_action_explore_stays),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WishlistListingCard(
    favorite: FavoriteItem,
    coverUrl: String?,
    isFavorited: Boolean,
    isToggling: Boolean,
    onSelectListing: () -> Unit,
    onToggleFavorite: () -> Unit
) {
    val listing = favorite.listing
    val propertyTypeLabel = stringResource(wishlistPropertyTypeLabelRes(listing.propertyType))
    val guestsText = pluralStringResource(
        id = R.plurals.host_listings_guests_count,
        count = listing.maxGuests,
        listing.maxGuests
    )
    val capacitySummary = stringResource(
        R.string.wishlist_property_capacity_summary,
        propertyTypeLabel,
        guestsText
    )
    val formattedRating = remember(listing.avgRating) {
        listing.avgRating?.let { String.format(Locale.US, "%.1f", it) }
    }
    val ratingText = if (formattedRating != null && listing.reviewCount > 0) {
        stringResource(R.string.explore_rating_with_count, formattedRating, listing.reviewCount)
    } else {
        stringResource(R.string.explore_rating_new)
    }
    val ratingContentDescription = if (formattedRating != null && listing.reviewCount > 0) {
        pluralStringResource(
            id = R.plurals.wishlist_rating_content_desc,
            count = listing.reviewCount,
            formattedRating,
            listing.reviewCount
        )
    } else {
        stringResource(R.string.wishlist_rating_new_content_desc)
    }
    val nightlyRateText = remember(listing.nightlyPriceCents) {
        formatNightlyRate(listing.nightlyPriceCents)
    }
    val formattedSavedDate = remember(favorite.favoritedAt) {
        formatSavedDateUtc(favorite.favoritedAt)
    }

    // Keep the heart toggle as a sibling overlay so TalkBack and taps avoid nested clickables.
    Box(modifier = Modifier.fillMaxWidth()) {
        Card(
            onClick = onSelectListing,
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
                WishlistCoverPhoto(
                    title = listing.title,
                    coverUrl = coverUrl
                )

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .semantics(mergeDescendants = true) {},
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    FlowRow(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Surface(
                            shape = MaterialTheme.shapes.small,
                            color = MaterialTheme.colorScheme.secondaryContainer,
                            contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                        ) {
                            Text(
                                text = propertyTypeLabel,
                                style = MaterialTheme.typography.labelMedium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                            )
                        }

                        Row(
                            modifier = Modifier.clearAndSetSemantics {
                                contentDescription = ratingContentDescription
                            },
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Star,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = ratingText,
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }

                    Text(
                        text = listing.title,
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )

                    Text(
                        text = stringResource(
                            R.string.explore_listing_location,
                            listing.neighborhood,
                            listing.city
                        ),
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

                    FlowRow(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text(
                            text = nightlyRateText,
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            if (formattedSavedDate != null) {
                                Text(
                                    text = stringResource(R.string.wishlist_saved_date, formattedSavedDate),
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
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
        }

        FavoriteHeartButton(
            isFavorited = isFavorited,
            isToggling = isToggling,
            onToggle = onToggleFavorite,
            style = FavoriteHeartButtonStyle.ICON_ONLY,
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(24.dp)
        )
    }
}

@Composable
private fun WishlistCoverPhoto(title: String, coverUrl: String?) {
    val coverDescription = stringResource(R.string.wishlist_cover_content_desc, title)
    var imageState by remember(coverUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(188.dp)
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
                    text = stringResource(R.string.explore_no_photo_placeholder),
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
private fun WishlistCardContainer(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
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
private fun wishlistPropertyTypeLabelRes(type: PropertyType): Int = when (type) {
    PropertyType.APARTMENT -> R.string.listing_property_type_apartment
    PropertyType.HOUSE -> R.string.listing_property_type_house
    PropertyType.VILLA -> R.string.listing_property_type_villa
    PropertyType.STUDIO -> R.string.listing_property_type_studio
    PropertyType.PRIVATE_ROOM -> R.string.listing_property_type_private_room
}

private fun formatSavedDateUtc(rawTimestamp: String): String? {
    val trimmed = rawTimestamp.trim()
    if (trimmed.isEmpty()) {
        return null
    }

    formatIsoDate(trimmed)?.let { return it }

    val instant = try {
        Instant.parse(trimmed)
    } catch (_: DateTimeParseException) {
        try {
            OffsetDateTime.parse(trimmed).toInstant()
        } catch (_: DateTimeParseException) {
            null
        }
    } ?: return null

    return try {
        WISHLIST_SAVED_DATE_FORMATTER.format(instant)
    } catch (_: DateTimeException) {
        null
    }
}

private val previewWishlistFavorites = listOf(
    FavoriteItem(
        listing = PublicListingSummary(
            id = "listing-1",
            hostId = "host-1",
            title = "Sunlit Cedar Loft",
            description = "Warm timber-framed loft steps from cafes and parks.",
            propertyType = PropertyType.APARTMENT,
            city = "Seattle",
            neighborhood = "Capitol Hill",
            houseRules = "No smoking. Quiet hours after 10 PM.",
            maxGuests = 4,
            bedrooms = 2,
            beds = 2,
            bathrooms = 1.5,
            amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN),
            nightlyPriceCents = 14_500L,
            cleaningFeeCents = 4_500L,
            minNights = 2,
            cancellationPolicy = CancellationPolicy.FLEXIBLE,
            status = ListingStatus.PUBLISHED,
            avgRating = 4.9,
            reviewCount = 18,
            photos = emptyList(),
            createdAt = "2027-04-01T10:00:00.000Z",
            updatedAt = "2027-04-02T10:00:00.000Z",
            isFavorited = true
        ),
        favoritedAt = "2027-05-10T15:30:00.000Z"
    ),
    FavoriteItem(
        listing = PublicListingSummary(
            id = "listing-2",
            hostId = "host-2",
            title = "Harbor View Studio",
            description = "Compact studio overlooking the marina with workspace.",
            propertyType = PropertyType.STUDIO,
            city = "Seattle",
            neighborhood = "Ballard",
            houseRules = null,
            maxGuests = 2,
            bedrooms = 1,
            beds = 1,
            bathrooms = 1.0,
            amenities = listOf(ListingAmenity.WIFI),
            nightlyPriceCents = 11_000L,
            cleaningFeeCents = 3_000L,
            minNights = 1,
            cancellationPolicy = CancellationPolicy.MODERATE,
            status = ListingStatus.PUBLISHED,
            avgRating = null,
            reviewCount = 0,
            photos = emptyList(),
            createdAt = "2027-04-12T10:00:00.000Z",
            updatedAt = "2027-04-12T10:00:00.000Z",
            isFavorited = true
        ),
        favoritedAt = "2027-05-08T09:00:00.000Z"
    )
)

@Preview(name = "WishlistScreen - Light", showBackground = true)
@Composable
private fun WishlistScreenLightPreview() {
    MiniAirbnbTheme(darkTheme = false) {
        WishlistScreen(
            uiState = WishlistUiState(
                favorites = previewWishlistFavorites,
                favoriteIds = previewWishlistFavorites.map { it.listing.id }.toSet(),
                togglingListingIds = setOf("listing-2"),
                hasLoaded = true
            ),
            resolveMediaUrl = { null },
            onSelectListing = {},
            onToggleFavorite = {},
            onRefresh = {},
            onRetry = {},
            onExploreStays = {}
        )
    }
}

@Preview(
    name = "WishlistScreen - Dark",
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES
)
@Composable
private fun WishlistScreenDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        WishlistScreen(
            uiState = WishlistUiState(
                favorites = previewWishlistFavorites,
                favoriteIds = previewWishlistFavorites.map { it.listing.id }.toSet(),
                hasLoaded = true
            ),
            resolveMediaUrl = { null },
            onSelectListing = {},
            onToggleFavorite = {},
            onRefresh = {},
            onRetry = {},
            onExploreStays = {}
        )
    }
}

@Preview(name = "WishlistScreen - Empty - Light", showBackground = true)
@Composable
private fun WishlistScreenEmptyLightPreview() {
    MiniAirbnbTheme(darkTheme = false) {
        WishlistScreen(
            uiState = WishlistUiState(hasLoaded = true),
            resolveMediaUrl = { null },
            onSelectListing = {},
            onToggleFavorite = {},
            onRefresh = {},
            onRetry = {},
            onExploreStays = {}
        )
    }
}
