package com.miniairbnb.app

import com.miniairbnb.app.data.ExploreRepository
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.ExploreResult
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingQuote
import com.miniairbnb.app.domain.ListingSearchQuery
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingCalendarMonth
import com.miniairbnb.app.domain.PublicListingDetail
import com.miniairbnb.app.domain.PublicListingDetailPayload
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.PublicListingSort
import com.miniairbnb.app.domain.PublicListingSummary
import com.miniairbnb.app.domain.QuoteReasonCode
import com.miniairbnb.app.domain.QuoteValidationReason
import com.miniairbnb.app.ui.explore.ListingDetailViewModel
import com.miniairbnb.app.ui.explore.SearchViewModel
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ExploreViewModelsTest {
    private val listingId = "110e8400-e29b-41d4-a716-446655440001"
    private val secondListingId = "110e8400-e29b-41d4-a716-446655440002"
    private val hostId = "550e8400-e29b-41d4-a716-446655440000"
    private val fixedClock = Clock.fixed(Instant.parse("2027-05-10T12:00:00Z"), ZoneOffset.UTC)

    @Test
    fun `search applies combined filters and sort, toggles amenities, and clears back to defaults`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val initialListing = sampleSummary(id = listingId, title = "Sunny Marina Loft", nightlyPriceCents = 12000L)
        val filteredListing = sampleSummary(id = secondListingId, title = "Cozy Studio", nightlyPriceCents = 9500L)
        val repository = FakeExploreRepository(
            searchResponses = ArrayDeque(
                listOf(
                    ExploreResult.Success(listOf(initialListing)),
                    ExploreResult.Success(listOf(filteredListing)),
                    ExploreResult.Success(listOf(initialListing, filteredListing))
                )
            )
        )
        val viewModel = SearchViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.hasLoaded)
        assertEquals(1, viewModel.uiState.value.listings.size)
        assertEquals(ListingSearchQuery(), repository.searchQueries[0])

        // Second call to loadInitialIfNeeded is a no-op once loaded.
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(1, repository.searchQueries.size)

        viewModel.onQueryChanged("  San Francisco  ")
        viewModel.onCheckInChanged("2027-06-10")
        viewModel.onCheckOutChanged("2027-06-13")
        viewModel.onGuestsChanged(2)
        viewModel.onMinPriceChanged("80.50")
        viewModel.onMaxPriceChanged("250")
        viewModel.onPropertyTypeSelected(PropertyType.STUDIO)
        viewModel.toggleAmenity(ListingAmenity.KITCHEN)
        viewModel.toggleAmenity(ListingAmenity.WIFI)
        viewModel.toggleAmenity(ListingAmenity.POOL)
        viewModel.toggleAmenity(ListingAmenity.POOL)
        viewModel.onSortSelected(PublicListingSort.PRICE_ASC)

        assertTrue(viewModel.uiState.value.hasActiveFilters)
        assertEquals(7, viewModel.uiState.value.activeFilterCount)
        assertTrue(viewModel.uiState.value.canClearFilters)

        viewModel.applySearch()
        advanceUntilIdle()

        val expectedFiltered = ListingSearchQuery(
            query = "San Francisco",
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            guests = 2,
            minPriceCents = 8050L,
            maxPriceCents = 25000L,
            propertyType = PropertyType.STUDIO,
            amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN),
            sort = PublicListingSort.PRICE_ASC
        )
        assertEquals(expectedFiltered, repository.searchQueries[1])
        assertEquals(expectedFiltered, viewModel.uiState.value.appliedQuery)
        assertEquals(listOf(filteredListing), viewModel.uiState.value.listings)
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/$secondListingId.jpg",
            viewModel.resolveCoverUrl(filteredListing)
        )

        viewModel.clearFilters()
        advanceUntilIdle()
        val clearedState = viewModel.uiState.value
        assertEquals("", clearedState.queryText)
        assertEquals("", clearedState.checkInInput)
        assertEquals("", clearedState.checkOutInput)
        assertNull(clearedState.guestsCount)
        assertEquals("", clearedState.minPriceInput)
        assertEquals("", clearedState.maxPriceInput)
        assertNull(clearedState.selectedPropertyType)
        assertTrue(clearedState.selectedAmenities.isEmpty())
        assertEquals(PublicListingSort.NEWEST, clearedState.sort)
        assertFalse(clearedState.hasActiveFilters)
        assertFalse(clearedState.canClearFilters)
        assertEquals(ListingSearchQuery(), repository.searchQueries[2])
        assertEquals(2, clearedState.listings.size)
    }

    @Test
    fun `search validates date pairs, price bounds, and guest limits without calling repository`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeExploreRepository()
        val viewModel = SearchViewModel(repository = repository, dispatcher = dispatcher)

        // Single date without checkout fails validation.
        viewModel.onCheckInChanged("2027-06-10")
        viewModel.applySearch()
        assertEquals(SearchViewModel.BOTH_DATES_REQUIRED_MESSAGE, viewModel.uiState.value.validationError)
        assertTrue(repository.searchQueries.isEmpty())

        // Reversed dates fail validation.
        viewModel.onCheckOutChanged("2027-06-09")
        viewModel.applySearch()
        assertEquals(SearchViewModel.CHECK_OUT_AFTER_CHECK_IN_MESSAGE, viewModel.uiState.value.validationError)
        assertTrue(repository.searchQueries.isEmpty())

        // Stay exceeding 365 nights fails validation.
        viewModel.onCheckOutChanged("2028-06-11")
        viewModel.applySearch()
        assertTrue(viewModel.uiState.value.validationError?.contains("365") == true)
        assertTrue(repository.searchQueries.isEmpty())

        // Clear dates, then verify invalid price and min > max price.
        viewModel.onCheckInChanged("")
        viewModel.onCheckOutChanged("")
        viewModel.onMinPriceChanged("12.345")
        viewModel.applySearch()
        assertEquals(SearchViewModel.INVALID_MIN_PRICE_MESSAGE, viewModel.uiState.value.validationError)

        viewModel.onMinPriceChanged("250")
        viewModel.onMaxPriceChanged("100")
        viewModel.applySearch()
        assertEquals(SearchViewModel.MIN_EXCEEDS_MAX_PRICE_MESSAGE, viewModel.uiState.value.validationError)

        // Guests out of bounds fails validation.
        viewModel.onMinPriceChanged("")
        viewModel.onMaxPriceChanged("")
        viewModel.onGuestsChanged(0)
        viewModel.applySearch()
        assertTrue(viewModel.uiState.value.validationError?.contains("Guests") == true)
        assertTrue(repository.searchQueries.isEmpty())
    }

    @Test
    fun `search handles network errors with retry and non-retryable 400 api errors`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val listing = sampleSummary(id = listingId, title = "Sunny Marina Loft", nightlyPriceCents = 12000L)
        val repository = FakeExploreRepository(
            searchResponses = ArrayDeque(
                listOf(
                    ExploreResult.NetworkError,
                    ExploreResult.Success(listOf(listing)),
                    ExploreResult.ApiError(
                        statusCode = 400,
                        code = "VALIDATION_ERROR",
                        message = "Invalid search filter."
                    )
                )
            )
        )
        val viewModel = SearchViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.onQueryChanged("Marina")
        viewModel.applySearch()
        advanceUntilIdle()

        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertEquals(SearchViewModel.NETWORK_ERROR_MESSAGE, viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.hasLoaded)

        viewModel.retryLastAction()
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.isNetworkError)
        assertFalse(viewModel.uiState.value.canRetry)
        assertNull(viewModel.uiState.value.bannerError)
        assertTrue(viewModel.uiState.value.hasLoaded)
        assertEquals(listOf(listing), viewModel.uiState.value.listings)
        assertEquals(2, repository.searchQueries.size)
        assertEquals("Marina", repository.searchQueries[1].query)

        // 400 ApiError is not retryable.
        viewModel.applySearch()
        advanceUntilIdle()
        assertEquals("Invalid search filter.", viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)
        viewModel.retryLastAction()
        advanceUntilIdle()
        assertEquals(3, repository.searchQueries.size)
    }

    @Test
    fun `new search cancels previous in-flight search so stale results never overwrite newer results`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val firstGate = CompletableDeferred<ExploreResult<List<PublicListingSummary>>>()
        val secondGate = CompletableDeferred<ExploreResult<List<PublicListingSummary>>>()
        val staleListing = sampleSummary(id = listingId, title = "Stale Result", nightlyPriceCents = 10000L)
        val freshListing = sampleSummary(id = secondListingId, title = "Fresh Result", nightlyPriceCents = 18000L)
        val repository = FakeExploreRepository(
            pendingSearchGates = ArrayDeque(listOf(firstGate, secondGate))
        )
        val viewModel = SearchViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.onQueryChanged("Old")
        viewModel.applySearch()
        runCurrent()
        assertTrue(viewModel.uiState.value.isLoading)

        viewModel.onQueryChanged("New")
        viewModel.applySearch()
        runCurrent()
        assertTrue(viewModel.uiState.value.isLoading)

        // Second request finishes first, then first request resolves later and must be ignored.
        secondGate.complete(ExploreResult.Success(listOf(freshListing)))
        advanceUntilIdle()
        firstGate.complete(ExploreResult.Success(listOf(staleListing)))
        advanceUntilIdle()

        assertFalse(viewModel.uiState.value.isLoading)
        assertEquals(listOf(freshListing), viewModel.uiState.value.listings)
        assertEquals("New", viewModel.uiState.value.appliedQuery.query)
    }

    @Test
    fun `detail loads listing, keeps currentMonth synced on month error, and retries target month`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val detail = sampleDetail()
        val mayPayload = PublicListingDetailPayload(
            listing = detail,
            calendar = PublicListingCalendarMonth(month = "2027-05", unavailableDates = listOf("2027-05-12"))
        )
        val junePayload = PublicListingDetailPayload(
            listing = detail,
            calendar = PublicListingCalendarMonth(
                month = "2027-06",
                unavailableDates = listOf("2027-06-14", "2027-06-15")
            )
        )
        val repository = FakeExploreRepository(
            detailResponses = ArrayDeque(
                listOf(
                    ExploreResult.Success(mayPayload),
                    ExploreResult.NetworkError,
                    ExploreResult.Success(junePayload),
                    ExploreResult.Success(mayPayload)
                )
            )
        )
        val viewModel = ListingDetailViewModel(
            listingId = listingId,
            repository = repository,
            dispatcher = dispatcher,
            clock = fixedClock
        )

        assertEquals("2027-05", viewModel.uiState.value.currentMonth)
        assertTrue(viewModel.uiState.value.calendarGridCells.isEmpty())

        viewModel.loadDetail()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.hasLoadedDetail)
        assertEquals("2027-05", viewModel.uiState.value.currentMonth)
        assertEquals("May 2027", viewModel.uiState.value.monthHeading)
        assertEquals(listOf("2027-05-12"), viewModel.uiState.value.unavailableDates)
        assertEquals(42, viewModel.uiState.value.calendarGridCells.size)
        assertEquals(
            "http://10.0.2.2:23313/uploads/avatars/jordan.jpg",
            viewModel.resolveHostAvatarUrl()
        )

        // Switching to June fails offline: currentMonth stays on May while Retry reloads June.
        viewModel.goToNextMonth()
        advanceUntilIdle()
        assertEquals("2027-05", viewModel.uiState.value.currentMonth)
        assertEquals(listOf("2027-05-12"), viewModel.uiState.value.unavailableDates)
        assertTrue(viewModel.uiState.value.isDetailNetworkError)
        assertTrue(viewModel.uiState.value.canRetryDetail)

        viewModel.retryDetail()
        advanceUntilIdle()
        assertEquals("2027-06", viewModel.uiState.value.currentMonth)
        assertEquals("June 2027", viewModel.uiState.value.monthHeading)
        assertEquals(listOf("2027-06-14", "2027-06-15"), viewModel.uiState.value.unavailableDates)
        assertFalse(viewModel.uiState.value.isDetailNetworkError)
        assertNull(viewModel.uiState.value.detailError)

        viewModel.goToPreviousMonth()
        advanceUntilIdle()
        assertEquals("2027-05", viewModel.uiState.value.currentMonth)
        assertEquals(listOf("2027-05", "2027-06", "2027-06", "2027-05"), repository.detailMonths)
    }

    @Test
    fun `detail infers month from check-in, loads prefilled quote, and handles reasons and retry`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val detail = sampleDetail()
        val julyPayload = PublicListingDetailPayload(
            listing = detail,
            calendar = PublicListingCalendarMonth(month = "2027-07", unavailableDates = listOf("2027-07-11"))
        )
        val availableQuote = ListingQuote(
            listingId = listingId,
            checkIn = "2027-07-10",
            checkOut = "2027-07-13",
            guests = 2,
            nights = 3,
            nightlyPriceCents = 12000L,
            subtotalCents = 36000L,
            cleaningFeeCents = 4500L,
            totalPriceCents = 40500L,
            available = true,
            unavailableDates = emptyList(),
            reasons = emptyList()
        )
        val unavailableQuote = ListingQuote(
            listingId = listingId,
            checkIn = "2027-07-10",
            checkOut = "2027-07-11",
            guests = 6,
            nights = 1,
            nightlyPriceCents = 12000L,
            subtotalCents = 12000L,
            cleaningFeeCents = 4500L,
            totalPriceCents = 16500L,
            available = false,
            unavailableDates = listOf("2027-07-10"),
            reasons = listOf(
                QuoteValidationReason(
                    code = QuoteReasonCode.DATES_UNAVAILABLE,
                    message = "Selected dates include unavailable nights."
                ),
                QuoteValidationReason(
                    code = QuoteReasonCode.BELOW_MIN_NIGHTS,
                    message = "Minimum stay is 2 nights."
                ),
                QuoteValidationReason(
                    code = QuoteReasonCode.EXCEEDS_MAX_GUESTS,
                    message = "Maximum guest capacity is 4."
                )
            )
        )
        val repository = FakeExploreRepository(
            detailResponses = ArrayDeque(listOf(ExploreResult.Success(julyPayload))),
            quoteResponses = ArrayDeque(
                listOf(
                    ExploreResult.Success(availableQuote),
                    ExploreResult.NetworkError,
                    ExploreResult.Success(unavailableQuote)
                )
            )
        )
        val viewModel = ListingDetailViewModel(
            listingId = listingId,
            repository = repository,
            initialCheckIn = "2027-07-10",
            initialCheckOut = "2027-07-13",
            initialGuests = 2,
            dispatcher = dispatcher,
            clock = fixedClock
        )

        assertEquals("2027-07", viewModel.uiState.value.currentMonth)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        assertEquals(availableQuote, viewModel.uiState.value.quote)
        assertEquals(listOf("2027-07"), repository.detailMonths)
        assertEquals(listOf(Triple("2027-07-10", "2027-07-13", 2)), repository.quoteCalls)

        // Updating inputs clears stale quote until refreshed.
        viewModel.onCheckOutChanged("2027-07-11")
        viewModel.onGuestsChanged(6)
        assertNull(viewModel.uiState.value.quote)

        // Quote network error can be retried independently.
        viewModel.refreshQuote()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isQuoteNetworkError)
        assertTrue(viewModel.uiState.value.canRetryQuote)
        assertNull(viewModel.uiState.value.quote)

        viewModel.retryQuote()
        advanceUntilIdle()
        val quote = requireNotNull(viewModel.uiState.value.quote) { "Expected quote after retry." }
        assertFalse(quote.available)
        assertEquals(
            listOf(
                QuoteReasonCode.DATES_UNAVAILABLE,
                QuoteReasonCode.BELOW_MIN_NIGHTS,
                QuoteReasonCode.EXCEEDS_MAX_GUESTS
            ),
            quote.reasons.map { it.code }
        )
        assertFalse(viewModel.uiState.value.isQuoteNetworkError)
        assertFalse(viewModel.uiState.value.canRetryQuote)
    }

    @Test
    fun `detail validates quote inputs locally and marks listing not found on 404 without retry`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeExploreRepository(
            detailResponses = ArrayDeque(listOf(ExploreResult.NotFound))
        )
        val viewModel = ListingDetailViewModel(
            listingId = listingId,
            repository = repository,
            initialMonth = "2027-06",
            dispatcher = dispatcher,
            clock = fixedClock
        )

        viewModel.loadDetail()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isNotFound)
        assertFalse(viewModel.uiState.value.canRetryDetail)
        assertEquals(ListingDetailViewModel.NOT_FOUND_MESSAGE, viewModel.uiState.value.detailError)
        assertNull(viewModel.uiState.value.listing)

        // Retry on 404 is a no-op.
        viewModel.retryDetail()
        advanceUntilIdle()
        assertEquals(1, repository.detailMonths.size)

        // Local quote validation blocks invalid dates and out-of-range guest count.
        viewModel.refreshQuote()
        assertEquals(ListingDetailViewModel.BOTH_DATES_REQUIRED_MESSAGE, viewModel.uiState.value.quoteValidationError)

        viewModel.onCheckInChanged("2027-06-15")
        viewModel.onCheckOutChanged("2027-06-12")
        viewModel.refreshQuote()
        assertEquals(
            ListingDetailViewModel.CHECK_OUT_AFTER_CHECK_IN_MESSAGE,
            viewModel.uiState.value.quoteValidationError
        )

        viewModel.onCheckOutChanged("2027-06-18")
        viewModel.onGuestsChanged(0)
        viewModel.refreshQuote()
        assertTrue(viewModel.uiState.value.quoteValidationError?.contains("Guests") == true)
        assertTrue(repository.quoteCalls.isEmpty())
    }

    @Test
    fun `quote refresh and calendar month switch run on independent jobs without cancelling each other`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val detail = sampleDetail()
        val mayPayload = PublicListingDetailPayload(
            listing = detail,
            calendar = PublicListingCalendarMonth(month = "2027-05", unavailableDates = emptyList())
        )
        val junePayload = PublicListingDetailPayload(
            listing = detail,
            calendar = PublicListingCalendarMonth(month = "2027-06", unavailableDates = listOf("2027-06-20"))
        )
        val quoteResult = ListingQuote(
            listingId = listingId,
            checkIn = "2027-05-10",
            checkOut = "2027-05-13",
            guests = 2,
            nights = 3,
            nightlyPriceCents = 12000L,
            subtotalCents = 36000L,
            cleaningFeeCents = 4500L,
            totalPriceCents = 40500L,
            available = true,
            unavailableDates = emptyList(),
            reasons = emptyList()
        )
        val monthSwitchGate = CompletableDeferred<ExploreResult<PublicListingDetailPayload>>()
        val quoteGate = CompletableDeferred<ExploreResult<ListingQuote>>()
        val repository = FakeExploreRepository(
            detailResponses = ArrayDeque(listOf(ExploreResult.Success(mayPayload))),
            pendingDetailGates = ArrayDeque(listOf(monthSwitchGate)),
            pendingQuoteGates = ArrayDeque(listOf(quoteGate))
        )
        val viewModel = ListingDetailViewModel(
            listingId = listingId,
            repository = repository,
            initialMonth = "2027-05",
            dispatcher = dispatcher,
            clock = fixedClock
        )

        viewModel.loadDetail()
        advanceUntilIdle()
        assertEquals("2027-05", viewModel.uiState.value.currentMonth)

        // Start a month switch and a quote refresh concurrently.
        viewModel.goToNextMonth()
        runCurrent()
        assertTrue(viewModel.uiState.value.isLoadingMonth)

        viewModel.onCheckInChanged("2027-05-10")
        viewModel.onCheckOutChanged("2027-05-13")
        viewModel.onGuestsChanged(2)
        viewModel.refreshQuote()
        runCurrent()
        assertTrue(viewModel.uiState.value.isLoadingMonth)
        assertTrue(viewModel.uiState.value.isLoadingQuote)

        quoteGate.complete(ExploreResult.Success(quoteResult))
        advanceUntilIdle()
        assertEquals(quoteResult, viewModel.uiState.value.quote)
        assertFalse(viewModel.uiState.value.isLoadingQuote)
        assertTrue(viewModel.uiState.value.isLoadingMonth)

        monthSwitchGate.complete(ExploreResult.Success(junePayload))
        advanceUntilIdle()
        assertEquals("2027-06", viewModel.uiState.value.currentMonth)
        assertEquals(listOf("2027-06-20"), viewModel.uiState.value.unavailableDates)
        assertFalse(viewModel.uiState.value.isLoadingMonth)
        assertEquals(quoteResult, viewModel.uiState.value.quote)
    }

    @Test
    fun `loadInitialIfNeeded preserves quote error and quote 404 cancels in-flight month load`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val detail = sampleDetail()
        val mayPayload = PublicListingDetailPayload(
            listing = detail,
            calendar = PublicListingCalendarMonth(month = "2027-05", unavailableDates = emptyList())
        )
        val junePayload = PublicListingDetailPayload(
            listing = detail,
            calendar = PublicListingCalendarMonth(month = "2027-06", unavailableDates = emptyList())
        )
        val monthGate = CompletableDeferred<ExploreResult<PublicListingDetailPayload>>()
        val repository = FakeExploreRepository(
            detailResponses = ArrayDeque(listOf(ExploreResult.Success(mayPayload))),
            quoteResponses = ArrayDeque(listOf(ExploreResult.NetworkError, ExploreResult.NotFound)),
            pendingDetailGates = ArrayDeque(listOf(monthGate))
        )
        val viewModel = ListingDetailViewModel(
            listingId = listingId,
            repository = repository,
            initialCheckIn = "2027-05-10",
            initialCheckOut = "2027-05-13",
            initialGuests = 2,
            dispatcher = dispatcher,
            clock = fixedClock
        )

        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isQuoteNetworkError)
        assertEquals(1, repository.quoteCalls.size)

        // Calling loadInitialIfNeeded again must not overwrite or silently retry an errored quote.
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(1, repository.quoteCalls.size)
        assertTrue(viewModel.uiState.value.isQuoteNetworkError)

        // A 404 on quote cancels a concurrent month switch so isNotFound remains terminal.
        viewModel.goToNextMonth()
        runCurrent()
        assertTrue(viewModel.uiState.value.isLoadingMonth)

        viewModel.retryQuote()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isNotFound)
        assertFalse(viewModel.uiState.value.isLoadingMonth)

        monthGate.complete(ExploreResult.Success(junePayload))
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isNotFound)
        assertEquals("2027-05", viewModel.uiState.value.currentMonth)
    }

    private fun sampleSummary(id: String, title: String, nightlyPriceCents: Long): PublicListingSummary =
        PublicListingSummary(
            id = id,
            hostId = hostId,
            title = title,
            description = "Bright loft overlooking the bay.",
            propertyType = PropertyType.APARTMENT,
            city = "San Francisco",
            neighborhood = "Marina",
            houseRules = "No smoking indoors.",
            maxGuests = 4,
            bedrooms = 2,
            beds = 2,
            bathrooms = 1.5,
            amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN),
            nightlyPriceCents = nightlyPriceCents,
            cleaningFeeCents = 4500L,
            minNights = 2,
            cancellationPolicy = CancellationPolicy.MODERATE,
            status = ListingStatus.PUBLISHED,
            avgRating = 4.9,
            reviewCount = 14,
            photos = listOf(
                ListingPhoto(
                    id = "photo-$id",
                    listingId = id,
                    url = "/uploads/listings/$id.jpg",
                    sortOrder = 0,
                    createdAt = "2027-05-01T00:00:00Z"
                )
            ),
            createdAt = "2027-05-01T00:00:00Z",
            updatedAt = "2027-05-01T00:00:00Z"
        )

    private fun sampleDetail(): PublicListingDetail = PublicListingDetail(
        id = listingId,
        hostId = hostId,
        title = "Sunny Marina Loft",
        description = "Bright loft overlooking the bay.",
        propertyType = PropertyType.APARTMENT,
        city = "San Francisco",
        neighborhood = "Marina",
        houseRules = "No smoking indoors.",
        maxGuests = 4,
        bedrooms = 2,
        beds = 2,
        bathrooms = 1.5,
        amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN),
        nightlyPriceCents = 12000L,
        cleaningFeeCents = 4500L,
        minNights = 2,
        cancellationPolicy = CancellationPolicy.MODERATE,
        status = ListingStatus.PUBLISHED,
        avgRating = 4.9,
        reviewCount = 14,
        photos = listOf(
            ListingPhoto(
                id = "photo-1",
                listingId = listingId,
                url = "/uploads/listings/photo-1.jpg",
                sortOrder = 0,
                createdAt = "2027-05-01T00:00:00Z"
            )
        ),
        createdAt = "2027-05-01T00:00:00Z",
        updatedAt = "2027-05-01T00:00:00Z",
        host = PublicListingHost(
            id = hostId,
            fullName = "Jordan Rivera",
            avatarUrl = "/uploads/avatars/jordan.jpg"
        )
    )

    private class FakeExploreRepository(
        private val searchResponses: ArrayDeque<ExploreResult<List<PublicListingSummary>>> = ArrayDeque(),
        private val detailResponses: ArrayDeque<ExploreResult<PublicListingDetailPayload>> = ArrayDeque(),
        private val quoteResponses: ArrayDeque<ExploreResult<ListingQuote>> = ArrayDeque(),
        private val pendingSearchGates: ArrayDeque<CompletableDeferred<ExploreResult<List<PublicListingSummary>>>> =
            ArrayDeque(),
        private val pendingDetailGates: ArrayDeque<CompletableDeferred<ExploreResult<PublicListingDetailPayload>>> =
            ArrayDeque(),
        private val pendingQuoteGates: ArrayDeque<CompletableDeferred<ExploreResult<ListingQuote>>> = ArrayDeque()
    ) : ExploreRepository {
        val searchQueries = mutableListOf<ListingSearchQuery>()
        val detailMonths = mutableListOf<String?>()
        val quoteCalls = mutableListOf<Triple<String, String, Int>>()

        override suspend fun searchListings(query: ListingSearchQuery): ExploreResult<List<PublicListingSummary>> {
            searchQueries.add(query)
            pendingSearchGates.removeFirstOrNull()?.let { return it.await() }
            return searchResponses.removeFirstOrNull() ?: ExploreResult.NetworkError
        }

        override suspend fun fetchListingDetail(
            listingId: String,
            month: String?
        ): ExploreResult<PublicListingDetailPayload> {
            detailMonths.add(month)
            detailResponses.removeFirstOrNull()?.let { return it }
            pendingDetailGates.removeFirstOrNull()?.let { return it.await() }
            return ExploreResult.NetworkError
        }

        override suspend fun fetchListingQuote(
            listingId: String,
            checkIn: String,
            checkOut: String,
            guests: Int
        ): ExploreResult<ListingQuote> {
            quoteCalls.add(Triple(checkIn, checkOut, guests))
            quoteResponses.removeFirstOrNull()?.let { return it }
            pendingQuoteGates.removeFirstOrNull()?.let { return it.await() }
            return ExploreResult.NetworkError
        }

        override fun resolveMediaUrl(path: String?): String? {
            if (path.isNullOrBlank()) {
                return null
            }
            return "http://10.0.2.2:23313$path"
        }
    }
}
