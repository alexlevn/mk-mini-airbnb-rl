package com.miniairbnb.app.ui.trips

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.CreateBookingRequest
import com.miniairbnb.app.domain.DEFAULT_BOOKING_NETWORK_ERROR_MESSAGE
import com.miniairbnb.app.domain.MAX_SEARCH_GUESTS
import com.miniairbnb.app.domain.MAX_STAY_NIGHTS
import com.miniairbnb.app.domain.MIN_SEARCH_GUESTS
import com.miniairbnb.app.domain.calculateStayNights
import com.miniairbnb.app.domain.isValidIsoCalendarDate
import com.miniairbnb.app.domain.normalizeGuestNote
import com.miniairbnb.app.domain.validateGuestNote
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class BookingRequestViewModel(
    private val repository: BookingRepository,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    private sealed interface ValidationResult {
        data class Valid(val request: CreateBookingRequest) : ValidationResult

        data class Invalid(val message: String) : ValidationResult
    }

    private val _uiState = MutableStateFlow(BookingRequestUiState())
    val uiState: StateFlow<BookingRequestUiState> = _uiState.asStateFlow()

    private var lastRequest: CreateBookingRequest? = null

    fun onGuestNoteChanged(value: String) {
        val current = _uiState.value
        if (current.isSubmitting || current.guestNote == value) {
            return
        }
        lastRequest = null
        _uiState.update { state ->
            state.copy(
                guestNote = value,
                validationError = null,
                submitError = null,
                isNetworkError = false,
                canRetry = false,
                unavailableDates = emptyList()
            )
        }
    }

    fun submitBookingRequest(listingId: String, checkIn: String, checkOut: String, guestsCount: Int) {
        // Prevent duplicate booking requests while a submission is already in flight.
        if (_uiState.value.isSubmitting) {
            return
        }

        when (
            val validation = validateInputs(
                listingId = listingId,
                checkIn = checkIn,
                checkOut = checkOut,
                guestsCount = guestsCount,
                guestNote = _uiState.value.guestNote
            )
        ) {
            is ValidationResult.Invalid -> {
                lastRequest = null
                _uiState.update { state ->
                    state.copy(
                        validationError = validation.message,
                        submitError = null,
                        isNetworkError = false,
                        canRetry = false,
                        unavailableDates = emptyList()
                    )
                }
            }

            is ValidationResult.Valid -> executeSubmit(validation.request)
        }
    }

    fun retryLastAction() {
        if (_uiState.value.isSubmitting) {
            return
        }
        val request = lastRequest ?: return
        executeSubmit(request)
    }

    fun clearErrors() {
        if (_uiState.value.isSubmitting) {
            return
        }
        lastRequest = null
        _uiState.update { state ->
            state.copy(
                validationError = null,
                submitError = null,
                isNetworkError = false,
                canRetry = false,
                unavailableDates = emptyList()
            )
        }
    }

    fun consumeCreatedBooking() {
        _uiState.update { state ->
            if (state.createdBooking == null) state else state.copy(createdBooking = null)
        }
    }

    private fun executeSubmit(request: CreateBookingRequest) {
        lastRequest = request
        _uiState.update { state ->
            state.copy(
                isSubmitting = true,
                validationError = null,
                submitError = null,
                isNetworkError = false,
                canRetry = false,
                unavailableDates = emptyList(),
                createdBooking = null
            )
        }

        viewModelScope.launch(dispatcher) {
            when (val result = repository.createBookingRequest(request)) {
                is BookingResult.Success -> {
                    lastRequest = null
                    _uiState.update { state ->
                        state.copy(
                            isSubmitting = false,
                            validationError = null,
                            submitError = null,
                            isNetworkError = false,
                            canRetry = false,
                            unavailableDates = emptyList(),
                            createdBooking = result.data
                        )
                    }
                }

                BookingResult.Unauthorized -> {
                    lastRequest = null
                    _uiState.update { state ->
                        state.copy(
                            isSubmitting = false,
                            submitError = UNAUTHORIZED_MESSAGE,
                            isNetworkError = false,
                            canRetry = false,
                            unavailableDates = emptyList()
                        )
                    }
                }

                is BookingResult.Forbidden -> {
                    lastRequest = null
                    val message = result.message.ifBlank {
                        if (result.code == SELF_BOOKING_ERROR_CODE) {
                            SELF_BOOKING_MESSAGE
                        } else {
                            FORBIDDEN_MESSAGE
                        }
                    }
                    _uiState.update { state ->
                        state.copy(
                            isSubmitting = false,
                            submitError = message,
                            isNetworkError = false,
                            canRetry = false,
                            unavailableDates = emptyList()
                        )
                    }
                }

                is BookingResult.NotFound -> {
                    lastRequest = null
                    _uiState.update { state ->
                        state.copy(
                            isSubmitting = false,
                            submitError = result.message.ifBlank { NOT_FOUND_MESSAGE },
                            isNetworkError = false,
                            canRetry = false,
                            unavailableDates = emptyList()
                        )
                    }
                }

                is BookingResult.Conflict -> {
                    lastRequest = null
                    _uiState.update { state ->
                        state.copy(
                            isSubmitting = false,
                            submitError = result.message.ifBlank { CONFLICT_MESSAGE },
                            isNetworkError = false,
                            canRetry = false,
                            unavailableDates = result.unavailableDates
                        )
                    }
                }

                is BookingResult.ApiError -> applyApiError(result)

                is BookingResult.NetworkError -> {
                    _uiState.update { state ->
                        state.copy(
                            isSubmitting = false,
                            submitError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                            isNetworkError = true,
                            canRetry = lastRequest != null,
                            unavailableDates = emptyList()
                        )
                    }
                }
            }
        }
    }

    private fun applyApiError(error: BookingResult.ApiError) {
        val retryable = isRetryableBookingApiError(error.code)
        if (!retryable) {
            lastRequest = null
        }

        val resolvedMessage = error.message
            .ifBlank { error.fieldErrors.values.firstOrNull().orEmpty() }
            .ifBlank {
                if (retryable) UNEXPECTED_RESPONSE_MESSAGE else UNEXPECTED_CLIENT_ERROR_MESSAGE
            }

        _uiState.update { state ->
            state.copy(
                isSubmitting = false,
                submitError = resolvedMessage,
                isNetworkError = false,
                canRetry = retryable && lastRequest != null,
                unavailableDates = emptyList()
            )
        }
    }

    private fun validateInputs(
        listingId: String,
        checkIn: String,
        checkOut: String,
        guestsCount: Int,
        guestNote: String
    ): ValidationResult {
        val trimmedListingId = listingId.trim()
        if (trimmedListingId.isEmpty()) {
            return ValidationResult.Invalid(MISSING_LISTING_ID_MESSAGE)
        }

        val trimmedCheckIn = checkIn.trim()
        val trimmedCheckOut = checkOut.trim()
        if (trimmedCheckIn.isEmpty() || trimmedCheckOut.isEmpty()) {
            return ValidationResult.Invalid(BOTH_DATES_REQUIRED_MESSAGE)
        }
        if (!isValidIsoCalendarDate(trimmedCheckIn)) {
            return ValidationResult.Invalid(INVALID_CHECK_IN_DATE_MESSAGE)
        }
        if (!isValidIsoCalendarDate(trimmedCheckOut)) {
            return ValidationResult.Invalid(INVALID_CHECK_OUT_DATE_MESSAGE)
        }

        val nights = calculateStayNights(checkIn = trimmedCheckIn, checkOut = trimmedCheckOut)
            ?: return ValidationResult.Invalid(CHECK_OUT_AFTER_CHECK_IN_MESSAGE)
        if (nights > MAX_STAY_NIGHTS) {
            return ValidationResult.Invalid("Stay length cannot exceed $MAX_STAY_NIGHTS nights.")
        }

        if (guestsCount !in MIN_SEARCH_GUESTS..MAX_SEARCH_GUESTS) {
            return ValidationResult.Invalid(
                "Guests must be between $MIN_SEARCH_GUESTS and $MAX_SEARCH_GUESTS."
            )
        }

        val noteValidationError = validateGuestNote(guestNote)
        if (noteValidationError != null) {
            return ValidationResult.Invalid(noteValidationError)
        }

        return ValidationResult.Valid(
            CreateBookingRequest(
                listingId = trimmedListingId,
                checkIn = trimmedCheckIn,
                checkOut = trimmedCheckOut,
                guestsCount = guestsCount,
                guestNote = normalizeGuestNote(guestNote)
            )
        )
    }

    companion object {
        const val NETWORK_ERROR_MESSAGE = DEFAULT_BOOKING_NETWORK_ERROR_MESSAGE
        const val UNAUTHORIZED_MESSAGE = "Your session has expired. Please sign in again."
        const val SELF_BOOKING_ERROR_CODE = "SELF_BOOKING_NOT_ALLOWED"
        const val SELF_BOOKING_MESSAGE = "You cannot book your own listing."
        const val FORBIDDEN_MESSAGE = "You do not have permission to book this listing."
        const val NOT_FOUND_MESSAGE = "This listing is no longer available."
        const val CONFLICT_MESSAGE = "Selected dates are no longer available."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "Unable to submit your booking request. Please review your details and try again."
        const val MISSING_LISTING_ID_MESSAGE = "Stay identifier is missing."
        const val BOTH_DATES_REQUIRED_MESSAGE = "Enter both check-in and check-out dates."
        const val INVALID_CHECK_IN_DATE_MESSAGE = "Check-in date must be a valid date (YYYY-MM-DD)."
        const val INVALID_CHECK_OUT_DATE_MESSAGE = "Check-out date must be a valid date (YYYY-MM-DD)."
        const val CHECK_OUT_AFTER_CHECK_IN_MESSAGE = "Check-out date must be after check-in date."

        fun factory(repository: BookingRepository): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                BookingRequestViewModel(repository = repository)
            }
        }
    }
}

internal fun isRetryableBookingApiError(code: String): Boolean {
    val normalized = code.trim().uppercase()
    return normalized == "INVALID_RESPONSE" ||
        normalized == "INTERNAL_ERROR" ||
        normalized == "SERVICE_UNAVAILABLE" ||
        normalized == "HTTP_408" ||
        normalized == "HTTP_429" ||
        normalized.startsWith("HTTP_5")
}
