package com.miniairbnb.app.ui.hostbookings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.HostBookingRepository
import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.DEFAULT_BOOKING_NETWORK_ERROR_MESSAGE
import com.miniairbnb.app.domain.HostBookingDetail
import com.miniairbnb.app.domain.normalizeDeclineReason
import com.miniairbnb.app.domain.validateDeclineReason
import com.miniairbnb.app.domain.validateHostCancelReason
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class HostBookingsViewModel(
    private val repository: HostBookingRepository,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    private sealed interface RetryAction {
        data object Load : RetryAction

        data class Confirm(val bookingId: String) : RetryAction

        data class Decline(val bookingId: String, val reason: String?) : RetryAction

        data class Cancel(val bookingId: String, val reason: String) : RetryAction
    }

    private val _uiState = MutableStateFlow(HostBookingsUiState())
    val uiState: StateFlow<HostBookingsUiState> = _uiState.asStateFlow()

    private var loadJob: Job? = null
    private var mutationJob: Job? = null
    private var latestLoadRequestId = 0L
    private var lastRetryAction: RetryAction? = null

    fun resolveMediaUrl(path: String?): String? = repository.resolveMediaUrl(path)

    fun clearFeedback() {
        lastRetryAction = null
        _uiState.update { state ->
            state.copy(
                bannerError = null,
                infoMessage = null,
                isNetworkError = false,
                declineValidationError = null,
                cancelValidationError = null,
                canRetry = false
            )
        }
    }

    fun selectFilter(filter: HostBookingsFilter) {
        _uiState.update { state ->
            state.copy(selectedFilter = filter)
        }
    }

    fun loadInitialIfNeeded() {
        val current = _uiState.value
        if (current.hasLoaded || current.isLoading || current.isRefreshing || isMutationInFlight()) {
            return
        }
        fetchBookings(isRefresh = false, clearInfoMessage = true)
    }

    fun refresh() {
        if (isMutationInFlight()) {
            return
        }
        fetchBookings(isRefresh = _uiState.value.hasLoaded, clearInfoMessage = true)
    }

    fun confirmBooking(bookingId: String) {
        if (isMutationInFlight()) {
            return
        }
        val trimmedId = bookingId.trim()
        if (trimmedId.isEmpty()) {
            return
        }
        executeConfirm(bookingId = trimmedId)
    }

    fun beginDecline(bookingId: String) {
        if (isMutationInFlight()) {
            return
        }
        val trimmedId = bookingId.trim()
        if (trimmedId.isEmpty()) {
            return
        }
        lastRetryAction = null
        _uiState.update { state ->
            state.copy(
                cancellingBookingId = null,
                cancelReasonInput = "",
                cancelValidationError = null,
                decliningBookingId = trimmedId,
                declineReasonInput = "",
                declineValidationError = null,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun onDeclineReasonChanged(value: String) {
        if (isMutationInFlight()) {
            return
        }
        // Editing the decline reason invalidates any cached decline retry payload with the older text.
        val shouldClearDeclineRetry = lastRetryAction is RetryAction.Decline
        if (shouldClearDeclineRetry) {
            lastRetryAction = null
        }
        _uiState.update { state ->
            state.copy(
                declineReasonInput = value,
                declineValidationError = null,
                canRetry = if (shouldClearDeclineRetry) false else state.canRetry
            )
        }
    }

    fun cancelDecline() {
        if (isMutationInFlight()) {
            return
        }
        // Clear pending decline retry so dismissing the composer cannot resubmit a cancelled decline.
        val shouldClearDeclineRetry = lastRetryAction is RetryAction.Decline
        if (shouldClearDeclineRetry) {
            lastRetryAction = null
        }
        _uiState.update { state ->
            state.copy(
                decliningBookingId = null,
                declineReasonInput = "",
                declineValidationError = null,
                bannerError = if (shouldClearDeclineRetry) null else state.bannerError,
                isNetworkError = if (shouldClearDeclineRetry) false else state.isNetworkError,
                canRetry = if (shouldClearDeclineRetry) false else state.canRetry
            )
        }
    }

    fun submitDecline() {
        if (isMutationInFlight()) {
            return
        }
        val current = _uiState.value
        val bookingId = current.decliningBookingId ?: return
        val validationError = validateDeclineReason(current.declineReasonInput)
        if (validationError != null) {
            _uiState.update { state ->
                state.copy(declineValidationError = validationError)
            }
            return
        }

        val normalizedReason = normalizeDeclineReason(current.declineReasonInput)
        executeDecline(bookingId = bookingId, reason = normalizedReason)
    }

    fun beginCancel(bookingId: String) {
        if (isMutationInFlight()) {
            return
        }
        val trimmedId = bookingId.trim()
        if (trimmedId.isEmpty()) {
            return
        }
        lastRetryAction = null
        _uiState.update { state ->
            state.copy(
                decliningBookingId = null,
                declineReasonInput = "",
                declineValidationError = null,
                cancellingBookingId = trimmedId,
                cancelReasonInput = "",
                cancelValidationError = null,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun onCancelReasonChanged(value: String) {
        if (isMutationInFlight()) {
            return
        }
        // Editing the cancel reason invalidates any cached cancel retry payload with the older text.
        val shouldClearCancelRetry = lastRetryAction is RetryAction.Cancel
        if (shouldClearCancelRetry) {
            lastRetryAction = null
        }
        _uiState.update { state ->
            state.copy(
                cancelReasonInput = value,
                cancelValidationError = null,
                bannerError = if (shouldClearCancelRetry) null else state.bannerError,
                isNetworkError = if (shouldClearCancelRetry) false else state.isNetworkError,
                canRetry = if (shouldClearCancelRetry) false else state.canRetry
            )
        }
    }

    fun cancelCancellation() {
        if (isMutationInFlight()) {
            return
        }
        // Clear pending cancel retry so dismissing the composer cannot resubmit a cancelled action.
        val shouldClearCancelRetry = lastRetryAction is RetryAction.Cancel
        if (shouldClearCancelRetry) {
            lastRetryAction = null
        }
        _uiState.update { state ->
            state.copy(
                cancellingBookingId = null,
                cancelReasonInput = "",
                cancelValidationError = null,
                bannerError = if (shouldClearCancelRetry) null else state.bannerError,
                isNetworkError = if (shouldClearCancelRetry) false else state.isNetworkError,
                canRetry = if (shouldClearCancelRetry) false else state.canRetry
            )
        }
    }

    fun submitCancel() {
        if (isMutationInFlight()) {
            return
        }
        val current = _uiState.value
        val bookingId = current.cancellingBookingId ?: return
        val validationError = validateHostCancelReason(current.cancelReasonInput)
        if (validationError != null) {
            lastRetryAction = null
            _uiState.update { state ->
                state.copy(
                    cancelValidationError = validationError,
                    bannerError = null,
                    isNetworkError = false,
                    canRetry = false
                )
            }
            return
        }

        val trimmedReason = current.cancelReasonInput.trim()
        executeCancel(bookingId = bookingId, reason = trimmedReason)
    }

    fun retryLastAction() {
        val current = _uiState.value
        if (!current.canRetry || current.isLoading || current.isRefreshing || isMutationInFlight()) {
            return
        }
        when (val action = lastRetryAction) {
            null -> return
            RetryAction.Load -> fetchBookings(isRefresh = current.hasLoaded, clearInfoMessage = false)
            is RetryAction.Confirm -> executeConfirm(bookingId = action.bookingId)
            is RetryAction.Decline -> executeDecline(bookingId = action.bookingId, reason = action.reason)
            is RetryAction.Cancel -> executeCancel(bookingId = action.bookingId, reason = action.reason)
        }
    }

    private fun isMutationInFlight(): Boolean =
        mutationJob?.isActive == true || _uiState.value.processingBookingId != null

    private fun fetchBookings(isRefresh: Boolean, clearInfoMessage: Boolean) {
        loadJob?.cancel()
        val requestId = ++latestLoadRequestId
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = !isRefresh,
                isRefreshing = isRefresh,
                bannerError = null,
                infoMessage = if (clearInfoMessage) null else state.infoMessage,
                isNetworkError = false,
                canRetry = false
            )
        }

        loadJob = viewModelScope.launch(dispatcher) {
            val result = repository.fetchHostBookings(status = null)
            if (requestId != latestLoadRequestId) {
                return@launch
            }
            applyLoadResult(result = result, preservingBannerError = null)
        }
    }

    private fun executeConfirm(bookingId: String) {
        // Cancel any in-flight list fetch so a stale snapshot cannot overwrite the confirmed state.
        loadJob?.cancel()
        latestLoadRequestId += 1
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                isRefreshing = false,
                processingBookingId = bookingId,
                bannerError = null,
                infoMessage = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        mutationJob = viewModelScope.launch(dispatcher) {
            try {
                when (val result = repository.confirmHostBooking(bookingId = bookingId)) {
                    is BookingResult.Success -> {
                        val outcome = result.data
                        val message = confirmSuccessMessage(outcome.autoDeclinedCount)
                        _uiState.update { state ->
                            val clearedDecline = state.decliningBookingId == bookingId
                            val clearedCancel = state.cancellingBookingId == bookingId
                            state.copy(
                                bookings = replaceOrInsertBooking(state.bookings, outcome.booking),
                                decliningBookingId = if (clearedDecline) null else state.decliningBookingId,
                                declineReasonInput = if (clearedDecline) "" else state.declineReasonInput,
                                declineValidationError = if (clearedDecline) null else state.declineValidationError,
                                cancellingBookingId = if (clearedCancel) null else state.cancellingBookingId,
                                cancelReasonInput = if (clearedCancel) "" else state.cancelReasonInput,
                                cancelValidationError = if (clearedCancel) null else state.cancelValidationError,
                                infoMessage = message,
                                bannerError = null,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                        refreshAfterMutation(preservingBannerError = null)
                    }

                    is BookingResult.Conflict -> {
                        handleMutationConflict(bookingId = bookingId, conflict = result)
                    }

                    is BookingResult.NetworkError -> {
                        lastRetryAction = RetryAction.Confirm(bookingId = bookingId)
                        _uiState.update { state ->
                            state.copy(
                                bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                                isNetworkError = true,
                                canRetry = true
                            )
                        }
                    }

                    BookingResult.Unauthorized -> {
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                bannerError = UNAUTHORIZED_MESSAGE,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    is BookingResult.Forbidden -> {
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                bannerError = result.message.ifBlank { FORBIDDEN_MESSAGE },
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    is BookingResult.NotFound -> {
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                bannerError = result.message.ifBlank { NOT_FOUND_MESSAGE },
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    is BookingResult.ApiError -> {
                        applyMutationApiError(
                            error = result,
                            retryAction = RetryAction.Confirm(bookingId = bookingId)
                        )
                    }
                }
            } finally {
                _uiState.update { state ->
                    if (state.processingBookingId == bookingId) {
                        state.copy(processingBookingId = null)
                    } else {
                        state
                    }
                }
            }
        }
    }

    private fun executeDecline(bookingId: String, reason: String?) {
        // Cancel any in-flight list fetch so a stale snapshot cannot overwrite the declined state.
        loadJob?.cancel()
        latestLoadRequestId += 1
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                isRefreshing = false,
                processingBookingId = bookingId,
                declineValidationError = null,
                bannerError = null,
                infoMessage = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        mutationJob = viewModelScope.launch(dispatcher) {
            try {
                when (val result = repository.declineHostBooking(bookingId = bookingId, reason = reason)) {
                    is BookingResult.Success -> {
                        _uiState.update { state ->
                            state.copy(
                                bookings = replaceOrInsertBooking(state.bookings, result.data),
                                decliningBookingId = null,
                                declineReasonInput = "",
                                declineValidationError = null,
                                infoMessage = DECLINED_SUCCESS_MESSAGE,
                                bannerError = null,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                        refreshAfterMutation(preservingBannerError = null)
                    }

                    is BookingResult.Conflict -> {
                        handleMutationConflict(bookingId = bookingId, conflict = result)
                    }

                    is BookingResult.NetworkError -> {
                        lastRetryAction = RetryAction.Decline(bookingId = bookingId, reason = reason)
                        _uiState.update { state ->
                            state.copy(
                                bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                                isNetworkError = true,
                                canRetry = true
                            )
                        }
                    }

                    BookingResult.Unauthorized -> {
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                bannerError = UNAUTHORIZED_MESSAGE,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    is BookingResult.Forbidden -> {
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                bannerError = result.message.ifBlank { FORBIDDEN_MESSAGE },
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    is BookingResult.NotFound -> {
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                bannerError = result.message.ifBlank { NOT_FOUND_MESSAGE },
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    is BookingResult.ApiError -> {
                        applyMutationApiError(
                            error = result,
                            retryAction = RetryAction.Decline(bookingId = bookingId, reason = reason)
                        )
                    }
                }
            } finally {
                _uiState.update { state ->
                    if (state.processingBookingId == bookingId) {
                        state.copy(processingBookingId = null)
                    } else {
                        state
                    }
                }
            }
        }
    }

    private fun executeCancel(bookingId: String, reason: String) {
        // Cancel any in-flight list fetch so a stale snapshot cannot overwrite the cancelled state.
        loadJob?.cancel()
        latestLoadRequestId += 1
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                isRefreshing = false,
                processingBookingId = bookingId,
                cancelValidationError = null,
                bannerError = null,
                infoMessage = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        mutationJob = viewModelScope.launch(dispatcher) {
            try {
                when (val result = repository.cancelHostBooking(bookingId = bookingId, reason = reason)) {
                    is BookingResult.Success -> {
                        _uiState.update { state ->
                            state.copy(
                                bookings = replaceOrInsertBooking(state.bookings, result.data),
                                cancellingBookingId = null,
                                cancelReasonInput = "",
                                cancelValidationError = null,
                                infoMessage = CANCELLED_SUCCESS_MESSAGE,
                                bannerError = null,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                        refreshAfterMutation(preservingBannerError = null)
                    }

                    is BookingResult.Conflict -> {
                        handleMutationConflict(bookingId = bookingId, conflict = result)
                    }

                    is BookingResult.NetworkError -> {
                        lastRetryAction = RetryAction.Cancel(bookingId = bookingId, reason = reason)
                        _uiState.update { state ->
                            state.copy(
                                bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                                isNetworkError = true,
                                canRetry = true
                            )
                        }
                    }

                    BookingResult.Unauthorized -> {
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                bannerError = UNAUTHORIZED_MESSAGE,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    is BookingResult.Forbidden -> {
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                bannerError = result.message.ifBlank { FORBIDDEN_MESSAGE },
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    is BookingResult.NotFound -> {
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                bannerError = result.message.ifBlank { NOT_FOUND_MESSAGE },
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    is BookingResult.ApiError -> {
                        applyMutationApiError(
                            error = result,
                            retryAction = RetryAction.Cancel(bookingId = bookingId, reason = reason)
                        )
                    }
                }
            } finally {
                _uiState.update { state ->
                    if (state.processingBookingId == bookingId) {
                        state.copy(processingBookingId = null)
                    } else {
                        state
                    }
                }
            }
        }
    }

    private suspend fun handleMutationConflict(bookingId: String, conflict: BookingResult.Conflict) {
        val message = formatConflictMessage(conflict)
        lastRetryAction = null
        _uiState.update { state ->
            val clearedDecline = state.decliningBookingId == bookingId
            val clearedCancel = state.cancellingBookingId == bookingId
            state.copy(
                decliningBookingId = if (clearedDecline) null else state.decliningBookingId,
                declineReasonInput = if (clearedDecline) "" else state.declineReasonInput,
                declineValidationError = if (clearedDecline) null else state.declineValidationError,
                cancellingBookingId = if (clearedCancel) null else state.cancellingBookingId,
                cancelReasonInput = if (clearedCancel) "" else state.cancelReasonInput,
                cancelValidationError = if (clearedCancel) null else state.cancelValidationError,
                bannerError = message,
                infoMessage = null,
                isNetworkError = false,
                canRetry = false
            )
        }
        // Reload after 409 so expired or conflicting bookings immediately reflect server state.
        refreshAfterMutation(preservingBannerError = message)
    }

    private suspend fun refreshAfterMutation(preservingBannerError: String?) {
        loadJob?.cancel()
        val requestId = ++latestLoadRequestId
        val result = repository.fetchHostBookings(status = null)
        if (requestId != latestLoadRequestId) {
            return
        }
        applyLoadResult(result = result, preservingBannerError = preservingBannerError)
    }

    private fun applyLoadResult(result: BookingResult<List<HostBookingDetail>>, preservingBannerError: String?) {
        when (result) {
            is BookingResult.Success -> {
                lastRetryAction = null
                _uiState.update { state ->
                    state.copy(
                        bookings = result.data,
                        isLoading = false,
                        isRefreshing = false,
                        hasLoaded = true,
                        bannerError = preservingBannerError,
                        isNetworkError = false,
                        canRetry = false
                    )
                }
            }

            is BookingResult.NetworkError -> {
                if (preservingBannerError != null) {
                    keepPreservedBannerAfterReloadFailure(preservingBannerError)
                    return
                }
                lastRetryAction = RetryAction.Load
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        isRefreshing = false,
                        bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                        isNetworkError = true,
                        canRetry = true
                    )
                }
            }

            BookingResult.Unauthorized -> {
                if (preservingBannerError != null) {
                    keepPreservedBannerAfterReloadFailure(preservingBannerError)
                    return
                }
                lastRetryAction = null
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        isRefreshing = false,
                        bannerError = UNAUTHORIZED_MESSAGE,
                        isNetworkError = false,
                        canRetry = false
                    )
                }
            }

            is BookingResult.Forbidden -> {
                if (preservingBannerError != null) {
                    keepPreservedBannerAfterReloadFailure(preservingBannerError)
                    return
                }
                lastRetryAction = null
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        isRefreshing = false,
                        bannerError = result.message.ifBlank { FORBIDDEN_MESSAGE },
                        isNetworkError = false,
                        canRetry = false
                    )
                }
            }

            is BookingResult.NotFound -> {
                if (preservingBannerError != null) {
                    keepPreservedBannerAfterReloadFailure(preservingBannerError)
                    return
                }
                lastRetryAction = RetryAction.Load
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        isRefreshing = false,
                        bannerError = result.message.ifBlank { UNEXPECTED_RESPONSE_MESSAGE },
                        isNetworkError = false,
                        canRetry = true
                    )
                }
            }

            is BookingResult.Conflict -> {
                if (preservingBannerError != null) {
                    keepPreservedBannerAfterReloadFailure(preservingBannerError)
                    return
                }
                lastRetryAction = RetryAction.Load
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        isRefreshing = false,
                        bannerError = result.message.ifBlank { UNEXPECTED_RESPONSE_MESSAGE },
                        isNetworkError = false,
                        canRetry = true
                    )
                }
            }

            is BookingResult.ApiError -> {
                if (preservingBannerError != null) {
                    keepPreservedBannerAfterReloadFailure(preservingBannerError)
                    return
                }
                val retryable = isRetryableHostBookingApiError(result.code)
                lastRetryAction = if (retryable) RetryAction.Load else null
                val resolvedMessage = result.message
                    .ifBlank { result.fieldErrors.values.firstOrNull().orEmpty() }
                    .ifBlank {
                        if (retryable) UNEXPECTED_RESPONSE_MESSAGE else UNEXPECTED_CLIENT_ERROR_MESSAGE
                    }
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        isRefreshing = false,
                        bannerError = resolvedMessage,
                        isNetworkError = false,
                        canRetry = retryable
                    )
                }
            }
        }
    }

    private fun keepPreservedBannerAfterReloadFailure(preservedError: String) {
        lastRetryAction = null
        _uiState.update { state ->
            state.copy(
                isLoading = false,
                isRefreshing = false,
                bannerError = preservedError,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    private fun applyMutationApiError(error: BookingResult.ApiError, retryAction: RetryAction) {
        val fieldDeclineReasonError = if (retryAction is RetryAction.Decline) {
            error.fieldErrors["host_decline_reason"]?.trim()?.takeIf { it.isNotEmpty() }
        } else {
            null
        }
        val fieldCancelReasonError = if (retryAction is RetryAction.Cancel) {
            error.fieldErrors["cancel_reason"]?.trim()?.takeIf { it.isNotEmpty() }
        } else {
            null
        }
        if (fieldCancelReasonError != null) {
            lastRetryAction = null
            _uiState.update { state ->
                state.copy(
                    cancelValidationError = fieldCancelReasonError,
                    bannerError = null,
                    isNetworkError = false,
                    canRetry = false
                )
            }
            return
        }

        val retryable = isRetryableHostBookingApiError(error.code)
        lastRetryAction = if (retryable) retryAction else null
        val resolvedMessage = error.message
            .ifBlank { error.fieldErrors.values.firstOrNull().orEmpty() }
            .ifBlank {
                if (retryable) UNEXPECTED_RESPONSE_MESSAGE else UNEXPECTED_CLIENT_ERROR_MESSAGE
            }

        _uiState.update { state ->
            state.copy(
                declineValidationError = fieldDeclineReasonError ?: state.declineValidationError,
                bannerError = resolvedMessage,
                isNetworkError = false,
                canRetry = retryable
            )
        }
    }

    private fun replaceOrInsertBooking(
        existing: List<HostBookingDetail>,
        updated: HostBookingDetail
    ): List<HostBookingDetail> {
        val existingIndex = existing.indexOfFirst { it.id == updated.id }
        if (existingIndex == -1) {
            return listOf(updated) + existing
        }
        return existing.mapIndexed { index, item ->
            if (index == existingIndex) updated else item
        }
    }

    private fun confirmSuccessMessage(autoDeclinedCount: Int): String = when {
        autoDeclinedCount == 1 ->
            "Booking confirmed. 1 overlapping pending request was automatically declined."

        autoDeclinedCount > 1 ->
            "Booking confirmed. $autoDeclinedCount overlapping pending requests were automatically declined."

        else -> CONFIRMED_SUCCESS_MESSAGE
    }

    private fun formatConflictMessage(conflict: BookingResult.Conflict): String {
        val baseMessage = conflict.message.trim().ifEmpty {
            when (conflict.code.trim().uppercase()) {
                BOOKING_CONFLICT_CODE -> BOOKING_CONFLICT_MESSAGE
                BOOKING_EXPIRED_CODE -> BOOKING_EXPIRED_MESSAGE
                BOOKING_DATES_UNAVAILABLE_CODE -> BOOKING_DATES_UNAVAILABLE_MESSAGE
                BOOKING_INVALID_STATE_CODE -> BOOKING_INVALID_STATE_MESSAGE
                else -> DEFAULT_CONFLICT_MESSAGE
            }
        }
        if (conflict.unavailableDates.isEmpty()) {
            return baseMessage
        }
        val formattedDates = conflict.unavailableDates.joinToString(separator = ", ")
        return if (baseMessage.contains(formattedDates)) {
            baseMessage
        } else {
            "$baseMessage Unavailable dates: $formattedDates."
        }
    }

    companion object {
        const val BOOKING_CONFLICT_CODE = "BOOKING_CONFLICT"
        const val BOOKING_EXPIRED_CODE = "BOOKING_EXPIRED"
        const val BOOKING_DATES_UNAVAILABLE_CODE = "BOOKING_DATES_UNAVAILABLE"
        const val BOOKING_INVALID_STATE_CODE = "BOOKING_INVALID_STATE"

        const val NETWORK_ERROR_MESSAGE = DEFAULT_BOOKING_NETWORK_ERROR_MESSAGE
        const val UNAUTHORIZED_MESSAGE = "Your session has expired. Please sign in again."
        const val FORBIDDEN_MESSAGE = "You do not have permission to manage this booking."
        const val NOT_FOUND_MESSAGE = "This booking request could not be found."
        const val BOOKING_CONFLICT_MESSAGE = "Selected dates conflict with an already confirmed booking."
        const val BOOKING_EXPIRED_MESSAGE = "This booking request has expired."
        const val BOOKING_DATES_UNAVAILABLE_MESSAGE = "Selected dates are no longer available."
        const val BOOKING_INVALID_STATE_MESSAGE = "This booking can no longer be updated."
        const val DEFAULT_CONFLICT_MESSAGE = "This booking request can no longer be updated."
        const val DECLINED_SUCCESS_MESSAGE = "Booking request declined."
        const val CANCELLED_SUCCESS_MESSAGE =
            "Booking cancelled. Those dates are now open on your calendar."
        const val CONFIRMED_SUCCESS_MESSAGE =
            "Booking confirmed. The guest can now view the address and check-in instructions."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "Unable to complete this request. Please review and try again."

        fun factory(repository: HostBookingRepository): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                HostBookingsViewModel(repository = repository)
            }
        }
    }
}

private fun isRetryableHostBookingApiError(code: String): Boolean {
    val normalized = code.trim().uppercase()
    return normalized == "INVALID_RESPONSE" ||
        normalized == "INTERNAL_ERROR" ||
        normalized == "SERVICE_UNAVAILABLE" ||
        normalized == "HTTP_408" ||
        normalized == "HTTP_429" ||
        normalized.startsWith("HTTP_5")
}
