package com.miniairbnb.app.ui.reviews

import com.miniairbnb.app.domain.MAX_REVIEW_RATING
import com.miniairbnb.app.domain.ReviewItem
import com.miniairbnb.app.domain.countUnicodeCodePoints

data class BookingReviewUiState(
    val submittedReview: ReviewItem? = null,
    val selectedRating: Int = MAX_REVIEW_RATING,
    val commentDraft: String = "",
    val ratingError: String? = null,
    val commentError: String? = null,
    val isSubmitting: Boolean = false,
    val bannerError: String? = null,
    val lastErrorCode: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false,
    val isUnauthorized: Boolean = false
) {
    val hasSubmittedReview: Boolean
        get() = submittedReview != null

    val isReviewAlreadyExistsConflict: Boolean
        get() = lastErrorCode == BookingReviewViewModel.REVIEW_ALREADY_EXISTS_CODE

    val trimmedCommentLength: Int
        get() = countUnicodeCodePoints(commentDraft.trim())
}
