package com.miniairbnb.app.ui.explore

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.ExploreRepository
import com.miniairbnb.app.domain.ExploreResult
import com.miniairbnb.app.domain.MAX_SEARCH_GUESTS
import com.miniairbnb.app.domain.MAX_STAY_NIGHTS
import com.miniairbnb.app.domain.MIN_SEARCH_GUESTS
import com.miniairbnb.app.domain.ReviewItem
import com.miniairbnb.app.domain.calculateStayNights
import com.miniairbnb.app.domain.currentUtcMonth
import com.miniairbnb.app.domain.isValidCalendarMonth
import com.miniairbnb.app.domain.isValidIsoCalendarDate
import com.miniairbnb.app.domain.monthFromIsoDate
import com.miniairbnb.app.domain.shiftCalendarMonth
import java.time.Clock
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

class ListingDetailViewModel(
    private val listingId: String,
    private val repository: ExploreRepository,
    initialMonth: String? = null,
    initialCheckIn: String? = null,
    initialCheckOut: String? = null,
    initialGuests: Int? = null,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    clock: Clock = Clock.systemUTC()
) : ViewModel() {
    private data class QuoteRequestParams(
        val checkIn: String,
        val checkOut: String,
        val guests: Int
    )

    private sealed interface QuoteValidationResult {
        data class Valid(val params: QuoteRequestParams) : QuoteValidationResult

        data class Invalid(val message: String) : QuoteValidationResult
    }

    private val normalizedCheckIn: String = initialCheckIn?.trim().orEmpty()
    private val normalizedCheckOut: String = initialCheckOut?.trim().orEmpty()
    private val startingGuests: Int = initialGuests?.coerceIn(MIN_SEARCH_GUESTS, MAX_SEARCH_GUESTS) ?: MIN_SEARCH_GUESTS
    private val startingMonth: String = resolveInitialMonth(
        initialMonth = initialMonth,
        initialCheckIn = normalizedCheckIn,
        clock = clock
    )

    private val _uiState = MutableStateFlow(
        ListingDetailUiState(
            listingId = listingId,
            currentMonth = startingMonth,
            checkInInput = normalizedCheckIn,
            checkOutInput = normalizedCheckOut,
            guestsCount = startingGuests
        )
    )
    val uiState: StateFlow<ListingDetailUiState> = _uiState.asStateFlow()

    // Separate jobs and request tokens keep month switches and quote fetches independent.
    private var detailJob: Job? = null
    private var latestDetailRequestId = 0L
    private var pendingRetryMonth: String? = null

    private var quoteJob: Job? = null
    private var latestQuoteRequestId = 0L
    private var lastQuoteParams: QuoteRequestParams? = null

    fun resolvePhotoUrl(path: String?): String? = repository.resolveMediaUrl(path)

    fun resolveHostAvatarUrl(): String? = repository.resolveMediaUrl(_uiState.value.listing?.host?.avatarUrl)

    fun clearDetailError() {
        val current = _uiState.value
        if (current.isLoadingDetail || current.isLoadingMonth) {
            return
        }
        pendingRetryMonth = null
        _uiState.update { state ->
            state.copy(
                detailError = null,
                isDetailNetworkError = false,
                canRetryDetail = false
            )
        }
    }

    fun clearQuoteError() {
        if (_uiState.value.isLoadingQuote) {
            return
        }
        lastQuoteParams = null
        _uiState.update { state ->
            state.copy(
                quoteError = null,
                isQuoteNetworkError = false,
                canRetryQuote = false
            )
        }
    }

    fun loadInitialIfNeeded() {
        val current = _uiState.value
        if (!current.hasLoadedDetail && !current.isLoadingDetail) {
            fetchDetail(month = current.currentMonth, triggerQuoteIfPrefilled = true)
        } else if (
            current.listing != null &&
            !current.isNotFound &&
            current.hasCompleteQuoteDates &&
            current.quote == null &&
            current.quoteError == null &&
            current.quoteValidationError == null &&
            !current.isLoadingQuote
        ) {
            refreshQuote()
        }
    }

    fun loadDetail(month: String? = null) {
        fetchDetail(month = month, triggerQuoteIfPrefilled = false)
    }

    fun goToPreviousMonth() {
        val previousMonth = shiftCalendarMonth(_uiState.value.currentMonth, deltaMonths = -1L) ?: return
        fetchDetail(month = previousMonth, triggerQuoteIfPrefilled = false)
    }

    fun goToNextMonth() {
        val nextMonth = shiftCalendarMonth(_uiState.value.currentMonth, deltaMonths = 1L) ?: return
        fetchDetail(month = nextMonth, triggerQuoteIfPrefilled = false)
    }

    fun retryDetail() {
        val current = _uiState.value
        if (current.isLoadingDetail || current.isLoadingMonth || current.isNotFound) {
            return
        }
        val targetMonth = pendingRetryMonth ?: current.currentMonth
        fetchDetail(month = targetMonth, triggerQuoteIfPrefilled = !current.hasLoadedDetail)
    }

    fun upsertReview(review: ReviewItem) {
        if (review.listingId != listingId) {
            return
        }
        _uiState.update { state ->
            val updated = state.reviews.filterNot { it.id == review.id } + review
            state.copy(reviews = sortReviews(updated))
        }
    }

    fun onCheckInChanged(value: String) {
        if (_uiState.value.checkInInput == value) {
            return
        }
        cancelInFlightQuote()
        _uiState.update { state ->
            state.copy(
                checkInInput = value,
                quote = null,
                isLoadingQuote = false,
                quoteValidationError = null,
                quoteError = null,
                isQuoteNetworkError = false,
                canRetryQuote = false
            )
        }
    }

    fun onCheckOutChanged(value: String) {
        if (_uiState.value.checkOutInput == value) {
            return
        }
        cancelInFlightQuote()
        _uiState.update { state ->
            state.copy(
                checkOutInput = value,
                quote = null,
                isLoadingQuote = false,
                quoteValidationError = null,
                quoteError = null,
                isQuoteNetworkError = false,
                canRetryQuote = false
            )
        }
    }

    fun onGuestsChanged(guests: Int) {
        if (_uiState.value.guestsCount == guests) {
            return
        }
        cancelInFlightQuote()
        _uiState.update { state ->
            state.copy(
                guestsCount = guests,
                quote = null,
                isLoadingQuote = false,
                quoteValidationError = null,
                quoteError = null,
                isQuoteNetworkError = false,
                canRetryQuote = false
            )
        }
    }

    fun refreshQuote() {
        when (val validation = validateQuoteInputs(_uiState.value)) {
            is QuoteValidationResult.Invalid -> {
                cancelInFlightQuote()
                _uiState.update { state ->
                    state.copy(
                        quote = null,
                        isLoadingQuote = false,
                        quoteValidationError = validation.message,
                        quoteError = null,
                        isQuoteNetworkError = false,
                        canRetryQuote = false
                    )
                }
            }

            is QuoteValidationResult.Valid -> executeQuote(validation.params)
        }
    }

    fun retryQuote() {
        val current = _uiState.value
        if (current.isLoadingQuote || current.isNotFound) {
            return
        }
        val params = lastQuoteParams ?: return
        executeQuote(params)
    }

    private fun fetchDetail(month: String?, triggerQuoteIfPrefilled: Boolean) {
        val targetMonth = month?.trim() ?: _uiState.value.currentMonth
        if (!isValidCalendarMonth(targetMonth)) {
            detailJob?.cancel()
            latestDetailRequestId += 1
            pendingRetryMonth = null
            _uiState.update { state ->
                state.copy(
                    isLoadingDetail = false,
                    isLoadingMonth = false,
                    detailError = INVALID_MONTH_MESSAGE,
                    isDetailNetworkError = false,
                    canRetryDetail = false,
                    isNotFound = false
                )
            }
            return
        }

        detailJob?.cancel()
        val requestId = ++latestDetailRequestId
        val isMonthSwitch = _uiState.value.hasLoadedDetail
        // Track targetMonth separately so currentMonth stays synced with unavailableDates on failure.
        pendingRetryMonth = targetMonth

        _uiState.update { state ->
            state.copy(
                isLoadingDetail = !isMonthSwitch,
                isLoadingMonth = isMonthSwitch,
                detailError = null,
                isDetailNetworkError = false,
                canRetryDetail = false,
                isNotFound = false
            )
        }

        detailJob = viewModelScope.launch(dispatcher) {
            val result = repository.fetchListingDetail(listingId = listingId, month = targetMonth)
            if (requestId != latestDetailRequestId) {
                return@launch
            }

            when (result) {
                is ExploreResult.Success -> {
                    pendingRetryMonth = null
                    _uiState.update { state ->
                        state.copy(
                            listing = result.data.listing,
                            reviews = mergeReviews(
                                fetched = result.data.reviews,
                                existing = state.reviews
                            ),
                            currentMonth = result.data.calendar.month,
                            unavailableDates = result.data.calendar.unavailableDates,
                            isLoadingDetail = false,
                            isLoadingMonth = false,
                            hasLoadedDetail = true,
                            detailError = null,
                            isDetailNetworkError = false,
                            canRetryDetail = false,
                            isNotFound = false
                        )
                    }
                    if (triggerQuoteIfPrefilled) {
                        val updated = _uiState.value
                        if (updated.hasCompleteQuoteDates && updated.quote == null && !updated.isLoadingQuote) {
                            refreshQuote()
                        }
                    }
                }

                ExploreResult.NetworkError -> {
                    _uiState.update { state ->
                        state.copy(
                            isLoadingDetail = false,
                            isLoadingMonth = false,
                            detailError = NETWORK_ERROR_MESSAGE,
                            isDetailNetworkError = true,
                            canRetryDetail = pendingRetryMonth != null,
                            isNotFound = false
                        )
                    }
                }

                ExploreResult.NotFound -> {
                    pendingRetryMonth = null
                    cancelInFlightQuote()
                    _uiState.update { state ->
                        state.copy(
                            isLoadingDetail = false,
                            isLoadingMonth = false,
                            detailError = NOT_FOUND_MESSAGE,
                            isDetailNetworkError = false,
                            canRetryDetail = false,
                            isNotFound = true,
                            isLoadingQuote = false,
                            canRetryQuote = false
                        )
                    }
                }

                is ExploreResult.ApiError -> applyDetailApiError(result)
            }
        }
    }

    private fun applyDetailApiError(error: ExploreResult.ApiError) {
        if (error.statusCode in CLIENT_ERROR_MIN..CLIENT_ERROR_MAX) {
            pendingRetryMonth = null
        }

        val notFound = error.statusCode == HTTP_NOT_FOUND
        if (notFound) {
            cancelInFlightQuote()
        }
        val canRetryNow = pendingRetryMonth != null && !notFound
        val message = when {
            error.message.isNotBlank() -> error.message
            notFound -> NOT_FOUND_MESSAGE
            canRetryNow -> UNEXPECTED_RESPONSE_MESSAGE
            else -> UNEXPECTED_CLIENT_ERROR_MESSAGE
        }

        _uiState.update { state ->
            state.copy(
                isLoadingDetail = false,
                isLoadingMonth = false,
                detailError = message,
                isDetailNetworkError = false,
                canRetryDetail = canRetryNow,
                isNotFound = notFound,
                isLoadingQuote = if (notFound) false else state.isLoadingQuote,
                canRetryQuote = if (notFound) false else state.canRetryQuote
            )
        }
    }

    private fun executeQuote(params: QuoteRequestParams) {
        quoteJob?.cancel()
        val requestId = ++latestQuoteRequestId
        lastQuoteParams = params

        _uiState.update { state ->
            state.copy(
                isLoadingQuote = true,
                quoteValidationError = null,
                quoteError = null,
                isQuoteNetworkError = false,
                canRetryQuote = false
            )
        }

        quoteJob = viewModelScope.launch(dispatcher) {
            val result = repository.fetchListingQuote(
                listingId = listingId,
                checkIn = params.checkIn,
                checkOut = params.checkOut,
                guests = params.guests
            )
            if (requestId != latestQuoteRequestId) {
                return@launch
            }

            when (result) {
                is ExploreResult.Success -> {
                    lastQuoteParams = null
                    _uiState.update { state ->
                        state.copy(
                            quote = result.data,
                            isLoadingQuote = false,
                            quoteValidationError = null,
                            quoteError = null,
                            isQuoteNetworkError = false,
                            canRetryQuote = false
                        )
                    }
                }

                ExploreResult.NetworkError -> {
                    _uiState.update { state ->
                        state.copy(
                            quote = null,
                            isLoadingQuote = false,
                            quoteError = NETWORK_ERROR_MESSAGE,
                            isQuoteNetworkError = true,
                            canRetryQuote = lastQuoteParams != null
                        )
                    }
                }

                ExploreResult.NotFound -> {
                    lastQuoteParams = null
                    cancelInFlightDetail()
                    _uiState.update { state ->
                        state.copy(
                            quote = null,
                            isLoadingQuote = false,
                            quoteError = NOT_FOUND_MESSAGE,
                            isQuoteNetworkError = false,
                            canRetryQuote = false,
                            isNotFound = true,
                            isLoadingDetail = false,
                            isLoadingMonth = false,
                            canRetryDetail = false
                        )
                    }
                }

                is ExploreResult.ApiError -> applyQuoteApiError(result)
            }
        }
    }

    private fun applyQuoteApiError(error: ExploreResult.ApiError) {
        if (error.statusCode in CLIENT_ERROR_MIN..CLIENT_ERROR_MAX) {
            lastQuoteParams = null
        }

        val notFound = error.statusCode == HTTP_NOT_FOUND
        if (notFound) {
            cancelInFlightDetail()
        }
        val canRetryNow = lastQuoteParams != null && !notFound
        val message = when {
            error.message.isNotBlank() -> error.message
            notFound -> NOT_FOUND_MESSAGE
            canRetryNow -> UNEXPECTED_RESPONSE_MESSAGE
            else -> UNEXPECTED_CLIENT_ERROR_MESSAGE
        }

        _uiState.update { state ->
            state.copy(
                quote = null,
                isLoadingQuote = false,
                quoteError = message,
                isQuoteNetworkError = false,
                canRetryQuote = canRetryNow,
                isNotFound = if (notFound) true else state.isNotFound,
                isLoadingDetail = if (notFound) false else state.isLoadingDetail,
                isLoadingMonth = if (notFound) false else state.isLoadingMonth,
                canRetryDetail = if (notFound) false else state.canRetryDetail
            )
        }
    }

    private fun cancelInFlightDetail() {
        detailJob?.cancel()
        latestDetailRequestId += 1
        pendingRetryMonth = null
    }

    private fun cancelInFlightQuote() {
        quoteJob?.cancel()
        latestQuoteRequestId += 1
        lastQuoteParams = null
    }

    private fun validateQuoteInputs(state: ListingDetailUiState): QuoteValidationResult {
        val trimmedCheckIn = state.checkInInput.trim()
        val trimmedCheckOut = state.checkOutInput.trim()
        if (trimmedCheckIn.isEmpty() || trimmedCheckOut.isEmpty()) {
            return QuoteValidationResult.Invalid(BOTH_DATES_REQUIRED_MESSAGE)
        }
        if (!isValidIsoCalendarDate(trimmedCheckIn)) {
            return QuoteValidationResult.Invalid(INVALID_CHECK_IN_DATE_MESSAGE)
        }
        if (!isValidIsoCalendarDate(trimmedCheckOut)) {
            return QuoteValidationResult.Invalid(INVALID_CHECK_OUT_DATE_MESSAGE)
        }
        val nights = calculateStayNights(checkIn = trimmedCheckIn, checkOut = trimmedCheckOut)
            ?: return QuoteValidationResult.Invalid(CHECK_OUT_AFTER_CHECK_IN_MESSAGE)
        if (nights > MAX_STAY_NIGHTS) {
            return QuoteValidationResult.Invalid(
                "Stay length cannot exceed $MAX_STAY_NIGHTS nights."
            )
        }
        if (state.guestsCount !in MIN_SEARCH_GUESTS..MAX_SEARCH_GUESTS) {
            return QuoteValidationResult.Invalid(
                "Guests must be between $MIN_SEARCH_GUESTS and $MAX_SEARCH_GUESTS."
            )
        }

        return QuoteValidationResult.Valid(
            QuoteRequestParams(
                checkIn = trimmedCheckIn,
                checkOut = trimmedCheckOut,
                guests = state.guestsCount
            )
        )
    }

    private fun resolveInitialMonth(initialMonth: String?, initialCheckIn: String, clock: Clock): String {
        val trimmedMonth = initialMonth?.trim()
        if (!trimmedMonth.isNullOrEmpty() && isValidCalendarMonth(trimmedMonth)) {
            return trimmedMonth
        }
        return monthFromIsoDate(initialCheckIn) ?: currentUtcMonth(clock)
    }

    companion object {
        const val NETWORK_ERROR_MESSAGE =
            "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "The API returned an unexpected response. Please check your input and try again."
        const val NOT_FOUND_MESSAGE = "This listing is no longer available."
        const val INVALID_MONTH_MESSAGE = "Invalid calendar month format (expected YYYY-MM)."
        const val BOTH_DATES_REQUIRED_MESSAGE = "Enter both check-in and check-out dates."
        const val INVALID_CHECK_IN_DATE_MESSAGE = "Check-in date must be a valid date (YYYY-MM-DD)."
        const val INVALID_CHECK_OUT_DATE_MESSAGE = "Check-out date must be a valid date (YYYY-MM-DD)."
        const val CHECK_OUT_AFTER_CHECK_IN_MESSAGE = "Check-out date must be after check-in date."

        private const val CLIENT_ERROR_MIN = 400
        private const val CLIENT_ERROR_MAX = 499
        private const val HTTP_NOT_FOUND = 404

        fun factory(
            listingId: String,
            repository: ExploreRepository,
            initialMonth: String? = null,
            initialCheckIn: String? = null,
            initialCheckOut: String? = null,
            initialGuests: Int? = null
        ): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                ListingDetailViewModel(
                    listingId = listingId,
                    repository = repository,
                    initialMonth = initialMonth,
                    initialCheckIn = initialCheckIn,
                    initialCheckOut = initialCheckOut,
                    initialGuests = initialGuests
                )
            }
        }
    }
}

// Preserve a locally confirmed one-time host reply if an older month fetch completes afterward.
private fun mergeReviews(fetched: List<ReviewItem>, existing: List<ReviewItem>): List<ReviewItem> {
    val repliedById = existing
        .filter { it.hasHostReply }
        .associateBy { it.id }
    val merged = fetched.map { item ->
        if (!item.hasHostReply) {
            repliedById[item.id] ?: item
        } else {
            item
        }
    }
    return sortReviews(merged)
}

// Match backend ordering: created_at DESC, id DESC.
private fun sortReviews(items: List<ReviewItem>): List<ReviewItem> {
    val uniqueById = LinkedHashMap<String, ReviewItem>(items.size)
    for (item in items) {
        uniqueById[item.id] = item
    }
    return uniqueById.values.sortedWith { lhs, rhs ->
        val createdOrder = compareReviewTimestampsAscending(rhs.createdAt, lhs.createdAt)
        if (createdOrder != 0) {
            return@sortedWith createdOrder
        }
        rhs.id.compareTo(lhs.id)
    }
}

private fun compareReviewTimestampsAscending(lhs: String, rhs: String): Int {
    val lhsInstant = parseReviewTimestampOrNull(lhs)
    val rhsInstant = parseReviewTimestampOrNull(rhs)
    if (lhsInstant != null && rhsInstant != null) {
        return lhsInstant.compareTo(rhsInstant)
    }
    return lhs.compareTo(rhs)
}

private fun parseReviewTimestampOrNull(raw: String): Instant? {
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
