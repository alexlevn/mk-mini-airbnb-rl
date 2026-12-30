package com.miniairbnb.app

import com.miniairbnb.app.data.HostBookingRepository
import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.BookingStatusGroup
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.ConfirmHostBookingOutcome
import com.miniairbnb.app.domain.HostBookingDetail
import com.miniairbnb.app.domain.MAX_CANCEL_REASON_LENGTH
import com.miniairbnb.app.domain.MAX_DECLINE_REASON_LENGTH
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.resolveMediaUrl as resolveDomainMediaUrl
import com.miniairbnb.app.ui.hostbookings.HostBookingsFilter
import com.miniairbnb.app.ui.hostbookings.HostBookingsViewModel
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
class HostBookingsViewModelTest {
    private val listingId = "110e8400-e29b-41d4-a716-446655440001"
    private val secondListingId = "110e8400-e29b-41d4-a716-446655440002"
    private val bookingAId = "330e8400-e29b-41d4-a716-446655440001"
    private val bookingBId = "330e8400-e29b-41d4-a716-446655440002"
    private val bookingCId = "330e8400-e29b-41d4-a716-446655440003"
    private val bookingDId = "330e8400-e29b-41d4-a716-446655440004"
    private val bookingEId = "330e8400-e29b-41d4-a716-446655440005"
    private val bookingFId = "330e8400-e29b-41d4-a716-446655440006"
    private val bookingGId = "330e8400-e29b-41d4-a716-446655440007"
    private val bookingHId = "330e8400-e29b-41d4-a716-446655440008"

    @Test
    fun `initial load populates counts, filters across five status groups, and detects overlapping pending ids`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val pendingOverlapA = sampleHostBooking(
                id = bookingAId,
                listingId = listingId,
                checkIn = "2027-07-10",
                checkOut = "2027-07-13",
                status = BookingStatus.PENDING
            )
            val pendingOverlapB = sampleHostBooking(
                id = bookingBId,
                listingId = listingId,
                checkIn = "2027-07-12",
                checkOut = "2027-07-15",
                status = BookingStatus.PENDING
            )
            val pendingTouching = sampleHostBooking(
                id = bookingCId,
                listingId = listingId,
                checkIn = "2027-07-15",
                checkOut = "2027-07-17",
                status = BookingStatus.PENDING
            )
            val pendingOtherListing = sampleHostBooking(
                id = bookingDId,
                listingId = secondListingId,
                checkIn = "2027-07-10",
                checkOut = "2027-07-13",
                status = BookingStatus.PENDING
            )
            val confirmedBooking = sampleHostBooking(
                id = bookingEId,
                listingId = listingId,
                checkIn = "2027-08-01",
                checkOut = "2027-08-04",
                status = BookingStatus.CONFIRMED,
                confirmedAt = "2027-06-09T10:00:00.000Z"
            )
            val completedBooking = sampleHostBooking(
                id = bookingFId,
                listingId = listingId,
                checkIn = "2026-05-01",
                checkOut = "2026-05-03",
                status = BookingStatus.COMPLETED,
                confirmedAt = "2026-04-01T10:00:00.000Z"
            )
            val expiredBooking = sampleHostBooking(
                id = bookingGId,
                listingId = listingId,
                checkIn = "2027-07-10",
                checkOut = "2027-07-12",
                status = BookingStatus.EXPIRED
            )
            val hostCancelledBooking = sampleHostBooking(
                id = bookingHId,
                listingId = listingId,
                checkIn = "2027-09-01",
                checkOut = "2027-09-03",
                status = BookingStatus.CANCELLED_BY_HOST
            )
            val allBookings = listOf(
                pendingOverlapA,
                pendingOverlapB,
                pendingTouching,
                pendingOtherListing,
                confirmedBooking,
                completedBooking,
                expiredBooking,
                hostCancelledBooking
            )
            val repository = FakeHostBookingRepository(
                listResponses = ArrayDeque(listOf(BookingResult.Success(allBookings)))
            )
            val viewModel = HostBookingsViewModel(repository = repository, dispatcher = dispatcher)

            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertTrue(state.hasLoaded)
            assertFalse(state.isLoading)
            assertEquals(allBookings, state.bookings)
            assertEquals(HostBookingsFilter.ALL, state.selectedFilter)
            assertEquals(8, state.filteredBookings.size)
            assertEquals(4, state.pendingCount)
            assertEquals(1, state.upcomingCount)
            assertEquals(1, state.completedCount)
            assertEquals(2, state.cancelledCount)
            assertEquals(setOf(bookingAId, bookingBId), state.overlappingPendingIds)
            assertEquals(1, repository.listCallCount)

            // Repeated loadInitialIfNeeded is a no-op once loaded.
            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()
            assertEquals(1, repository.listCallCount)

            viewModel.selectFilter(HostBookingsFilter.PENDING)
            assertEquals(
                listOf(bookingAId, bookingBId, bookingCId, bookingDId),
                viewModel.uiState.value.filteredBookings.map { it.id }
            )

            viewModel.selectFilter(HostBookingsFilter.UPCOMING)
            assertEquals(listOf(bookingEId), viewModel.uiState.value.filteredBookings.map { it.id })

            viewModel.selectFilter(HostBookingsFilter.COMPLETED)
            assertEquals(listOf(bookingFId), viewModel.uiState.value.filteredBookings.map { it.id })

            viewModel.selectFilter(HostBookingsFilter.CANCELLED)
            assertEquals(listOf(bookingGId, bookingHId), viewModel.uiState.value.filteredBookings.map { it.id })

            viewModel.selectFilter(HostBookingsFilter.ALL)
            assertEquals(8, viewModel.uiState.value.filteredBookings.size)
            assertEquals(
                "http://10.0.2.2:23313/uploads/listings/$listingId.jpg",
                viewModel.resolveMediaUrl("/uploads/listings/$listingId.jpg")
            )
            assertNotNull(HostBookingsViewModel.factory(repository))
        }

    @Test
    fun `confirm succeeds with autoDeclinedCount, prevents duplicate submit, and reloads list`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val pendingA = sampleHostBooking(
            id = bookingAId,
            checkIn = "2027-07-10",
            checkOut = "2027-07-12",
            status = BookingStatus.PENDING
        )
        val pendingB = sampleHostBooking(
            id = bookingBId,
            checkIn = "2027-07-11",
            checkOut = "2027-07-13",
            status = BookingStatus.PENDING
        )
        val confirmedA = pendingA.copy(
            status = BookingStatus.CONFIRMED,
            confirmedAt = "2027-06-10T12:00:00.000Z"
        )
        val autoDeclinedB = pendingB.copy(
            status = BookingStatus.DECLINED,
            hostDeclineReason = "Dates are no longer available because another booking was confirmed."
        )
        val confirmDeferred = CompletableDeferred<BookingResult<ConfirmHostBookingOutcome>>()
        val repository = FakeHostBookingRepository(
            listResponses = ArrayDeque(
                listOf(
                    BookingResult.Success(listOf(pendingA, pendingB)),
                    BookingResult.Success(listOf(confirmedA, autoDeclinedB))
                )
            ),
            onConfirmHostBooking = { confirmDeferred.await() }
        )
        val viewModel = HostBookingsViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(setOf(bookingAId, bookingBId), viewModel.uiState.value.overlappingPendingIds)

        // Open decline composer on bookingA then confirm it instead to verify composer cleanup.
        viewModel.beginDecline(bookingAId)
        assertEquals(bookingAId, viewModel.uiState.value.decliningBookingId)

        viewModel.confirmBooking(bookingAId)
        runCurrent()

        assertEquals(bookingAId, viewModel.uiState.value.processingBookingId)
        assertEquals(listOf(bookingAId), repository.confirmedIds)

        // Duplicate confirm, decline, or refresh while mutation is in flight must be ignored.
        viewModel.confirmBooking(bookingAId)
        viewModel.confirmBooking(bookingBId)
        viewModel.beginDecline(bookingBId)
        viewModel.refresh()
        runCurrent()
        assertEquals(listOf(bookingAId), repository.confirmedIds)
        assertEquals(1, repository.listCallCount)

        confirmDeferred.complete(
            BookingResult.Success(
                ConfirmHostBookingOutcome(
                    booking = confirmedA,
                    autoDeclinedCount = 1
                )
            )
        )
        advanceUntilIdle()

        val state = viewModel.uiState.value
        assertNull(state.processingBookingId)
        assertNull(state.decliningBookingId)
        assertEquals(
            "Booking confirmed. 1 overlapping pending request was automatically declined.",
            state.infoMessage
        )
        assertNull(state.bannerError)
        assertEquals(2, repository.listCallCount)
        assertEquals(listOf(confirmedA, autoDeclinedB), state.bookings)
        assertTrue(state.overlappingPendingIds.isEmpty())
    }

    @Test
    fun `confirm handles 409 BOOKING_CONFLICT and BOOKING_EXPIRED with clear banner and automatic reload`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val pendingA = sampleHostBooking(id = bookingAId, status = BookingStatus.PENDING)
        val pendingB = sampleHostBooking(id = bookingBId, status = BookingStatus.PENDING)
        val declinedA = pendingA.copy(status = BookingStatus.DECLINED)
        val expiredB = pendingB.copy(status = BookingStatus.EXPIRED)
        val repository = FakeHostBookingRepository(
            listResponses = ArrayDeque(
                listOf(
                    BookingResult.Success(listOf(pendingA, pendingB)),
                    BookingResult.Success(listOf(declinedA, pendingB)),
                    BookingResult.Success(listOf(declinedA, expiredB))
                )
            ),
            confirmResponses = ArrayDeque(
                listOf(
                    BookingResult.Conflict(
                        message = "Selected dates conflict with an already confirmed booking.",
                        code = HostBookingsViewModel.BOOKING_CONFLICT_CODE
                    ),
                    BookingResult.Conflict(
                        message = "",
                        code = HostBookingsViewModel.BOOKING_EXPIRED_CODE
                    )
                )
            )
        )
        val viewModel = HostBookingsViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        viewModel.confirmBooking(bookingAId)
        advanceUntilIdle()

        val conflictState = viewModel.uiState.value
        assertNull(conflictState.processingBookingId)
        assertEquals(
            "Selected dates conflict with an already confirmed booking.",
            conflictState.bannerError
        )
        assertFalse(conflictState.canRetry)
        assertFalse(conflictState.isNetworkError)
        assertEquals(2, repository.listCallCount)
        assertEquals(BookingStatus.DECLINED, conflictState.bookings.first { it.id == bookingAId }.status)

        viewModel.beginDecline(bookingBId)
        viewModel.confirmBooking(bookingBId)
        advanceUntilIdle()

        val expiredState = viewModel.uiState.value
        assertNull(expiredState.processingBookingId)
        assertNull(expiredState.decliningBookingId)
        assertEquals(HostBookingsViewModel.BOOKING_EXPIRED_MESSAGE, expiredState.bannerError)
        assertFalse(expiredState.canRetry)
        assertEquals(3, repository.listCallCount)
        assertEquals(BookingStatus.EXPIRED, expiredState.bookings.first { it.id == bookingBId }.status)
    }

    @Test
    fun `decline validates reason length and NUL byte, submits trimmed reason, and reloads list`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val pendingA = sampleHostBooking(id = bookingAId, status = BookingStatus.PENDING)
        val declinedA = pendingA.copy(
            status = BookingStatus.DECLINED,
            hostDeclineReason = "Scheduled maintenance during those dates."
        )
        val repository = FakeHostBookingRepository(
            listResponses = ArrayDeque(
                listOf(
                    BookingResult.Success(listOf(pendingA)),
                    BookingResult.Success(listOf(declinedA))
                )
            ),
            declineResponses = ArrayDeque(listOf(BookingResult.Success(declinedA)))
        )
        val viewModel = HostBookingsViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        viewModel.beginDecline(bookingAId)
        assertEquals(bookingAId, viewModel.uiState.value.decliningBookingId)

        // Reason exceeding 500 trimmed characters is blocked client-side.
        viewModel.onDeclineReasonChanged("x".repeat(MAX_DECLINE_REASON_LENGTH + 1))
        viewModel.submitDecline()
        assertTrue(viewModel.uiState.value.declineValidationError?.contains("$MAX_DECLINE_REASON_LENGTH") == true)
        assertTrue(repository.declineRequests.isEmpty())

        // Editing clears validation error; NUL byte is blocked client-side.
        viewModel.onDeclineReasonChanged("Invalid\u0000reason")
        assertNull(viewModel.uiState.value.declineValidationError)
        viewModel.submitDecline()
        assertNotNull(viewModel.uiState.value.declineValidationError)
        assertTrue(repository.declineRequests.isEmpty())

        // Valid reason is trimmed and submitted.
        viewModel.onDeclineReasonChanged("  Scheduled maintenance during those dates.  ")
        viewModel.submitDecline()
        advanceUntilIdle()

        assertEquals(
            listOf(bookingAId to "Scheduled maintenance during those dates."),
            repository.declineRequests
        )
        val state = viewModel.uiState.value
        assertNull(state.decliningBookingId)
        assertEquals("", state.declineReasonInput)
        assertNull(state.declineValidationError)
        assertEquals(HostBookingsViewModel.DECLINED_SUCCESS_MESSAGE, state.infoMessage)
        assertEquals(2, repository.listCallCount)
        assertEquals(BookingStatus.DECLINED, state.bookings.single().status)
    }

    @Test
    fun `network errors enable retryLastAction for load, confirm, and decline, and cancelDecline clears retry`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val pendingA = sampleHostBooking(id = bookingAId, status = BookingStatus.PENDING)
            val pendingB = sampleHostBooking(id = bookingBId, status = BookingStatus.PENDING)
            val confirmedA = pendingA.copy(status = BookingStatus.CONFIRMED)
            val declinedB = pendingB.copy(status = BookingStatus.DECLINED, hostDeclineReason = null)
            val repository = FakeHostBookingRepository(
                listResponses = ArrayDeque(
                    listOf(
                        BookingResult.NetworkError(),
                        BookingResult.Success(listOf(pendingA, pendingB)),
                        BookingResult.Success(listOf(confirmedA, pendingB)),
                        BookingResult.Success(listOf(confirmedA, declinedB))
                    )
                ),
                confirmResponses = ArrayDeque(
                    listOf(
                        BookingResult.NetworkError(),
                        BookingResult.Success(
                            ConfirmHostBookingOutcome(booking = confirmedA, autoDeclinedCount = 0)
                        )
                    )
                ),
                declineResponses = ArrayDeque(
                    listOf(
                        BookingResult.NetworkError(),
                        BookingResult.Success(declinedB),
                        BookingResult.NetworkError()
                    )
                )
            )
            val viewModel = HostBookingsViewModel(repository = repository, dispatcher = dispatcher)

            // 1. Load failure -> retryLastAction() retries load.
            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.isNetworkError)
            assertTrue(viewModel.uiState.value.canRetry)
            assertEquals(HostBookingsViewModel.NETWORK_ERROR_MESSAGE, viewModel.uiState.value.bannerError)

            viewModel.retryLastAction()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.hasLoaded)
            assertNull(viewModel.uiState.value.bannerError)
            assertFalse(viewModel.uiState.value.canRetry)

            // 2. Confirm network failure -> retryLastAction() retries confirm.
            viewModel.confirmBooking(bookingAId)
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.isNetworkError)
            assertTrue(viewModel.uiState.value.canRetry)
            assertEquals(listOf(bookingAId), repository.confirmedIds)

            viewModel.retryLastAction()
            advanceUntilIdle()
            assertEquals(listOf(bookingAId, bookingAId), repository.confirmedIds)
            assertEquals(HostBookingsViewModel.CONFIRMED_SUCCESS_MESSAGE, viewModel.uiState.value.infoMessage)
            assertFalse(viewModel.uiState.value.canRetry)

            // 3. Decline network failure (blank reason -> null) -> retryLastAction() retries decline.
            viewModel.beginDecline(bookingBId)
            viewModel.onDeclineReasonChanged("   ")
            viewModel.submitDecline()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.isNetworkError)
            assertTrue(viewModel.uiState.value.canRetry)
            assertEquals(listOf(bookingBId to null), repository.declineRequests)

            viewModel.retryLastAction()
            advanceUntilIdle()
            assertEquals(listOf(bookingBId to null, bookingBId to null), repository.declineRequests)
            assertEquals(HostBookingsViewModel.DECLINED_SUCCESS_MESSAGE, viewModel.uiState.value.infoMessage)
            assertFalse(viewModel.uiState.value.canRetry)

            // 4. Cancel decline clears pending decline retry state.
            viewModel.beginDecline(bookingBId)
            viewModel.submitDecline()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.canRetry)

            viewModel.cancelDecline()
            assertNull(viewModel.uiState.value.decliningBookingId)
            assertNull(viewModel.uiState.value.bannerError)
            assertFalse(viewModel.uiState.value.canRetry)

            val callsAfterCancel = repository.declineRequests.size
            viewModel.retryLastAction()
            advanceUntilIdle()
            assertEquals(callsAfterCancel, repository.declineRequests.size)
        }

    @Test
    fun `stale load responses are ignored, clearFeedback resets banners, and unauthorized disables retry`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val firstDeferred = CompletableDeferred<BookingResult<List<HostBookingDetail>>>()
        val secondDeferred = CompletableDeferred<BookingResult<List<HostBookingDetail>>>()
        val staleBooking = sampleHostBooking(id = bookingBId, title = "Stale Listing")
        val freshBooking = sampleHostBooking(id = bookingAId, title = "Fresh Listing")
        var callIndex = 0
        val repository = FakeHostBookingRepository(
            onFetchHostBookings = {
                when (callIndex++) {
                    0 -> firstDeferred.await()
                    1 -> secondDeferred.await()
                    else -> BookingResult.Unauthorized
                }
            }
        )
        val viewModel = HostBookingsViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.loadInitialIfNeeded()
        runCurrent()
        assertTrue(viewModel.uiState.value.isLoading)

        viewModel.refresh()
        runCurrent()

        secondDeferred.complete(BookingResult.Success(listOf(freshBooking)))
        advanceUntilIdle()
        assertEquals(listOf(freshBooking), viewModel.uiState.value.bookings)

        firstDeferred.complete(BookingResult.Success(listOf(staleBooking)))
        advanceUntilIdle()
        assertEquals(listOf(freshBooking), viewModel.uiState.value.bookings)

        viewModel.refresh()
        advanceUntilIdle()
        assertEquals(HostBookingsViewModel.UNAUTHORIZED_MESSAGE, viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)

        viewModel.clearFeedback()
        assertNull(viewModel.uiState.value.bannerError)
        assertNull(viewModel.uiState.value.infoMessage)
        assertFalse(viewModel.uiState.value.canRetry)
    }

    @Test
    fun `editing decline reason clears stale decline retry and 409 unavailable dates keeps banner on reload error`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val pendingA = sampleHostBooking(id = bookingAId, status = BookingStatus.PENDING)
            val repository = FakeHostBookingRepository(
                listResponses = ArrayDeque(
                    listOf(
                        BookingResult.Success(listOf(pendingA)),
                        BookingResult.NetworkError()
                    )
                ),
                confirmResponses = ArrayDeque(
                    listOf(
                        BookingResult.Conflict(
                            message = "Selected dates are blocked.",
                            unavailableDates = listOf("2027-07-10", "2027-07-11"),
                            code = HostBookingsViewModel.BOOKING_DATES_UNAVAILABLE_CODE
                        )
                    )
                ),
                declineResponses = ArrayDeque(
                    listOf(
                        BookingResult.NetworkError()
                    )
                )
            )
            val viewModel = HostBookingsViewModel(repository = repository, dispatcher = dispatcher)

            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()

            // Editing decline text after a decline network error clears stale decline retry.
            viewModel.beginDecline(bookingAId)
            viewModel.onDeclineReasonChanged("Initial reason")
            viewModel.submitDecline()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.canRetry)

            viewModel.onDeclineReasonChanged("Updated reason")
            assertFalse(viewModel.uiState.value.canRetry)
            viewModel.retryLastAction()
            advanceUntilIdle()
            assertEquals(1, repository.declineRequests.size)

            // 409 BOOKING_DATES_UNAVAILABLE preserves conflict banner even if the follow-up reload fails.
            viewModel.confirmBooking(bookingAId)
            advanceUntilIdle()
            assertEquals(
                "Selected dates are blocked. Unavailable dates: 2027-07-10, 2027-07-11.",
                viewModel.uiState.value.bannerError
            )
            assertFalse(viewModel.uiState.value.canRetry)
            assertEquals(2, repository.listCallCount)
        }

    @Test
    fun `cancel confirmed booking requires reason, closes decline composer, prevents duplicate submit, and reloads`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val pendingA = sampleHostBooking(id = bookingAId, status = BookingStatus.PENDING)
            val confirmedB = sampleHostBooking(
                id = bookingBId,
                status = BookingStatus.CONFIRMED,
                confirmedAt = "2027-06-10T12:00:00.000Z"
            )
            val cancelledB = confirmedB.copy(
                status = BookingStatus.CANCELLED_BY_HOST,
                cancelReason = "Emergency plumbing repair required.",
                cancelledAt = "2027-06-11T09:00:00.000Z"
            )
            val cancelDeferred = CompletableDeferred<BookingResult<HostBookingDetail>>()
            val repository = FakeHostBookingRepository(
                listResponses = ArrayDeque(
                    listOf(
                        BookingResult.Success(listOf(pendingA, confirmedB)),
                        BookingResult.Success(listOf(pendingA, cancelledB))
                    )
                ),
                onCancelHostBooking = { _, _ -> cancelDeferred.await() }
            )
            val viewModel = HostBookingsViewModel(repository = repository, dispatcher = dispatcher)

            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()

            // Opening cancel composer closes an open decline composer.
            viewModel.beginDecline(bookingAId)
            assertEquals(bookingAId, viewModel.uiState.value.decliningBookingId)

            viewModel.beginCancel(bookingBId)
            assertNull(viewModel.uiState.value.decliningBookingId)
            assertEquals(bookingBId, viewModel.uiState.value.cancellingBookingId)

            // Empty and whitespace-only reasons are blocked client-side.
            viewModel.submitCancel()
            assertNotNull(viewModel.uiState.value.cancelValidationError)
            assertTrue(repository.cancelRequests.isEmpty())

            viewModel.onCancelReasonChanged("   ")
            assertNull(viewModel.uiState.value.cancelValidationError)
            viewModel.submitCancel()
            assertNotNull(viewModel.uiState.value.cancelValidationError)
            assertTrue(repository.cancelRequests.isEmpty())

            // Reason over 500 trimmed characters and NUL byte are blocked client-side.
            viewModel.onCancelReasonChanged("z".repeat(MAX_CANCEL_REASON_LENGTH + 1))
            viewModel.submitCancel()
            assertTrue(viewModel.uiState.value.cancelValidationError?.contains("$MAX_CANCEL_REASON_LENGTH") == true)
            assertTrue(repository.cancelRequests.isEmpty())

            viewModel.onCancelReasonChanged("Invalid\u0000text")
            viewModel.submitCancel()
            assertNotNull(viewModel.uiState.value.cancelValidationError)
            assertTrue(repository.cancelRequests.isEmpty())

            // Valid trimmed reason submits once and ignores duplicate submits while in flight.
            viewModel.onCancelReasonChanged("  Emergency plumbing repair required.  ")
            viewModel.submitCancel()
            runCurrent()

            assertEquals(bookingBId, viewModel.uiState.value.processingBookingId)
            assertEquals(
                listOf(bookingBId to "Emergency plumbing repair required."),
                repository.cancelRequests
            )

            viewModel.submitCancel()
            viewModel.cancelCancellation()
            viewModel.beginDecline(bookingAId)
            runCurrent()
            assertEquals(1, repository.cancelRequests.size)
            assertNull(viewModel.uiState.value.decliningBookingId)

            cancelDeferred.complete(BookingResult.Success(cancelledB))
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertNull(state.processingBookingId)
            assertNull(state.cancellingBookingId)
            assertEquals("", state.cancelReasonInput)
            assertNull(state.cancelValidationError)
            assertEquals(HostBookingsViewModel.CANCELLED_SUCCESS_MESSAGE, state.infoMessage)
            assertEquals(2, repository.listCallCount)
            assertEquals(BookingStatus.CANCELLED_BY_HOST, state.bookings.first { it.id == bookingBId }.status)
            assertEquals(0, state.upcomingCount)
            assertEquals(1, state.cancelledCount)
        }

    @Test
    fun `cancel handles 400 field error, 409 conflict auto-reload, network retry, and cancelCancellation cleanup`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val confirmedA = sampleHostBooking(
                id = bookingAId,
                status = BookingStatus.CONFIRMED,
                confirmedAt = "2027-06-10T12:00:00.000Z"
            )
            val confirmedB = sampleHostBooking(
                id = bookingBId,
                status = BookingStatus.CONFIRMED,
                confirmedAt = "2027-06-10T12:00:00.000Z"
            )
            val cancelledA = confirmedA.copy(
                status = BookingStatus.CANCELLED_BY_HOST,
                cancelReason = "Water heater replacement",
                cancelledAt = "2027-06-11T09:00:00.000Z"
            )
            val guestCancelledB = confirmedB.copy(
                status = BookingStatus.CANCELLED_BY_GUEST,
                cancelledAt = "2027-06-11T08:00:00.000Z"
            )
            val repository = FakeHostBookingRepository(
                listResponses = ArrayDeque(
                    listOf(
                        BookingResult.Success(listOf(confirmedA, confirmedB)),
                        BookingResult.Success(listOf(cancelledA, confirmedB)),
                        BookingResult.Success(listOf(cancelledA, guestCancelledB))
                    )
                ),
                cancelResponses = ArrayDeque(
                    listOf(
                        BookingResult.ApiError(
                            code = "VALIDATION_ERROR",
                            message = "Validation failed.",
                            fieldErrors = mapOf("cancel_reason" to "Cancellation reason is required.")
                        ),
                        BookingResult.NetworkError(),
                        BookingResult.NetworkError(),
                        BookingResult.Success(cancelledA),
                        BookingResult.NetworkError(),
                        BookingResult.Conflict(
                            message = "",
                            code = HostBookingsViewModel.BOOKING_INVALID_STATE_CODE
                        )
                    )
                )
            )
            val viewModel = HostBookingsViewModel(repository = repository, dispatcher = dispatcher)

            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()

            // 1. 400 cancel_reason maps directly to cancelValidationError without banner error or retry.
            viewModel.beginCancel(bookingAId)
            viewModel.onCancelReasonChanged("Temporary repair")
            viewModel.submitCancel()
            advanceUntilIdle()
            assertEquals("Cancellation reason is required.", viewModel.uiState.value.cancelValidationError)
            assertNull(viewModel.uiState.value.bannerError)
            assertFalse(viewModel.uiState.value.canRetry)

            // 2. Network error -> editing text clears stale cancel retry.
            viewModel.onCancelReasonChanged("First draft")
            viewModel.submitCancel()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.isNetworkError)
            assertTrue(viewModel.uiState.value.canRetry)

            viewModel.onCancelReasonChanged("Water heater replacement")
            assertFalse(viewModel.uiState.value.canRetry)
            assertNull(viewModel.uiState.value.bannerError)
            val callsAfterEdit = repository.cancelRequests.size
            viewModel.retryLastAction()
            advanceUntilIdle()
            assertEquals(callsAfterEdit, repository.cancelRequests.size)

            // 3. Network error -> retryLastAction() retries cancel and succeeds.
            viewModel.submitCancel()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.canRetry)

            viewModel.retryLastAction()
            advanceUntilIdle()
            assertEquals(HostBookingsViewModel.CANCELLED_SUCCESS_MESSAGE, viewModel.uiState.value.infoMessage)
            assertNull(viewModel.uiState.value.cancellingBookingId)
            assertEquals("Water heater replacement", repository.cancelRequests.last().second)

            // 4. cancelCancellation clears pending cancel retry state.
            viewModel.beginCancel(bookingBId)
            viewModel.onCancelReasonChanged("Host emergency")
            viewModel.submitCancel()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.canRetry)

            viewModel.cancelCancellation()
            assertNull(viewModel.uiState.value.cancellingBookingId)
            assertNull(viewModel.uiState.value.bannerError)
            assertFalse(viewModel.uiState.value.canRetry)
            val callsAfterCancel = repository.cancelRequests.size
            viewModel.retryLastAction()
            advanceUntilIdle()
            assertEquals(callsAfterCancel, repository.cancelRequests.size)

            // 5. 409 BOOKING_INVALID_STATE closes composer, reloads list, and preserves banner.
            viewModel.beginCancel(bookingBId)
            viewModel.onCancelReasonChanged("Property issue")
            viewModel.submitCancel()
            advanceUntilIdle()
            assertNull(viewModel.uiState.value.cancellingBookingId)
            assertEquals(HostBookingsViewModel.BOOKING_INVALID_STATE_MESSAGE, viewModel.uiState.value.bannerError)
            assertFalse(viewModel.uiState.value.canRetry)
            assertEquals(3, repository.listCallCount)
            assertEquals(
                BookingStatus.CANCELLED_BY_GUEST,
                viewModel.uiState.value.bookings.first { it.id == bookingBId }.status
            )
        }

    private fun sampleHostBooking(
        id: String,
        listingId: String = this.listingId,
        title: String = "Sunny Marina Loft",
        checkIn: String = "2027-07-10",
        checkOut: String = "2027-07-12",
        status: BookingStatus = BookingStatus.PENDING,
        confirmedAt: String? = null
    ): HostBookingDetail = HostBookingDetail(
        id = id,
        listingId = listingId,
        guestId = "440e8400-e29b-41d4-a716-446655440001",
        checkIn = checkIn,
        checkOut = checkOut,
        nights = 2,
        guestsCount = 2,
        nightlyPriceSnapshotCents = 12000L,
        cleaningFeeSnapshotCents = 4500L,
        totalPriceCents = 28500L,
        cancellationPolicySnapshot = CancellationPolicy.MODERATE,
        status = status,
        guestNote = "Arriving around 5 PM.",
        hostDeclineReason = null,
        cancelReason = null,
        cancelPenaltyType = null,
        cancelPenaltyCents = null,
        expiresAt = "2027-07-09T14:30:00.000Z",
        confirmedAt = confirmedAt,
        cancelledAt = null,
        createdAt = "2027-07-08T14:30:00.000Z",
        updatedAt = "2027-07-08T14:30:00.000Z",
        listing = BookingListingSummary(
            id = listingId,
            title = title,
            propertyType = PropertyType.APARTMENT,
            city = "San Francisco",
            neighborhood = "Marina",
            coverPhotoUrl = "/uploads/listings/$listingId.jpg"
        ),
        guest = PublicListingHost(
            id = "440e8400-e29b-41d4-a716-446655440001",
            fullName = "Alex Morgan",
            avatarUrl = "/uploads/avatars/alex.jpg"
        )
    )

    private class FakeHostBookingRepository(
        private val listResponses: ArrayDeque<BookingResult<List<HostBookingDetail>>> = ArrayDeque(),
        private val confirmResponses: ArrayDeque<BookingResult<ConfirmHostBookingOutcome>> = ArrayDeque(),
        private val declineResponses: ArrayDeque<BookingResult<HostBookingDetail>> = ArrayDeque(),
        private val cancelResponses: ArrayDeque<BookingResult<HostBookingDetail>> = ArrayDeque(),
        private val onFetchHostBookings: (suspend (BookingStatus?) -> BookingResult<List<HostBookingDetail>>)? = null,
        private val onConfirmHostBooking: (suspend (String) -> BookingResult<ConfirmHostBookingOutcome>)? = null,
        private val onDeclineHostBooking: (suspend (String, String?) -> BookingResult<HostBookingDetail>)? = null,
        private val onCancelHostBooking: (suspend (String, String) -> BookingResult<HostBookingDetail>)? = null,
        private val apiBaseUrl: String = "http://10.0.2.2:23313"
    ) : HostBookingRepository {
        val confirmedIds = mutableListOf<String>()
        val declineRequests = mutableListOf<Pair<String, String?>>()
        val cancelRequests = mutableListOf<Pair<String, String>>()
        var listCallCount = 0
            private set

        override fun resolveMediaUrl(path: String?): String? =
            path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

        override suspend fun fetchHostBookings(
            status: BookingStatus?,
            group: BookingStatusGroup?
        ): BookingResult<List<HostBookingDetail>> {
            listCallCount += 1
            onFetchHostBookings?.let { return it(status) }
            return listResponses.removeFirstOrNull() ?: BookingResult.Success(emptyList())
        }

        override suspend fun fetchHostBookingDetail(bookingId: String): BookingResult<HostBookingDetail> =
            BookingResult.NotFound()

        override suspend fun confirmHostBooking(bookingId: String): BookingResult<ConfirmHostBookingOutcome> {
            confirmedIds.add(bookingId)
            onConfirmHostBooking?.let { return it(bookingId) }
            return confirmResponses.removeFirstOrNull() ?: BookingResult.NetworkError()
        }

        override suspend fun declineHostBooking(bookingId: String, reason: String?): BookingResult<HostBookingDetail> {
            declineRequests.add(bookingId to reason)
            onDeclineHostBooking?.let { return it(bookingId, reason) }
            return declineResponses.removeFirstOrNull() ?: BookingResult.NetworkError()
        }

        override suspend fun cancelHostBooking(bookingId: String, reason: String): BookingResult<HostBookingDetail> {
            cancelRequests.add(bookingId to reason)
            onCancelHostBooking?.let { return it(bookingId, reason) }
            return cancelResponses.removeFirstOrNull() ?: BookingResult.NetworkError()
        }
    }
}
