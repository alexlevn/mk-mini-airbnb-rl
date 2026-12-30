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
    private var latestRequestId = 0L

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

    fun loadInitialIfNeeded() {
        val current = _uiState.value
        if (
            current.hasLoaded ||
            current.isLoading ||
            current.isRefreshing ||
            current.isNotFound ||
            current.isForbidden
        ) {
            return
        }
        fetchDetail(isRefresh = false)
    }

    fun refresh() {
        fetchDetail(isRefresh = _uiState.value.booking != null)
    }

    fun retry() {
        val current = _uiState.value
        if (
            !current.canRetry ||
            current.isLoading ||
            current.isRefreshing ||
            current.isNotFound ||
            current.isForbidden
        ) {
            return
        }
        fetchDetail(isRefresh = current.booking != null)
    }

    private fun fetchDetail(isRefresh: Boolean) {
        loadJob?.cancel()
        val requestId = ++latestRequestId

        _uiState.update { state ->
            state.copy(
                isLoading = !isRefresh,
                isRefreshing = isRefresh,
                isNotFound = false,
                isForbidden = false,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        loadJob = viewModelScope.launch(dispatcher) {
            val result = repository.fetchGuestBookingDetail(bookingId = bookingId)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is BookingResult.Success -> {
                    _uiState.update { state ->
                        state.copy(
                            booking = result.data,
                            isLoading = false,
                            isRefreshing = false,
                            hasLoaded = true,
                            isNotFound = false,
                            isForbidden = false,
                            bannerError = null,
                            isNetworkError = false,
                            canRetry = false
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

    companion object {
        const val NETWORK_ERROR_MESSAGE = DEFAULT_BOOKING_NETWORK_ERROR_MESSAGE
        const val UNAUTHORIZED_MESSAGE = "Your session has expired. Please sign in again."
        const val NOT_FOUND_MESSAGE = "This trip could not be found."
        const val FORBIDDEN_MESSAGE = "You do not have permission to view this trip."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "Unable to load this trip. Please check the link and try again."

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
