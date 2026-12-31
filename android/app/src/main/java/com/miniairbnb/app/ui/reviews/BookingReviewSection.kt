package com.miniairbnb.app.ui.reviews

import android.content.res.Configuration
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.MAX_REVIEW_COMMENT_LENGTH
import com.miniairbnb.app.domain.MAX_REVIEW_RATING
import com.miniairbnb.app.domain.MIN_REVIEW_COMMENT_LENGTH
import com.miniairbnb.app.domain.MIN_REVIEW_RATING
import com.miniairbnb.app.domain.ReviewAuthor
import com.miniairbnb.app.domain.ReviewItem
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import java.time.DateTimeException
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.util.Locale

private val BOOKING_REVIEW_DATE_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("MMM d, uuuu", Locale.US).withZone(ZoneOffset.UTC)

@Composable
fun BookingReviewSection(
    uiState: BookingReviewUiState,
    onSelectRating: (Int) -> Unit,
    onCommentChange: (String) -> Unit,
    onSubmitReview: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    justSubmitted: Boolean = false
) {
    val submittedReview = uiState.submittedReview
    if (submittedReview != null) {
        BookingReviewPublishedCard(
            review = submittedReview,
            justSubmitted = justSubmitted,
            modifier = modifier
        )
    } else {
        BookingReviewComposerCard(
            uiState = uiState,
            onSelectRating = onSelectRating,
            onCommentChange = onCommentChange,
            onSubmitReview = onSubmitReview,
            onRetry = onRetry,
            modifier = modifier
        )
    }
}

@Composable
private fun BookingReviewComposerCard(
    uiState: BookingReviewUiState,
    onSelectRating: (Int) -> Unit,
    onCommentChange: (String) -> Unit,
    onSubmitReview: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier
) {
    val focusManager = LocalFocusManager.current
    val trimmedCount = uiState.trimmedCommentLength
    val hasInvalidChars = remember(uiState.commentDraft) { '\u0000' in uiState.commentDraft }
    val isOverLimit = trimmedCount > MAX_REVIEW_COMMENT_LENGTH
    val inlineCommentError = when {
        hasInvalidChars -> stringResource(R.string.booking_review_comment_error_invalid_chars)
        isOverLimit -> pluralStringResource(
            id = R.plurals.booking_review_comment_error_too_long,
            count = MAX_REVIEW_COMMENT_LENGTH,
            MAX_REVIEW_COMMENT_LENGTH
        )

        else -> uiState.commentError
    }
    val counterDescription = pluralStringResource(
        id = R.plurals.host_reviews_reply_counter_desc,
        count = trimmedCount,
        trimmedCount,
        MAX_REVIEW_COMMENT_LENGTH
    )

    Card(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Column(
                modifier = Modifier.semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = stringResource(R.string.booking_review_eyebrow),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = stringResource(R.string.booking_review_leave_heading),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = stringResource(R.string.booking_review_leave_subtitle),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            uiState.bannerError?.let { error ->
                BookingReviewErrorBanner(
                    message = error,
                    isNetworkError = uiState.isNetworkError,
                    showRetry = uiState.canRetry || uiState.isNetworkError,
                    isRetrying = uiState.isSubmitting,
                    onRetry = {
                        focusManager.clearFocus()
                        onRetry()
                    }
                )
            }

            BookingReviewStarPicker(
                selectedRating = uiState.selectedRating,
                ratingError = uiState.ratingError,
                enabled = !uiState.isSubmitting,
                onSelectRating = onSelectRating
            )

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                OutlinedTextField(
                    value = uiState.commentDraft,
                    onValueChange = onCommentChange,
                    modifier = Modifier.fillMaxWidth(),
                    enabled = !uiState.isSubmitting,
                    isError = inlineCommentError != null,
                    minLines = 4,
                    maxLines = 8,
                    label = {
                        Text(text = stringResource(R.string.booking_review_comment_label))
                    },
                    placeholder = {
                        Text(text = stringResource(R.string.booking_review_comment_placeholder))
                    },
                    supportingText = {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = inlineCommentError.orEmpty(),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.error,
                                modifier = Modifier.weight(1f)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = stringResource(
                                    R.string.host_reviews_reply_counter,
                                    trimmedCount,
                                    MAX_REVIEW_COMMENT_LENGTH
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

                Text(
                    text = stringResource(
                        R.string.booking_review_comment_hint,
                        MIN_REVIEW_COMMENT_LENGTH
                    ),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            Button(
                onClick = {
                    focusManager.clearFocus()
                    onSubmitReview()
                },
                enabled = !uiState.isSubmitting,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
            ) {
                if (uiState.isSubmitting) {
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
                        if (uiState.isSubmitting) {
                            R.string.booking_review_action_submitting
                        } else {
                            R.string.booking_review_action_submit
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
private fun BookingReviewStarPicker(
    selectedRating: Int,
    ratingError: String?,
    enabled: Boolean,
    onSelectRating: (Int) -> Unit
) {
    val clampedRating = selectedRating.coerceIn(MIN_REVIEW_RATING, MAX_REVIEW_RATING)
    val selectedSummary = pluralStringResource(
        id = R.plurals.booking_review_rating_selected,
        count = clampedRating,
        clampedRating
    )
    val selectedStateLabel = stringResource(R.string.booking_review_state_selected)
    val notSelectedStateLabel = stringResource(R.string.booking_review_state_not_selected)

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FlowRow(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = stringResource(R.string.booking_review_rating_heading),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = selectedSummary,
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.primary
            )
        }

        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            for (star in MIN_REVIEW_RATING..MAX_REVIEW_RATING) {
                val isFilled = star <= selectedRating
                val isExactSelection = star == selectedRating
                val starDescription = pluralStringResource(
                    id = R.plurals.booking_review_star_option_desc,
                    count = star,
                    star,
                    MAX_REVIEW_RATING
                )

                IconButton(
                    onClick = { onSelectRating(star) },
                    enabled = enabled,
                    modifier = Modifier
                        .size(48.dp)
                        .semantics {
                            contentDescription = starDescription
                            stateDescription = if (isExactSelection) {
                                selectedStateLabel
                            } else {
                                notSelectedStateLabel
                            }
                            selected = isExactSelection
                        }
                ) {
                    Icon(
                        imageVector = Icons.Filled.Star,
                        contentDescription = null,
                        tint = if (isFilled) {
                            MaterialTheme.colorScheme.primary
                        } else {
                            MaterialTheme.colorScheme.outlineVariant
                        },
                        modifier = Modifier.size(30.dp)
                    )
                }
            }
        }

        if (ratingError != null) {
            Text(
                text = ratingError,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.error
            )
        }
    }
}

@Composable
private fun BookingReviewErrorBanner(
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

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BookingReviewPublishedCard(review: ReviewItem, justSubmitted: Boolean, modifier: Modifier = Modifier) {
    val createdDateLabel = remember(review.createdAt) {
        formatBookingReviewDateUtc(review.createdAt) ?: review.createdAt
    }
    val publishedReply = remember(review.hostReply) {
        review.hostReply?.trim()?.takeIf { it.isNotEmpty() }
    }
    val repliedDateLabel = remember(publishedReply, review.hostRepliedAt) {
        if (publishedReply == null) {
            null
        } else {
            review.hostRepliedAt?.let { formatBookingReviewDateUtc(it) ?: it }
        }
    }

    Card(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (justSubmitted) {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = MaterialTheme.shapes.small,
                    color = MaterialTheme.colorScheme.secondaryContainer,
                    contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp)
                            .semantics(mergeDescendants = true) {},
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.booking_review_submitted_banner_title),
                            style = MaterialTheme.typography.labelLarge
                        )
                        Text(
                            text = stringResource(R.string.booking_review_submitted_banner_message),
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                }
            }

            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Column(
                    modifier = Modifier.semantics(mergeDescendants = true) {},
                    verticalArrangement = Arrangement.spacedBy(2.dp)
                ) {
                    Text(
                        text = stringResource(R.string.booking_review_your_review_heading),
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = stringResource(
                            R.string.booking_review_published_date,
                            createdDateLabel
                        ),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                BookingReviewStarBadge(rating = review.rating)
            }

            Text(
                text = review.comment,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface
            )

            if (publishedReply != null) {
                BookingReviewHostResponseCard(
                    replyText = publishedReply,
                    repliedDateLabel = repliedDateLabel
                )
            }
        }
    }
}

@Composable
private fun BookingReviewStarBadge(rating: Int) {
    val clampedRating = rating.coerceIn(MIN_REVIEW_RATING, MAX_REVIEW_RATING)
    val accessibleRating = pluralStringResource(
        id = R.plurals.host_reviews_rating_content_desc,
        count = clampedRating,
        clampedRating,
        MAX_REVIEW_RATING
    )

    Surface(
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surfaceVariant,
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
                        MaterialTheme.colorScheme.outlineVariant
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
private fun BookingReviewHostResponseCard(replyText: String, repliedDateLabel: String?) {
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

private fun formatBookingReviewDateUtc(rawTimestamp: String): String? {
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
        BOOKING_REVIEW_DATE_FORMATTER.format(instant)
    } catch (_: DateTimeException) {
        null
    }
}

private val previewSubmittedBookingReview = ReviewItem(
    id = "rev-preview-booking-1",
    bookingId = "bkg-preview-1",
    listingId = "lst-preview-1",
    guestId = "usr-guest-1",
    rating = 5,
    comment = "Spotless loft with sunny mornings, fast Wi-Fi, and easy self check-in near coffee shops.",
    hostReply = "Thank you for staying with us, Jordan! We would love to welcome you back anytime.",
    hostRepliedAt = "2027-06-15T10:20:00.000Z",
    createdAt = "2027-06-14T16:45:00.000Z",
    guest = ReviewAuthor(
        id = "usr-guest-1",
        fullName = "Jordan Lee",
        avatarUrl = null
    )
)

@Preview(name = "BookingReviewSection - Composer Light", showBackground = true)
@Composable
private fun BookingReviewSectionComposerLightPreview() {
    MiniAirbnbTheme(darkTheme = false) {
        Surface(color = MaterialTheme.colorScheme.background) {
            BookingReviewSection(
                uiState = BookingReviewUiState(
                    selectedRating = 4,
                    commentDraft = "Bright, clean apartment with responsive communication from the host."
                ),
                onSelectRating = {},
                onCommentChange = {},
                onSubmitReview = {},
                onRetry = {},
                modifier = Modifier.padding(16.dp)
            )
        }
    }
}

@Preview(
    name = "BookingReviewSection - Composer Error Dark",
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES
)
@Composable
private fun BookingReviewSectionComposerErrorDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        Surface(color = MaterialTheme.colorScheme.background) {
            BookingReviewSection(
                uiState = BookingReviewUiState(
                    selectedRating = 5,
                    commentDraft = "Too short",
                    commentError = "Review comment must be at least 10 characters.",
                    bannerError = "Unable to connect. Check your connection and try again.",
                    isNetworkError = true,
                    canRetry = true
                ),
                onSelectRating = {},
                onCommentChange = {},
                onSubmitReview = {},
                onRetry = {},
                modifier = Modifier.padding(16.dp)
            )
        }
    }
}

@Preview(name = "BookingReviewSection - Published With Reply Light", showBackground = true)
@Composable
private fun BookingReviewSectionPublishedLightPreview() {
    MiniAirbnbTheme(darkTheme = false) {
        Surface(color = MaterialTheme.colorScheme.background) {
            BookingReviewSection(
                uiState = BookingReviewUiState(
                    submittedReview = previewSubmittedBookingReview
                ),
                onSelectRating = {},
                onCommentChange = {},
                onSubmitReview = {},
                onRetry = {},
                modifier = Modifier.padding(16.dp),
                justSubmitted = true
            )
        }
    }
}

@Preview(
    name = "BookingReviewSection - Published Dark",
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES
)
@Composable
private fun BookingReviewSectionPublishedDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        Surface(color = MaterialTheme.colorScheme.background) {
            BookingReviewSection(
                uiState = BookingReviewUiState(
                    submittedReview = previewSubmittedBookingReview.copy(
                        hostReply = null,
                        hostRepliedAt = null
                    )
                ),
                onSelectRating = {},
                onCommentChange = {},
                onSubmitReview = {},
                onRetry = {},
                modifier = Modifier.padding(16.dp)
            )
        }
    }
}
