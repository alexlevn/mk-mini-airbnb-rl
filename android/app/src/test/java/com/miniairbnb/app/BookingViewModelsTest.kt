package com.miniairbnb.app

import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.BookingStatusGroup
import com.miniairbnb.app.domain.CancelBookingPreview
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.CreateBookingRequest
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.domain.GuestBookingSummary
import com.miniairbnb.app.domain.MAX_GUEST_NOTE_LENGTH
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.resolveMediaUrl as resolveDomainMediaUrl
import com.miniairbnb.app.ui.trips.BookingRequestViewModel
import com.miniairbnb.app.ui.trips.TripDetailViewModel
import com.miniairbnb.app.ui.trips.TripsViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class BookingViewModelsTest {
    private val bookingId = "330e8400-e29b-41d4-a716-446655440001"
    private val secondBookingId = "330e8400-e29b-41d4-a716-446655440002"
    private val listingId = "110e8400-e29b-41d4-a716-446655440001"
    private val guestId = "440e8400-e29b-41d4-a716-446655440001"
    private val hostId = "550e8400-e29b-41d4-a716-446655440000"

    @Test
    fun `booking request validates guest note length, dates, and guests without calling repository`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeBookingRepository()
        val viewModel = BookingRequestViewModel(repository = repository, dispatcher = dispatcher)

        // Note over 500 trimmed characters fails client validation.
        viewModel.onGuestNoteChanged("a".repeat(MAX_GUEST_NOTE_LENGTH + 1))
        viewModel.submitBookingRequest(
            listingId = listingId,
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            guestsCount = 2
        )
        assertTrue(viewModel.uiState.value.validationError?.contains("$MAX_GUEST_NOTE_LENGTH") == true)
        assertTrue(repository.createRequests.isEmpty())

        // Editing guest note clears prior validation error.
        viewModel.onGuestNoteChanged("Looking forward to our stay!")
        assertNull(viewModel.uiState.value.validationError)

        // Reversed dates fail validation.
        viewModel.submitBookingRequest(
            listingId = listingId,
            checkIn = "2027-06-13",
            checkOut = "2027-06-10",
            guestsCount = 2
        )
        assertEquals(
            BookingRequestViewModel.CHECK_OUT_AFTER_CHECK_IN_MESSAGE,
            viewModel.uiState.value.validationError
        )
        assertTrue(repository.createRequests.isEmpty())

        // Stay over 365 nights fails validation.
        viewModel.submitBookingRequest(
            listingId = listingId,
            checkIn = "2027-06-10",
            checkOut = "2028-06-11",
            guestsCount = 2
        )
        assertTrue(viewModel.uiState.value.validationError?.contains("365") == true)
        assertTrue(repository.createRequests.isEmpty())

        // Guests count out of bounds fails validation.
        viewModel.submitBookingRequest(
            listingId = listingId,
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            guestsCount = 0
        )
        assertTrue(viewModel.uiState.value.validationError?.contains("1") == true)
        assertTrue(repository.createRequests.isEmpty())

        // Blank listing id fails validation.
        viewModel.submitBookingRequest(
            listingId = "   ",
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            guestsCount = 2
        )
        assertEquals(
            BookingRequestViewModel.MISSING_LISTING_ID_MESSAGE,
            viewModel.uiState.value.validationError
        )
        assertTrue(repository.createRequests.isEmpty())
    }

    @Test
    fun `booking request succeeds with trimmed note, prevents duplicate submits, and consumes created booking`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val deferred = CompletableDeferred<BookingResult<GuestBookingDetail>>()
            val created = sampleDetail(id = bookingId, guestNote = "Arriving around 6 PM.")
            val repository = FakeBookingRepository(
                onCreateBookingRequest = { deferred.await() }
            )
            val viewModel = BookingRequestViewModel(repository = repository, dispatcher = dispatcher)

            viewModel.onGuestNoteChanged("  Arriving around 6 PM.  ")
            viewModel.submitBookingRequest(
                listingId = listingId,
                checkIn = "2027-06-10",
                checkOut = "2027-06-13",
                guestsCount = 2
            )
            runCurrent()

            assertTrue(viewModel.uiState.value.isSubmitting)
            assertEquals(1, repository.createRequests.size)
            assertEquals(
                CreateBookingRequest(
                    listingId = listingId,
                    checkIn = "2027-06-10",
                    checkOut = "2027-06-13",
                    guestsCount = 2,
                    guestNote = "Arriving around 6 PM."
                ),
                repository.createRequests.single()
            )

            // Duplicate tap and retry while submitting must be ignored.
            viewModel.submitBookingRequest(
                listingId = listingId,
                checkIn = "2027-06-10",
                checkOut = "2027-06-13",
                guestsCount = 2
            )
            viewModel.retryLastAction()
            runCurrent()
            assertEquals(1, repository.createRequests.size)

            deferred.complete(BookingResult.Success(created))
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isSubmitting)
            assertEquals(created, state.createdBooking)
            assertNull(state.submitError)
            assertNull(state.validationError)
            assertFalse(state.canRetry)
            assertTrue(state.unavailableDates.isEmpty())

            viewModel.consumeCreatedBooking()
            assertNull(viewModel.uiState.value.createdBooking)
        }

    @Test
    fun `booking request maps 403 self-booking and 409 unavailable dates without retry`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeBookingRepository(
            createResponses = ArrayDeque(
                listOf(
                    BookingResult.Forbidden(
                        message = "Hosts cannot book their own listing.",
                        code = BookingRequestViewModel.SELF_BOOKING_ERROR_CODE
                    ),
                    BookingResult.Conflict(
                        message = "Selected dates are not available.",
                        unavailableDates = listOf("2027-06-11", "2027-06-12")
                    )
                )
            )
        )
        val viewModel = BookingRequestViewModel(repository = repository, dispatcher = dispatcher)

        // Blank note is normalized to null.
        viewModel.onGuestNoteChanged("   ")
        viewModel.submitBookingRequest(
            listingId = listingId,
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            guestsCount = 2
        )
        advanceUntilIdle()

        assertNull(repository.createRequests[0].guestNote)
        val forbiddenState = viewModel.uiState.value
        assertEquals("Hosts cannot book their own listing.", forbiddenState.submitError)
        assertFalse(forbiddenState.isNetworkError)
        assertFalse(forbiddenState.canRetry)
        assertTrue(forbiddenState.unavailableDates.isEmpty())

        viewModel.submitBookingRequest(
            listingId = listingId,
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            guestsCount = 2
        )
        advanceUntilIdle()

        val conflictState = viewModel.uiState.value
        assertEquals("Selected dates are not available.", conflictState.submitError)
        assertEquals(listOf("2027-06-11", "2027-06-12"), conflictState.unavailableDates)
        assertFalse(conflictState.isNetworkError)
        assertFalse(conflictState.canRetry)

        viewModel.clearErrors()
        assertNull(viewModel.uiState.value.submitError)
        assertTrue(viewModel.uiState.value.unavailableDates.isEmpty())
    }

    @Test
    fun `booking request handles network failure with retry and non-retryable 4xx api error`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val created = sampleDetail(id = bookingId)
        val repository = FakeBookingRepository(
            createResponses = ArrayDeque(
                listOf(
                    BookingResult.NetworkError(),
                    BookingResult.Success(created),
                    BookingResult.ApiError(
                        code = "BELOW_MIN_NIGHTS",
                        message = "Minimum stay is 3 nights."
                    )
                )
            )
        )
        val viewModel = BookingRequestViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.onGuestNoteChanged("Early check-in if possible")
        viewModel.submitBookingRequest(
            listingId = listingId,
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            guestsCount = 2
        )
        advanceUntilIdle()

        val offlineState = viewModel.uiState.value
        assertTrue(offlineState.isNetworkError)
        assertTrue(offlineState.canRetry)
        assertEquals(BookingRequestViewModel.NETWORK_ERROR_MESSAGE, offlineState.submitError)

        viewModel.retryLastAction()
        advanceUntilIdle()

        assertEquals(2, repository.createRequests.size)
        assertEquals(repository.createRequests[0], repository.createRequests[1])
        assertEquals(created, viewModel.uiState.value.createdBooking)
        assertFalse(viewModel.uiState.value.isNetworkError)
        assertFalse(viewModel.uiState.value.canRetry)

        viewModel.submitBookingRequest(
            listingId = listingId,
            checkIn = "2027-06-10",
            checkOut = "2027-06-11",
            guestsCount = 2
        )
        advanceUntilIdle()

        val apiErrorState = viewModel.uiState.value
        assertEquals("Minimum stay is 3 nights.", apiErrorState.submitError)
        assertFalse(apiErrorState.isNetworkError)
        assertFalse(apiErrorState.canRetry)
    }

    @Test
    fun `trips loads empty and populated lists, refreshes, prepends or updates, and resolves media urls`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val olderTrip = sampleSummary(id = secondBookingId, title = "Harbor Studio")
        val latestTrip = sampleDetail(id = bookingId, title = "Sunny Marina Loft", status = BookingStatus.PENDING)
        val updatedLatestTrip = latestTrip.copy(status = BookingStatus.CONFIRMED)
        val repository = FakeBookingRepository(
            tripsResponses = ArrayDeque(
                listOf(
                    BookingResult.Success(emptyList()),
                    BookingResult.Success(listOf(olderTrip))
                )
            )
        )
        val viewModel = TripsViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        assertTrue(viewModel.uiState.value.hasLoaded)
        assertTrue(viewModel.uiState.value.trips.isEmpty())
        assertFalse(viewModel.uiState.value.isLoading)
        assertEquals(1, repository.tripsCallCount)

        // Second loadInitialIfNeeded is a no-op once loaded.
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(1, repository.tripsCallCount)

        viewModel.refresh()
        advanceUntilIdle()
        assertEquals(listOf(olderTrip), viewModel.uiState.value.trips)
        assertFalse(viewModel.uiState.value.isRefreshing)
        assertEquals(2, repository.tripsCallCount)

        // Prepending a newly created booking places it at index 0.
        viewModel.prependOrUpdate(latestTrip)
        assertEquals(listOf(latestTrip.toSummary(), olderTrip), viewModel.uiState.value.trips)

        // Updating an existing booking replaces it in place without duplicating.
        viewModel.prependOrUpdate(updatedLatestTrip)
        assertEquals(listOf(updatedLatestTrip.toSummary(), olderTrip), viewModel.uiState.value.trips)
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/$listingId.jpg",
            viewModel.resolveMediaUrl("/uploads/listings/$listingId.jpg")
        )
    }

    @Test
    fun `trips ignores stale earlier responses and recovers from network error via retry`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val firstDeferred = CompletableDeferred<BookingResult<List<GuestBookingSummary>>>()
        val secondDeferred = CompletableDeferred<BookingResult<List<GuestBookingSummary>>>()
        val staleTrip = sampleSummary(id = secondBookingId, title = "Stale Trip")
        val freshTrip = sampleSummary(id = bookingId, title = "Fresh Trip")
        var callIndex = 0
        val repository = FakeBookingRepository(
            onFetchGuestTrips = {
                when (callIndex++) {
                    0 -> firstDeferred.await()
                    1 -> secondDeferred.await()
                    2 -> BookingResult.NetworkError()
                    else -> BookingResult.Success(listOf(freshTrip))
                }
            }
        )
        val viewModel = TripsViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.loadInitialIfNeeded()
        runCurrent()
        assertTrue(viewModel.uiState.value.isLoading)

        // Newer refresh supersedes the in-flight initial request.
        viewModel.refresh()
        runCurrent()

        secondDeferred.complete(BookingResult.Success(listOf(freshTrip)))
        advanceUntilIdle()
        assertEquals(listOf(freshTrip), viewModel.uiState.value.trips)
        assertTrue(viewModel.uiState.value.hasLoaded)

        // Late completion of the superseded request must not overwrite newer trips.
        firstDeferred.complete(BookingResult.Success(listOf(staleTrip)))
        advanceUntilIdle()
        assertEquals(listOf(freshTrip), viewModel.uiState.value.trips)

        // Refresh network failure keeps existing trips and enables retry.
        viewModel.refresh()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertEquals(listOf(freshTrip), viewModel.uiState.value.trips)

        viewModel.retry()
        advanceUntilIdle()
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.isNetworkError)
        assertFalse(viewModel.uiState.value.canRetry)
        assertEquals(listOf(freshTrip), viewModel.uiState.value.trips)
    }

    @Test
    fun `trips prepend cancels stale in-flight fetch and unauthorized disables retry`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val staleDeferred = CompletableDeferred<BookingResult<List<GuestBookingSummary>>>()
        val staleTrip = sampleSummary(id = secondBookingId, title = "Old Trip")
        val newlyCreated = sampleDetail(id = bookingId, title = "Just Booked Loft")
        var callIndex = 0
        val repository = FakeBookingRepository(
            onFetchGuestTrips = {
                when (callIndex++) {
                    0 -> staleDeferred.await()
                    else -> BookingResult.Unauthorized
                }
            }
        )
        val viewModel = TripsViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.loadInitialIfNeeded()
        runCurrent()
        assertTrue(viewModel.uiState.value.isLoading)

        // Prepending a just-created booking cancels the stale in-flight fetch without locking hasLoaded.
        viewModel.prependOrUpdate(newlyCreated)
        assertFalse(viewModel.uiState.value.isLoading)
        assertFalse(viewModel.uiState.value.hasLoaded)
        assertEquals(listOf(newlyCreated.toSummary()), viewModel.uiState.value.trips)

        staleDeferred.complete(BookingResult.Success(listOf(staleTrip)))
        advanceUntilIdle()
        assertEquals(listOf(newlyCreated.toSummary()), viewModel.uiState.value.trips)

        // Subsequent unauthorized fetch sets bannerError and disables retry.
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(TripsViewModel.UNAUTHORIZED_MESSAGE, viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)

        val callsBeforeRetry = repository.tripsCallCount
        viewModel.retry()
        advanceUntilIdle()
        assertEquals(callsBeforeRetry, repository.tripsCallCount)
        assertNotNull(TripsViewModel.factory(repository))
        assertNotNull(BookingRequestViewModel.factory(repository))
    }

    @Test
    fun `trip detail uses matching initial booking, ignores mismatched initial booking, and supports refresh`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val initial = sampleDetail(id = bookingId, guestNote = "Initial note")
            val refreshed = sampleDetail(id = bookingId, guestNote = "Updated note")
            val repository = FakeBookingRepository(
                detailResponses = ArrayDeque(
                    listOf(
                        BookingResult.Success(refreshed),
                        BookingResult.Success(initial)
                    )
                )
            )

            // Matching initial booking marks hasLoaded and skips initial fetch.
            val preloadedVm = TripDetailViewModel(
                bookingId = bookingId,
                repository = repository,
                initialBooking = initial,
                dispatcher = dispatcher
            )
            assertEquals(initial, preloadedVm.uiState.value.booking)
            assertTrue(preloadedVm.uiState.value.hasLoaded)

            preloadedVm.loadInitialIfNeeded()
            advanceUntilIdle()
            assertTrue(repository.detailRequestedIds.isEmpty())

            preloadedVm.refresh()
            advanceUntilIdle()
            assertEquals(listOf(bookingId), repository.detailRequestedIds)
            assertEquals(refreshed, preloadedVm.uiState.value.booking)
            assertFalse(preloadedVm.uiState.value.isRefreshing)

            // Mismatched initial booking is ignored and triggers remote fetch.
            val mismatchedVm = TripDetailViewModel(
                bookingId = bookingId,
                repository = repository,
                initialBooking = sampleDetail(id = secondBookingId),
                dispatcher = dispatcher
            )
            assertNull(mismatchedVm.uiState.value.booking)
            assertFalse(mismatchedVm.uiState.value.hasLoaded)

            mismatchedVm.loadInitialIfNeeded()
            advanceUntilIdle()
            assertEquals(initial, mismatchedVm.uiState.value.booking)
            assertTrue(mismatchedVm.uiState.value.hasLoaded)
            assertEquals(
                "http://10.0.2.2:23313/uploads/avatars/jordan.jpg",
                mismatchedVm.resolveMediaUrl("/uploads/avatars/jordan.jpg")
            )
        }

    @Test
    fun `trip detail handles 403 forbidden, 404 not found, and network error with retry`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val detail = sampleDetail(id = bookingId)
        val repository = FakeBookingRepository(
            detailResponses = ArrayDeque(
                listOf(
                    BookingResult.NetworkError(),
                    BookingResult.Success(detail),
                    BookingResult.Forbidden(message = "You do not have access to this booking."),
                    BookingResult.NotFound(message = "Booking not found.")
                )
            )
        )
        val viewModel = TripDetailViewModel(
            bookingId = bookingId,
            repository = repository,
            dispatcher = dispatcher
        )

        // Network failure enables retry and succeeds on retry.
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertNull(viewModel.uiState.value.booking)

        viewModel.retry()
        advanceUntilIdle()
        assertEquals(detail, viewModel.uiState.value.booking)
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.isNetworkError)
        assertFalse(viewModel.uiState.value.canRetry)

        // 403 Forbidden clears booking and disables retry.
        viewModel.refresh()
        advanceUntilIdle()
        val forbiddenState = viewModel.uiState.value
        assertTrue(forbiddenState.isForbidden)
        assertFalse(forbiddenState.isNotFound)
        assertNull(forbiddenState.booking)
        assertFalse(forbiddenState.canRetry)
        assertEquals("You do not have access to this booking.", forbiddenState.bannerError)

        val callsBeforeForbiddenRetry = repository.detailRequestedIds.size
        viewModel.retry()
        advanceUntilIdle()
        assertEquals(callsBeforeForbiddenRetry, repository.detailRequestedIds.size)

        // 404 NotFound clears booking and disables retry.
        viewModel.refresh()
        advanceUntilIdle()
        val notFoundState = viewModel.uiState.value
        assertTrue(notFoundState.isNotFound)
        assertFalse(notFoundState.isForbidden)
        assertNull(notFoundState.booking)
        assertFalse(notFoundState.canRetry)
        assertEquals("Booking not found.", notFoundState.bannerError)
        assertNotNull(TripDetailViewModel.factory(bookingId = bookingId, repository = repository))
    }

    @Test
    fun `trip detail keeps address locked when pending and unlocks address after refresh to confirmed`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val pendingDetail = sampleDetail(
            id = bookingId,
            status = BookingStatus.PENDING,
            confirmedAt = null,
            fullAddress = null,
            checkInInstructions = null
        )
        val confirmedDetail = sampleDetail(
            id = bookingId,
            status = BookingStatus.CONFIRMED,
            confirmedAt = "2027-06-08T16:00:00.000Z",
            fullAddress = "123 Marina Blvd, Apt 4B, San Francisco, CA",
            checkInInstructions = "Smart lock code 4829# on the front door."
        )
        val repository = FakeBookingRepository(
            detailResponses = ArrayDeque(
                listOf(
                    BookingResult.Success(pendingDetail),
                    BookingResult.Success(confirmedDetail)
                )
            )
        )
        val viewModel = TripDetailViewModel(
            bookingId = bookingId,
            repository = repository,
            dispatcher = dispatcher
        )

        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        val pendingBooking = requireNotNull(viewModel.uiState.value.booking)
        assertEquals(BookingStatus.PENDING, pendingBooking.status)
        assertFalse(pendingBooking.hasUnlockedAddress)
        assertNull(pendingBooking.fullAddress)
        assertNull(pendingBooking.checkInInstructions)

        viewModel.refresh()
        advanceUntilIdle()

        val confirmedBooking = requireNotNull(viewModel.uiState.value.booking)
        assertEquals(BookingStatus.CONFIRMED, confirmedBooking.status)
        assertTrue(confirmedBooking.hasUnlockedAddress)
        assertEquals("123 Marina Blvd, Apt 4B, San Francisco, CA", confirmedBooking.fullAddress)
        assertEquals("Smart lock code 4829# on the front door.", confirmedBooking.checkInInstructions)
        assertEquals("2027-06-08T16:00:00.000Z", confirmedBooking.confirmedAt)
    }

    private fun sampleListingSummary(title: String = "Sunny Marina Loft"): BookingListingSummary =
        BookingListingSummary(
            id = listingId,
            title = title,
            propertyType = PropertyType.APARTMENT,
            city = "San Francisco",
            neighborhood = "Marina",
            coverPhotoUrl = "/uploads/listings/$listingId.jpg"
        )

    private fun sampleHost(): PublicListingHost = PublicListingHost(
        id = hostId,
        fullName = "Jordan Rivera",
        avatarUrl = "/uploads/avatars/jordan.jpg"
    )

    private fun sampleSummary(
        id: String = bookingId,
        title: String = "Sunny Marina Loft",
        status: BookingStatus = BookingStatus.PENDING
    ): GuestBookingSummary = GuestBookingSummary(
        id = id,
        listingId = listingId,
        guestId = guestId,
        checkIn = "2027-06-10",
        checkOut = "2027-06-13",
        nights = 3,
        guestsCount = 2,
        nightlyPriceSnapshotCents = 12000L,
        cleaningFeeSnapshotCents = 4500L,
        totalPriceCents = 40500L,
        cancellationPolicySnapshot = CancellationPolicy.MODERATE,
        status = status,
        expiresAt = "2027-06-09T14:30:00.000Z",
        createdAt = "2027-06-08T14:30:00.000Z",
        listing = sampleListingSummary(title = title),
        host = sampleHost()
    )

    private fun sampleDetail(
        id: String = bookingId,
        title: String = "Sunny Marina Loft",
        status: BookingStatus = BookingStatus.PENDING,
        guestNote: String? = "Arriving around 6 PM.",
        confirmedAt: String? = null,
        fullAddress: String? = null,
        checkInInstructions: String? = null
    ): GuestBookingDetail = GuestBookingDetail(
        id = id,
        listingId = listingId,
        guestId = guestId,
        checkIn = "2027-06-10",
        checkOut = "2027-06-13",
        nights = 3,
        guestsCount = 2,
        nightlyPriceSnapshotCents = 12000L,
        cleaningFeeSnapshotCents = 4500L,
        totalPriceCents = 40500L,
        cancellationPolicySnapshot = CancellationPolicy.MODERATE,
        status = status,
        expiresAt = "2027-06-09T14:30:00.000Z",
        createdAt = "2027-06-08T14:30:00.000Z",
        listing = sampleListingSummary(title = title),
        host = sampleHost(),
        guestNote = guestNote,
        hostDeclineReason = null,
        cancelReason = null,
        cancelPenaltyType = null,
        cancelPenaltyCents = null,
        confirmedAt = confirmedAt,
        cancelledAt = null,
        updatedAt = "2027-06-08T14:30:00.000Z",
        fullAddress = fullAddress,
        checkInInstructions = checkInInstructions
    )

    private class FakeBookingRepository(
        private val createResponses: ArrayDeque<BookingResult<GuestBookingDetail>> = ArrayDeque(),
        private val tripsResponses: ArrayDeque<BookingResult<List<GuestBookingSummary>>> = ArrayDeque(),
        private val detailResponses: ArrayDeque<BookingResult<GuestBookingDetail>> = ArrayDeque(),
        private val onCreateBookingRequest: (suspend (CreateBookingRequest) -> BookingResult<GuestBookingDetail>)? =
            null,
        private val onFetchGuestTrips: (suspend () -> BookingResult<List<GuestBookingSummary>>)? = null,
        private val onFetchGuestBookingDetail: (suspend (String) -> BookingResult<GuestBookingDetail>)? = null,
        private val apiBaseUrl: String = "http://10.0.2.2:23313"
    ) : BookingRepository {
        val createRequests = mutableListOf<CreateBookingRequest>()
        val detailRequestedIds = mutableListOf<String>()
        var tripsCallCount = 0
            private set

        override fun resolveMediaUrl(path: String?): String? =
            path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

        override suspend fun createBookingRequest(request: CreateBookingRequest): BookingResult<GuestBookingDetail> {
            createRequests.add(request)
            onCreateBookingRequest?.let { return it(request) }
            return createResponses.removeFirstOrNull() ?: BookingResult.NetworkError()
        }

        override suspend fun fetchGuestTrips(group: BookingStatusGroup?): BookingResult<List<GuestBookingSummary>> {
            tripsCallCount += 1
            onFetchGuestTrips?.let { return it() }
            return tripsResponses.removeFirstOrNull() ?: BookingResult.Success(emptyList())
        }

        override suspend fun fetchGuestBookingDetail(bookingId: String): BookingResult<GuestBookingDetail> {
            detailRequestedIds.add(bookingId)
            onFetchGuestBookingDetail?.let { return it(bookingId) }
            return detailResponses.removeFirstOrNull() ?: BookingResult.NotFound()
        }

        override suspend fun fetchGuestBookingCancelPreview(bookingId: String): BookingResult<CancelBookingPreview> =
            BookingResult.NotFound()

        override suspend fun cancelGuestBooking(bookingId: String, reason: String?): BookingResult<GuestBookingDetail> =
            BookingResult.NetworkError()
    }
}
