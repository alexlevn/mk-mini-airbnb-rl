package com.miniairbnb.app.ui.reviews

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.ReviewRepository
import com.miniairbnb.app.domain.DEFAULT_REVIEW_NETWORK_ERROR_MESSAGE
import com.miniairbnb.app.domain.HostReviewItem
import com.miniairbnb.app.domain.ReviewResult
import com.miniairbnb.app.domain.validateHostReplyInput
import java.time.Instant
import java.time.OffsetDateTime
import java.time.format.DateTimeParseException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class HostReviewsViewModel(
    private val repository: ReviewRepository,
    private val listingId: String? = null,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    private sealed interface RetryAction {
        data object Load : RetryAction

        data class Reply(val reviewId: String) : RetryAction
    }

    private val _uiState = MutableStateFlow(HostReviewsUiState())
    val uiState: StateFlow<HostReviewsUiState> = _uiState.asStateFlow()

    private var loadJob: Job? = null
    private var latestLoadRequestId = 0L
    private var latestForegroundLoadId = 0L
    private var lastRetryAction: RetryAction? = null

    fun resolveMediaUrl(path: String?): String? = repository.resolveMediaUrl(path)

    fun clearError() {
        val current = _uiState.value
        if (current.isLoading || current.submittingReviewIds.isNotEmpty()) {
            return
        }
        lastRetryAction = null
        _uiState.update { state ->
            state.copy(
                bannerError = null,
                lastErrorCode = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun loadInitialIfNeeded() {
        val current = _uiState.value
        if (current.hasLoaded || current.isLoading || current.submittingReviewIds.isNotEmpty()) {
            return
        }
        fetchReviews()
    }

    fun refresh() {
        if (_uiState.value.submittingReviewIds.isNotEmpty()) {
            return
        }
        fetchReviews()
    }

    fun selectFilter(filter: HostReviewsFilter) {
        if (_uiState.value.selectedFilter == filter) {
            return
        }
        _uiState.update { state ->
            state.copy(selectedFilter = filter)
        }
    }

    fun onReplyDraftChanged(reviewId: String, text: String) {
        val trimmedId = reviewId.trim()
        if (trimmedId.isEmpty() || trimmedId in _uiState.value.submittingReviewIds) {
            return
        }
        _uiState.update { state ->
            state.copy(
                replyDrafts = state.replyDrafts + (trimmedId to text),
                replyErrors = state.replyErrors - trimmedId
            )
        }
    }

    fun submitReply(reviewId: String) {
        val trimmedId = reviewId.trim()
        val current = _uiState.value
        if (trimmedId.isEmpty() || trimmedId in current.submittingReviewIds) {
            return
        }

        val draft = current.replyDrafts[trimmedId].orEmpty()
        when (val validation = validateHostReplyInput(draft)) {
            is ReviewResult.Success -> executeSubmitReply(
                reviewId = trimmedId,
                validatedReply = validation.data
            )

            is ReviewResult.ApiError -> {
                val message = validation.fieldErrors["host_reply"]
                    ?: validation.message.ifBlank { UNEXPECTED_CLIENT_ERROR_MESSAGE }
                val clearingMatchingRetry = lastRetryAction == RetryAction.Reply(trimmedId)
                if (clearingMatchingRetry) {
                    lastRetryAction = null
                }
                _uiState.update { state ->
                    val shouldUpdateErrorCode = clearingMatchingRetry || state.bannerError == null
                    state.copy(
                        replyErrors = state.replyErrors + (trimmedId to message),
                        bannerError = if (clearingMatchingRetry) null else state.bannerError,
                        lastErrorCode = if (shouldUpdateErrorCode) validation.code else state.lastErrorCode,
                        isNetworkError = if (clearingMatchingRetry) false else state.isNetworkError,
                        canRetry = if (clearingMatchingRetry) false else state.canRetry
                    )
                }
            }

            is ReviewResult.NetworkError -> {
                _uiState.update { state ->
                    state.copy(
                        bannerError = validation.message.ifBlank { NETWORK_ERROR_MESSAGE },
                        isNetworkError = true,
                        canRetry = false
                    )
                }
            }

            ReviewResult.Unauthorized -> {
                lastRetryAction = null
                _uiState.update { state ->
                    state.copy(
                        isUnauthorized = true,
                        bannerError = UNAUTHORIZED_MESSAGE,
                        lastErrorCode = UNAUTHORIZED_CODE,
                        isNetworkError = false,
                        canRetry = false
                    )
                }
            }
        }
    }

    fun retry() {
        val current = _uiState.value
        if (!current.canRetry || current.isLoading || current.submittingReviewIds.isNotEmpty()) {
            return
        }
        when (val action = lastRetryAction) {
            RetryAction.Load -> fetchReviews()
            // Re-validate current draft so edits made after a network error are respected.
            is RetryAction.Reply -> submitReply(action.reviewId)
            null -> return
        }
    }

    private fun fetchReviews() {
        loadJob?.cancel()
        val requestId = ++latestLoadRequestId
        val foregroundLoadId = ++latestForegroundLoadId
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = true,
                isUnauthorized = false,
                bannerError = null,
                lastErrorCode = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        loadJob = viewModelScope.launch(dispatcher) {
            try {
                val result = repository.fetchHostReviews(listingId = listingId)
                if (requestId != latestLoadRequestId) {
                    return@launch
                }
                when (result) {
                    is ReviewResult.Success -> {
                        val sorted = sortReviews(result.data)
                        val repliedIds = sorted.filter { it.hasHostReply }.map { it.id }.toSet()
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                reviews = sorted,
                                // Drop stale drafts for reviews that already have a published host reply.
                                replyDrafts = state.replyDrafts - repliedIds,
                                replyErrors = state.replyErrors - repliedIds,
                                isLoading = false,
                                hasLoaded = true,
                                isUnauthorized = false,
                                bannerError = null,
                                lastErrorCode = null,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    ReviewResult.Unauthorized,
                    is ReviewResult.NetworkError,
                    is ReviewResult.ApiError -> applyLoadError(result)
                }
            } finally {
                if (foregroundLoadId == latestForegroundLoadId) {
                    _uiState.update { state ->
                        if (state.isLoading) state.copy(isLoading = false) else state
                    }
                }
            }
        }
    }

    private fun executeSubmitReply(reviewId: String, validatedReply: String) {
        if (reviewId in _uiState.value.submittingReviewIds) {
            return
        }

        // Invalidate older in-flight list fetches so stale payloads cannot overwrite the new reply.
        loadJob?.cancel()
        latestLoadRequestId += 1
        latestForegroundLoadId += 1
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                submittingReviewIds = state.submittingReviewIds + reviewId,
                replyErrors = state.replyErrors - reviewId,
                bannerError = null,
                lastErrorCode = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        viewModelScope.launch(dispatcher) {
            try {
                when (val result = repository.replyToReview(reviewId = reviewId, hostReply = validatedReply)) {
                    is ReviewResult.Success -> {
                        latestLoadRequestId += 1
                        lastRetryAction = null
                        val updated = result.data
                        _uiState.update { state ->
                            val updatedReviews = state.reviews.map { existing ->
                                if (existing.id == updated.id) {
                                    HostReviewItem(
                                        id = updated.id,
                                        bookingId = updated.bookingId,
                                        listingId = updated.listingId,
                                        guestId = updated.guestId,
                                        rating = updated.rating,
                                        comment = updated.comment,
                                        hostReply = updated.hostReply,
                                        hostRepliedAt = updated.hostRepliedAt,
                                        createdAt = updated.createdAt,
                                        guest = updated.guest,
                                        listing = existing.listing
                                    )
                                } else {
                                    existing
                                }
                            }
                            state.copy(
                                reviews = updatedReviews,
                                replyDrafts = state.replyDrafts - reviewId,
                                replyErrors = state.replyErrors - reviewId,
                                submittingReviewIds = state.submittingReviewIds - reviewId,
                                isUnauthorized = false,
                                bannerError = null,
                                lastErrorCode = null,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    ReviewResult.Unauthorized,
                    is ReviewResult.NetworkError,
                    is ReviewResult.ApiError -> applyReplyError(result = result, reviewId = reviewId)
                }
            } finally {
                _uiState.update { state ->
                    if (reviewId in state.submittingReviewIds) {
                        state.copy(submittingReviewIds = state.submittingReviewIds - reviewId)
                    } else {
                        state
                    }
                }
            }
        }
    }

    private fun applyLoadError(result: ReviewResult<*>) {
        when (result) {
            is ReviewResult.Success -> Unit

            ReviewResult.Unauthorized -> {
                lastRetryAction = null
                _uiState.update { state ->
                    state.copy(
                        reviews = emptyList(),
                        isLoading = false,
                        isUnauthorized = true,
                        bannerError = UNAUTHORIZED_MESSAGE,
                        lastErrorCode = UNAUTHORIZED_CODE,
                        isNetworkError = false,
                        canRetry = false
                    )
                }
            }

            is ReviewResult.NetworkError -> {
                lastRetryAction = RetryAction.Load
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                        lastErrorCode = null,
                        isNetworkError = true,
                        canRetry = true
                    )
                }
            }

            is ReviewResult.ApiError -> {
                val retryable = !result.isForbidden &&
                    !result.isNotFound &&
                    !result.isConflict &&
                    result.statusCode !in HTTP_CLIENT_ERROR_RANGE
                val message = result.message.ifBlank {
                    when {
                        result.isForbidden -> FORBIDDEN_MESSAGE
                        result.isNotFound -> NOT_FOUND_MESSAGE
                        retryable -> UNEXPECTED_RESPONSE_MESSAGE
                        else -> UNEXPECTED_CLIENT_ERROR_MESSAGE
                    }
                }
                lastRetryAction = if (retryable) RetryAction.Load else null
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        bannerError = message,
                        lastErrorCode = result.code,
                        isNetworkError = false,
                        canRetry = retryable
                    )
                }
            }
        }
    }

    private fun applyReplyError(result: ReviewResult<*>, reviewId: String) {
        when (result) {
            is ReviewResult.Success -> Unit

            ReviewResult.Unauthorized -> {
                lastRetryAction = null
                _uiState.update { state ->
                    state.copy(
                        submittingReviewIds = state.submittingReviewIds - reviewId,
                        isUnauthorized = true,
                        bannerError = UNAUTHORIZED_MESSAGE,
                        lastErrorCode = UNAUTHORIZED_CODE,
                        isNetworkError = false,
                        canRetry = false
                    )
                }
            }

            is ReviewResult.NetworkError -> {
                lastRetryAction = RetryAction.Reply(reviewId)
                _uiState.update { state ->
                    state.copy(
                        submittingReviewIds = state.submittingReviewIds - reviewId,
                        bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                        lastErrorCode = null,
                        isNetworkError = true,
                        canRetry = true
                    )
                }
            }

            is ReviewResult.ApiError -> {
                val fieldError = result.fieldErrors["host_reply"]
                if (fieldError != null) {
                    lastRetryAction = null
                    _uiState.update { state ->
                        state.copy(
                            replyErrors = state.replyErrors + (reviewId to fieldError),
                            submittingReviewIds = state.submittingReviewIds - reviewId,
                            lastErrorCode = result.code,
                            isNetworkError = false,
                            canRetry = false
                        )
                    }
                    return
                }

                val retryable = !result.isForbidden &&
                    !result.isNotFound &&
                    !result.isConflict &&
                    result.statusCode !in HTTP_CLIENT_ERROR_RANGE
                val message = result.message.ifBlank {
                    when {
                        result.isForbidden -> FORBIDDEN_MESSAGE
                        result.isNotFound -> NOT_FOUND_MESSAGE
                        result.isConflict -> CONFLICT_MESSAGE
                        retryable -> UNEXPECTED_RESPONSE_MESSAGE
                        else -> UNEXPECTED_CLIENT_ERROR_MESSAGE
                    }
                }
                lastRetryAction = if (retryable) RetryAction.Reply(reviewId) else null
                _uiState.update { state ->
                    state.copy(
                        submittingReviewIds = state.submittingReviewIds - reviewId,
                        bannerError = message,
                        lastErrorCode = result.code,
                        isNetworkError = false,
                        canRetry = retryable
                    )
                }
            }
        }
    }

    // Match backend ordering: created_at DESC, id DESC.
    private fun sortReviews(items: List<HostReviewItem>): List<HostReviewItem> {
        val uniqueById = LinkedHashMap<String, HostReviewItem>(items.size)
        for (item in items) {
            uniqueById[item.id] = item
        }
        return uniqueById.values.sortedWith { lhs, rhs ->
            val createdOrder = compareIsoTimestampsAscending(rhs.createdAt, lhs.createdAt)
            if (createdOrder != 0) {
                return@sortedWith createdOrder
            }
            rhs.id.compareTo(lhs.id)
        }
    }

    companion object {
        private val HTTP_CLIENT_ERROR_RANGE = 400..499

        const val HOST_REPLY_ALREADY_EXISTS_CODE = "HOST_REPLY_ALREADY_EXISTS"
        const val UNAUTHORIZED_CODE = "UNAUTHORIZED"

        const val NETWORK_ERROR_MESSAGE = DEFAULT_REVIEW_NETWORK_ERROR_MESSAGE
        const val UNAUTHORIZED_MESSAGE = "Your session has expired. Please sign in again."
        const val FORBIDDEN_MESSAGE = "You do not have permission to reply to this review."
        const val NOT_FOUND_MESSAGE = "This review could not be found."
        const val CONFLICT_MESSAGE = "A host reply has already been published for this review."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "Unable to publish your reply right now."

        fun factory(repository: ReviewRepository, listingId: String? = null): ViewModelProvider.Factory =
            viewModelFactory {
                initializer {
                    HostReviewsViewModel(
                        repository = repository,
                        listingId = listingId
                    )
                }
            }
    }
}

private fun compareIsoTimestampsAscending(lhs: String, rhs: String): Int {
    val lhsInstant = parseIsoTimestampOrNull(lhs)
    val rhsInstant = parseIsoTimestampOrNull(rhs)
    if (lhsInstant != null && rhsInstant != null) {
        return lhsInstant.compareTo(rhsInstant)
    }
    return lhs.compareTo(rhs)
}

private fun parseIsoTimestampOrNull(raw: String): Instant? {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) {
        return null
    }
    return try {
        Instant.parse(trimmed)
    } catch (_: DateTimeParseException) {
        try {
            OffsetDateTime.parse(trimmed).toInstant()
        } catch (_: DateTimeParseException) {
            null
        }
    }
}
