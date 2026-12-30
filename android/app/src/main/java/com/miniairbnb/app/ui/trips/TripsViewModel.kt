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
import com.miniairbnb.app.domain.GuestBookingSummary
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class TripsViewModel(
    private val repository: BookingRepository,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    private val _uiState = MutableStateFlow(TripsUiState())
    val uiState: StateFlow<TripsUiState> = _uiState.asStateFlow()

    private var loadJob: Job? = null
    private var latestRequestId = 0L

    fun resolveMediaUrl(path: String?): String? = repository.resolveMediaUrl(path)

    fun selectFilter(filter: TripsFilter) {
        _uiState.update { state ->
            state.copy(selectedFilter = filter)
        }
    }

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

    fun loadInitialIfNeeded() {
        val current = _uiState.value
        if (current.hasLoaded || current.isLoading || current.isRefreshing) {
            return
        }
        fetchTrips(isRefresh = false)
    }

    fun refresh() {
        fetchTrips(isRefresh = _uiState.value.hasLoaded)
    }

    fun retry() {
        val current = _uiState.value
        if (!current.canRetry || current.isLoading || current.isRefreshing) {
            return
        }
        fetchTrips(isRefresh = current.hasLoaded)
    }

    fun prependOrUpdate(detail: GuestBookingDetail) {
        // Cancel any in-flight list fetch started earlier so a stale response cannot erase this booking.
        loadJob?.cancel()
        latestRequestId += 1
        val summary = detail.toSummary()
        _uiState.update { state ->
            state.copy(
                trips = mergeTripSummary(state.trips, summary),
                isLoading = false,
                isRefreshing = false
            )
        }
    }

    private fun fetchTrips(isRefresh: Boolean) {
        loadJob?.cancel()
        val requestId = ++latestRequestId

        _uiState.update { state ->
            state.copy(
                isLoading = !isRefresh,
                isRefreshing = isRefresh,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        loadJob = viewModelScope.launch(dispatcher) {
            val result = repository.fetchGuestTrips()
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is BookingResult.Success -> {
                    _uiState.update { state ->
                        state.copy(
                            trips = result.data,
                            isLoading = false,
                            isRefreshing = false,
                            hasLoaded = true,
                            bannerError = null,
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
                            bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                            isNetworkError = true,
                            canRetry = true
                        )
                    }
                }

                BookingResult.Unauthorized -> {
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
            }
        }
    }

    private fun mergeTripSummary(
        existingTrips: List<GuestBookingSummary>,
        summary: GuestBookingSummary
    ): List<GuestBookingSummary> {
        val existingIndex = existingTrips.indexOfFirst { it.id == summary.id }
        if (existingIndex == -1) {
            return listOf(summary) + existingTrips
        }
        return existingTrips.mapIndexed { index, item ->
            if (index == existingIndex) summary else item
        }
    }

    companion object {
        const val NETWORK_ERROR_MESSAGE = DEFAULT_BOOKING_NETWORK_ERROR_MESSAGE
        const val UNAUTHORIZED_MESSAGE = "Your session has expired. Please sign in again."
        const val FORBIDDEN_MESSAGE = "You do not have permission to view trips."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."

        fun factory(repository: BookingRepository): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                TripsViewModel(repository = repository)
            }
        }
    }
}
