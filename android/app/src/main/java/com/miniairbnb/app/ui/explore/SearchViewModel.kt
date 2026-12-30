package com.miniairbnb.app.ui.explore

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.ExploreRepository
import com.miniairbnb.app.domain.ExploreResult
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingSearchQuery
import com.miniairbnb.app.domain.MAX_LISTING_PRICE_CENTS
import com.miniairbnb.app.domain.MAX_SEARCH_GUESTS
import com.miniairbnb.app.domain.MAX_SEARCH_QUERY_LENGTH
import com.miniairbnb.app.domain.MAX_STAY_NIGHTS
import com.miniairbnb.app.domain.MIN_SEARCH_GUESTS
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingSort
import com.miniairbnb.app.domain.PublicListingSummary
import com.miniairbnb.app.domain.calculateStayNights
import com.miniairbnb.app.domain.isValidIsoCalendarDate
import com.miniairbnb.app.domain.parseUsdDollarsToCents
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class SearchViewModel(
    private val repository: ExploreRepository,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    private sealed interface QueryValidationResult {
        data class Valid(val query: ListingSearchQuery) : QueryValidationResult

        data class Invalid(val message: String) : QueryValidationResult
    }

    private val _uiState = MutableStateFlow(ExploreUiState())
    val uiState: StateFlow<ExploreUiState> = _uiState.asStateFlow()

    private var searchJob: Job? = null

    // Monotonic request token keeps out-of-order search responses from overwriting newer results.
    private var latestRequestId = 0L
    private var lastRetryQuery: ListingSearchQuery? = null

    fun resolvePhotoUrl(path: String?): String? = repository.resolveMediaUrl(path)

    fun resolveCoverUrl(listing: PublicListingSummary): String? = repository.resolveMediaUrl(listing.coverPhoto?.url)

    fun onQueryChanged(value: String) {
        _uiState.update { state ->
            if (state.queryText == value && state.validationError == null) {
                state
            } else {
                state.copy(queryText = value, validationError = null)
            }
        }
    }

    fun onCheckInChanged(value: String) {
        _uiState.update { state ->
            if (state.checkInInput == value && state.validationError == null) {
                state
            } else {
                state.copy(checkInInput = value, validationError = null)
            }
        }
    }

    fun onCheckOutChanged(value: String) {
        _uiState.update { state ->
            if (state.checkOutInput == value && state.validationError == null) {
                state
            } else {
                state.copy(checkOutInput = value, validationError = null)
            }
        }
    }

    fun onGuestsChanged(value: Int?) {
        _uiState.update { state ->
            if (state.guestsCount == value && state.validationError == null) {
                state
            } else {
                state.copy(guestsCount = value, validationError = null)
            }
        }
    }

    fun onMinPriceChanged(value: String) {
        _uiState.update { state ->
            if (state.minPriceInput == value && state.validationError == null) {
                state
            } else {
                state.copy(minPriceInput = value, validationError = null)
            }
        }
    }

    fun onMaxPriceChanged(value: String) {
        _uiState.update { state ->
            if (state.maxPriceInput == value && state.validationError == null) {
                state
            } else {
                state.copy(maxPriceInput = value, validationError = null)
            }
        }
    }

    fun onPropertyTypeSelected(propertyType: PropertyType?) {
        _uiState.update { state ->
            if (state.selectedPropertyType == propertyType && state.validationError == null) {
                state
            } else {
                state.copy(selectedPropertyType = propertyType, validationError = null)
            }
        }
    }

    fun toggleAmenity(amenity: ListingAmenity) {
        _uiState.update { state ->
            val updatedAmenities = if (amenity in state.selectedAmenities) {
                state.selectedAmenities - amenity
            } else {
                state.selectedAmenities + amenity
            }
            state.copy(selectedAmenities = updatedAmenities, validationError = null)
        }
    }

    fun onSortSelected(sort: PublicListingSort) {
        _uiState.update { state ->
            if (state.sort == sort && state.validationError == null) {
                state
            } else {
                state.copy(sort = sort, validationError = null)
            }
        }
    }

    fun clearBannerError() {
        if (_uiState.value.isLoading) {
            return
        }
        lastRetryQuery = null
        _uiState.update { state ->
            state.copy(
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun clearValidationError() {
        _uiState.update { state ->
            if (state.validationError == null) state else state.copy(validationError = null)
        }
    }

    fun loadInitialIfNeeded() {
        val current = _uiState.value
        if (current.hasLoaded || current.isLoading) {
            return
        }
        applySearch()
    }

    fun applySearch() {
        when (val validation = buildValidatedQuery(_uiState.value)) {
            is QueryValidationResult.Invalid -> {
                // Cancel older in-flight searches so they cannot overwrite the validation state.
                searchJob?.cancel()
                latestRequestId += 1
                lastRetryQuery = null
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        validationError = validation.message,
                        bannerError = null,
                        isNetworkError = false,
                        canRetry = false
                    )
                }
            }

            is QueryValidationResult.Valid -> executeSearch(validation.query)
        }
    }

    fun clearFilters() {
        _uiState.update { state ->
            state.copy(
                queryText = "",
                checkInInput = "",
                checkOutInput = "",
                guestsCount = null,
                minPriceInput = "",
                maxPriceInput = "",
                selectedPropertyType = null,
                selectedAmenities = emptySet(),
                sort = PublicListingSort.NEWEST,
                validationError = null
            )
        }
        applySearch()
    }

    fun retryLastAction() {
        if (_uiState.value.isLoading) {
            return
        }
        val queryToRetry = lastRetryQuery ?: return
        executeSearch(queryToRetry)
    }

    private fun executeSearch(query: ListingSearchQuery) {
        searchJob?.cancel()
        val requestId = ++latestRequestId
        lastRetryQuery = query

        _uiState.update { state ->
            state.copy(
                isLoading = true,
                validationError = null,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        searchJob = viewModelScope.launch(dispatcher) {
            val result = repository.searchListings(query)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is ExploreResult.Success -> {
                    lastRetryQuery = null
                    _uiState.update { state ->
                        state.copy(
                            listings = result.data,
                            appliedQuery = query,
                            isLoading = false,
                            hasLoaded = true,
                            validationError = null,
                            bannerError = null,
                            isNetworkError = false,
                            canRetry = false
                        )
                    }
                }

                ExploreResult.NetworkError -> {
                    _uiState.update { state ->
                        state.copy(
                            isLoading = false,
                            bannerError = NETWORK_ERROR_MESSAGE,
                            isNetworkError = true,
                            canRetry = lastRetryQuery != null
                        )
                    }
                }

                ExploreResult.NotFound -> {
                    lastRetryQuery = null
                    _uiState.update { state ->
                        state.copy(
                            isLoading = false,
                            bannerError = NOT_FOUND_MESSAGE,
                            isNetworkError = false,
                            canRetry = false
                        )
                    }
                }

                is ExploreResult.ApiError -> applyApiError(result)
            }
        }
    }

    private fun applyApiError(error: ExploreResult.ApiError) {
        // Do not retain non-retryable client errors.
        if (error.statusCode in CLIENT_ERROR_MIN..CLIENT_ERROR_MAX) {
            lastRetryQuery = null
        }

        val canRetryNow = lastRetryQuery != null
        val banner = when {
            error.message.isNotBlank() -> error.message
            canRetryNow -> UNEXPECTED_RESPONSE_MESSAGE
            else -> UNEXPECTED_CLIENT_ERROR_MESSAGE
        }

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                bannerError = banner,
                isNetworkError = false,
                canRetry = canRetryNow
            )
        }
    }

    private fun buildValidatedQuery(state: ExploreUiState): QueryValidationResult {
        if (state.queryText.contains('\u0000')) {
            return QueryValidationResult.Invalid(INVALID_QUERY_CHARACTERS_MESSAGE)
        }

        val trimmedQuery = state.queryText.trim()
        if (trimmedQuery.length > MAX_SEARCH_QUERY_LENGTH) {
            return QueryValidationResult.Invalid(
                "Search query must be $MAX_SEARCH_QUERY_LENGTH characters or fewer."
            )
        }

        val trimmedCheckIn = state.checkInInput.trim()
        val trimmedCheckOut = state.checkOutInput.trim()
        val validatedCheckIn: String?
        val validatedCheckOut: String?

        if (trimmedCheckIn.isEmpty() != trimmedCheckOut.isEmpty()) {
            return QueryValidationResult.Invalid(BOTH_DATES_REQUIRED_MESSAGE)
        } else if (trimmedCheckIn.isNotEmpty()) {
            if (!isValidIsoCalendarDate(trimmedCheckIn)) {
                return QueryValidationResult.Invalid(INVALID_CHECK_IN_DATE_MESSAGE)
            }
            if (!isValidIsoCalendarDate(trimmedCheckOut)) {
                return QueryValidationResult.Invalid(INVALID_CHECK_OUT_DATE_MESSAGE)
            }
            val nights = calculateStayNights(checkIn = trimmedCheckIn, checkOut = trimmedCheckOut)
                ?: return QueryValidationResult.Invalid(CHECK_OUT_AFTER_CHECK_IN_MESSAGE)
            if (nights > MAX_STAY_NIGHTS) {
                return QueryValidationResult.Invalid(
                    "Stay length cannot exceed $MAX_STAY_NIGHTS nights."
                )
            }
            validatedCheckIn = trimmedCheckIn
            validatedCheckOut = trimmedCheckOut
        } else {
            validatedCheckIn = null
            validatedCheckOut = null
        }

        val guests = state.guestsCount
        if (guests != null && guests !in MIN_SEARCH_GUESTS..MAX_SEARCH_GUESTS) {
            return QueryValidationResult.Invalid(
                "Guests must be between $MIN_SEARCH_GUESTS and $MAX_SEARCH_GUESTS."
            )
        }

        val trimmedMinPrice = state.minPriceInput.trim()
        val minPriceCents = if (trimmedMinPrice.isEmpty()) {
            null
        } else {
            val parsed = parseUsdDollarsToCents(trimmedMinPrice)
                ?: return QueryValidationResult.Invalid(INVALID_MIN_PRICE_MESSAGE)
            if (parsed > MAX_LISTING_PRICE_CENTS) {
                return QueryValidationResult.Invalid(MIN_PRICE_MAX_EXCEEDED_MESSAGE)
            }
            parsed
        }

        val trimmedMaxPrice = state.maxPriceInput.trim()
        val maxPriceCents = if (trimmedMaxPrice.isEmpty()) {
            null
        } else {
            val parsed = parseUsdDollarsToCents(trimmedMaxPrice)
                ?: return QueryValidationResult.Invalid(INVALID_MAX_PRICE_MESSAGE)
            if (parsed > MAX_LISTING_PRICE_CENTS) {
                return QueryValidationResult.Invalid(MAX_PRICE_MAX_EXCEEDED_MESSAGE)
            }
            parsed
        }

        if (minPriceCents != null && maxPriceCents != null && minPriceCents > maxPriceCents) {
            return QueryValidationResult.Invalid(MIN_EXCEEDS_MAX_PRICE_MESSAGE)
        }

        return QueryValidationResult.Valid(
            ListingSearchQuery(
                query = trimmedQuery.ifEmpty { null },
                checkIn = validatedCheckIn,
                checkOut = validatedCheckOut,
                guests = guests,
                minPriceCents = minPriceCents,
                maxPriceCents = maxPriceCents,
                propertyType = state.selectedPropertyType,
                amenities = state.orderedSelectedAmenities,
                sort = state.sort
            )
        )
    }

    companion object {
        const val NETWORK_ERROR_MESSAGE =
            "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "The API returned an unexpected response. Please check your input and try again."
        const val NOT_FOUND_MESSAGE = "This listing is no longer available."
        const val INVALID_QUERY_CHARACTERS_MESSAGE = "Search query contains invalid characters."
        const val BOTH_DATES_REQUIRED_MESSAGE = "Enter both check-in and check-out dates."
        const val INVALID_CHECK_IN_DATE_MESSAGE = "Check-in date must be a valid date (YYYY-MM-DD)."
        const val INVALID_CHECK_OUT_DATE_MESSAGE = "Check-out date must be a valid date (YYYY-MM-DD)."
        const val CHECK_OUT_AFTER_CHECK_IN_MESSAGE = "Check-out date must be after check-in date."
        const val INVALID_MIN_PRICE_MESSAGE = "Enter a valid minimum USD price (e.g. 80 or 80.50)."
        const val INVALID_MAX_PRICE_MESSAGE = "Enter a valid maximum USD price (e.g. 250 or 250.50)."
        const val MIN_PRICE_MAX_EXCEEDED_MESSAGE = "Minimum price must be at most \$1,000,000."
        const val MAX_PRICE_MAX_EXCEEDED_MESSAGE = "Maximum price must be at most \$1,000,000."
        const val MIN_EXCEEDS_MAX_PRICE_MESSAGE = "Minimum price cannot exceed maximum price."

        private const val CLIENT_ERROR_MIN = 400
        private const val CLIENT_ERROR_MAX = 499

        fun factory(repository: ExploreRepository): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                SearchViewModel(repository = repository)
            }
        }
    }
}
