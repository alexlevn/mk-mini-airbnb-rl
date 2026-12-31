package com.miniairbnb.app.ui.reviews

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
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Refresh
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.compose.AsyncImagePainter
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.HostReviewItem
import com.miniairbnb.app.domain.HostReviewListingSummary
import com.miniairbnb.app.domain.MAX_HOST_REPLY_LENGTH
import com.miniairbnb.app.domain.MAX_REVIEW_RATING
import com.miniairbnb.app.domain.MIN_REVIEW_RATING
import com.miniairbnb.app.domain.ReviewAuthor
import com.miniairbnb.app.domain.countUnicodeCodePoints
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import java.time.DateTimeException
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.util.Locale

private val HOST_REVIEW_DATE_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("MMM d, uuuu", Locale.US).withZone(ZoneOffset.UTC)

@Composable
fun HostReviewsScreen(
    uiState: HostReviewsUiState,
    resolveMediaUrl: (String?) -> String?,
    onSelectFilter: (HostReviewsFilter) -> Unit,
    onSelectListing: (String) -> Unit,
    onReplyDraftChange: (String, String) -> Unit,
    onSubmitReply: (String) -> Unit,
    onRefresh: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier
) {
    val focusManager = LocalFocusManager.current
    val isSubmittingAny = uiState.submittingReviewIds.isNotEmpty()
    val isRefreshing = uiState.isLoading && uiState.hasLoaded
    val isBusy = uiState.isLoading || isSubmittingAny
    val filteredReviews = remember(uiState.reviews, uiState.selectedFilter) {
        uiState.filteredReviews
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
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
                HostReviewsHeader(
                    totalCount = uiState.allCount,
                    hasLoaded = uiState.hasLoaded,
                    isBusy = isBusy,
                    isRefreshing = isRefreshing,
                    onRefresh = {
                        focusManager.clearFocus()
                        onRefresh()
                    }
                )
            }

            uiState.bannerError?.let { error ->
                item(key = "error_banner", contentType = "error_banner") {
                    HostReviewsErrorBanner(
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

            if (uiState.hasLoaded || uiState.reviews.isNotEmpty()) {
                item(key = "filters", contentType = "filters") {
                    HostReviewsFilterRow(
                        uiState = uiState,
                        isEnabled = !isSubmittingAny,
                        onSelectFilter = { filter ->
                            focusManager.clearFocus()
                            onSelectFilter(filter)
                        }
                    )
                }
            }

            val showLoading = uiState.reviews.isEmpty() &&
                (uiState.isLoading || (!uiState.hasLoaded && uiState.bannerError == null))
            val showEmptyFiltered = uiState.reviews.isNotEmpty() && filteredReviews.isEmpty()
            val showEmptyAll = uiState.reviews.isEmpty() &&
                uiState.hasLoaded &&
                !uiState.isLoading &&
                uiState.bannerError == null

            if (showLoading) {
                item(key = "loading", contentType = "loading") {
                    HostReviewsLoadingCard()
                }
            } else if (showEmptyAll || showEmptyFiltered) {
                item(key = "empty", contentType = "empty") {
                    HostReviewsEmptyCard(selectedFilter = uiState.selectedFilter)
                }
            } else {
                items(
                    items = filteredReviews,
                    key = { it.id },
                    contentType = { "host_review" }
                ) { review ->
                    val coverUrl = remember(review.listing.coverPhotoUrl, resolveMediaUrl) {
                        resolveMediaUrl(review.listing.coverPhotoUrl)
                    }
                    val guestAvatarUrl = remember(review.guest.avatarUrl, resolveMediaUrl) {
                        resolveMediaUrl(review.guest.avatarUrl)
                    }
                    HostReviewCard(
                        review = review,
                        listingCoverUrl = coverUrl,
                        guestAvatarUrl = guestAvatarUrl,
                        replyDraft = uiState.draftText(review.id),
                        replyError = uiState.replyError(review.id),
                        isSubmittingReply = uiState.isSubmittingReply(review.id),
                        onSelectListing = { onSelectListing(review.listing.id) },
                        onReplyDraftChange = { text -> onReplyDraftChange(review.id, text) },
                        onSubmitReply = {
                            focusManager.clearFocus()
                            onSubmitReply(review.id)
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun HostReviewsHeader(
    totalCount: Int,
    hasLoaded: Boolean,
    isBusy: Boolean,
    isRefreshing: Boolean,
    onRefresh: () -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = stringResource(R.string.host_reviews_heading),
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onBackground
            )
            Text(
                text = stringResource(R.string.host_reviews_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            if (hasLoaded && totalCount > 0) {
                Text(
                    text = pluralStringResource(
                        id = R.plurals.host_reviews_total_count,
                        count = totalCount,
                        totalCount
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
                    if (isRefreshing) R.string.host_reviews_action_refreshing else R.string.host_reviews_action_refresh
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HostReviewsFilterRow(
    uiState: HostReviewsUiState,
    isEnabled: Boolean,
    onSelectFilter: (HostReviewsFilter) -> Unit
) {
    FlowRow(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        HostReviewsFilter.entries.forEach { filter ->
            val isSelected = uiState.selectedFilter == filter
            val count = uiState.countFor(filter)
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
                        text = stringResource(hostReviewsFilterLabelRes(filter), count),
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
private fun HostReviewsErrorBanner(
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
private fun HostReviewsLoadingCard() {
    HostReviewsCardContainer {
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
                text = stringResource(R.string.host_reviews_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

private data class HostReviewsEmptyPresentation(
    val icon: ImageVector,
    @StringRes val titleRes: Int,
    @StringRes val descriptionRes: Int
)

@Composable
private fun HostReviewsEmptyCard(selectedFilter: HostReviewsFilter) {
    val presentation = when (selectedFilter) {
        HostReviewsFilter.ALL -> HostReviewsEmptyPresentation(
            icon = Icons.Filled.Star,
            titleRes = R.string.host_reviews_empty_all_title,
            descriptionRes = R.string.host_reviews_empty_all_description
        )

        HostReviewsFilter.NEEDS_REPLY -> HostReviewsEmptyPresentation(
            icon = Icons.Outlined.CheckCircle,
            titleRes = R.string.host_reviews_empty_needs_reply_title,
            descriptionRes = R.string.host_reviews_empty_needs_reply_description
        )

        HostReviewsFilter.REPLIED -> HostReviewsEmptyPresentation(
            icon = Icons.Outlined.Email,
            titleRes = R.string.host_reviews_empty_replied_title,
            descriptionRes = R.string.host_reviews_empty_replied_description
        )
    }

    HostReviewsCardContainer {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Icon(
                    imageVector = presentation.icon,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = stringResource(presentation.titleRes),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            Text(
                text = stringResource(presentation.descriptionRes),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HostReviewCard(
    review: HostReviewItem,
    listingCoverUrl: String?,
    guestAvatarUrl: String?,
    replyDraft: String,
    replyError: String?,
    isSubmittingReply: Boolean,
    onSelectListing: () -> Unit,
    onReplyDraftChange: (String) -> Unit,
    onSubmitReply: () -> Unit
) {
    val createdDateLabel = remember(review.createdAt) {
        formatReviewDateUtc(review.createdAt) ?: review.createdAt
    }
    val repliedDateLabel = remember(review.hostRepliedAt) {
        review.hostRepliedAt?.let { formatReviewDateUtc(it) ?: it }
    }

    HostReviewsCardContainer {
        HostReviewListingRow(
            listing = review.listing,
            coverUrl = listingCoverUrl,
            onSelectListing = onSelectListing
        )

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(
                    modifier = Modifier.semantics(mergeDescendants = true) {},
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    HostReviewGuestAvatar(
                        guestName = review.guest.fullName,
                        avatarUrl = guestAvatarUrl
                    )

                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = review.guest.fullName,
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = createdDateLabel,
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                HostReviewStatusBadge(hasHostReply = review.hasHostReply)
            }

            HostReviewStarRow(rating = review.rating)

            Text(
                text = review.comment,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        val publishedReply = review.hostReply?.takeIf { it.isNotBlank() }
        if (publishedReply != null) {
            HostReviewPublishedResponseBox(
                replyText = publishedReply,
                repliedDateLabel = repliedDateLabel
            )
        } else {
            HostReviewReplyComposer(
                replyDraft = replyDraft,
                serverOrSubmitError = replyError,
                isSubmitting = isSubmittingReply,
                onReplyDraftChange = onReplyDraftChange,
                onSubmitReply = onSubmitReply
            )
        }
    }
}

@Composable
private fun HostReviewListingRow(listing: HostReviewListingSummary, coverUrl: String?, onSelectListing: () -> Unit) {
    val openDescription = stringResource(R.string.host_reviews_open_listing_desc, listing.title)

    Surface(
        onClick = onSelectListing,
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .semantics(mergeDescendants = true) {
                contentDescription = openDescription
            }
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            HostReviewListingThumbnail(coverUrl = coverUrl)

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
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
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Icon(
                imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(20.dp)
            )
        }
    }
}

@Composable
private fun HostReviewListingThumbnail(coverUrl: String?) {
    var imageState by remember(coverUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .size(56.dp)
            .clip(MaterialTheme.shapes.small)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(1.dp, MaterialTheme.colorScheme.outline, MaterialTheme.shapes.small),
        contentAlignment = Alignment.Center
    ) {
        if (coverUrl == null || imageState !is AsyncImagePainter.State.Success) {
            Icon(
                imageVector = Icons.Outlined.Home,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(22.dp)
            )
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
                modifier = Modifier.size(16.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@Composable
private fun HostReviewGuestAvatar(guestName: String, avatarUrl: String?) {
    val avatarDescription = stringResource(R.string.host_reviews_guest_avatar_desc, guestName)
    var imageState by remember(avatarUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .size(36.dp)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
            .semantics { contentDescription = avatarDescription },
        contentAlignment = Alignment.Center
    ) {
        if (avatarUrl == null || imageState !is AsyncImagePainter.State.Success) {
            Icon(
                imageVector = Icons.Outlined.Person,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(18.dp)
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
                modifier = Modifier.size(14.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@Composable
private fun HostReviewStatusBadge(hasHostReply: Boolean) {
    val labelRes = if (hasHostReply) {
        R.string.host_reviews_status_replied
    } else {
        R.string.host_reviews_status_needs_reply
    }
    val icon = if (hasHostReply) Icons.Filled.Check else Icons.Outlined.Info
    val containerColor = if (hasHostReply) {
        MaterialTheme.colorScheme.secondaryContainer
    } else {
        MaterialTheme.colorScheme.primaryContainer
    }
    val contentColor = if (hasHostReply) {
        MaterialTheme.colorScheme.onSecondaryContainer
    } else {
        MaterialTheme.colorScheme.onPrimaryContainer
    }

    Surface(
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
                text = stringResource(labelRes),
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun HostReviewStarRow(rating: Int) {
    val clampedRating = rating.coerceIn(MIN_REVIEW_RATING, MAX_REVIEW_RATING)
    val accessibleRating = pluralStringResource(
        id = R.plurals.host_reviews_rating_content_desc,
        count = clampedRating,
        clampedRating,
        MAX_REVIEW_RATING
    )

    Row(
        modifier = Modifier.clearAndSetSemantics {
            contentDescription = accessibleRating
        },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp)
    ) {
        for (star in MIN_REVIEW_RATING..MAX_REVIEW_RATING) {
            Icon(
                imageVector = Icons.Filled.Star,
                contentDescription = null,
                tint = if (star <= clampedRating) {
                    MaterialTheme.colorScheme.primary
                } else {
                    MaterialTheme.colorScheme.outline
                },
                modifier = Modifier.size(18.dp)
            )
        }
        Spacer(modifier = Modifier.width(6.dp))
        Text(
            text = stringResource(R.string.host_reviews_rating_value, clampedRating),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurface
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HostReviewPublishedResponseBox(replyText: String, repliedDateLabel: String?) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surfaceVariant,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp)
                .semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = stringResource(R.string.host_reviews_response_heading),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
                if (repliedDateLabel != null) {
                    Text(
                        text = repliedDateLabel,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            Text(
                text = replyText,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
        }
    }
}

@Composable
private fun HostReviewReplyComposer(
    replyDraft: String,
    serverOrSubmitError: String?,
    isSubmitting: Boolean,
    onReplyDraftChange: (String) -> Unit,
    onSubmitReply: () -> Unit
) {
    val trimmedCount = remember(replyDraft) { countUnicodeCodePoints(replyDraft.trim()) }
    val hasInvalidChars = remember(replyDraft) { '\u0000' in replyDraft }
    val isOverLimit = trimmedCount > MAX_HOST_REPLY_LENGTH
    val inlineError = when {
        hasInvalidChars -> stringResource(R.string.host_reviews_reply_error_invalid_chars)
        isOverLimit -> pluralStringResource(
            id = R.plurals.host_reviews_reply_error_too_long,
            count = MAX_HOST_REPLY_LENGTH,
            MAX_HOST_REPLY_LENGTH
        )

        else -> serverOrSubmitError
    }
    val counterDescription = pluralStringResource(
        id = R.plurals.host_reviews_reply_counter_desc,
        count = trimmedCount,
        trimmedCount,
        MAX_HOST_REPLY_LENGTH
    )

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = stringResource(R.string.host_reviews_reply_heading),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = stringResource(R.string.host_reviews_reply_hint),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        OutlinedTextField(
            value = replyDraft,
            onValueChange = onReplyDraftChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isSubmitting,
            isError = inlineError != null,
            minLines = 3,
            maxLines = 6,
            label = {
                Text(text = stringResource(R.string.host_reviews_reply_label))
            },
            placeholder = {
                Text(text = stringResource(R.string.host_reviews_reply_placeholder))
            },
            supportingText = {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = inlineError.orEmpty(),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.error,
                        modifier = Modifier.weight(1f)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = stringResource(
                            R.string.host_reviews_reply_counter,
                            trimmedCount,
                            MAX_HOST_REPLY_LENGTH
                        ),
                        style = MaterialTheme.typography.labelMedium,
                        color = if (isOverLimit) {
                            MaterialTheme.colorScheme.error
                        } else {
                            MaterialTheme.colorScheme.onSurfaceVariant
                        },
                        modifier = Modifier.semantics {
                            contentDescription = counterDescription
                        }
                    )
                }
            },
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences
            )
        )

        Button(
            onClick = onSubmitReply,
            enabled = !isSubmitting,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            if (isSubmitting) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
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
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = stringResource(
                    if (isSubmitting) {
                        R.string.host_reviews_action_posting_reply
                    } else {
                        R.string.host_reviews_action_post_reply
                    }
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun HostReviewsCardContainer(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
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
private fun hostReviewsFilterLabelRes(filter: HostReviewsFilter): Int = when (filter) {
    HostReviewsFilter.ALL -> R.string.host_reviews_filter_all
    HostReviewsFilter.NEEDS_REPLY -> R.string.host_reviews_filter_needs_reply
    HostReviewsFilter.REPLIED -> R.string.host_reviews_filter_replied
}

private fun formatReviewDateUtc(rawTimestamp: String): String? {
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
        HOST_REVIEW_DATE_FORMATTER.format(instant)
    } catch (_: DateTimeException) {
        null
    }
}

private val previewHostReviews = listOf(
    HostReviewItem(
        id = "review-1",
        bookingId = "booking-1",
        listingId = "listing-1",
        guestId = "guest-1",
        rating = 5,
        comment = "Spotless loft with great natural light, fast Wi-Fi, and easy self check-in.",
        hostReply = null,
        hostRepliedAt = null,
        createdAt = "2027-05-11T14:20:00.000Z",
        guest = ReviewAuthor(
            id = "guest-1",
            fullName = "Jordan Rivera",
            avatarUrl = null
        ),
        listing = HostReviewListingSummary(
            id = "listing-1",
            title = "Sunlit Cedar Loft",
            city = "Seattle",
            neighborhood = "Capitol Hill",
            coverPhotoUrl = null
        )
    ),
    HostReviewItem(
        id = "review-2",
        bookingId = "booking-2",
        listingId = "listing-2",
        guestId = "guest-2",
        rating = 4,
        comment = "Cozy neighborhood studio close to coffee shops. Would gladly stay again.",
        hostReply = "Thank you so much for staying with us, Sam! Glad you enjoyed the neighborhood.",
        hostRepliedAt = "2027-05-09T18:05:00.000Z",
        createdAt = "2027-05-08T09:15:00.000Z",
        guest = ReviewAuthor(
            id = "guest-2",
            fullName = "Samira Patel",
            avatarUrl = null
        ),
        listing = HostReviewListingSummary(
            id = "listing-2",
            title = "Harbor View Studio",
            city = "Seattle",
            neighborhood = "Ballard",
            coverPhotoUrl = null
        )
    )
)

@Preview(name = "HostReviewsScreen - Light", showBackground = true)
@Composable
private fun HostReviewsScreenLightPreview() {
    MiniAirbnbTheme(darkTheme = false) {
        HostReviewsScreen(
            uiState = HostReviewsUiState(
                reviews = previewHostReviews,
                replyDrafts = mapOf("review-1" to "Thank you for being a wonderful guest!"),
                hasLoaded = true
            ),
            resolveMediaUrl = { null },
            onSelectFilter = {},
            onSelectListing = {},
            onReplyDraftChange = { _, _ -> },
            onSubmitReply = {},
            onRefresh = {},
            onRetry = {}
        )
    }
}

@Preview(
    name = "HostReviewsScreen - Dark",
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES
)
@Composable
private fun HostReviewsScreenDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        HostReviewsScreen(
            uiState = HostReviewsUiState(
                reviews = previewHostReviews,
                hasLoaded = true
            ),
            resolveMediaUrl = { null },
            onSelectFilter = {},
            onSelectListing = {},
            onReplyDraftChange = { _, _ -> },
            onSubmitReply = {},
            onRefresh = {},
            onRetry = {}
        )
    }
}

@Preview(name = "HostReviewsScreen - Empty - Light", showBackground = true)
@Composable
private fun HostReviewsScreenEmptyLightPreview() {
    MiniAirbnbTheme(darkTheme = false) {
        HostReviewsScreen(
            uiState = HostReviewsUiState(hasLoaded = true),
            resolveMediaUrl = { null },
            onSelectFilter = {},
            onSelectListing = {},
            onReplyDraftChange = { _, _ -> },
            onSubmitReply = {},
            onRefresh = {},
            onRetry = {}
        )
    }
}
