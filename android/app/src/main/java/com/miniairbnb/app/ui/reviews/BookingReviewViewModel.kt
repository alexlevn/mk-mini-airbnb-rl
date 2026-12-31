package com.miniairbnb.app.ui.reviews

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.ReviewRepository
import com.miniairbnb.app.domain.CreateBookingReviewPayload
import com.miniairbnb.app.domain.CreateBookingReviewResultData
import com.miniairbnb.app.domain.DEFAULT_REVIEW_NETWORK_ERROR_MESSAGE
import com.miniairbnb.app.domain.ReviewItem
import com.miniairbnb.app.domain.ReviewResult
import com.miniairbnb.app.domain.validateReviewInput
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class BookingReviewViewModel(
    val bookingId: String,
    initialReview: ReviewItem? = null,
    private val repository: ReviewRepository,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    // Discard a mismatched initial review so the form stays scoped to bookingId.
    private val matchingInitialReview: ReviewItem? =
        initialReview?.takeIf { it.bookingId == bookingId }

    private val _uiState = MutableStateFlow(
        BookingReviewUiState(submittedReview = matchingInitialReview)
    )
    val uiState: StateFlow<BookingReviewUiState> = _uiState.asStateFlow()

    private var hasRetryableSubmitFailure = false
    private var lastOnCreated: ((CreateBookingReviewResultData) -> Unit)? = null

    fun onRatingSelected(rating: Int) {
        val current = _uiState.value
        if (current.isSubmitting || current.submittedReview != null) {
            return
        }
        _uiState.update { state ->
            state.copy(
                selectedRating = rating,
                ratingError = null
            )
        }
    }

    fun onCommentChanged(value: String) {
        val current = _uiState.value
        if (current.isSubmitting || current.submittedReview != null || current.commentDraft == value) {
            return
        }
        _uiState.update { state ->
            state.copy(
                commentDraft = value,
                commentError = null
            )
        }
    }

    fun clearError() {
        if (_uiState.value.isSubmitting) {
            return
        }
        hasRetryableSubmitFailure = false
        _uiState.update { state ->
            state.copy(
                ratingError = null,
                commentError = null,
                bannerError = null,
                lastErrorCode = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun syncSubmittedReview(review: ReviewItem?) {
        if (review == null || review.bookingId != bookingId) {
            return
        }
        hasRetryableSubmitFailure = false
        lastOnCreated = null
        _uiState.update { state ->
            state.copy(
                submittedReview = review,
                ratingError = null,
                commentError = null,
                bannerError = null,
                lastErrorCode = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun submitReview(onCreated: ((CreateBookingReviewResultData) -> Unit)? = null) {
        val current = _uiState.value
        if (current.isSubmitting || current.submittedReview != null) {
            return
        }
        lastOnCreated = onCreated

        when (
            val validation = validateReviewInput(
                rating = current.selectedRating,
                comment = current.commentDraft
            )
        ) {
            is ReviewResult.Success -> executeSubmit(
                payload = validation.data,
                onCreated = onCreated
            )

            is ReviewResult.ApiError -> applyValidationError(validation)

            is ReviewResult.NetworkError -> {
                hasRetryableSubmitFailure = false
                _uiState.update { state ->
                    state.copy(
                        bannerError = validation.message.ifBlank { NETWORK_ERROR_MESSAGE },
                        isNetworkError = true,
                        canRetry = false
                    )
                }
            }

            ReviewResult.Unauthorized -> {
                hasRetryableSubmitFailure = false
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
        if (
            !current.canRetry ||
            !hasRetryableSubmitFailure ||
            current.isSubmitting ||
            current.submittedReview != null
        ) {
            return
        }
        // Re-validate current inputs so edits made after a network error are respected.
        submitReview(onCreated = lastOnCreated)
    }

    private fun executeSubmit(
        payload: CreateBookingReviewPayload,
        onCreated: ((CreateBookingReviewResultData) -> Unit)?
    ) {
        hasRetryableSubmitFailure = false
        _uiState.update { state ->
            state.copy(
                isSubmitting = true,
                ratingError = null,
                commentError = null,
                bannerError = null,
                lastErrorCode = null,
                isNetworkError = false,
                canRetry = false,
                isUnauthorized = false
            )
        }

        viewModelScope.launch(dispatcher) {
            try {
                val result = repository.createBookingReview(
                    bookingId = bookingId,
                    rating = payload.rating,
                    comment = payload.comment
                )
                // Avoid surfacing a stale submit error if syncSubmittedReview already populated the review.
                if (_uiState.value.submittedReview != null && result !is ReviewResult.Success) {
                    _uiState.update { state -> state.copy(isSubmitting = false) }
                    return@launch
                }
                when (result) {
                    is ReviewResult.Success -> {
                        hasRetryableSubmitFailure = false
                        lastOnCreated = null
                        _uiState.update { state ->
                            state.copy(
                                submittedReview = result.data.review,
                                commentDraft = "",
                                ratingError = null,
                                commentError = null,
                                isSubmitting = false,
                                bannerError = null,
                                lastErrorCode = null,
                                isNetworkError = false,
                                canRetry = false,
                                isUnauthorized = false
                            )
                        }
                        onCreated?.invoke(result.data)
                    }

                    ReviewResult.Unauthorized -> {
                        hasRetryableSubmitFailure = false
                        _uiState.update { state ->
                            state.copy(
                                isSubmitting = false,
                                isUnauthorized = true,
                                bannerError = UNAUTHORIZED_MESSAGE,
                                lastErrorCode = UNAUTHORIZED_CODE,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    is ReviewResult.NetworkError -> {
                        hasRetryableSubmitFailure = true
                        _uiState.update { state ->
                            state.copy(
                                isSubmitting = false,
                                bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                                lastErrorCode = null,
                                isNetworkError = true,
                                canRetry = true
                            )
                        }
                    }

                    is ReviewResult.ApiError -> applyApiError(result)
                }
            } finally {
                _uiState.update { state ->
                    if (state.isSubmitting) state.copy(isSubmitting = false) else state
                }
            }
        }
    }

    private fun applyValidationError(error: ReviewResult.ApiError) {
        hasRetryableSubmitFailure = false
        val ratingErr = error.fieldErrors["rating"]
        val commentErr = error.fieldErrors["comment"]
        val banner = if (ratingErr == null && commentErr == null) {
            error.message.ifBlank { UNEXPECTED_CLIENT_ERROR_MESSAGE }
        } else {
            null
        }
        _uiState.update { state ->
            state.copy(
                ratingError = ratingErr,
                commentError = commentErr,
                isSubmitting = false,
                bannerError = banner,
                lastErrorCode = error.code,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    private fun applyApiError(error: ReviewResult.ApiError) {
        if (error.fieldErrors.isNotEmpty()) {
            applyValidationError(error)
            return
        }

        val retryable = !error.isForbidden &&
            !error.isNotFound &&
            !error.isConflict &&
            error.statusCode !in HTTP_CLIENT_ERROR_RANGE
        val message = error.message.ifBlank {
            when {
                error.isForbidden -> FORBIDDEN_MESSAGE
                error.isNotFound -> NOT_FOUND_MESSAGE
                error.isConflict -> CONFLICT_MESSAGE
                retryable -> UNEXPECTED_RESPONSE_MESSAGE
                else -> UNEXPECTED_CLIENT_ERROR_MESSAGE
            }
        }
        hasRetryableSubmitFailure = retryable
        _uiState.update { state ->
            state.copy(
                isSubmitting = false,
                bannerError = message,
                lastErrorCode = error.code,
                isNetworkError = false,
                canRetry = retryable
            )
        }
    }

    companion object {
        private val HTTP_CLIENT_ERROR_RANGE = 400..499

        const val REVIEW_ALREADY_EXISTS_CODE = "REVIEW_ALREADY_EXISTS"
        const val BOOKING_NOT_COMPLETED_CODE = "BOOKING_NOT_COMPLETED"
        const val UNAUTHORIZED_CODE = "UNAUTHORIZED"

        const val NETWORK_ERROR_MESSAGE = DEFAULT_REVIEW_NETWORK_ERROR_MESSAGE
        const val UNAUTHORIZED_MESSAGE = "Your session has expired. Please sign in again."
        const val FORBIDDEN_MESSAGE = "You do not have permission to review this booking."
        const val NOT_FOUND_MESSAGE = "This booking could not be found."
        const val CONFLICT_MESSAGE = "This booking cannot be reviewed right now."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "Unable to submit your review. Please check your input and try again."

        fun factory(
            bookingId: String,
            initialReview: ReviewItem? = null,
            repository: ReviewRepository
        ): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                BookingReviewViewModel(
                    bookingId = bookingId,
                    initialReview = initialReview,
                    repository = repository
                )
            }
        }
    }
}
