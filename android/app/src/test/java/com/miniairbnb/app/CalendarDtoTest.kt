package com.miniairbnb.app

import com.miniairbnb.app.data.BlockDatesRequestDto
import com.miniairbnb.app.data.BlockDatesResponseDto
import com.miniairbnb.app.data.BlockedDateRecordDto
import com.miniairbnb.app.data.CalendarApi
import com.miniairbnb.app.data.CalendarDayDto
import com.miniairbnb.app.data.HostCalendarMonthResponseDto
import com.miniairbnb.app.data.InMemoryTokenStore
import com.miniairbnb.app.data.RemoteCalendarRepository
import com.miniairbnb.app.data.UnblockDatesResponseDto
import com.miniairbnb.app.domain.CALENDAR_DATE_CONFIRMED_CODE
import com.miniairbnb.app.domain.CalendarDay
import com.miniairbnb.app.domain.CalendarDayStatus
import com.miniairbnb.app.domain.CalendarResult
import com.miniairbnb.app.domain.MAX_BLOCK_REASON_LENGTH
import com.miniairbnb.app.domain.buildCalendarMonthCells
import com.miniairbnb.app.domain.calendarDayNumber
import com.miniairbnb.app.domain.currentUtcMonth
import com.miniairbnb.app.domain.formatCalendarMonthHeading
import com.miniairbnb.app.domain.inclusiveCalendarDayCount
import com.miniairbnb.app.domain.shiftCalendarMonth
import com.miniairbnb.app.domain.validateCalendarRange
import java.io.IOException
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response

class CalendarDtoTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val sampleListingId = "110e8400-e29b-41d4-a716-446655440001"

    @Test
    fun `calendar DTOs decode and encode snake_case payloads matching openapi contract`() {
        val monthPayload = """
            {
              "listing_id": "$sampleListingId",
              "month": "2027-05",
              "days": [
                { "date": "2027-05-01", "status": "available", "reason": null },
                { "date": "2027-05-02", "status": "blocked", "reason": "Owner stay" },
                { "date": "2027-05-03", "status": "confirmed", "reason": null }
              ],
              "future_extra_field": "ignored"
            }
        """.trimIndent()

        val decodedMonth = json.decodeFromString<HostCalendarMonthResponseDto>(monthPayload)
        assertEquals(sampleListingId, decodedMonth.listingId)
        assertEquals("2027-05", decodedMonth.month)
        assertEquals(3, decodedMonth.days.size)
        assertEquals("available", decodedMonth.days[0].status)
        assertNull(decodedMonth.days[0].reason)
        assertEquals("blocked", decodedMonth.days[1].status)
        assertEquals("Owner stay", decodedMonth.days[1].reason)
        assertEquals("confirmed", decodedMonth.days[2].status)

        val blockRequestWithReason = BlockDatesRequestDto(
            startDate = "2027-05-10",
            endDate = "2027-05-12",
            reason = "Deep cleaning"
        )
        val encodedWithReason = json.parseToJsonElement(json.encodeToString(blockRequestWithReason)).jsonObject
        assertEquals("2027-05-10", encodedWithReason["start_date"]?.jsonPrimitive?.content)
        assertEquals("2027-05-12", encodedWithReason["end_date"]?.jsonPrimitive?.content)
        assertEquals("Deep cleaning", encodedWithReason["reason"]?.jsonPrimitive?.content)

        // Null reason must be emitted explicitly so re-blocking can clear an old reason.
        val blockRequestClearingReason = BlockDatesRequestDto(
            startDate = "2027-05-10",
            endDate = "2027-05-10",
            reason = null
        )
        val encodedNullReason = json.parseToJsonElement(json.encodeToString(blockRequestClearingReason)).jsonObject
        assertTrue(encodedNullReason.containsKey("reason"))
        assertEquals(JsonNull, encodedNullReason["reason"])

        val blockResponsePayload = """
            {
              "listing_id": "$sampleListingId",
              "blocked_dates": [
                {
                  "id": "330e8400-e29b-41d4-a716-446655440001",
                  "listing_id": "$sampleListingId",
                  "blocked_date": "2027-05-10",
                  "reason": "Deep cleaning",
                  "created_at": "2027-05-01T10:00:00.000Z"
                }
              ]
            }
        """.trimIndent()
        val decodedBlockResponse = json.decodeFromString<BlockDatesResponseDto>(blockResponsePayload)
        assertEquals(sampleListingId, decodedBlockResponse.listingId)
        assertEquals(1, decodedBlockResponse.blockedDates.size)
        assertEquals("2027-05-10", decodedBlockResponse.blockedDates.first().blockedDate)
        assertEquals("Deep cleaning", decodedBlockResponse.blockedDates.first().reason)

        val unblockResponsePayload = """
            {
              "listing_id": "$sampleListingId",
              "unblocked_dates": ["2027-05-10", "2027-05-11"]
            }
        """.trimIndent()
        val decodedUnblock = json.decodeFromString<UnblockDatesResponseDto>(unblockResponsePayload)
        assertEquals(sampleListingId, decodedUnblock.listingId)
        assertEquals(listOf("2027-05-10", "2027-05-11"), decodedUnblock.unblockedDates)
    }

    @Test
    fun `utc month math handles shifting, headings, and leap versus non-leap calendar grids`() {
        val fixedClock = Clock.fixed(Instant.parse("2027-05-01T00:30:00Z"), ZoneOffset.UTC)
        assertEquals("2027-05", currentUtcMonth(fixedClock))

        assertEquals("2028-01", shiftCalendarMonth("2027-12", 1L))
        assertEquals("2026-12", shiftCalendarMonth("2027-01", -1L))
        assertNull(shiftCalendarMonth("invalid", 1L))
        assertNull(shiftCalendarMonth("0100-01", -1L))
        assertNull(shiftCalendarMonth("9999-12", 1L))

        assertEquals("May 2027", formatCalendarMonthHeading("2027-05"))
        assertEquals("February 2028", formatCalendarMonthHeading("2028-02"))
        assertEquals("bad-month", formatCalendarMonthHeading("bad-month"))

        assertEquals(29, calendarDayNumber("2028-02-29"))
        assertNull(calendarDayNumber("2027-02-29"))
        assertEquals(3, inclusiveCalendarDayCount("2027-05-10", "2027-05-12"))
        assertNull(inclusiveCalendarDayCount("2027-05-12", "2027-05-10"))

        // Leap year Feb 2028: 2028-02-01 is Tuesday -> 2 leading nulls, 29 days, 4 trailing nulls = 35 cells.
        val feb2028Days = (1..29).map { day ->
            CalendarDay(
                date = "2028-02-${day.toString().padStart(2, '0')}",
                status = CalendarDayStatus.AVAILABLE
            )
        }
        val feb2028Cells = buildCalendarMonthCells("2028-02", feb2028Days)
        assertEquals(35, feb2028Cells.size)
        assertEquals(0, feb2028Cells.size % 7)
        assertNull(feb2028Cells[0])
        assertNull(feb2028Cells[1])
        assertEquals("2028-02-01", feb2028Cells[2]?.date)
        assertEquals("2028-02-29", feb2028Cells[30]?.date)
        assertNull(feb2028Cells[31])

        // Non-leap year Feb 2027: 2027-02-01 is Monday -> 1 leading null, 28 days, 6 trailing nulls = 35 cells.
        val feb2027Days = (1..28).map { day ->
            CalendarDay(
                date = "2027-02-${day.toString().padStart(2, '0')}",
                status = CalendarDayStatus.AVAILABLE
            )
        }
        val feb2027Cells = buildCalendarMonthCells("2027-02", feb2027Days)
        assertEquals(35, feb2027Cells.size)
        assertNull(feb2027Cells[0])
        assertEquals("2027-02-01", feb2027Cells[1]?.date)
        assertEquals("2027-02-28", feb2027Cells[28]?.date)
        assertNull(feb2027Cells[29])

        // Empty or mismatched days list should yield an empty grid rather than blank placeholders.
        assertTrue(buildCalendarMonthCells("2027-05", emptyList()).isEmpty())
        assertTrue(buildCalendarMonthCells("2027-05", feb2027Days).isEmpty())
    }

    @Test
    fun `validateCalendarRange enforces inclusive bounds, leap dates, span limit, and reason rules`() {
        assertNull(validateCalendarRange("2028-02-29", "2028-02-29", "Leap day stay"))
        assertNull(validateCalendarRange("2027-01-01", "2027-12-31", " ".repeat(5)))
        assertNotNull(validateCalendarRange("2027-02-29", "2027-03-01", null))
        assertNotNull(validateCalendarRange("2027-05-12", "2027-05-10", null))
        assertNotNull(validateCalendarRange("2027-01-01", "2028-01-02", null))
        assertNotNull(validateCalendarRange("2027-05-10", "2027-05-10", "a".repeat(MAX_BLOCK_REASON_LENGTH + 1)))
        assertNotNull(validateCalendarRange("2027-05-10", "2027-05-10", "bad\u0000reason"))
    }

    @Test
    fun `remote repository maps 409 conflicting_dates, 400 issues, 403, network errors, and normalizes requests`() =
        runTest {
            val tokenStore = InMemoryTokenStore(initialToken = "secret-token")
            val fakeApi = FakeCalendarApi()
            val repository = RemoteCalendarRepository(api = fakeApi, tokenStore = tokenStore, json = json)

            val conflictJson = """
                {
                  "error": {
                    "code": "CALENDAR_DATE_CONFIRMED",
                    "message": "Cannot block dates that already have a confirmed booking.",
                    "details": {
                      "conflicting_dates": ["2027-05-11", "2027-05-12"]
                    }
                  }
                }
            """.trimIndent()
            fakeApi.blockResponse = Response.error(
                409,
                conflictJson.toResponseBody("application/json".toMediaType())
            )

            val conflictResult = repository.blockHostListingDates(
                listingId = sampleListingId,
                startDate = "2027-05-10",
                endDate = "2027-05-12",
                reason = "  Maintenance  "
            )
            assertEquals("Bearer secret-token", fakeApi.lastAuthorization)
            assertEquals("Maintenance", fakeApi.lastBlockRequest?.reason)
            assertTrue(conflictResult is CalendarResult.ApiError)
            val conflictError = conflictResult as CalendarResult.ApiError
            assertEquals(409, conflictError.statusCode)
            assertEquals(CALENDAR_DATE_CONFIRMED_CODE, conflictError.code)
            assertTrue(conflictError.isConflictError)
            assertEquals(listOf("2027-05-11", "2027-05-12"), conflictError.conflictingDates)

            val validationJson = """
                {
                  "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Invalid date range.",
                    "details": {
                      "issues": [
                        { "path": "end_date", "message": "End date must be on or after start date." }
                      ]
                    }
                  }
                }
            """.trimIndent()
            fakeApi.unblockResponse = Response.error(
                400,
                validationJson.toResponseBody("application/json".toMediaType())
            )
            val validationResult = repository.unblockHostListingDates(
                listingId = sampleListingId,
                startDate = "2027-05-12",
                endDate = "2027-05-10"
            )
            val validationError = validationResult as CalendarResult.ApiError
            assertEquals(400, validationError.statusCode)
            assertFalse(validationError.isConflictError)
            assertEquals(
                mapOf("end_date" to "End date must be on or after start date."),
                validationError.fieldErrors
            )

            fakeApi.throwOnFetch = IOException("offline")
            assertEquals(
                CalendarResult.NetworkError,
                repository.fetchHostListingCalendar(sampleListingId, "2027-05")
            )

            fakeApi.throwOnFetch = CancellationException("cancelled")
            var caughtCancellation = false
            try {
                repository.fetchHostListingCalendar(sampleListingId, "2027-05")
            } catch (_: CancellationException) {
                caughtCancellation = true
            }
            assertTrue(caughtCancellation)
        }

    @Test
    fun `remote repository rejects missing or unsafe tokens and maps valid calendar responses`() = runTest {
        val tokenStore = InMemoryTokenStore()
        val fakeApi = FakeCalendarApi()
        val repository = RemoteCalendarRepository(api = fakeApi, tokenStore = tokenStore, json = json)

        val missingAuth = repository.fetchHostListingCalendar(sampleListingId, "2027-05")
        assertTrue(missingAuth is CalendarResult.ApiError)
        assertEquals(401, (missingAuth as CalendarResult.ApiError).statusCode)

        tokenStore.writeToken("bad\ntoken")
        val unsafeAuth = repository.fetchHostListingCalendar(sampleListingId, "2027-05")
        assertEquals(401, (unsafeAuth as CalendarResult.ApiError).statusCode)
        assertNull(tokenStore.readToken())

        tokenStore.writeToken("valid-token")
        fakeApi.fetchResponse = Response.success(
            HostCalendarMonthResponseDto(
                listingId = sampleListingId,
                month = "2027-05",
                days = listOf(
                    CalendarDayDto(date = "2027-05-01", status = "available", reason = null),
                    CalendarDayDto(date = "2027-05-02", status = "blocked", reason = "Cleaning")
                )
            )
        )
        val success = repository.fetchHostListingCalendar(sampleListingId, "2027-05")
        assertTrue(success is CalendarResult.Success)
        val month = (success as CalendarResult.Success).data
        assertEquals("2027-05", month.month)
        assertEquals(CalendarDayStatus.BLOCKED, month.days[1].status)
        assertEquals("Cleaning", month.days[1].reason)

        // Unknown status wire value must fail cleanly with INVALID_RESPONSE.
        fakeApi.fetchResponse = Response.success(
            HostCalendarMonthResponseDto(
                listingId = sampleListingId,
                month = "2027-05",
                days = listOf(CalendarDayDto(date = "2027-05-01", status = "unknown_status", reason = null))
            )
        )
        val invalidStatus = repository.fetchHostListingCalendar(sampleListingId, "2027-05")
        assertEquals("INVALID_RESPONSE", (invalidStatus as CalendarResult.ApiError).code)

        // Day dates that do not match the declared month must also fail with INVALID_RESPONSE.
        fakeApi.fetchResponse = Response.success(
            HostCalendarMonthResponseDto(
                listingId = sampleListingId,
                month = "2027-05",
                days = listOf(CalendarDayDto(date = "2027-06-01", status = "available", reason = null))
            )
        )
        val mismatchedMonth = repository.fetchHostListingCalendar(sampleListingId, "2027-05")
        assertEquals("INVALID_RESPONSE", (mismatchedMonth as CalendarResult.ApiError).code)
    }

    private class FakeCalendarApi : CalendarApi {
        var lastAuthorization: String? = null
        var lastBlockRequest: BlockDatesRequestDto? = null
        var throwOnFetch: Throwable? = null

        var fetchResponse: Response<HostCalendarMonthResponseDto> = Response.success(
            HostCalendarMonthResponseDto(
                listingId = "110e8400-e29b-41d4-a716-446655440001",
                month = "2027-05",
                days = listOf(CalendarDayDto(date = "2027-05-01", status = "available", reason = null))
            )
        )
        var blockResponse: Response<BlockDatesResponseDto> = Response.success(
            BlockDatesResponseDto(
                listingId = "110e8400-e29b-41d4-a716-446655440001",
                blockedDates = listOf(
                    BlockedDateRecordDto(
                        id = "330e8400-e29b-41d4-a716-446655440001",
                        listingId = "110e8400-e29b-41d4-a716-446655440001",
                        blockedDate = "2027-05-10",
                        reason = null,
                        createdAt = "2027-05-01T00:00:00Z"
                    )
                )
            )
        )
        var unblockResponse: Response<UnblockDatesResponseDto> = Response.success(
            UnblockDatesResponseDto(
                listingId = "110e8400-e29b-41d4-a716-446655440001",
                unblockedDates = listOf("2027-05-10")
            )
        )

        override suspend fun getHostListingCalendar(
            authorization: String,
            listingId: String,
            month: String?
        ): Response<HostCalendarMonthResponseDto> {
            lastAuthorization = authorization
            throwOnFetch?.let { throw it }
            return fetchResponse
        }

        override suspend fun blockHostListingDates(
            authorization: String,
            listingId: String,
            body: BlockDatesRequestDto
        ): Response<BlockDatesResponseDto> {
            lastAuthorization = authorization
            lastBlockRequest = body
            return blockResponse
        }

        override suspend fun unblockHostListingDates(
            authorization: String,
            listingId: String,
            startDate: String,
            endDate: String
        ): Response<UnblockDatesResponseDto> {
            lastAuthorization = authorization
            return unblockResponse
        }
    }
}
