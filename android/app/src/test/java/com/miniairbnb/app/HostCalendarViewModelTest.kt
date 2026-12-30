package com.miniairbnb.app

import com.miniairbnb.app.data.CalendarRepository
import com.miniairbnb.app.domain.BlockDatesResult
import com.miniairbnb.app.domain.BlockedDateRecord
import com.miniairbnb.app.domain.CALENDAR_DATE_CONFIRMED_CODE
import com.miniairbnb.app.domain.CalendarDay
import com.miniairbnb.app.domain.CalendarDayStatus
import com.miniairbnb.app.domain.CalendarResult
import com.miniairbnb.app.domain.HostCalendarMonth
import com.miniairbnb.app.domain.MAX_BLOCK_REASON_LENGTH
import com.miniairbnb.app.domain.UnblockDatesResult
import com.miniairbnb.app.ui.hostcalendar.HostCalendarViewModel
import java.time.Clock
import java.time.Instant
import java.time.YearMonth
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
class HostCalendarViewModelTest {
    private val listingId = "110e8400-e29b-41d4-a716-446655440001"
    private val listingTitle = "Sunny Marina Loft"
    private val fixedClock = Clock.fixed(Instant.parse("2027-05-10T12:00:00Z"), ZoneOffset.UTC)

    @Test
    fun `loads month, navigates forward and backward, and retries target month after network failure`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val mayMonth = buildMonth("2027-05")
        val juneMonth = buildMonth("2027-06")
        val repository = FakeCalendarRepository(
            fetchResponses = ArrayDeque(
                listOf(
                    CalendarResult.Success(mayMonth),
                    CalendarResult.NetworkError,
                    CalendarResult.Success(juneMonth),
                    CalendarResult.Success(mayMonth)
                )
            )
        )
        val viewModel = HostCalendarViewModel(
            listingId = listingId,
            listingTitle = listingTitle,
            repository = repository,
            initialMonth = "2027-05",
            dispatcher = dispatcher,
            clock = fixedClock
        )

        viewModel.loadMonth()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.hasLoaded)
        assertEquals("2027-05", viewModel.uiState.value.currentMonth)
        assertEquals("May 2027", viewModel.uiState.value.monthHeading)
        assertEquals(31, viewModel.uiState.value.days.size)
        assertEquals(42, viewModel.uiState.value.gridCells.size)

        // Navigating to June fails offline: currentMonth stays synced with May days, Retry reloads June.
        viewModel.goToNextMonth()
        advanceUntilIdle()
        assertEquals("2027-05", viewModel.uiState.value.currentMonth)
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)

        viewModel.retryLastAction()
        advanceUntilIdle()
        assertEquals("2027-06", viewModel.uiState.value.currentMonth)
        assertEquals("June 2027", viewModel.uiState.value.monthHeading)
        assertEquals(30, viewModel.uiState.value.days.size)
        assertFalse(viewModel.uiState.value.isNetworkError)
        assertEquals(listOf("2027-05", "2027-06", "2027-06"), repository.requestedMonths)

        viewModel.goToPreviousMonth()
        advanceUntilIdle()
        assertEquals("2027-05", viewModel.uiState.value.currentMonth)
    }

    @Test
    fun `selection supports single day, inclusive forward and reverse ranges, reset on third tap, and clear`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val viewModel = HostCalendarViewModel(
                listingId = listingId,
                listingTitle = listingTitle,
                repository = FakeCalendarRepository(),
                initialMonth = "2027-05",
                dispatcher = dispatcher,
                clock = fixedClock
            )

            viewModel.onSelectDate("2027-05-12")
            assertEquals("2027-05-12", viewModel.uiState.value.selectedStartDate)
            assertEquals("2027-05-12", viewModel.uiState.value.selectedEndDate)
            assertEquals(1, viewModel.uiState.value.selectedDayCount)
            assertTrue(viewModel.uiState.value.isDateSelected("2027-05-12"))

            // Tapping an earlier date normalizes start <= end.
            viewModel.onSelectDate("2027-05-10")
            assertEquals("2027-05-10", viewModel.uiState.value.selectedStartDate)
            assertEquals("2027-05-12", viewModel.uiState.value.selectedEndDate)
            assertEquals(3, viewModel.uiState.value.selectedDayCount)
            assertTrue(viewModel.uiState.value.isDateSelected("2027-05-11"))
            assertFalse(viewModel.uiState.value.isDateSelected("2027-05-13"))

            // Third tap starts a fresh single-day selection.
            viewModel.onSelectDate("2027-05-20")
            assertEquals("2027-05-20", viewModel.uiState.value.selectedStartDate)
            assertEquals("2027-05-20", viewModel.uiState.value.selectedEndDate)
            assertEquals(1, viewModel.uiState.value.selectedDayCount)

            viewModel.clearSelection()
            assertNull(viewModel.uiState.value.selectedStartDate)
            assertNull(viewModel.uiState.value.selectedEndDate)
            assertFalse(viewModel.uiState.value.hasSelection)
        }

    @Test
    fun `block and unblock mutations refresh month state and clear selection cleanly`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val initialMay = buildMonth("2027-05")
        val blockedMay = buildMonth(
            month = "2027-05",
            blockedDates = mapOf("2027-05-10" to "Maintenance", "2027-05-11" to "Maintenance")
        )
        val unblockedMay = buildMonth("2027-05")
        val repository = FakeCalendarRepository(
            fetchResponses = ArrayDeque(
                listOf(
                    CalendarResult.Success(initialMay),
                    CalendarResult.Success(blockedMay),
                    CalendarResult.Success(unblockedMay)
                )
            ),
            blockResponses = ArrayDeque(
                listOf(
                    CalendarResult.Success(
                        BlockDatesResult(
                            listingId = listingId,
                            blockedDates = listOf(
                                BlockedDateRecord(
                                    id = "b-1",
                                    listingId = listingId,
                                    blockedDate = "2027-05-10",
                                    reason = "Maintenance",
                                    createdAt = "2027-05-01T00:00:00Z"
                                ),
                                BlockedDateRecord(
                                    id = "b-2",
                                    listingId = listingId,
                                    blockedDate = "2027-05-11",
                                    reason = "Maintenance",
                                    createdAt = "2027-05-01T00:00:00Z"
                                )
                            )
                        )
                    )
                )
            ),
            unblockResponses = ArrayDeque(
                listOf(
                    CalendarResult.Success(
                        UnblockDatesResult(
                            listingId = listingId,
                            unblockedDates = listOf("2027-05-10", "2027-05-11")
                        )
                    )
                )
            )
        )
        val viewModel = HostCalendarViewModel(
            listingId = listingId,
            listingTitle = listingTitle,
            repository = repository,
            initialMonth = "2027-05",
            dispatcher = dispatcher,
            clock = fixedClock
        )

        viewModel.loadMonth()
        advanceUntilIdle()

        viewModel.onSelectDate("2027-05-10")
        viewModel.onSelectDate("2027-05-11")
        viewModel.onReasonChanged("  Maintenance  ")
        viewModel.blockSelectedDates()
        advanceUntilIdle()

        assertEquals(Triple("2027-05-10", "2027-05-11", "Maintenance"), repository.blockCalls.single())
        assertNull(viewModel.uiState.value.selectedStartDate)
        assertEquals("", viewModel.uiState.value.reasonInput)
        assertEquals("Blocked 2 dates.", viewModel.uiState.value.infoMessage)
        assertEquals(
            CalendarDayStatus.BLOCKED,
            viewModel.uiState.value.days.first { it.date == "2027-05-10" }.status
        )

        viewModel.onSelectDate("2027-05-10")
        viewModel.onSelectDate("2027-05-11")
        viewModel.unblockSelectedDates()
        advanceUntilIdle()

        assertEquals("2027-05-10" to "2027-05-11", repository.unblockCalls.single())
        assertEquals("Unblocked 2 dates.", viewModel.uiState.value.infoMessage)
        assertEquals(
            CalendarDayStatus.AVAILABLE,
            viewModel.uiState.value.days.first { it.date == "2027-05-10" }.status
        )
    }

    @Test
    fun `409 confirmed booking conflict preserves existing calendar days and exposes conflictingDates`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val mayWithConfirmed = buildMonth(
            month = "2027-05",
            confirmedDates = setOf("2027-05-15")
        )
        val conflictError = CalendarResult.ApiError(
            statusCode = 409,
            code = CALENDAR_DATE_CONFIRMED_CODE,
            message = "Cannot block dates that already have a confirmed booking.",
            conflictingDates = listOf("2027-05-15")
        )
        val repository = FakeCalendarRepository(
            fetchResponses = ArrayDeque(listOf(CalendarResult.Success(mayWithConfirmed))),
            blockResponses = ArrayDeque(listOf(conflictError)),
            unblockResponses = ArrayDeque(
                listOf(
                    conflictError.copy(message = "Cannot unblock dates that have a confirmed booking.")
                )
            )
        )
        val viewModel = HostCalendarViewModel(
            listingId = listingId,
            listingTitle = listingTitle,
            repository = repository,
            initialMonth = "2027-05",
            dispatcher = dispatcher,
            clock = fixedClock
        )

        viewModel.loadMonth()
        advanceUntilIdle()

        viewModel.onSelectDate("2027-05-14")
        viewModel.onSelectDate("2027-05-16")
        viewModel.blockSelectedDates()
        advanceUntilIdle()

        val afterBlockConflict = viewModel.uiState.value
        assertEquals(mayWithConfirmed.days, afterBlockConflict.days)
        assertEquals(listOf("2027-05-15"), afterBlockConflict.conflictingDates)
        assertEquals("Cannot block dates that already have a confirmed booking.", afterBlockConflict.bannerError)
        assertFalse(afterBlockConflict.canRetry)
        assertFalse(afterBlockConflict.isNetworkError)
        assertEquals("2027-05-14", afterBlockConflict.selectedStartDate)

        viewModel.unblockSelectedDates()
        advanceUntilIdle()

        val afterUnblockConflict = viewModel.uiState.value
        assertEquals(mayWithConfirmed.days, afterUnblockConflict.days)
        assertEquals(listOf("2027-05-15"), afterUnblockConflict.conflictingDates)
        assertEquals("Cannot unblock dates that have a confirmed booking.", afterUnblockConflict.bannerError)
        assertFalse(afterUnblockConflict.canRetry)
    }

    @Test
    fun `403 forbidden error is non-retryable and network failure on block supports retry`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val mayMonth = buildMonth("2027-05")
        val blockedMay = buildMonth("2027-05", blockedDates = mapOf("2027-05-20" to null))
        val repository = FakeCalendarRepository(
            fetchResponses = ArrayDeque(
                listOf(
                    CalendarResult.ApiError(
                        statusCode = 403,
                        code = "FORBIDDEN",
                        message = "You do not have permission to manage this listing."
                    ),
                    CalendarResult.Success(mayMonth),
                    CalendarResult.Success(blockedMay)
                )
            ),
            blockResponses = ArrayDeque(
                listOf(
                    CalendarResult.NetworkError,
                    CalendarResult.Success(
                        BlockDatesResult(
                            listingId = listingId,
                            blockedDates = listOf(
                                BlockedDateRecord("b-1", listingId, "2027-05-20", null, "2027-05-01T00:00:00Z")
                            )
                        )
                    )
                )
            )
        )
        val viewModel = HostCalendarViewModel(
            listingId = listingId,
            listingTitle = listingTitle,
            repository = repository,
            initialMonth = "2027-05",
            dispatcher = dispatcher,
            clock = fixedClock
        )

        viewModel.loadMonth()
        advanceUntilIdle()
        assertEquals("You do not have permission to manage this listing.", viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)
        assertFalse(viewModel.uiState.value.hasLoaded)

        viewModel.loadMonth("2027-05")
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.hasLoaded)

        viewModel.onSelectDate("2027-05-20")
        viewModel.blockSelectedDates()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)

        viewModel.retryLastAction()
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.isNetworkError)
        assertEquals("Blocked 1 date.", viewModel.uiState.value.infoMessage)
        assertEquals(2, repository.blockCalls.size)
    }

    @Test
    fun `refresh failure after successful block retries month reload instead of re-submitting mutation`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val mayMonth = buildMonth("2027-05")
        val blockedMay = buildMonth("2027-05", blockedDates = mapOf("2027-05-05" to null))
        val repository = FakeCalendarRepository(
            fetchResponses = ArrayDeque(
                listOf(
                    CalendarResult.Success(mayMonth),
                    CalendarResult.NetworkError,
                    CalendarResult.Success(blockedMay)
                )
            ),
            blockResponses = ArrayDeque(
                listOf(
                    CalendarResult.Success(
                        BlockDatesResult(
                            listingId = listingId,
                            blockedDates = listOf(
                                BlockedDateRecord("b-5", listingId, "2027-05-05", null, "2027-05-01T00:00:00Z")
                            )
                        )
                    )
                )
            )
        )
        val viewModel = HostCalendarViewModel(
            listingId = listingId,
            listingTitle = listingTitle,
            repository = repository,
            initialMonth = "2027-05",
            dispatcher = dispatcher,
            clock = fixedClock
        )

        viewModel.loadMonth()
        advanceUntilIdle()

        viewModel.onSelectDate("2027-05-05")
        viewModel.blockSelectedDates()
        advanceUntilIdle()

        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertNull(viewModel.uiState.value.selectedStartDate)

        viewModel.retryLastAction()
        advanceUntilIdle()

        assertEquals(1, repository.blockCalls.size)
        assertEquals(3, repository.requestedMonths.size)
        assertEquals(
            CalendarDayStatus.BLOCKED,
            viewModel.uiState.value.days.first { it.date == "2027-05-05" }.status
        )
    }

    @Test
    fun `client validation blocks invalid selection or long reason without calling repository`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeCalendarRepository()
        val viewModel = HostCalendarViewModel(
            listingId = listingId,
            listingTitle = listingTitle,
            repository = repository,
            initialMonth = "2027-05",
            dispatcher = dispatcher,
            clock = fixedClock
        )

        viewModel.blockSelectedDates()
        assertEquals(HostCalendarViewModel.SELECT_DATE_FIRST_MESSAGE, viewModel.uiState.value.bannerError)
        assertTrue(repository.blockCalls.isEmpty())

        viewModel.onSelectDate("2027-05-10")
        viewModel.onReasonChanged("x".repeat(MAX_BLOCK_REASON_LENGTH + 1))
        viewModel.blockSelectedDates()
        assertTrue(viewModel.uiState.value.bannerError?.contains("200") == true)
        assertTrue(repository.blockCalls.isEmpty())
    }

    @Test
    fun `selection and reason edits are ignored while a mutation is in flight`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val gate = CompletableDeferred<CalendarResult<BlockDatesResult>>()
        val mayMonth = buildMonth("2027-05")
        val repository = FakeCalendarRepository(
            fetchResponses = ArrayDeque(listOf(CalendarResult.Success(mayMonth), CalendarResult.Success(mayMonth))),
            pendingBlockResult = gate
        )
        val viewModel = HostCalendarViewModel(
            listingId = listingId,
            listingTitle = listingTitle,
            repository = repository,
            initialMonth = "2027-05",
            dispatcher = dispatcher,
            clock = fixedClock
        )

        viewModel.loadMonth()
        advanceUntilIdle()

        viewModel.onSelectDate("2027-05-10")
        viewModel.onReasonChanged("Maintenance")
        viewModel.blockSelectedDates()
        runCurrent()
        assertTrue(viewModel.uiState.value.isMutating)

        viewModel.onSelectDate("2027-05-22")
        viewModel.onReasonChanged("Edited mid-flight")
        viewModel.clearSelection()
        assertEquals("2027-05-10", viewModel.uiState.value.selectedStartDate)
        assertEquals("Maintenance", viewModel.uiState.value.reasonInput)

        gate.complete(
            CalendarResult.ApiError(
                statusCode = 409,
                code = CALENDAR_DATE_CONFIRMED_CODE,
                message = "Cannot block dates that already have a confirmed booking.",
                conflictingDates = listOf("2027-05-10")
            )
        )
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.isMutating)
        assertEquals("2027-05-10", viewModel.uiState.value.selectedStartDate)
        assertEquals("Maintenance", viewModel.uiState.value.reasonInput)
    }

    private fun buildMonth(
        month: String,
        blockedDates: Map<String, String?> = emptyMap(),
        confirmedDates: Set<String> = emptySet()
    ): HostCalendarMonth {
        val yearMonth = YearMonth.parse(month)
        val days = (1..yearMonth.lengthOfMonth()).map { day ->
            val date = "$month-${day.toString().padStart(2, '0')}"
            when {
                date in confirmedDates -> CalendarDay(date, CalendarDayStatus.CONFIRMED, null)
                blockedDates.containsKey(date) -> CalendarDay(date, CalendarDayStatus.BLOCKED, blockedDates[date])
                else -> CalendarDay(date, CalendarDayStatus.AVAILABLE, null)
            }
        }
        return HostCalendarMonth(listingId = listingId, month = month, days = days)
    }

    private class FakeCalendarRepository(
        private val fetchResponses: ArrayDeque<CalendarResult<HostCalendarMonth>> = ArrayDeque(),
        private val blockResponses: ArrayDeque<CalendarResult<BlockDatesResult>> = ArrayDeque(),
        private val unblockResponses: ArrayDeque<CalendarResult<UnblockDatesResult>> = ArrayDeque(),
        private val pendingBlockResult: CompletableDeferred<CalendarResult<BlockDatesResult>>? = null
    ) : CalendarRepository {
        val requestedMonths = mutableListOf<String?>()
        val blockCalls = mutableListOf<Triple<String, String, String?>>()
        val unblockCalls = mutableListOf<Pair<String, String>>()

        override suspend fun fetchHostListingCalendar(
            listingId: String,
            month: String?
        ): CalendarResult<HostCalendarMonth> {
            requestedMonths.add(month)
            return fetchResponses.removeFirstOrNull() ?: CalendarResult.NetworkError
        }

        override suspend fun blockHostListingDates(
            listingId: String,
            startDate: String,
            endDate: String,
            reason: String?
        ): CalendarResult<BlockDatesResult> {
            blockCalls.add(Triple(startDate, endDate, reason))
            pendingBlockResult?.let { return it.await() }
            return blockResponses.removeFirstOrNull() ?: CalendarResult.NetworkError
        }

        override suspend fun unblockHostListingDates(
            listingId: String,
            startDate: String,
            endDate: String
        ): CalendarResult<UnblockDatesResult> {
            unblockCalls.add(startDate to endDate)
            return unblockResponses.removeFirstOrNull() ?: CalendarResult.NetworkError
        }
    }
}
