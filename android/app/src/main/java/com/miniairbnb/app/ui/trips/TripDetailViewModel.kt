package com.miniairbnb.app.ui.trips

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.DEFAULT_BOOKING_NETWORK_ERROR_MESSAGE
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.domain.ReviewItem
import com.miniairbnb.app.domain.formatUsdCents
import com.miniairbnb.app.domain.normalizeCancelReason
import com.miniairbnb.app.domain.validateGuestCancelReason
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class TripDetailViewModel(
    private val bookingId: String,
    private val repository: BookingRepository,
    initialBooking: GuestBookingDetail? = null,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    private sealed interface CancelRetryAction {
        data object Preview : CancelRetryAction

        data class Submit(val reason: String?) : CancelRetryAction
    }

    // Discard a mismatched initial snapshot so the screen always displays the requested bookingId.
    private val matchingInitialBooking: GuestBookingDetail? =
        initialBooking?.takeIf { it.id == bookingId }

    private val _uiState = MutableStateFlow(
        TripDetailUiState(
            bookingId = bookingId,
            booking = matchingInitialBooking,
            hasLoaded = matchingInitialBooking != null
        )
    )
    val uiState: StateFlow<TripDetailUiState> = _uiState.asStateFlow()

    private var loadJob: Job? = null
    private var cancelPreviewJob: Job? = null
    private var cancelSubmitJob: Job? = null
    private var latestRequestId = 0L
    private var latestCancelPreviewRequestId = 0L
    private var lastCancelRetryAction: CancelRetryAction? = null

    fun resolveMediaUrl(path: String?): String? = repository.resolveMediaUrl(path)

    fun clearError() {
        val current = _uiState.value
        if (current.isLoading || current.isRefreshing) {
            return
        }
        _uiState.update { state ->
            state.copy(
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun clearCancelFeedback() {
        if (isCancelPreviewInFlight() || isCancelMutationInFlight()) {
            return
        }
        lastCancelRetryAction = null
        _uiState.update { state ->
            state.copy(
                cancelBannerError = null,
                cancelValidationError = null,
                isCancelNetworkError = false,
                canRetryCancel = false,
                infoMessage = null
            )
        }
    }

    fun loadInitialIfNeeded() {
        val current = _uiState.value
        if (
            current.hasLoaded ||
            current.isLoading ||
            current.isRefreshing ||
            current.isNotFound ||
            current.isForbidden ||
            isCancelMutationInFlight()
        ) {
            return
        }
        fetchDetail(isRefresh = false, clearCancelFeedback = false)
    }

    fun refresh() {
        if (isCancelMutationInFlight()) {
            return
        }
        fetchDetail(isRefresh = _uiState.value.booking != null, clearCancelFeedback = true)
    }

    fun retry() {
        val current = _uiState.value
        if (
            !current.canRetry ||
            current.isLoading ||
            current.isRefreshing ||
            current.isNotFound ||
            current.isForbidden ||
            isCancelMutationInFlight()
        ) {
            return
        }
        fetchDetail(isRefresh = current.booking != null, clearCancelFeedback = false)
    }

    fun applySubmittedReview(review: ReviewItem): GuestBookingDetail? {
        val current = _uiState.value.booking ?: return null
        if (current.id != bookingId || review.bookingId != bookingId) {
            return null
        }
        var updatedBooking: GuestBookingDetail? = null
        _uiState.update { state ->
            val latest = state.booking
            if (latest != null && latest.id == bookingId) {
                val updated = latest.copy(
                    hasReview = true,
                    review = review
                )
                updatedBooking = updated
                state.copy(booking = updated)
            } else {
                state
            }
        }
        return updatedBooking
    }

    fun beginCancel() {
        val current = _uiState.value
        if (
            !current.canCancelBooking ||
            current.isLoading ||
            current.isRefreshing ||
            isCancelPreviewInFlight() ||
            isCancelMutationInFlight()
        ) {
            return
        }
        loadCancelPreview()
    }

    fun onCancelReasonChanged(value: String) {
        if (isCancelMutationInFlight()) {
            return
        }
        // Editing the reason invalidates any cached cancel submit retry carrying the older text.
        val shouldClearSubmitRetry = lastCancelRetryAction is CancelRetryAction.Submit
        if (shouldClearSubmitRetry) {
            lastCancelRetryAction = null
        }
        _uiState.update { state ->
            state.copy(
                cancelReasonInput = value,
                cancelValidationError = null,
                cancelBannerError = if (shouldClearSubmitRetry) null else state.cancelBannerError,
                isCancelNetworkError = if (shouldClearSubmitRetry) false else state.isCancelNetworkError,
                canRetryCancel = if (shouldClearSubmitRetry) false else state.canRetryCancel
            )
        }
    }

    fun dismissCancel() {
        if (isCancelMutationInFlight()) {
            return
        }
        cancelPreviewJob?.cancel()
        latestCancelPreviewRequestId += 1
        lastCancelRetryAction = null
        _uiState.update { state ->
            state.copy(
                isCancelSectionVisible = false,
                isLoadingCancelPreview = false,
                cancelPreview = null,
                cancelReasonInput = "",
                cancelValidationError = null,
                cancelBannerError = null,
                isCancelNetworkError = false,
                canRetryCancel = false
            )
        }
    }

    fun submitCancel() {
        val current = _uiState.value
        if (
            !current.canCancelBooking ||
            !current.isCancelSectionVisible ||
            current.cancelPreview == null ||
            isCancelPreviewInFlight() ||
            isCancelMutationInFlight()
        ) {
            return
        }

        val validationError = validateGuestCancelReason(current.cancelReasonInput)
        if (validationError != null) {
            lastCancelRetryAction = null
            _uiState.update { state ->
                state.copy(
                    cancelValidationError = validationError,
                    cancelBannerError = null,
                    isCancelNetworkError = false,
                    canRetryCancel = false
                )
            }
            return
        }

        val normalizedReason = normalizeCancelReason(current.cancelReasonInput)
        executeCancel(reason = normalizedReason)
    }

    fun retryCancelAction() {
        val current = _uiState.value
        if (!current.canRetryCancel || isCancelPreviewInFlight() || isCancelMutationInFlight()) {
            return
        }
        when (val action = lastCancelRetryAction) {
            null -> return
            CancelRetryAction.Preview -> {
                if (current.canCancelBooking) {
                    loadCancelPreview()
                } else {
                    clearStaleCancelRetry()
                }
            }

            is CancelRetryAction.Submit -> {
                if (current.canCancelBooking && current.isCancelSectionVisible && current.cancelPreview != null) {
                    executeCancel(reason = action.reason)
                } else {
                    clearStaleCancelRetry()
                }
            }
        }
    }

    private fun isCancelPreviewInFlight(): Boolean =
        cancelPreviewJob?.isActive == true || _uiState.value.isLoadingCancelPreview

    private fun isCancelMutationInFlight(): Boolean =
        cancelSubmitJob?.isActive == true || _uiState.value.isSubmittingCancel

    private fun clearStaleCancelRetry() {
        lastCancelRetryAction = null
        _uiState.update { state ->
            state.copy(canRetryCancel = false)
        }
    }

    private fun fetchDetail(isRefresh: Boolean, clearCancelFeedback: Boolean) {
        loadJob?.cancel()
        val requestId = ++latestRequestId
        if (isRefresh) {
            // Reset cancel preview state up front so a failed refresh cannot leave a blank open cancel section.
            cancelPreviewJob?.cancel()
            latestCancelPreviewRequestId += 1
            if (clearCancelFeedback) {
                lastCancelRetryAction = null
            }
        }

        _uiState.update { state ->
            state.copy(
                isLoading = !isRefresh,
                isRefreshing = isRefresh,
                isNotFound = false,
                isForbidden = false,
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                isCancelSectionVisible = if (isRefresh) false else state.isCancelSectionVisible,
                isLoadingCancelPreview = if (isRefresh) false else state.isLoadingCancelPreview,
                cancelPreview = if (isRefresh) null else state.cancelPreview,
                cancelReasonInput = if (isRefresh) "" else state.cancelReasonInput,
                cancelValidationError = if (isRefresh) null else state.cancelValidationError,
                cancelBannerError = if (isRefresh && clearCancelFeedback) null else state.cancelBannerError,
                isCancelNetworkError = if (isRefresh && clearCancelFeedback) false else state.isCancelNetworkError,
                canRetryCancel = if (isRefresh && clearCancelFeedback) false else state.canRetryCancel,
                infoMessage = if (isRefresh && clearCancelFeedback) null else state.infoMessage
            )
        }

        loadJob = viewModelScope.launch(dispatcher) {
            val result = repository.fetchGuestBookingDetail(bookingId = bookingId)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is BookingResult.Success -> {
                    cancelPreviewJob?.cancel()
                    latestCancelPreviewRequestId += 1
                    if (clearCancelFeedback) {
                        lastCancelRetryAction = null
                    }
                    _uiState.update { state ->
                        // Drop cached cancel preview on reload so status transitions or UTC deadlines stay accurate.
                        state.copy(
                            booking = mergeSubmittedReview(fetched = result.data, existing = state.booking),
                            isLoading = false,
                            isRefreshing = false,
                            hasLoaded = true,
                            isNotFound = false,
                            isForbidden = false,
                            bannerError = null,
                            isNetworkError = false,
                            canRetry = false,
                            isCancelSectionVisible = false,
                            isLoadingCancelPreview = false,
                            cancelPreview = null,
                            cancelReasonInput = "",
                            cancelValidationError = null,
                            cancelBannerError = if (clearCancelFeedback) null else state.cancelBannerError,
                            isCancelNetworkError = if (clearCancelFeedback) false else state.isCancelNetworkError,
                            canRetryCancel = if (clearCancelFeedback) false else state.canRetryCancel,
                            infoMessage = if (clearCancelFeedback) null else state.infoMessage
                        )
                    }
                }

                is BookingResult.NotFound -> {
                    _uiState.update { state ->
                        state.copy(
                            booking = null,
                            isLoading = false,
                            isRefreshing = false,
                            isNotFound = true,
                            isForbidden = false,
                            bannerError = result.message.ifBlank { NOT_FOUND_MESSAGE },
                            isNetworkError = false,
                            canRetry = false
                        )
                    }
                }

                is BookingResult.Forbidden -> {
                    _uiState.update { state ->
                        state.copy(
                            booking = null,
                            isLoading = false,
                            isRefreshing = false,
                            isNotFound = false,
                            isForbidden = true,
                            bannerError = result.message.ifBlank { FORBIDDEN_MESSAGE },
                            isNetworkError = false,
                            canRetry = false
                        )
                    }
                }

                BookingResult.Unauthorized -> {
                    _uiState.update { state ->
                        state.copy(
                            isLoading = false,
                            isRefreshing = false,
                            isNotFound = false,
                            isForbidden = false,
                            bannerError = UNAUTHORIZED_MESSAGE,
                            isNetworkError = false,
                            canRetry = false
                        )
                    }
                }

                is BookingResult.NetworkError -> {
                    _uiState.update { state ->
                        state.copy(
                            isLoading = false,
                            isRefreshing = false,
                            isNotFound = false,
                            isForbidden = false,
                            bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                            isNetworkError = true,
                            canRetry = true
                        )
                    }
                }

                is BookingResult.Conflict -> {
                    _uiState.update { state ->
                        state.copy(
                            isLoading = false,
                            isRefreshing = false,
                            isNotFound = false,
                            isForbidden = false,
                            bannerError = result.message.ifBlank { UNEXPECTED_RESPONSE_MESSAGE },
                            isNetworkError = false,
                            canRetry = true
                        )
                    }
                }

                is BookingResult.ApiError -> {
                    val retryable = isRetryableBookingApiError(result.code)
                    _uiState.update { state ->
                        state.copy(
                            isLoading = false,
                            isRefreshing = false,
                            isNotFound = false,
                            isForbidden = false,
                            bannerError = result.message.ifBlank {
                                if (retryable) {
                                    UNEXPECTED_RESPONSE_MESSAGE
                                } else {
                                    UNEXPECTED_CLIENT_ERROR_MESSAGE
                                }
                            },
                            isNetworkError = false,
                            canRetry = retryable
                        )
                    }
                }
            }
        }
    }

    private fun loadCancelPreview() {
        cancelPreviewJob?.cancel()
        val previewRequestId = ++latestCancelPreviewRequestId
        lastCancelRetryAction = null

        _uiState.update { state ->
            state.copy(
                isCancelSectionVisible = true,
                isLoadingCancelPreview = true,
                cancelPreview = null,
                cancelValidationError = null,
                cancelBannerError = null,
                isCancelNetworkError = false,
                canRetryCancel = false,
                infoMessage = null
            )
        }

        cancelPreviewJob = viewModelScope.launch(dispatcher) {
            try {
                val result = repository.fetchGuestBookingCancelPreview(bookingId = bookingId)
                if (previewRequestId != latestCancelPreviewRequestId || !_uiState.value.isCancelSectionVisible) {
                    return@launch
                }

                when (result) {
                    is BookingResult.Success -> {
                        _uiState.update { state ->
                            state.copy(
                                cancelPreview = result.data,
                                cancelBannerError = null,
                                isCancelNetworkError = false,
                                canRetryCancel = false
                            )
                        }
                    }

                    is BookingResult.NetworkError -> {
                        lastCancelRetryAction = CancelRetryAction.Preview
                        _uiState.update { state ->
                            state.copy(
                                cancelBannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                                isCancelNetworkError = true,
                                canRetryCancel = true
                            )
                        }
                    }

                    is BookingResult.Conflict -> {
                        handleCancelConflict(conflict = result)
                    }

                    BookingResult.Unauthorized -> {
                        closeCancelSectionWithError(UNAUTHORIZED_MESSAGE)
                    }

                    is BookingResult.Forbidden -> {
                        closeCancelSectionWithError(result.message.ifBlank { FORBIDDEN_MESSAGE })
                    }

                    is BookingResult.NotFound -> {
                        closeCancelSectionWithError(result.message.ifBlank { NOT_FOUND_MESSAGE })
                    }

                    is BookingResult.ApiError -> {
                        val retryable = isRetryableBookingApiError(result.code)
                        lastCancelRetryAction = if (retryable) CancelRetryAction.Preview else null
                        val resolvedMessage = result.message
                            .ifBlank { result.fieldErrors.values.firstOrNull().orEmpty() }
                            .ifBlank {
                                if (retryable) UNEXPECTED_RESPONSE_MESSAGE else CANCEL_CLIENT_ERROR_MESSAGE
                            }
                        _uiState.update { state ->
                            state.copy(
                                cancelBannerError = resolvedMessage,
                                isCancelNetworkError = false,
                                canRetryCancel = retryable
                            )
                        }
                    }
                }
            } finally {
                if (previewRequestId == latestCancelPreviewRequestId) {
                    _uiState.update { state ->
                        state.copy(isLoadingCancelPreview = false)
                    }
                }
            }
        }
    }

    private fun executeCancel(reason: String?) {
        // Invalidate any earlier detail or preview fetch so stale responses cannot overwrite cancellation.
        loadJob?.cancel()
        latestRequestId += 1
        cancelPreviewJob?.cancel()
        latestCancelPreviewRequestId += 1
        lastCancelRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                isRefreshing = false,
                isLoadingCancelPreview = false,
                isSubmittingCancel = true,
                cancelValidationError = null,
                cancelBannerError = null,
                isCancelNetworkError = false,
                canRetryCancel = false,
                infoMessage = null
            )
        }

        cancelSubmitJob = viewModelScope.launch(dispatcher) {
            try {
                when (val result = repository.cancelGuestBooking(bookingId = bookingId, reason = reason)) {
                    is BookingResult.Success -> {
                        latestRequestId += 1
                        _uiState.update { state ->
                            state.copy(
                                booking = result.data,
                                hasLoaded = true,
                                isNotFound = false,
                                isForbidden = false,
                                bannerError = null,
                                isNetworkError = false,
                                canRetry = false,
                                isCancelSectionVisible = false,
                                isLoadingCancelPreview = false,
                                cancelPreview = null,
                                cancelReasonInput = "",
                                cancelValidationError = null,
                                cancelBannerError = null,
                                isCancelNetworkError = false,
                                canRetryCancel = false,
                                infoMessage = cancelSuccessMessage(result.data)
                            )
                        }
                    }

                    is BookingResult.NetworkError -> {
                        lastCancelRetryAction = CancelRetryAction.Submit(reason = reason)
                        _uiState.update { state ->
                            state.copy(
                                cancelBannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                                isCancelNetworkError = true,
                                canRetryCancel = true
                            )
                        }
                    }

                    is BookingResult.Conflict -> {
                        handleCancelConflict(conflict = result)
                    }

                    BookingResult.Unauthorized -> {
                        closeCancelSectionWithError(UNAUTHORIZED_MESSAGE)
                    }

                    is BookingResult.Forbidden -> {
                        closeCancelSectionWithError(result.message.ifBlank { FORBIDDEN_MESSAGE })
                    }

                    is BookingResult.NotFound -> {
                        closeCancelSectionWithError(result.message.ifBlank { NOT_FOUND_MESSAGE })
                    }

                    is BookingResult.ApiError -> {
                        val fieldReasonError =
                            result.fieldErrors["cancel_reason"]?.trim()?.takeIf { it.isNotEmpty() }
                        if (fieldReasonError != null) {
                            lastCancelRetryAction = null
                            _uiState.update { state ->
                                state.copy(
                                    cancelValidationError = fieldReasonError,
                                    cancelBannerError = null,
                                    isCancelNetworkError = false,
                                    canRetryCancel = false
                                )
                            }
                        } else {
                            val retryable = isRetryableBookingApiError(result.code)
                            lastCancelRetryAction =
                                if (retryable) CancelRetryAction.Submit(reason = reason) else null
                            val resolvedMessage = result.message
                                .ifBlank { result.fieldErrors.values.firstOrNull().orEmpty() }
                                .ifBlank {
                                    if (retryable) UNEXPECTED_RESPONSE_MESSAGE else CANCEL_CLIENT_ERROR_MESSAGE
                                }
                            _uiState.update { state ->
                                state.copy(
                                    cancelBannerError = resolvedMessage,
                                    isCancelNetworkError = false,
                                    canRetryCancel = retryable
                                )
                            }
                        }
                    }
                }
            } finally {
                _uiState.update { state ->
                    state.copy(isSubmittingCancel = false)
                }
            }
        }
    }

    private fun closeCancelSectionWithError(message: String) {
        lastCancelRetryAction = null
        _uiState.update { state ->
            state.copy(
                isCancelSectionVisible = false,
                isLoadingCancelPreview = false,
                cancelPreview = null,
                cancelReasonInput = "",
                cancelValidationError = null,
                cancelBannerError = message,
                isCancelNetworkError = false,
                canRetryCancel = false
            )
        }
    }

    private suspend fun handleCancelConflict(conflict: BookingResult.Conflict) {
        val message = formatCancelConflictMessage(conflict)
        closeCancelSectionWithError(message)
        // Reload booking detail after 409 so expired or already-updated bookings immediately reflect server state.
        refreshDetailAfterCancelConflict(preservingCancelError = message)
    }

    private suspend fun refreshDetailAfterCancelConflict(preservingCancelError: String) {
        loadJob?.cancel()
        val requestId = ++latestRequestId

        val result = repository.fetchGuestBookingDetail(bookingId = bookingId)
        if (requestId != latestRequestId) {
            return
        }

        when (result) {
            is BookingResult.Success -> {
                _uiState.update { state ->
                    state.copy(
                        booking = mergeSubmittedReview(fetched = result.data, existing = state.booking),
                        isLoading = false,
                        isRefreshing = false,
                        hasLoaded = true,
                        isNotFound = false,
                        isForbidden = false,
                        bannerError = null,
                        isNetworkError = false,
                        canRetry = false,
                        cancelBannerError = preservingCancelError,
                        isCancelNetworkError = false,
                        canRetryCancel = false
                    )
                }
            }

            else -> {
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        isRefreshing = false,
                        cancelBannerError = preservingCancelError,
                        isCancelNetworkError = false,
                        canRetryCancel = false
                    )
                }
            }
        }
    }

    private fun formatCancelConflictMessage(conflict: BookingResult.Conflict): String =
        conflict.message.trim().ifEmpty {
            when (conflict.code.trim().uppercase()) {
                BOOKING_EXPIRED_CODE -> BOOKING_EXPIRED_MESSAGE
                BOOKING_INVALID_STATE_CODE -> BOOKING_INVALID_STATE_MESSAGE
                else -> DEFAULT_CANCEL_CONFLICT_MESSAGE
            }
        }

    // Preserve a locally submitted review if an older refresh response returns before the server write is visible.
    private fun mergeSubmittedReview(fetched: GuestBookingDetail, existing: GuestBookingDetail?): GuestBookingDetail {
        if (fetched.review != null || existing?.id != fetched.id) {
            return fetched
        }
        val existingReview = existing.review ?: return fetched
        return fetched.copy(
            hasReview = true,
            review = existingReview
        )
    }

    private fun cancelSuccessMessage(booking: GuestBookingDetail): String {
        val penaltyType = booking.cancelPenaltyType
        val penaltyCents = booking.cancelPenaltyCents
        if (penaltyType != null && penaltyCents != null) {
            return "Booking cancelled. ${penaltyType.displayLabel} · ${formatUsdCents(penaltyCents)} reference fee."
        }
        return "Booking cancelled. Dates have been released on the listing calendar."
    }

    companion object {
        const val BOOKING_EXPIRED_CODE = "BOOKING_EXPIRED"
        const val BOOKING_INVALID_STATE_CODE = "BOOKING_INVALID_STATE"

        const val NETWORK_ERROR_MESSAGE = DEFAULT_BOOKING_NETWORK_ERROR_MESSAGE
        const val UNAUTHORIZED_MESSAGE = "Your session has expired. Please sign in again."
        const val NOT_FOUND_MESSAGE = "This trip could not be found."
        const val FORBIDDEN_MESSAGE = "You do not have permission to view this trip."
        const val BOOKING_EXPIRED_MESSAGE = "This booking request has expired."
        const val BOOKING_INVALID_STATE_MESSAGE = "This booking can no longer be cancelled."
        const val DEFAULT_CANCEL_CONFLICT_MESSAGE = "This booking can no longer be cancelled."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "Unable to load this trip. Please check the link and try again."
        const val CANCEL_CLIENT_ERROR_MESSAGE =
            "Unable to cancel this booking. Please review and try again."

        fun factory(
            bookingId: String,
            repository: BookingRepository,
            initialBooking: GuestBookingDetail? = null
        ): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                TripDetailViewModel(
                    bookingId = bookingId,
                    repository = repository,
                    initialBooking = initialBooking
                )
            }
        }
    }
}
