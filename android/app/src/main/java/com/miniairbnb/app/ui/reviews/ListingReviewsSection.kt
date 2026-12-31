package com.miniairbnb.app.ui.reviews

import android.content.res.Configuration
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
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
import com.miniairbnb.app.domain.MAX_HOST_REPLY_LENGTH
import com.miniairbnb.app.domain.MAX_REVIEW_RATING
import com.miniairbnb.app.domain.MIN_REVIEW_RATING
import com.miniairbnb.app.domain.ReviewAuthor
import com.miniairbnb.app.domain.ReviewItem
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

private val LISTING_REVIEW_DATE_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("MMM d, uuuu", Locale.US).withZone(ZoneOffset.UTC)

data class ListingReviewReplyError(
    val message: String,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false
)

data class ListingReviewsReplyState(
    val expandedReviewIds: Set<String> = emptySet(),
    val replyDrafts: Map<String, String> = emptyMap(),
    val validationErrors: Map<String, String> = emptyMap(),
    val submitErrors: Map<String, ListingReviewReplyError> = emptyMap(),
    val submittingReviewId: String? = null
) {
    val isAnySubmissionInFlight: Boolean
        get() = submittingReviewId != null

    fun isExpanded(reviewId: String): Boolean = reviewId in expandedReviewIds

    fun draftText(reviewId: String): String = replyDrafts[reviewId].orEmpty()

    fun validationError(reviewId: String): String? = validationErrors[reviewId]

    fun submitError(reviewId: String): ListingReviewReplyError? = submitErrors[reviewId]

    fun isSubmitting(reviewId: String): Boolean = submittingReviewId == reviewId
}

@Composable
fun ListingReviewsSection(
    avgRating: Double?,
    reviewCount: Int,
    reviews: List<ReviewItem>,
    canHostReply: Boolean,
    resolveAvatarUrl: (String?) -> String?,
    modifier: Modifier = Modifier,
    replyState: ListingReviewsReplyState = ListingReviewsReplyState(),
    onOpenReplyComposer: (String) -> Unit = {},
    onCancelReplyComposer: (String) -> Unit = {},
    onReplyDraftChange: (String, String) -> Unit = { _, _ -> },
    onSubmitHostReply: (String) -> Unit = {}
) {
    val focusManager = LocalFocusManager.current

    Card(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            ListingReviewsHeader(
                avgRating = avgRating,
                reviewCount = reviewCount,
                loadedReviewCount = reviews.size
            )

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            if (reviews.isEmpty()) {
                ListingReviewsEmptyState()
            } else {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    reviews.forEach { review ->
                        key(review.id) {
                            val avatarUrl = remember(review.guest.avatarUrl, resolveAvatarUrl) {
                                resolveAvatarUrl(review.guest.avatarUrl)
                            }
                            ListingReviewItemCard(
                                review = review,
                                avatarUrl = avatarUrl,
                                canHostReply = canHostReply,
                                isComposerExpanded = replyState.isExpanded(review.id),
                                replyDraft = replyState.draftText(review.id),
                                validationError = replyState.validationError(review.id),
                                submitError = replyState.submitError(review.id),
                                isSubmittingThisReview = replyState.isSubmitting(review.id),
                                isAnySubmissionInFlight = replyState.isAnySubmissionInFlight,
                                onOpenComposer = { onOpenReplyComposer(review.id) },
                                onCancelComposer = {
                                    focusManager.clearFocus()
                                    onCancelReplyComposer(review.id)
                                },
                                onReplyDraftChange = { draft -> onReplyDraftChange(review.id, draft) },
                                onSubmitReply = {
                                    focusManager.clearFocus()
                                    onSubmitHostReply(review.id)
                                }
                            )
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ListingReviewsHeader(avgRating: Double?, reviewCount: Int, loadedReviewCount: Int) {
    val effectiveReviewCount = maxOf(reviewCount, loadedReviewCount)
    val formattedRating = remember(avgRating) {
        avgRating?.let { String.format(Locale.US, "%.1f", it) }
    }
    val hasRatingSummary = formattedRating != null && effectiveReviewCount > 0
    val summaryTitle = when {
        hasRatingSummary -> pluralStringResource(
            id = R.plurals.listing_reviews_rating_summary,
            count = effectiveReviewCount,
            formattedRating,
            effectiveReviewCount
        )

        effectiveReviewCount > 0 -> pluralStringResource(
            id = R.plurals.listing_reviews_count_only,
            count = effectiveReviewCount,
            effectiveReviewCount
        )

        else -> stringResource(R.string.listing_detail_rating_new)
    }
    val subtitleText = if (effectiveReviewCount > 0) {
        pluralStringResource(
            id = R.plurals.listing_reviews_completed_stays_subtitle,
            count = effectiveReviewCount,
            effectiveReviewCount
        )
    } else {
        stringResource(R.string.host_reviews_empty_all_title)
    }

    FlowRow(
        modifier = Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {},
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = stringResource(R.string.listing_reviews_heading),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.primary
            )
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    imageVector = Icons.Filled.Star,
                    contentDescription = null,
                    tint = if (hasRatingSummary) {
                        MaterialTheme.colorScheme.primary
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                    modifier = Modifier.size(18.dp)
                )
                Text(
                    text = summaryTitle,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
        }

        Text(
            text = subtitleText,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun ListingReviewsEmptyState() {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surfaceVariant,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp)
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.Top
        ) {
            Icon(
                imageVector = Icons.Outlined.Info,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(18.dp)
            )
            Text(
                text = stringResource(R.string.listing_reviews_empty_description),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ListingReviewItemCard(
    review: ReviewItem,
    avatarUrl: String?,
    canHostReply: Boolean,
    isComposerExpanded: Boolean,
    replyDraft: String,
    validationError: String?,
    submitError: ListingReviewReplyError?,
    isSubmittingThisReview: Boolean,
    isAnySubmissionInFlight: Boolean,
    onOpenComposer: () -> Unit,
    onCancelComposer: () -> Unit,
    onReplyDraftChange: (String) -> Unit,
    onSubmitReply: () -> Unit
) {
    val createdDateLabel = remember(review.createdAt) {
        formatListingReviewDateUtc(review.createdAt) ?: review.createdAt
    }
    val repliedDateLabel = remember(review.hostRepliedAt) {
        review.hostRepliedAt?.let { formatListingReviewDateUtc(it) ?: it }
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surfaceVariant,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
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
                    GuestReviewAvatar(
                        fullName = review.guest.fullName,
                        avatarUrl = avatarUrl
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

                ListingReviewStarRow(rating = review.rating)
            }

            Text(
                text = review.comment,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface
            )

            val publishedReply = review.hostReply?.takeIf { it.isNotBlank() }
            if (publishedReply != null) {
                ListingReviewHostResponseBox(
                    replyText = publishedReply,
                    repliedDateLabel = repliedDateLabel
                )
            } else if (canHostReply) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outline)

                if (!isComposerExpanded) {
                    OutlinedButton(
                        onClick = onOpenComposer,
                        enabled = !isAnySubmissionInFlight,
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Email,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = stringResource(R.string.listing_reviews_action_reply),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                } else {
                    ListingReviewInlineReplyComposer(
                        replyDraft = replyDraft,
                        validationError = validationError,
                        submitError = submitError,
                        isSubmittingThisReview = isSubmittingThisReview,
                        isAnySubmissionInFlight = isAnySubmissionInFlight,
                        onReplyDraftChange = onReplyDraftChange,
                        onSubmitReply = onSubmitReply,
                        onCancel = onCancelComposer
                    )
                }
            }
        }
    }
}

@Composable
private fun GuestReviewAvatar(fullName: String, avatarUrl: String?) {
    val initials = remember(fullName) { guestAvatarInitials(fullName) }
    val avatarDescription = stringResource(R.string.host_reviews_guest_avatar_desc, fullName)
    var imageState by remember(avatarUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .size(36.dp)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surface)
            .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
            .semantics { contentDescription = avatarDescription },
        contentAlignment = Alignment.Center
    ) {
        if (avatarUrl == null || imageState !is AsyncImagePainter.State.Success) {
            Text(
                text = initials,
                style = MaterialTheme.typography.labelMedium,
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
                modifier = Modifier.size(14.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@Composable
private fun ListingReviewStarRow(rating: Int) {
    val clampedRating = rating.coerceIn(MIN_REVIEW_RATING, MAX_REVIEW_RATING)
    val accessibleRating = pluralStringResource(
        id = R.plurals.host_reviews_rating_content_desc,
        count = clampedRating,
        clampedRating,
        MAX_REVIEW_RATING
    )

    Surface(
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Row(
            modifier = Modifier
                .padding(horizontal = 8.dp, vertical = 4.dp)
                .clearAndSetSemantics {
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
                    modifier = Modifier.size(16.dp)
                )
            }
            Spacer(modifier = Modifier.width(4.dp))
            Text(
                text = stringResource(R.string.host_reviews_rating_value, clampedRating),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ListingReviewHostResponseBox(replyText: String, repliedDateLabel: String?) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surface,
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
                    color = MaterialTheme.colorScheme.primary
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

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ListingReviewInlineReplyComposer(
    replyDraft: String,
    validationError: String?,
    submitError: ListingReviewReplyError?,
    isSubmittingThisReview: Boolean,
    isAnySubmissionInFlight: Boolean,
    onReplyDraftChange: (String) -> Unit,
    onSubmitReply: () -> Unit,
    onCancel: () -> Unit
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

        else -> validationError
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
        if (submitError != null) {
            ListingReviewReplyErrorBanner(
                error = submitError,
                isRetrying = isSubmittingThisReview,
                onRetry = onSubmitReply
            )
        }

        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = stringResource(R.string.listing_reviews_action_reply),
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
            enabled = !isSubmittingThisReview,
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

        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Button(
                onClick = onSubmitReply,
                enabled = !isAnySubmissionInFlight,
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                if (isSubmittingThisReview) {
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
                        if (isSubmittingThisReview) {
                            R.string.host_reviews_action_posting_reply
                        } else {
                            R.string.host_reviews_action_post_reply
                        }
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            OutlinedButton(
                onClick = onCancel,
                enabled = !isSubmittingThisReview,
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text(
                    text = stringResource(R.string.listing_reviews_action_cancel_reply),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun ListingReviewReplyErrorBanner(error: ListingReviewReplyError, isRetrying: Boolean, onRetry: () -> Unit) {
    val titleRes = if (error.isNetworkError) {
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
                .padding(12.dp),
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
                    text = error.message,
                    style = MaterialTheme.typography.bodyMedium
                )
            }

            if (error.canRetry || error.isNetworkError) {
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

private fun guestAvatarInitials(fullName: String): String {
    val parts = fullName.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
    return when {
        parts.isEmpty() -> "?"
        parts.size == 1 -> parts.first().take(2).uppercase(Locale.US)
        else -> "${parts.first().first()}${parts.last().first()}".uppercase(Locale.US)
    }
}

private fun formatListingReviewDateUtc(rawTimestamp: String): String? {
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
        LISTING_REVIEW_DATE_FORMATTER.format(instant)
    } catch (_: DateTimeException) {
        null
    }
}

private val previewListingReviews = listOf(
    ReviewItem(
        id = "rev-preview-1",
        bookingId = "bkg-preview-1",
        listingId = "lst-preview-1",
        guestId = "usr-guest-1",
        rating = 5,
        comment = "Spotless loft with great natural light, fast Wi-Fi, and easy self check-in near coffee shops.",
        hostReply = null,
        hostRepliedAt = null,
        createdAt = "2027-06-14T15:30:00.000Z",
        guest = ReviewAuthor(
            id = "usr-guest-1",
            fullName = "Jordan Lee",
            avatarUrl = null
        )
    ),
    ReviewItem(
        id = "rev-preview-2",
        bookingId = "bkg-preview-2",
        listingId = "lst-preview-1",
        guestId = "usr-guest-2",
        rating = 4,
        comment = "Quiet street and well-stocked kitchen. Ideal base for a weekend conference trip.",
        hostReply = "Thank you for staying with us, Alex! We are glad you enjoyed the neighborhood.",
        hostRepliedAt = "2027-06-05T10:15:00.000Z",
        createdAt = "2027-06-04T18:00:00.000Z",
        guest = ReviewAuthor(
            id = "usr-guest-2",
            fullName = "Alex Morgan",
            avatarUrl = null
        )
    )
)

@Preview(name = "ListingReviewsSection - Guest Light", showBackground = true)
@Composable
private fun ListingReviewsSectionGuestLightPreview() {
    MiniAirbnbTheme(darkTheme = false) {
        Surface(color = MaterialTheme.colorScheme.background) {
            ListingReviewsSection(
                avgRating = 4.5,
                reviewCount = 2,
                reviews = previewListingReviews,
                canHostReply = false,
                resolveAvatarUrl = { null },
                modifier = Modifier.padding(16.dp)
            )
        }
    }
}

@Preview(
    name = "ListingReviewsSection - Host Inline Reply Dark",
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES
)
@Composable
private fun ListingReviewsSectionHostDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        Surface(color = MaterialTheme.colorScheme.background) {
            ListingReviewsSection(
                avgRating = 4.5,
                reviewCount = 2,
                reviews = previewListingReviews,
                canHostReply = true,
                resolveAvatarUrl = { null },
                replyState = ListingReviewsReplyState(
                    expandedReviewIds = setOf("rev-preview-1"),
                    replyDrafts = mapOf("rev-preview-1" to "Thank you so much for staying with us, Jordan!"),
                    submitErrors = mapOf(
                        "rev-preview-1" to ListingReviewReplyError(
                            message = "Unable to connect. Check your connection and try again.",
                            isNetworkError = true,
                            canRetry = true
                        )
                    )
                ),
                modifier = Modifier.padding(16.dp)
            )
        }
    }
}

@Preview(name = "ListingReviewsSection - Empty Light", showBackground = true)
@Composable
private fun ListingReviewsSectionEmptyLightPreview() {
    MiniAirbnbTheme(darkTheme = false) {
        Surface(color = MaterialTheme.colorScheme.background) {
            ListingReviewsSection(
                avgRating = null,
                reviewCount = 0,
                reviews = emptyList(),
                canHostReply = false,
                resolveAvatarUrl = { null },
                modifier = Modifier.padding(16.dp)
            )
        }
    }
}
