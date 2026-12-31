package com.miniairbnb.app.ui.reviews

import com.miniairbnb.app.domain.HostReviewItem

enum class HostReviewsFilter(val displayLabel: String) {
    ALL("All"),
    NEEDS_REPLY("Needs reply"),
    REPLIED("Replied");

    fun matches(review: HostReviewItem): Boolean = when (this) {
        ALL -> true
        NEEDS_REPLY -> !review.hasHostReply
        REPLIED -> review.hasHostReply
    }
}

data class HostReviewsUiState(
    val reviews: List<HostReviewItem> = emptyList(),
    val selectedFilter: HostReviewsFilter = HostReviewsFilter.ALL,
    val replyDrafts: Map<String, String> = emptyMap(),
    val replyErrors: Map<String, String> = emptyMap(),
    val submittingReviewIds: Set<String> = emptySet(),
    val isLoading: Boolean = false,
    val hasLoaded: Boolean = false,
    val bannerError: String? = null,
    val lastErrorCode: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false,
    val isUnauthorized: Boolean = false
) {
    val filteredReviews: List<HostReviewItem>
        get() = reviews.filter { selectedFilter.matches(it) }

    val allCount: Int
        get() = reviews.size

    val needsReplyCount: Int
        get() = reviews.count { !it.hasHostReply }

    val repliedCount: Int
        get() = reviews.count { it.hasHostReply }

    fun countFor(filter: HostReviewsFilter): Int = when (filter) {
        HostReviewsFilter.ALL -> allCount
        HostReviewsFilter.NEEDS_REPLY -> needsReplyCount
        HostReviewsFilter.REPLIED -> repliedCount
    }

    fun draftText(reviewId: String): String = replyDrafts[reviewId].orEmpty()

    fun replyError(reviewId: String): String? = replyErrors[reviewId]

    fun isSubmittingReply(reviewId: String): Boolean = reviewId in submittingReviewIds
}
