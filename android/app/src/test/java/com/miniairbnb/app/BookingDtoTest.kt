package com.miniairbnb.app

import com.miniairbnb.app.data.BookingApi
import com.miniairbnb.app.data.BookingListingSummaryDto
import com.miniairbnb.app.data.BookingRequestResponseDto
import com.miniairbnb.app.data.CreateBookingRequestDto
import com.miniairbnb.app.data.GuestBookingDetailDto
import com.miniairbnb.app.data.GuestBookingSummaryDto
import com.miniairbnb.app.data.GuestTripsResponseDto
import com.miniairbnb.app.data.InMemoryTokenStore
import com.miniairbnb.app.data.PublicListingHostDto
import com.miniairbnb.app.data.RemoteBookingRepository
import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.CancelPenaltyType
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.CreateBookingRequest
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.domain.GuestBookingSummary
import com.miniairbnb.app.domain.MAX_GUEST_NOTE_LENGTH
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.formatUtcTimestamp
import com.miniairbnb.app.domain.normalizeGuestNote
import com.miniairbnb.app.domain.validateGuestNote
import java.io.IOException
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

class BookingDtoTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val apiBaseUrl = "http://10.0.2.2:23313"
    private val sampleBookingId = "330e8400-e29b-41d4-a716-446655440001"
    private val sampleListingId = "110e8400-e29b-41d4-a716-446655440001"
    private val sampleGuestId = "440e8400-e29b-41d4-a716-446655440001"
    private val sampleHostId = "550e8400-e29b-41d4-a716-446655440000"

    private val sampleListingDto = BookingListingSummaryDto(
        id = sampleListingId,
        title = "Sunny Marina Loft",
        propertyType = "apartment",
        city = "San Francisco",
        neighborhood = "Marina",
        coverPhotoUrl = "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg"
    )

    private val sampleHostDto = PublicListingHostDto(
        id = sampleHostId,
        fullName = "Jordan Rivera",
        avatarUrl = "/uploads/avatars/jordan.jpg"
    )

    private val sampleSummaryDto = GuestBookingSummaryDto(
        id = sampleBookingId,
        listingId = sampleListingId,
        guestId = sampleGuestId,
        checkIn = "2027-06-10",
        checkOut = "2027-06-13",
        nights = 3,
        guestsCount = 2,
        nightlyPriceSnapshotCents = 12000L,
        cleaningFeeSnapshotCents = 4500L,
        totalPriceCents = 40500L,
        cancellationPolicySnapshot = "moderate",
        status = "pending",
        expiresAt = "2027-06-09T14:30:00.000Z",
        createdAt = "2027-06-08T14:30:00.000Z",
        listing = sampleListingDto,
        host = sampleHostDto
    )

    private val sampleDetailDto = GuestBookingDetailDto(
        id = sampleBookingId,
        listingId = sampleListingId,
        guestId = sampleGuestId,
        checkIn = "2027-06-10",
        checkOut = "2027-06-13",
        nights = 3,
        guestsCount = 2,
        nightlyPriceSnapshotCents = 12000L,
        cleaningFeeSnapshotCents = 4500L,
        totalPriceCents = 40500L,
        cancellationPolicySnapshot = "moderate",
        status = "pending",
        expiresAt = "2027-06-09T14:30:00.000Z",
        createdAt = "2027-06-08T14:30:00.000Z",
        listing = sampleListingDto,
        host = sampleHostDto,
        guestNote = "Arriving around 6 PM.",
        hostDeclineReason = null,
        cancelReason = null,
        cancelPenaltyType = null,
        cancelPenaltyCents = null,
        confirmedAt = null,
        cancelledAt = null,
        updatedAt = "2027-06-08T14:30:00.000Z"
    )

    @Test
    fun `decodes booking detail and trips DTOs matching openapi and omits private fields`() {
        val detailJson = """
            {
              "booking": {
                "id": "$sampleBookingId",
                "listing_id": "$sampleListingId",
                "guest_id": "$sampleGuestId",
                "check_in": "2027-06-10",
                "check_out": "2027-06-13",
                "nights": 3,
                "guests_count": 2,
                "nightly_price_snapshot_cents": 12000,
                "cleaning_fee_snapshot_cents": 4500,
                "total_price_cents": 40500,
                "cancellation_policy_snapshot": "moderate",
                "status": "pending",
                "expires_at": "2027-06-09T14:30:00.000Z",
                "created_at": "2027-06-08T14:30:00.000Z",
                "listing": {
                  "id": "$sampleListingId",
                  "title": "Sunny Marina Loft",
                  "property_type": "apartment",
                  "city": "San Francisco",
                  "neighborhood": "Marina",
                  "cover_photo_url": "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg"
                },
                "host": {
                  "id": "$sampleHostId",
                  "full_name": "Jordan Rivera",
                  "avatar_url": "/uploads/avatars/jordan.jpg"
                },
                "guest_note": "Arriving around 6 PM.",
                "host_decline_reason": null,
                "cancel_reason": null,
                "cancel_penalty_type": null,
                "cancel_penalty_cents": null,
                "confirmed_at": null,
                "cancelled_at": null,
                "updated_at": "2027-06-08T14:30:00.000Z",
                "future_extra_field": "ignored"
              }
            }
        """.trimIndent()

        val decodedDetail = json.decodeFromString<BookingRequestResponseDto>(detailJson)
        assertEquals(sampleDetailDto, decodedDetail.booking)

        val tripsJson = """
            {
              "trips": [
                {
                  "id": "$sampleBookingId",
                  "listing_id": "$sampleListingId",
                  "guest_id": "$sampleGuestId",
                  "check_in": "2027-06-10",
                  "check_out": "2027-06-13",
                  "nights": 3,
                  "guests_count": 2,
                  "nightly_price_snapshot_cents": 12000,
                  "cleaning_fee_snapshot_cents": 4500,
                  "total_price_cents": 40500,
                  "cancellation_policy_snapshot": "moderate",
                  "status": "pending",
                  "expires_at": "2027-06-09T14:30:00.000Z",
                  "created_at": "2027-06-08T14:30:00.000Z",
                  "listing": {
                    "id": "$sampleListingId",
                    "title": "Sunny Marina Loft",
                    "property_type": "apartment",
                    "city": "San Francisco",
                    "neighborhood": "Marina",
                    "cover_photo_url": "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg"
                  },
                  "host": {
                    "id": "$sampleHostId",
                    "full_name": "Jordan Rivera",
                    "avatar_url": "/uploads/avatars/jordan.jpg"
                  }
                }
              ]
            }
        """.trimIndent()

        val decodedTrips = json.decodeFromString<GuestTripsResponseDto>(tripsJson)
        assertEquals(listOf(sampleSummaryDto), decodedTrips.trips)

        // Verify private fields are excluded from both encoded DTO JSON and domain classes.
        val encodedDetailObj = json.parseToJsonElement(json.encodeToString(decodedDetail.booking)).jsonObject
        assertFalse(encodedDetailObj.containsKey("full_address"))
        assertFalse(encodedDetailObj.containsKey("check_in_instructions"))
        val encodedListingObj = json.parseToJsonElement(json.encodeToString(decodedDetail.booking.listing)).jsonObject
        assertFalse(encodedListingObj.containsKey("full_address"))
        assertFalse(encodedListingObj.containsKey("check_in_instructions"))
        val encodedHostObj = json.parseToJsonElement(json.encodeToString(decodedDetail.booking.host)).jsonObject
        assertFalse(encodedHostObj.containsKey("email"))
        assertFalse(encodedHostObj.containsKey("phone"))

        val listingFields = BookingListingSummary::class.java.declaredFields.map { it.name }.toSet()
        assertFalse("fullAddress" in listingFields)
        assertFalse("checkInInstructions" in listingFields)
        val summaryFields = GuestBookingSummary::class.java.declaredFields.map { it.name }.toSet()
        assertFalse("fullAddress" in summaryFields)
        assertFalse("checkInInstructions" in summaryFields)
        val detailFields = GuestBookingDetail::class.java.declaredFields.map { it.name }.toSet()
        assertFalse("fullAddress" in detailFields)
        assertFalse("checkInInstructions" in detailFields)
        val hostFields = PublicListingHost::class.java.declaredFields.map { it.name }.toSet()
        assertFalse("email" in hostFields)
        assertFalse("phone" in hostFields)

        // Verify 64-bit total_price_cents (> Int.MAX_VALUE) decodes without truncation.
        val largeStayJson = detailJson
            .replace("\"nights\": 3", "\"nights\": 365")
            .replace("\"check_out\": \"2027-06-13\"", "\"check_out\": \"2028-06-09\"")
            .replace("\"nightly_price_snapshot_cents\": 12000", "\"nightly_price_snapshot_cents\": 100000000")
            .replace("\"cleaning_fee_snapshot_cents\": 4500", "\"cleaning_fee_snapshot_cents\": 100000000")
            .replace("\"total_price_cents\": 40500", "\"total_price_cents\": 36600000000")
        val decodedLargeStay = json.decodeFromString<BookingRequestResponseDto>(largeStayJson)
        assertEquals(36_600_000_000L, decodedLargeStay.booking.totalPriceCents)

        // Verify CreateBookingRequestDto serializes exact OpenAPI snake_case keys including explicit null guest_note.
        val createWithNullNote = CreateBookingRequestDto(
            listingId = sampleListingId,
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            guestsCount = 2,
            guestNote = null
        )
        val encodedCreateObj = json.parseToJsonElement(json.encodeToString(createWithNullNote)).jsonObject
        assertEquals(sampleListingId, encodedCreateObj["listing_id"]?.jsonPrimitive?.content)
        assertEquals("2027-06-10", encodedCreateObj["check_in"]?.jsonPrimitive?.content)
        assertEquals("2027-06-13", encodedCreateObj["check_out"]?.jsonPrimitive?.content)
        assertEquals("2", encodedCreateObj["guests_count"]?.jsonPrimitive?.content)
        assertEquals(JsonNull, encodedCreateObj["guest_note"])
    }

    @Test
    fun `enum mappings, note validation, subtotal helper, and formatUtcTimestamp match contract`() {
        assertEquals(BookingStatus.PENDING, BookingStatus.fromApiValue("pending"))
        assertEquals(BookingStatus.CONFIRMED, BookingStatus.fromApiValue("confirmed"))
        assertEquals(BookingStatus.DECLINED, BookingStatus.fromApiValue("declined"))
        assertEquals(BookingStatus.CANCELLED_BY_GUEST, BookingStatus.fromApiValue("cancelled_by_guest"))
        assertEquals(BookingStatus.CANCELLED_BY_HOST, BookingStatus.fromApiValue("cancelled_by_host"))
        assertEquals(BookingStatus.EXPIRED, BookingStatus.fromApiValue("expired"))
        assertEquals(BookingStatus.COMPLETED, BookingStatus.fromApiValue("completed"))
        assertNull(BookingStatus.fromApiValue("unknown"))
        assertEquals("Pending approval", BookingStatus.PENDING.displayLabel)
        assertEquals("Cancelled", BookingStatus.CANCELLED_BY_GUEST.displayLabel)
        assertEquals("Cancelled", BookingStatus.CANCELLED_BY_HOST.displayLabel)

        assertEquals(CancelPenaltyType.FREE_CANCEL, CancelPenaltyType.fromApiValue("free_cancel"))
        assertEquals(CancelPenaltyType.LATE_CANCEL, CancelPenaltyType.fromApiValue("late_cancel"))
        assertNull(CancelPenaltyType.fromApiValue("other"))

        assertEquals("Jun 9, 2027, 14:30 UTC", formatUtcTimestamp("2027-06-09T14:30:00.000Z"))
        assertEquals("Jun 9, 2027, 00:05 UTC", formatUtcTimestamp("2027-06-09T00:05:00Z"))
        assertEquals("Dec 31, 2027, 23:59 UTC", formatUtcTimestamp(" 2027-12-31T23:59:59.999Z "))
        assertNull(formatUtcTimestamp(""))
        assertNull(formatUtcTimestamp("2027-06-09"))
        assertNull(formatUtcTimestamp("not-a-timestamp"))

        assertNull(normalizeGuestNote(null))
        assertNull(normalizeGuestNote("   "))
        assertEquals("Late check-in please", normalizeGuestNote("  Late check-in please  "))
        assertNull(validateGuestNote(null))
        assertNull(validateGuestNote("a".repeat(MAX_GUEST_NOTE_LENGTH)))
        assertNotNull(validateGuestNote("a".repeat(MAX_GUEST_NOTE_LENGTH + 1)))
        assertNotNull(validateGuestNote("bad\u0000note"))
    }

    @Test
    fun `remote repository handles create, trips, detail, and resolves coverPhotoUrl and host avatarUrl`() = runTest {
        val fakeApi = FakeBookingApi(
            createResponse = Response.success(201, BookingRequestResponseDto(booking = sampleDetailDto)),
            tripsResponse = Response.success(GuestTripsResponseDto(trips = listOf(sampleSummaryDto))),
            detailResponse = Response.success(
                BookingRequestResponseDto(
                    booking = sampleDetailDto.copy(
                        status = "cancelled_by_guest",
                        cancelReason = "Plans changed",
                        cancelPenaltyType = "late_cancel",
                        cancelPenaltyCents = 12000L,
                        cancelledAt = "2027-06-09T10:00:00.000Z"
                    )
                )
            )
        )
        val tokenStore = InMemoryTokenStore(initialToken = "session-token-123")
        val repository = RemoteBookingRepository(
            api = fakeApi,
            tokenStore = tokenStore,
            json = json,
            apiBaseUrl = apiBaseUrl
        )

        val createResult = repository.createBookingRequest(
            CreateBookingRequest(
                listingId = " $sampleListingId ",
                checkIn = " 2027-06-10 ",
                checkOut = " 2027-06-13 ",
                guestsCount = 2,
                guestNote = "   "
            )
        )
        assertEquals("Bearer session-token-123", fakeApi.lastCreateAuth)
        assertEquals(
            CreateBookingRequestDto(
                listingId = sampleListingId,
                checkIn = "2027-06-10",
                checkOut = "2027-06-13",
                guestsCount = 2,
                guestNote = null
            ),
            fakeApi.lastCreateBody
        )
        assertTrue(createResult is BookingResult.Success)
        val created = (createResult as BookingResult.Success).data
        assertEquals(sampleBookingId, created.id)
        assertEquals(BookingStatus.PENDING, created.status)
        assertEquals(CancellationPolicy.MODERATE, created.cancellationPolicySnapshot)
        assertEquals(PropertyType.APARTMENT, created.listing.propertyType)
        assertEquals(36000L, created.subtotalCents)
        assertEquals(40500L, created.totalPriceCents)
        assertEquals("Arriving around 6 PM.", created.guestNote)
        assertEquals(created.id, created.toSummary().id)
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
            repository.resolveMediaUrl(created.listing.coverPhotoUrl)
        )
        assertEquals(
            "http://10.0.2.2:23313/uploads/avatars/jordan.jpg",
            repository.resolveMediaUrl(created.host.avatarUrl)
        )
        assertNull(repository.resolveMediaUrl(null))
        assertNull(repository.resolveMediaUrl("https://evil.example/a.jpg"))

        val tripsResult = repository.fetchGuestTrips()
        assertEquals("Bearer session-token-123", fakeApi.lastTripsAuth)
        assertTrue(tripsResult is BookingResult.Success)
        val trips = (tripsResult as BookingResult.Success).data
        assertEquals(1, trips.size)
        assertEquals(36000L, trips.first().subtotalCents)
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
            repository.resolveMediaUrl(trips.first().listing.coverPhotoUrl)
        )
        assertEquals(
            "http://10.0.2.2:23313/uploads/avatars/jordan.jpg",
            repository.resolveMediaUrl(trips.first().host.avatarUrl)
        )

        val detailResult = repository.fetchGuestBookingDetail(" $sampleBookingId ")
        assertEquals("Bearer session-token-123", fakeApi.lastDetailAuth)
        assertEquals(sampleBookingId, fakeApi.lastDetailBookingId)
        assertTrue(detailResult is BookingResult.Success)
        val detail = (detailResult as BookingResult.Success).data
        assertEquals(BookingStatus.CANCELLED_BY_GUEST, detail.status)
        assertEquals(CancelPenaltyType.LATE_CANCEL, detail.cancelPenaltyType)
        assertEquals(12000L, detail.cancelPenaltyCents)
        assertEquals("Plans changed", detail.cancelReason)
    }

    @Test
    fun `remote repository maps 401, 403, 404, 409 unavailable_dates, 400 validation, IOException, and cancellation`() =
        runTest {
            val fakeApi = FakeBookingApi(
                createResponse = Response.success(201, BookingRequestResponseDto(booking = sampleDetailDto)),
                tripsResponse = Response.success(GuestTripsResponseDto(trips = listOf(sampleSummaryDto))),
                detailResponse = Response.success(BookingRequestResponseDto(booking = sampleDetailDto))
            )
            val emptyTokenStore = InMemoryTokenStore(initialToken = null)
            val unauthRepo = RemoteBookingRepository(
                api = fakeApi,
                tokenStore = emptyTokenStore,
                json = json,
                apiBaseUrl = apiBaseUrl
            )
            assertEquals(BookingResult.Unauthorized, unauthRepo.fetchGuestTrips())
            assertNull(fakeApi.lastTripsAuth)

            // Malformed token containing newline is cleared and mapped to Unauthorized.
            val badTokenStore = InMemoryTokenStore(initialToken = "bad\ntoken")
            val badTokenRepo = RemoteBookingRepository(
                api = fakeApi,
                tokenStore = badTokenStore,
                json = json,
                apiBaseUrl = apiBaseUrl
            )
            assertEquals(BookingResult.Unauthorized, badTokenRepo.fetchGuestBookingDetail(sampleBookingId))
            assertNull(badTokenStore.readToken())

            val tokenStore = InMemoryTokenStore(initialToken = "valid-token")
            val repository = RemoteBookingRepository(
                api = fakeApi,
                tokenStore = tokenStore,
                json = json,
                apiBaseUrl = apiBaseUrl
            )
            val jsonMediaType = "application/json".toMediaType()
            val sampleRequest = CreateBookingRequest(
                listingId = sampleListingId,
                checkIn = "2027-06-10",
                checkOut = "2027-06-13",
                guestsCount = 2,
                guestNote = "Hello"
            )

            // 401 Unauthorized
            fakeApi.tripsResponse = Response.error(
                401,
                """{"error":{"code":"UNAUTHORIZED","message":"Authentication is required."}}"""
                    .toResponseBody(jsonMediaType)
            )
            assertEquals(BookingResult.Unauthorized, repository.fetchGuestTrips())

            // 403 SELF_BOOKING_NOT_ALLOWED and 403 FORBIDDEN
            fakeApi.createResponse = Response.error(
                403,
                """{"error":{"code":"SELF_BOOKING_NOT_ALLOWED","message":"You cannot book your own listing."}}"""
                    .toResponseBody(jsonMediaType)
            )
            val selfBooking = repository.createBookingRequest(sampleRequest)
            assertEquals(
                BookingResult.Forbidden(
                    message = "You cannot book your own listing.",
                    code = "SELF_BOOKING_NOT_ALLOWED"
                ),
                selfBooking
            )

            fakeApi.detailResponse = Response.error(
                403,
                """{"error":{"code":"FORBIDDEN","message":"You do not have permission to view this booking."}}"""
                    .toResponseBody(jsonMediaType)
            )
            val detailForbidden = repository.fetchGuestBookingDetail(sampleBookingId)
            assertEquals(
                BookingResult.Forbidden(
                    message = "You do not have permission to view this booking.",
                    code = "FORBIDDEN"
                ),
                detailForbidden
            )

            // 404 NotFound on detail and create
            fakeApi.detailResponse = Response.error(
                404,
                """{"error":{"code":"NOT_FOUND","message":"Booking not found."}}"""
                    .toResponseBody(jsonMediaType)
            )
            assertEquals(
                BookingResult.NotFound(message = "Booking not found."),
                repository.fetchGuestBookingDetail(sampleBookingId)
            )

            fakeApi.createResponse = Response.error(
                404,
                """{"error":{"code":"NOT_FOUND","message":"Listing not found."}}"""
                    .toResponseBody(jsonMediaType)
            )
            assertEquals(
                BookingResult.NotFound(message = "Listing not found."),
                repository.createBookingRequest(sampleRequest)
            )

            // 409 Conflict with details.unavailable_dates
            val conflictBody = """
                {
                  "error": {
                    "code": "BOOKING_DATES_UNAVAILABLE",
                    "message": "Selected dates are not available.",
                    "details": {
                      "unavailable_dates": ["2027-06-11", "2027-06-12", "2027-06-11"]
                    }
                  }
                }
            """.trimIndent()
            fakeApi.createResponse = Response.error(409, conflictBody.toResponseBody(jsonMediaType))
            val conflictResult = repository.createBookingRequest(sampleRequest)
            assertEquals(
                BookingResult.Conflict(
                    message = "Selected dates are not available.",
                    unavailableDates = listOf("2027-06-11", "2027-06-12")
                ),
                conflictResult
            )

            // 400 VALIDATION_ERROR with field issues
            val validationBody = """
                {
                  "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Invalid booking request.",
                    "details": {
                      "issues": [
                        { "path": "guest_note", "message": "Guest note must be at most 500 characters." }
                      ]
                    }
                  }
                }
            """.trimIndent()
            fakeApi.createResponse = Response.error(400, validationBody.toResponseBody(jsonMediaType))
            val validationResult = repository.createBookingRequest(sampleRequest)
            assertEquals(
                BookingResult.ApiError(
                    code = "VALIDATION_ERROR",
                    message = "Invalid booking request.",
                    fieldErrors = mapOf("guest_note" to "Guest note must be at most 500 characters.")
                ),
                validationResult
            )

            // Unexpected details field type still preserves top-level error code and message.
            val unexpectedDetailsBody = """
                {
                  "error": {
                    "code": "BELOW_MIN_NIGHTS",
                    "message": "Minimum stay is 4 nights.",
                    "details": {
                      "issues": "unexpected-shape",
                      "min_nights": 4
                    }
                  }
                }
            """.trimIndent()
            fakeApi.createResponse = Response.error(400, unexpectedDetailsBody.toResponseBody(jsonMediaType))
            assertEquals(
                BookingResult.ApiError(
                    code = "BELOW_MIN_NIGHTS",
                    message = "Minimum stay is 4 nights.",
                    fieldErrors = emptyMap()
                ),
                repository.createBookingRequest(sampleRequest)
            )

            // IOException maps to NetworkError
            fakeApi.throwOnCreate = IOException("connection refused")
            val networkResult = repository.createBookingRequest(sampleRequest)
            assertTrue(networkResult is BookingResult.NetworkError)
            assertTrue((networkResult as BookingResult.NetworkError).message.isNotBlank())

            // CancellationException is rethrown, never swallowed
            fakeApi.throwOnCreate = CancellationException("cancelled")
            var caughtCancellation = false
            try {
                repository.createBookingRequest(sampleRequest)
            } catch (_: CancellationException) {
                caughtCancellation = true
            }
            assertTrue(caughtCancellation)
        }

    @Test
    fun `remote repository rejects invalid payloads and path traversal and wires through AppContainer`() = runTest {
        val fakeApi = FakeBookingApi(
            createResponse = Response.success(
                201,
                BookingRequestResponseDto(booking = sampleDetailDto.copy(totalPriceCents = 99999L))
            ),
            tripsResponse = Response.success(
                GuestTripsResponseDto(trips = listOf(sampleSummaryDto.copy(status = "unknown_status")))
            ),
            detailResponse = Response.success(
                BookingRequestResponseDto(booking = sampleDetailDto.copy(cancelPenaltyType = "invalid_penalty"))
            )
        )
        val repository = RemoteBookingRepository(
            api = fakeApi,
            tokenStore = InMemoryTokenStore(initialToken = "valid-token"),
            json = json,
            apiBaseUrl = apiBaseUrl
        )

        val invalidCreate = repository.createBookingRequest(
            CreateBookingRequest(
                listingId = sampleListingId,
                checkIn = "2027-06-10",
                checkOut = "2027-06-13",
                guestsCount = 2
            )
        )
        assertEquals("INVALID_RESPONSE", (invalidCreate as BookingResult.ApiError).code)

        val invalidTrips = repository.fetchGuestTrips()
        assertEquals("INVALID_RESPONSE", (invalidTrips as BookingResult.ApiError).code)

        val invalidDetail = repository.fetchGuestBookingDetail(sampleBookingId)
        assertEquals("INVALID_RESPONSE", (invalidDetail as BookingResult.ApiError).code)

        val unsafePathResult = repository.fetchGuestBookingDetail("../secret")
        assertEquals("VALIDATION_ERROR", (unsafePathResult as BookingResult.ApiError).code)

        val container = AppContainer(apiBaseUrl = apiBaseUrl)
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/photo.jpg",
            container.bookingRepository.resolveMediaUrl("/uploads/listings/photo.jpg")
        )
    }

    private class FakeBookingApi(
        var createResponse: Response<BookingRequestResponseDto>,
        var tripsResponse: Response<GuestTripsResponseDto>,
        var detailResponse: Response<BookingRequestResponseDto>
    ) : BookingApi {
        var lastCreateAuth: String? = null
        var lastCreateBody: CreateBookingRequestDto? = null
        var lastTripsAuth: String? = null
        var lastDetailAuth: String? = null
        var lastDetailBookingId: String? = null
        var throwOnCreate: Throwable? = null

        override suspend fun createBookingRequest(
            authorization: String,
            body: CreateBookingRequestDto
        ): Response<BookingRequestResponseDto> {
            lastCreateAuth = authorization
            lastCreateBody = body
            throwOnCreate?.let { throw it }
            return createResponse
        }

        override suspend fun listGuestTrips(authorization: String): Response<GuestTripsResponseDto> {
            lastTripsAuth = authorization
            return tripsResponse
        }

        override suspend fun getGuestBookingDetail(
            authorization: String,
            bookingId: String
        ): Response<BookingRequestResponseDto> {
            lastDetailAuth = authorization
            lastDetailBookingId = bookingId
            return detailResponse
        }
    }
}
