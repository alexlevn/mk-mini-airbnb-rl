package com.miniairbnb.app.ui.hostcalendar

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.CalendarRepository
import com.miniairbnb.app.domain.CalendarResult
import com.miniairbnb.app.domain.currentUtcMonth
import com.miniairbnb.app.domain.isValidCalendarMonth
import com.miniairbnb.app.domain.isValidIsoCalendarDate
import com.miniairbnb.app.domain.normalizeCalendarReason
import com.miniairbnb.app.domain.shiftCalendarMonth
import com.miniairbnb.app.domain.validateCalendarRange
import java.time.Clock
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class HostCalendarViewModel(
    private val listingId: String,
    listingTitle: String,
    private val repository: CalendarRepository,
    initialMonth: String? = null,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    clock: Clock = Clock.systemUTC()
) : ViewModel() {
    private sealed interface RetryableAction {
        data class LoadMonth(val month: String) : RetryableAction

        data class BlockDates(
            val startDate: String,
            val endDate: String,
            val reason: String?
        ) : RetryableAction

        data class UnblockDates(
            val startDate: String,
            val endDate: String
        ) : RetryableAction
    }

    private val startingMonth: String =
        if (initialMonth != null && isValidCalendarMonth(initialMonth)) {
            initialMonth
        } else {
            currentUtcMonth(clock)
        }

    private val _uiState = MutableStateFlow(
        HostCalendarUiState(
            listingId = listingId,
            listingTitle = listingTitle,
            currentMonth = startingMonth
        )
    )
    val uiState: StateFlow<HostCalendarUiState> = _uiState.asStateFlow()

    private var loadJob: Job? = null
    private var mutationJob: Job? = null

    // Monotonic request token keeps stale month loads from overwriting newer loads or mutations.
    private var latestLoadRequestId = 0L
    private var lastAction: RetryableAction? = null

    fun clearBannerError() {
        val current = _uiState.value
        if (current.isLoading || current.isMutating) {
            return
        }
        lastAction = null
        _uiState.update { state ->
            state.copy(
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                conflictingDates = emptyList()
            )
        }
    }

    fun clearInfoMessage() {
        _uiState.update { state ->
            if (state.infoMessage == null) state else state.copy(infoMessage = null)
        }
    }

    fun clearSelection() {
        if (_uiState.value.isMutating) {
            return
        }
        _uiState.update { state ->
            state.copy(
                selectedStartDate = null,
                selectedEndDate = null,
                conflictingDates = emptyList()
            )
        }
    }

    fun onReasonChanged(value: String) {
        val current = _uiState.value
        if (current.isMutating) {
            return
        }
        if (!current.isLoading) {
            lastAction = null
        }
        _uiState.update { state ->
            state.copy(
                reasonInput = value,
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                conflictingDates = emptyList()
            )
        }
    }

    fun onSelectDate(isoDate: String) {
        val current = _uiState.value
        if (current.isMutating || !isValidIsoCalendarDate(isoDate)) {
            return
        }

        if (!current.isLoading) {
            lastAction = null
        }

        _uiState.update { state ->
            val start = state.selectedStartDate
            val end = state.selectedEndDate
            val (nextStart, nextEnd) = when {
                start == null || end == null -> isoDate to isoDate
                start == end -> if (isoDate < start) isoDate to start else start to isoDate
                else -> isoDate to isoDate
            }

            state.copy(
                selectedStartDate = nextStart,
                selectedEndDate = nextEnd,
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                conflictingDates = emptyList(),
                infoMessage = null
            )
        }
    }

    fun loadMonth(month: String? = null) {
        if (_uiState.value.isMutating) {
            return
        }

        val targetMonth = month ?: _uiState.value.currentMonth
        if (!isValidCalendarMonth(targetMonth)) {
            lastAction = null
            _uiState.update { state ->
                state.copy(
                    bannerError = INVALID_MONTH_MESSAGE,
                    isNetworkError = false,
                    canRetry = false,
                    conflictingDates = emptyList()
                )
            }
            return
        }

        loadJob?.cancel()
        val requestId = ++latestLoadRequestId
        lastAction = RetryableAction.LoadMonth(targetMonth)

        _uiState.update { state ->
            state.copy(
                isLoading = true,
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                conflictingDates = emptyList()
            )
        }

        loadJob = viewModelScope.launch(dispatcher) {
            val result = repository.fetchHostListingCalendar(
                listingId = listingId,
                month = targetMonth
            )
            if (requestId != latestLoadRequestId) {
                return@launch
            }

            when (result) {
                is CalendarResult.Success -> {
                    lastAction = null
                    _uiState.update { state ->
                        state.copy(
                            currentMonth = result.data.month,
                            days = result.data.days,
                            isLoading = false,
                            hasLoaded = true,
                            bannerError = null,
                            isNetworkError = false,
                            canRetry = false,
                            conflictingDates = emptyList()
                        )
                    }
                }

                CalendarResult.NetworkError -> applyNetworkError(clearingLoading = true)
                is CalendarResult.ApiError -> applyApiError(error = result, clearingLoading = true)
            }
        }
    }

    fun goToPreviousMonth() {
        val current = _uiState.value
        if (current.isMutating) {
            return
        }
        val previousMonth = shiftCalendarMonth(current.currentMonth, deltaMonths = -1L) ?: return
        _uiState.update { state -> state.copy(infoMessage = null) }
        loadMonth(previousMonth)
    }

    fun goToNextMonth() {
        val current = _uiState.value
        if (current.isMutating) {
            return
        }
        val nextMonth = shiftCalendarMonth(current.currentMonth, deltaMonths = 1L) ?: return
        _uiState.update { state -> state.copy(infoMessage = null) }
        loadMonth(nextMonth)
    }

    fun blockSelectedDates() {
        val current = _uiState.value
        if (current.isLoading || current.isMutating) {
            return
        }

        val startDate = current.selectedStartDate
        val endDate = current.selectedEndDate
        if (startDate == null || endDate == null) {
            applyClientValidationError(SELECT_DATE_FIRST_MESSAGE)
            return
        }

        val validationError = validateCalendarRange(
            startDate = startDate,
            endDate = endDate,
            reason = current.reasonInput
        )
        if (validationError != null) {
            applyClientValidationError(validationError)
            return
        }

        performBlock(
            startDate = startDate,
            endDate = endDate,
            reason = normalizeCalendarReason(current.reasonInput)
        )
    }

    fun unblockSelectedDates() {
        val current = _uiState.value
        if (current.isLoading || current.isMutating) {
            return
        }

        val startDate = current.selectedStartDate
        val endDate = current.selectedEndDate
        if (startDate == null || endDate == null) {
            applyClientValidationError(SELECT_DATE_FIRST_MESSAGE)
            return
        }

        val validationError = validateCalendarRange(
            startDate = startDate,
            endDate = endDate,
            reason = null
        )
        if (validationError != null) {
            applyClientValidationError(validationError)
            return
        }

        performUnblock(startDate = startDate, endDate = endDate)
    }

    fun retryLastAction() {
        val current = _uiState.value
        if (current.isLoading || current.isMutating) {
            return
        }

        when (val action = lastAction ?: return) {
            is RetryableAction.LoadMonth -> loadMonth(action.month)
            is RetryableAction.BlockDates -> performBlock(
                startDate = action.startDate,
                endDate = action.endDate,
                reason = action.reason
            )

            is RetryableAction.UnblockDates -> performUnblock(
                startDate = action.startDate,
                endDate = action.endDate
            )
        }
    }

    private fun performBlock(startDate: String, endDate: String, reason: String?) {
        loadJob?.cancel()
        latestLoadRequestId += 1
        lastAction = RetryableAction.BlockDates(
            startDate = startDate,
            endDate = endDate,
            reason = reason
        )

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                isMutating = true,
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                conflictingDates = emptyList(),
                infoMessage = null
            )
        }

        mutationJob?.cancel()
        mutationJob = viewModelScope.launch(dispatcher) {
            when (
                val result = repository.blockHostListingDates(
                    listingId = listingId,
                    startDate = startDate,
                    endDate = endDate,
                    reason = reason
                )
            ) {
                is CalendarResult.Success -> {
                    val message = blockedMessage(result.data.blockedDates.size)
                    refreshAfterMutation(successMessage = message, clearReason = true)
                }

                CalendarResult.NetworkError -> applyNetworkError(clearingLoading = false)
                is CalendarResult.ApiError -> applyApiError(error = result, clearingLoading = false)
            }
        }
    }

    private fun performUnblock(startDate: String, endDate: String) {
        loadJob?.cancel()
        latestLoadRequestId += 1
        lastAction = RetryableAction.UnblockDates(
            startDate = startDate,
            endDate = endDate
        )

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                isMutating = true,
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                conflictingDates = emptyList(),
                infoMessage = null
            )
        }

        mutationJob?.cancel()
        mutationJob = viewModelScope.launch(dispatcher) {
            when (
                val result = repository.unblockHostListingDates(
                    listingId = listingId,
                    startDate = startDate,
                    endDate = endDate
                )
            ) {
                is CalendarResult.Success -> {
                    val message = unblockedMessage(result.data.unblockedDates.size)
                    refreshAfterMutation(successMessage = message, clearReason = false)
                }

                CalendarResult.NetworkError -> applyNetworkError(clearingLoading = false)
                is CalendarResult.ApiError -> applyApiError(error = result, clearingLoading = false)
            }
        }
    }

    private suspend fun refreshAfterMutation(successMessage: String, clearReason: Boolean) {
        val monthToRefresh = _uiState.value.currentMonth
        val refreshRequestId = ++latestLoadRequestId

        val refreshed = repository.fetchHostListingCalendar(
            listingId = listingId,
            month = monthToRefresh
        )
        if (refreshRequestId != latestLoadRequestId) {
            return
        }

        when (refreshed) {
            is CalendarResult.Success -> {
                lastAction = null
                _uiState.update { state ->
                    state.copy(
                        currentMonth = refreshed.data.month,
                        days = refreshed.data.days,
                        hasLoaded = true,
                        selectedStartDate = null,
                        selectedEndDate = null,
                        reasonInput = if (clearReason) "" else state.reasonInput,
                        isMutating = false,
                        bannerError = null,
                        isNetworkError = false,
                        canRetry = false,
                        conflictingDates = emptyList(),
                        infoMessage = successMessage
                    )
                }
            }

            CalendarResult.NetworkError -> {
                // Mutation already succeeded on the server; Retry should reload the month instead.
                lastAction = RetryableAction.LoadMonth(monthToRefresh)
                _uiState.update { state ->
                    state.copy(
                        selectedStartDate = null,
                        selectedEndDate = null,
                        reasonInput = if (clearReason) "" else state.reasonInput
                    )
                }
                applyNetworkError(clearingLoading = false)
            }

            is CalendarResult.ApiError -> {
                lastAction = RetryableAction.LoadMonth(monthToRefresh)
                _uiState.update { state ->
                    state.copy(
                        selectedStartDate = null,
                        selectedEndDate = null,
                        reasonInput = if (clearReason) "" else state.reasonInput
                    )
                }
                applyApiError(error = refreshed, clearingLoading = false)
            }
        }
    }

    private fun applyClientValidationError(message: String) {
        lastAction = null
        _uiState.update { state ->
            state.copy(
                bannerError = message,
                isNetworkError = false,
                canRetry = false,
                conflictingDates = emptyList(),
                infoMessage = null
            )
        }
    }

    private fun applyNetworkError(clearingLoading: Boolean) {
        _uiState.update { state ->
            state.copy(
                isLoading = if (clearingLoading) false else state.isLoading,
                isMutating = if (clearingLoading) state.isMutating else false,
                bannerError = NETWORK_ERROR_MESSAGE,
                isNetworkError = true,
                canRetry = lastAction != null,
                conflictingDates = emptyList()
            )
        }
    }

    private fun applyApiError(error: CalendarResult.ApiError, clearingLoading: Boolean) {
        // Do not retain non-retryable client errors.
        if (error.statusCode in CLIENT_ERROR_MIN..CLIENT_ERROR_MAX) {
            lastAction = null
        }

        val canRetryNow = lastAction != null
        val banner = when {
            error.message.isNotBlank() -> error.message
            canRetryNow -> UNEXPECTED_RESPONSE_MESSAGE
            else -> UNEXPECTED_CLIENT_ERROR_MESSAGE
        }

        _uiState.update { state ->
            state.copy(
                isLoading = if (clearingLoading) false else state.isLoading,
                isMutating = if (clearingLoading) state.isMutating else false,
                bannerError = banner,
                isNetworkError = false,
                canRetry = canRetryNow,
                conflictingDates = error.conflictingDates
            )
        }
    }

    private fun blockedMessage(count: Int): String = if (count == 1) "Blocked 1 date." else "Blocked $count dates."

    private fun unblockedMessage(count: Int): String = when (count) {
        0 -> "Selected dates are already available."
        1 -> "Unblocked 1 date."
        else -> "Unblocked $count dates."
    }

    companion object {
        const val NETWORK_ERROR_MESSAGE =
            "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "The API returned an unexpected response. Please check your input and try again."
        const val INVALID_MONTH_MESSAGE =
            "Invalid calendar month format (expected YYYY-MM)."
        const val SELECT_DATE_FIRST_MESSAGE = "Select at least one date first."

        private const val CLIENT_ERROR_MIN = 400
        private const val CLIENT_ERROR_MAX = 499

        fun factory(
            listingId: String,
            listingTitle: String,
            repository: CalendarRepository,
            initialMonth: String? = null
        ): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                HostCalendarViewModel(
                    listingId = listingId,
                    listingTitle = listingTitle,
                    repository = repository,
                    initialMonth = initialMonth
                )
            }
        }
    }
}
