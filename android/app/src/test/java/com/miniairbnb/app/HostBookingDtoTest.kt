package com.miniairbnb.app

import com.miniairbnb.app.data.BookingApi
import com.miniairbnb.app.data.BookingListingSummaryDto
import com.miniairbnb.app.data.BookingRequestResponseDto
import com.miniairbnb.app.data.CancelBookingPreviewResponseDto
import com.miniairbnb.app.data.ConfirmHostBookingResponseDto
import com.miniairbnb.app.data.CreateBookingRequestDto
import com.miniairbnb.app.data.DeclineHostBookingRequestDto
import com.miniairbnb.app.data.GuestBookingDetailDto
import com.miniairbnb.app.data.GuestCancelBookingRequestDto
import com.miniairbnb.app.data.GuestTripsResponseDto
import com.miniairbnb.app.data.HostBookingApi
import com.miniairbnb.app.data.HostBookingDetailDto
import com.miniairbnb.app.data.HostBookingResponseDto
import com.miniairbnb.app.data.HostBookingsResponseDto
import com.miniairbnb.app.data.HostCancelBookingRequestDto
import com.miniairbnb.app.data.InMemoryTokenStore
import com.miniairbnb.app.data.PublicListingHostDto
import com.miniairbnb.app.data.RemoteBookingRepository
import com.miniairbnb.app.data.RemoteHostBookingRepository
import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.BookingStatusGroup
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.ConfirmHostBookingOutcome
import com.miniairbnb.app.domain.HostBookingDetail
import com.miniairbnb.app.domain.MAX_DECLINE_REASON_LENGTH
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.findOverlappingPendingBookingIds
import com.miniairbnb.app.domain.normalizeDeclineReason
import com.miniairbnb.app.domain.validateDeclineReason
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

class HostBookingDtoTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val apiBaseUrl = "http://10.0.2.2:23313"
    private val jsonMediaType = "application/json".toMediaType()
    private val sampleBookingId = "330e8400-e29b-41d4-a716-446655440001"
    private val sampleListingId = "110e8400-e29b-41d4-a716-446655440001"
    private val secondListingId = "110e8400-e29b-41d4-a716-446655440002"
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

    private val sampleGuestDto = PublicListingHostDto(
        id = sampleGuestId,
        fullName = "Taylor Chen",
        avatarUrl = "/uploads/avatars/taylor.jpg"
    )

    private val sampleHostDto = PublicListingHostDto(
        id = sampleHostId,
        fullName = "Jordan Rivera",
        avatarUrl = "/uploads/avatars/jordan.jpg"
    )

    private val sampleHostBookingDto = HostBookingDetailDto(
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
        guestNote = "Arriving around 6 PM.",
        hostDeclineReason = null,
        cancelReason = null,
        cancelPenaltyType = null,
        cancelPenaltyCents = null,
        expiresAt = "2027-06-09T14:30:00.000Z",
        confirmedAt = null,
        cancelledAt = null,
        createdAt = "2027-06-08T14:30:00.000Z",
        updatedAt = "2027-06-08T14:30:00.000Z",
        listing = sampleListingDto,
        guest = sampleGuestDto
    )

    private val sampleGuestBookingDetailDto = GuestBookingDetailDto(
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
    fun `decodes host booking DTOs matching openapi and serializes decline request`() {
        val listJson = """
            {
              "bookings": [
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
                  "guest_note": "Arriving around 6 PM.",
                  "host_decline_reason": null,
                  "cancel_reason": null,
                  "cancel_penalty_type": null,
                  "cancel_penalty_cents": null,
                  "expires_at": "2027-06-09T14:30:00.000Z",
                  "confirmed_at": null,
                  "cancelled_at": null,
                  "created_at": "2027-06-08T14:30:00.000Z",
                  "updated_at": "2027-06-08T14:30:00.000Z",
                  "listing": {
                    "id": "$sampleListingId",
                    "title": "Sunny Marina Loft",
                    "property_type": "apartment",
                    "city": "San Francisco",
                    "neighborhood": "Marina",
                    "cover_photo_url": "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg"
                  },
                  "guest": {
                    "id": "$sampleGuestId",
                    "full_name": "Taylor Chen",
                    "avatar_url": "/uploads/avatars/taylor.jpg"
                  },
                  "future_extra_field": "ignored"
                }
              ]
            }
        """.trimIndent()

        val decodedList = json.decodeFromString<HostBookingsResponseDto>(listJson)
        assertEquals(listOf(sampleHostBookingDto), decodedList.bookings)

        val confirmJson = """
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
                "status": "confirmed",
                "guest_note": "Arriving around 6 PM.",
                "host_decline_reason": null,
                "cancel_reason": null,
                "cancel_penalty_type": null,
                "cancel_penalty_cents": null,
                "expires_at": "2027-06-09T14:30:00.000Z",
                "confirmed_at": "2027-06-08T15:00:00.000Z",
                "cancelled_at": null,
                "created_at": "2027-06-08T14:30:00.000Z",
                "updated_at": "2027-06-08T15:00:00.000Z",
                "listing": {
                  "id": "$sampleListingId",
                  "title": "Sunny Marina Loft",
                  "property_type": "apartment",
                  "city": "San Francisco",
                  "neighborhood": "Marina",
                  "cover_photo_url": "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg"
                },
                "guest": {
                  "id": "$sampleGuestId",
                  "full_name": "Taylor Chen",
                  "avatar_url": "/uploads/avatars/taylor.jpg"
                }
              },
              "auto_declined_count": 2
            }
        """.trimIndent()
        val decodedConfirm = json.decodeFromString<ConfirmHostBookingResponseDto>(confirmJson)
        assertEquals(2, decodedConfirm.autoDeclinedCount)
        assertEquals("confirmed", decodedConfirm.booking.status)
        assertEquals("2027-06-08T15:00:00.000Z", decodedConfirm.booking.confirmedAt)

        // Verify guest projection never exposes email/phone and listing summary omits private address.
        val encodedGuest = json.parseToJsonElement(json.encodeToString(decodedConfirm.booking.guest)).jsonObject
        assertFalse(encodedGuest.containsKey("email"))
        assertFalse(encodedGuest.containsKey("phone"))
        val encodedListing = json.parseToJsonElement(json.encodeToString(decodedConfirm.booking.listing)).jsonObject
        assertFalse(encodedListing.containsKey("full_address"))
        assertFalse(encodedListing.containsKey("check_in_instructions"))

        // Verify 64-bit Long cents decode without Int overflow.
        val largeStayJson = listJson
            .replace("\"nights\": 3", "\"nights\": 365")
            .replace("\"check_out\": \"2027-06-13\"", "\"check_out\": \"2028-06-09\"")
            .replace("\"nightly_price_snapshot_cents\": 12000", "\"nightly_price_snapshot_cents\": 100000000")
            .replace("\"cleaning_fee_snapshot_cents\": 4500", "\"cleaning_fee_snapshot_cents\": 100000000")
            .replace("\"total_price_cents\": 40500", "\"total_price_cents\": 36600000000")
        val decodedLarge = json.decodeFromString<HostBookingsResponseDto>(largeStayJson)
        assertEquals(36_600_000_000L, decodedLarge.bookings.single().totalPriceCents)

        // Verify DeclineHostBookingRequestDto serializes explicit null and non-null reasons.
        val nullReasonJson = json.parseToJsonElement(
            json.encodeToString(DeclineHostBookingRequestDto(hostDeclineReason = null))
        ).jsonObject
        assertEquals(JsonNull, nullReasonJson["host_decline_reason"])

        val withReasonJson = json.parseToJsonElement(
            json.encodeToString(DeclineHostBookingRequestDto(hostDeclineReason = "Planned repairs"))
        ).jsonObject
        assertEquals("Planned repairs", withReasonJson["host_decline_reason"]?.jsonPrimitive?.content)
    }

    @Test
    fun `guest booking detail hides address while pending, unlocks on confirmed, and rejects pending leak`() = runTest {
        val tokenStore = InMemoryTokenStore()
        tokenStore.writeToken("guest-token")
        val fakeBookingApi = FakeGuestDetailBookingApi(
            detailResponse = Response.success(BookingRequestResponseDto(sampleGuestBookingDetailDto))
        )
        val repository = RemoteBookingRepository(
            api = fakeBookingApi,
            tokenStore = tokenStore,
            json = json,
            apiBaseUrl = apiBaseUrl
        )

        // Pending without private fields succeeds with hasUnlockedAddress == false.
        val pendingResult = repository.fetchGuestBookingDetail(sampleBookingId)
        val pendingDetail = (pendingResult as BookingResult.Success).data
        assertNull(pendingDetail.fullAddress)
        assertNull(pendingDetail.checkInInstructions)
        assertFalse(pendingDetail.hasUnlockedAddress)

        // Confirmed with unlocked address succeeds with hasUnlockedAddress == true.
        fakeBookingApi.detailResponse = Response.success(
            BookingRequestResponseDto(
                sampleGuestBookingDetailDto.copy(
                    status = "confirmed",
                    confirmedAt = "2027-06-08T15:00:00.000Z",
                    fullAddress = "  2450 Chestnut St, Apt 4B, San Francisco, CA  ",
                    checkInInstructions = "  Keypad code 4821 on the front gate.  "
                )
            )
        )
        val confirmedResult = repository.fetchGuestBookingDetail(sampleBookingId)
        val confirmedDetail = (confirmedResult as BookingResult.Success).data
        assertEquals("2450 Chestnut St, Apt 4B, San Francisco, CA", confirmedDetail.fullAddress)
        assertEquals("Keypad code 4821 on the front gate.", confirmedDetail.checkInInstructions)
        assertTrue(confirmedDetail.hasUnlockedAddress)

        // Completed with address and null instructions also unlocks.
        fakeBookingApi.detailResponse = Response.success(
            BookingRequestResponseDto(
                sampleGuestBookingDetailDto.copy(
                    status = "completed",
                    fullAddress = "2450 Chestnut St, Apt 4B",
                    checkInInstructions = null
                )
            )
        )
        val completedDetail = (repository.fetchGuestBookingDetail(sampleBookingId) as BookingResult.Success).data
        assertTrue(completedDetail.hasUnlockedAddress)
        assertNull(completedDetail.checkInInstructions)

        // Client privacy guard rejects leaked full_address on pending booking.
        fakeBookingApi.detailResponse = Response.success(
            BookingRequestResponseDto(
                sampleGuestBookingDetailDto.copy(
                    status = "pending",
                    fullAddress = "2450 Chestnut St, Apt 4B"
                )
            )
        )
        val leakedAddress = repository.fetchGuestBookingDetail(sampleBookingId)
        assertEquals("INVALID_RESPONSE", (leakedAddress as BookingResult.ApiError).code)

        // Client privacy guard rejects leaked check_in_instructions on declined booking.
        fakeBookingApi.detailResponse = Response.success(
            BookingRequestResponseDto(
                sampleGuestBookingDetailDto.copy(
                    status = "declined",
                    checkInInstructions = "Keypad code 4821"
                )
            )
        )
        val leakedInstructions = repository.fetchGuestBookingDetail(sampleBookingId)
        assertEquals("INVALID_RESPONSE", (leakedInstructions as BookingResult.ApiError).code)

        // Confirmed booking with blank full_address violates OpenAPI minLength: 1 and is rejected.
        fakeBookingApi.detailResponse = Response.success(
            BookingRequestResponseDto(
                sampleGuestBookingDetailDto.copy(
                    status = "confirmed",
                    fullAddress = "   "
                )
            )
        )
        val blankAddress = repository.fetchGuestBookingDetail(sampleBookingId)
        assertEquals("INVALID_RESPONSE", (blankAddress as BookingResult.ApiError).code)

        // Confirmed booking with check-in instructions but missing full_address is rejected.
        fakeBookingApi.detailResponse = Response.success(
            BookingRequestResponseDto(
                sampleGuestBookingDetailDto.copy(
                    status = "confirmed",
                    fullAddress = null,
                    checkInInstructions = "Keypad code 4821"
                )
            )
        )
        val instructionsWithoutAddress = repository.fetchGuestBookingDetail(sampleBookingId)
        assertEquals("INVALID_RESPONSE", (instructionsWithoutAddress as BookingResult.ApiError).code)
    }

    @Test
    fun `findOverlappingPendingBookingIds detects half-open overlaps on same listing only`() {
        val pendingA = sampleHostBookingDomain(
            id = "booking-a",
            listingId = sampleListingId,
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            status = BookingStatus.PENDING
        )
        val pendingOverlappingB = sampleHostBookingDomain(
            id = "booking-b",
            listingId = sampleListingId,
            checkIn = "2027-06-12",
            checkOut = "2027-06-15",
            status = BookingStatus.PENDING
        )
        // Adjacent checkout/checkin [2027-06-15, 2027-06-18) does NOT overlap [2027-06-12, 2027-06-15).
        val pendingAdjacentC = sampleHostBookingDomain(
            id = "booking-c",
            listingId = sampleListingId,
            checkIn = "2027-06-15",
            checkOut = "2027-06-18",
            status = BookingStatus.PENDING
        )
        // Same dates on a different listing do NOT overlap.
        val pendingOtherListingD = sampleHostBookingDomain(
            id = "booking-d",
            listingId = secondListingId,
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            status = BookingStatus.PENDING
        )
        // Non-pending booking with overlapping dates is ignored.
        val declinedOverlapE = sampleHostBookingDomain(
            id = "booking-e",
            listingId = sampleListingId,
            checkIn = "2027-06-15",
            checkOut = "2027-06-17",
            status = BookingStatus.DECLINED
        )

        val overlapping = findOverlappingPendingBookingIds(
            listOf(pendingA, pendingOverlappingB, pendingAdjacentC, pendingOtherListingD, declinedOverlapE)
        )
        assertEquals(setOf("booking-a", "booking-b"), overlapping)

        // Two purely adjacent stays yield an empty set.
        assertTrue(findOverlappingPendingBookingIds(listOf(pendingOverlappingB, pendingAdjacentC)).isEmpty())
    }

    @Test
    fun `decline reason normalization and validation enforce 500 char limit and NUL check`() {
        assertNull(normalizeDeclineReason(null))
        assertNull(normalizeDeclineReason("   "))
        assertEquals("Maintenance window", normalizeDeclineReason("  Maintenance window  "))

        assertNull(validateDeclineReason(null))
        assertNull(validateDeclineReason("   "))
        assertNull(validateDeclineReason("a".repeat(MAX_DECLINE_REASON_LENGTH)))
        assertNull(validateDeclineReason("  " + "a".repeat(MAX_DECLINE_REASON_LENGTH) + "  "))
        assertNotNull(validateDeclineReason("a".repeat(MAX_DECLINE_REASON_LENGTH + 1)))
        assertNotNull(validateDeclineReason("Bad\u0000reason"))
    }

    @Test
    fun `RemoteHostBookingRepository handles list, detail, confirm, decline, conflicts, errors and cancellation`() =
        runTest {
            val tokenStore = InMemoryTokenStore()
            tokenStore.writeToken("host-session-token")
            val confirmedDto = sampleHostBookingDto.copy(
                status = "confirmed",
                confirmedAt = "2027-06-08T15:00:00.000Z",
                updatedAt = "2027-06-08T15:00:00.000Z"
            )
            val declinedDto = sampleHostBookingDto.copy(
                status = "declined",
                hostDeclineReason = "Scheduled repairs",
                updatedAt = "2027-06-08T15:10:00.000Z"
            )
            val fakeApi = FakeHostBookingApi(
                listResponse = Response.success(HostBookingsResponseDto(listOf(sampleHostBookingDto))),
                detailResponse = Response.success(HostBookingResponseDto(sampleHostBookingDto)),
                confirmResponse = Response.success(
                    ConfirmHostBookingResponseDto(booking = confirmedDto, autoDeclinedCount = 2)
                ),
                declineResponse = Response.success(HostBookingResponseDto(declinedDto))
            )
            val repository = RemoteHostBookingRepository(
                api = fakeApi,
                tokenStore = tokenStore,
                json = json,
                apiBaseUrl = apiBaseUrl
            )

            // 200 listHostBookings with optional status filter
            val listResult = repository.fetchHostBookings(status = BookingStatus.PENDING)
            assertEquals("Bearer host-session-token", fakeApi.lastListAuth)
            assertEquals("pending", fakeApi.lastListStatus)
            val listed = (listResult as BookingResult.Success).data.single()
            assertEquals(36000L, listed.subtotalCents)
            assertEquals("Taylor Chen", listed.guest.fullName)

            // 200 fetchHostBookingDetail
            val detailResult = repository.fetchHostBookingDetail(sampleBookingId)
            assertEquals(sampleBookingId, fakeApi.lastDetailBookingId)
            assertEquals(BookingStatus.PENDING, (detailResult as BookingResult.Success).data.status)

            // 200 confirmHostBooking with autoDeclinedCount
            val confirmResult = repository.confirmHostBooking(sampleBookingId)
            assertEquals("Bearer host-session-token", fakeApi.lastConfirmAuth)
            assertEquals(
                ConfirmHostBookingOutcome(
                    booking = listed.copy(
                        status = BookingStatus.CONFIRMED,
                        confirmedAt = "2027-06-08T15:00:00.000Z",
                        updatedAt = "2027-06-08T15:00:00.000Z"
                    ),
                    autoDeclinedCount = 2
                ),
                (confirmResult as BookingResult.Success).data
            )

            // 200 declineHostBooking trims reason and sends explicit null when blank
            val declineResult = repository.declineHostBooking(sampleBookingId, "  Scheduled repairs  ")
            assertEquals(DeclineHostBookingRequestDto("Scheduled repairs"), fakeApi.lastDeclineBody)
            assertEquals(BookingStatus.DECLINED, (declineResult as BookingResult.Success).data.status)

            repository.declineHostBooking(sampleBookingId, "   ")
            assertEquals(DeclineHostBookingRequestDto(null), fakeApi.lastDeclineBody)

            // 409 BOOKING_CONFLICT
            fakeApi.confirmResponse = errorResponse(
                status = 409,
                body = """{"error":{"code":"BOOKING_CONFLICT","message":"Dates overlap a confirmed booking."}}"""
            )
            assertEquals(
                BookingResult.Conflict(
                    message = "Dates overlap a confirmed booking.",
                    unavailableDates = emptyList(),
                    code = "BOOKING_CONFLICT"
                ),
                repository.confirmHostBooking(sampleBookingId)
            )

            // 409 BOOKING_EXPIRED
            fakeApi.confirmResponse = errorResponse(
                status = 409,
                body = """{"error":{"code":"BOOKING_EXPIRED","message":"Booking request has expired."}}"""
            )
            assertEquals(
                BookingResult.Conflict(
                    message = "Booking request has expired.",
                    unavailableDates = emptyList(),
                    code = "BOOKING_EXPIRED"
                ),
                repository.confirmHostBooking(sampleBookingId)
            )

            // 409 BOOKING_DATES_UNAVAILABLE with deduplicated unavailable_dates
            fakeApi.confirmResponse = errorResponse(
                status = 409,
                body = """
                    {
                      "error": {
                        "code": "BOOKING_DATES_UNAVAILABLE",
                        "message": "Listing has blocked dates.",
                        "details": { "unavailable_dates": ["2027-06-11", "2027-06-12", "2027-06-11"] }
                      }
                    }
                """.trimIndent()
            )
            assertEquals(
                BookingResult.Conflict(
                    message = "Listing has blocked dates.",
                    unavailableDates = listOf("2027-06-11", "2027-06-12"),
                    code = "BOOKING_DATES_UNAVAILABLE"
                ),
                repository.confirmHostBooking(sampleBookingId)
            )

            // 403 FORBIDDEN, 404 NOT_FOUND, 401 UNAUTHORIZED
            fakeApi.confirmResponse = errorResponse(
                status = 403,
                body = """{"error":{"code":"FORBIDDEN","message":"Not the listing host."}}"""
            )
            assertEquals(
                BookingResult.Forbidden(message = "Not the listing host.", code = "FORBIDDEN"),
                repository.confirmHostBooking(sampleBookingId)
            )

            fakeApi.detailResponse = errorResponse(
                status = 404,
                body = """{"error":{"code":"NOT_FOUND","message":"Booking not found."}}"""
            )
            assertEquals(
                BookingResult.NotFound(message = "Booking not found."),
                repository.fetchHostBookingDetail(sampleBookingId)
            )

            fakeApi.listResponse = errorResponse(
                status = 401,
                body = """{"error":{"code":"UNAUTHORIZED","message":"Session expired."}}"""
            )
            assertEquals(BookingResult.Unauthorized, repository.fetchHostBookings())

            // Reject invalid negative auto_declined_count and inconsistent total_price_cents
            fakeApi.confirmResponse = Response.success(
                ConfirmHostBookingResponseDto(booking = confirmedDto, autoDeclinedCount = -1)
            )
            assertEquals(
                "INVALID_RESPONSE",
                (repository.confirmHostBooking(sampleBookingId) as BookingResult.ApiError).code
            )

            fakeApi.detailResponse = Response.success(
                HostBookingResponseDto(sampleHostBookingDto.copy(totalPriceCents = 999999L))
            )
            assertEquals(
                "INVALID_RESPONSE",
                (repository.fetchHostBookingDetail(sampleBookingId) as BookingResult.ApiError).code
            )

            // Reject path traversal IDs before hitting API
            assertEquals(
                "VALIDATION_ERROR",
                (repository.confirmHostBooking("../other") as BookingResult.ApiError).code
            )

            // IOException maps to NetworkError; CancellationException is rethrown
            fakeApi.throwOnConfirm = IOException("timeout")
            assertTrue(repository.confirmHostBooking(sampleBookingId) is BookingResult.NetworkError)

            fakeApi.throwOnConfirm = CancellationException("cancelled")
            var caughtCancellation = false
            try {
                repository.confirmHostBooking(sampleBookingId)
            } catch (_: CancellationException) {
                caughtCancellation = true
            }
            assertTrue(caughtCancellation)
            fakeApi.throwOnConfirm = null

            // Missing or unsafe token returns Unauthorized and clears invalid token
            tokenStore.writeToken("bad\rtoken")
            assertEquals(BookingResult.Unauthorized, repository.fetchHostBookings())
            assertNull(tokenStore.readToken())

            // AppContainer wires hostBookingRepository and media URL resolution
            val container = AppContainer(apiBaseUrl = apiBaseUrl)
            assertEquals(
                "http://10.0.2.2:23313/uploads/avatars/taylor.jpg",
                container.hostBookingRepository.resolveMediaUrl("/uploads/avatars/taylor.jpg")
            )
        }

    @Test
    fun `RemoteHostBookingRepository supports group filter and host cancellation with error mapping`() = runTest {
        val withReasonJson = json.parseToJsonElement(
            json.encodeToString(HostCancelBookingRequestDto(cancelReason = "Emergency plumbing repair"))
        ).jsonObject
        assertEquals("Emergency plumbing repair", withReasonJson["cancel_reason"]?.jsonPrimitive?.content)

        val tokenStore = InMemoryTokenStore(initialToken = "host-session-token")
        val cancelledByHostDto = sampleHostBookingDto.copy(
            status = "cancelled_by_host",
            cancelReason = "Emergency plumbing repair",
            cancelPenaltyType = null,
            cancelPenaltyCents = null,
            cancelledAt = "2027-06-08T16:00:00.000Z",
            updatedAt = "2027-06-08T16:00:00.000Z"
        )
        val fakeApi = FakeHostBookingApi(
            listResponse = Response.success(HostBookingsResponseDto(listOf(sampleHostBookingDto))),
            detailResponse = Response.success(HostBookingResponseDto(sampleHostBookingDto)),
            confirmResponse = Response.success(
                ConfirmHostBookingResponseDto(booking = sampleHostBookingDto, autoDeclinedCount = 0)
            ),
            declineResponse = Response.success(HostBookingResponseDto(sampleHostBookingDto)),
            cancelResponse = Response.success(HostBookingResponseDto(cancelledByHostDto))
        )
        val repository = RemoteHostBookingRepository(
            api = fakeApi,
            tokenStore = tokenStore,
            json = json,
            apiBaseUrl = apiBaseUrl
        )

        // fetchHostBookings forwards optional group parameter
        assertTrue(repository.fetchHostBookings(group = BookingStatusGroup.CANCELLED) is BookingResult.Success)
        assertNull(fakeApi.lastListStatus)
        assertEquals("cancelled", fakeApi.lastListGroup)

        // 200 cancelHostBooking trims reason and maps cancelled_by_host detail
        val cancelResult = repository.cancelHostBooking(" $sampleBookingId ", "  Emergency plumbing repair  ")
        assertEquals("Bearer host-session-token", fakeApi.lastCancelAuth)
        assertEquals(sampleBookingId, fakeApi.lastCancelBookingId)
        assertEquals(HostCancelBookingRequestDto("Emergency plumbing repair"), fakeApi.lastCancelBody)
        val cancelled = (cancelResult as BookingResult.Success).data
        assertEquals(BookingStatus.CANCELLED_BY_HOST, cancelled.status)
        assertEquals("Emergency plumbing repair", cancelled.cancelReason)
        assertNull(cancelled.cancelPenaltyType)
        assertNull(cancelled.cancelPenaltyCents)
        assertEquals("2027-06-08T16:00:00.000Z", cancelled.cancelledAt)

        // 400 VALIDATION_ERROR with cancel_reason issue
        val hostCancelValidationBody = """
            {
              "error": {
                "code": "VALIDATION_ERROR",
                "message": "Cancellation reason is required.",
                "details": {
                  "issues": [
                    { "path": "cancel_reason", "message": "Cancellation reason is required." }
                  ]
                }
              }
            }
        """.trimIndent()
        fakeApi.cancelResponse = errorResponse(
            status = 400,
            body = hostCancelValidationBody
        )
        assertEquals(
            BookingResult.ApiError(
                code = "VALIDATION_ERROR",
                message = "Cancellation reason is required.",
                fieldErrors = mapOf("cancel_reason" to "Cancellation reason is required.")
            ),
            repository.cancelHostBooking(sampleBookingId, "   ")
        )
        assertEquals(HostCancelBookingRequestDto(""), fakeApi.lastCancelBody)

        // 409 BOOKING_INVALID_STATE
        val hostInvalidStateBody = """
            {
              "error": {
                "code": "BOOKING_INVALID_STATE",
                "message": "Only confirmed bookings can be cancelled by the host.",
                "details": { "status": "pending" }
              }
            }
        """.trimIndent()
        fakeApi.cancelResponse = errorResponse(
            status = 409,
            body = hostInvalidStateBody
        )
        assertEquals(
            BookingResult.Conflict(
                message = "Only confirmed bookings can be cancelled by the host.",
                unavailableDates = emptyList(),
                code = "BOOKING_INVALID_STATE"
            ),
            repository.cancelHostBooking(sampleBookingId, "Emergency plumbing repair")
        )

        // 403 FORBIDDEN & 404 NOT_FOUND & 401 UNAUTHORIZED
        fakeApi.cancelResponse = errorResponse(
            status = 403,
            body = """{"error":{"code":"FORBIDDEN","message":"Not the listing host."}}"""
        )
        assertEquals(
            BookingResult.Forbidden(message = "Not the listing host.", code = "FORBIDDEN"),
            repository.cancelHostBooking(sampleBookingId, "Emergency plumbing repair")
        )

        fakeApi.cancelResponse = errorResponse(
            status = 404,
            body = """{"error":{"code":"NOT_FOUND","message":"Booking not found."}}"""
        )
        assertEquals(
            BookingResult.NotFound(message = "Booking not found."),
            repository.cancelHostBooking(sampleBookingId, "Emergency plumbing repair")
        )

        fakeApi.cancelResponse = errorResponse(
            status = 401,
            body = """{"error":{"code":"UNAUTHORIZED","message":"Session expired."}}"""
        )
        assertEquals(
            BookingResult.Unauthorized,
            repository.cancelHostBooking(sampleBookingId, "Emergency plumbing repair")
        )

        // Reject path traversal ID and invalid response body
        assertEquals(
            "VALIDATION_ERROR",
            (repository.cancelHostBooking("../bad", "Emergency plumbing repair") as BookingResult.ApiError).code
        )
        fakeApi.cancelResponse = Response.success(
            HostBookingResponseDto(cancelledByHostDto.copy(totalPriceCents = 999999L))
        )
        assertEquals(
            "INVALID_RESPONSE",
            (repository.cancelHostBooking(sampleBookingId, "Emergency plumbing repair") as BookingResult.ApiError).code
        )

        // IOException maps to NetworkError; CancellationException is rethrown
        fakeApi.throwOnCancel = IOException("connection lost")
        assertTrue(
            repository.cancelHostBooking(sampleBookingId, "Emergency plumbing repair") is BookingResult.NetworkError
        )
        fakeApi.throwOnCancel = CancellationException("cancelled")
        var caughtCancellation = false
        try {
            repository.cancelHostBooking(sampleBookingId, "Emergency plumbing repair")
        } catch (_: CancellationException) {
            caughtCancellation = true
        }
        assertTrue(caughtCancellation)
    }

    private fun <T> errorResponse(status: Int, body: String): Response<T> =
        Response.error(status, body.toResponseBody(jsonMediaType))

    private fun sampleHostBookingDomain(
        id: String,
        listingId: String,
        checkIn: String,
        checkOut: String,
        status: BookingStatus
    ): HostBookingDetail = HostBookingDetail(
        id = id,
        listingId = listingId,
        guestId = sampleGuestId,
        checkIn = checkIn,
        checkOut = checkOut,
        nights = 3,
        guestsCount = 2,
        nightlyPriceSnapshotCents = 12000L,
        cleaningFeeSnapshotCents = 4500L,
        totalPriceCents = 40500L,
        cancellationPolicySnapshot = CancellationPolicy.MODERATE,
        status = status,
        guestNote = null,
        hostDeclineReason = null,
        cancelReason = null,
        cancelPenaltyType = null,
        cancelPenaltyCents = null,
        expiresAt = "2027-06-09T14:30:00.000Z",
        confirmedAt = null,
        cancelledAt = null,
        createdAt = "2027-06-08T14:30:00.000Z",
        updatedAt = "2027-06-08T14:30:00.000Z",
        listing = BookingListingSummary(
            id = listingId,
            title = "Sunny Marina Loft",
            propertyType = PropertyType.APARTMENT,
            city = "San Francisco",
            neighborhood = "Marina",
            coverPhotoUrl = null
        ),
        guest = PublicListingHost(
            id = sampleGuestId,
            fullName = "Taylor Chen",
            avatarUrl = null
        )
    )

    private class FakeGuestDetailBookingApi(
        var detailResponse: Response<BookingRequestResponseDto>
    ) : BookingApi {
        override suspend fun createBookingRequest(
            authorization: String,
            body: CreateBookingRequestDto
        ): Response<BookingRequestResponseDto> = detailResponse

        override suspend fun listGuestTrips(
            authorization: String,
            status: String?,
            group: String?
        ): Response<GuestTripsResponseDto> = Response.success(GuestTripsResponseDto(emptyList()))

        override suspend fun getGuestBookingDetail(
            authorization: String,
            bookingId: String
        ): Response<BookingRequestResponseDto> = detailResponse

        override suspend fun previewGuestBookingCancellation(
            authorization: String,
            bookingId: String
        ): Response<CancelBookingPreviewResponseDto> =
            Response.error(404, "".toResponseBody("application/json".toMediaType()))

        override suspend fun cancelGuestBooking(
            authorization: String,
            bookingId: String,
            body: GuestCancelBookingRequestDto
        ): Response<BookingRequestResponseDto> = detailResponse
    }

    private class FakeHostBookingApi(
        var listResponse: Response<HostBookingsResponseDto>,
        var detailResponse: Response<HostBookingResponseDto>,
        var confirmResponse: Response<ConfirmHostBookingResponseDto>,
        var declineResponse: Response<HostBookingResponseDto>,
        var cancelResponse: Response<HostBookingResponseDto> = declineResponse
    ) : HostBookingApi {
        var lastListAuth: String? = null
        var lastListStatus: String? = null
        var lastListGroup: String? = null
        var lastDetailBookingId: String? = null
        var lastConfirmAuth: String? = null
        var lastDeclineBody: DeclineHostBookingRequestDto? = null
        var lastCancelAuth: String? = null
        var lastCancelBookingId: String? = null
        var lastCancelBody: HostCancelBookingRequestDto? = null
        var throwOnConfirm: Throwable? = null
        var throwOnCancel: Throwable? = null

        override suspend fun listHostBookings(
            authorization: String,
            status: String?,
            group: String?
        ): Response<HostBookingsResponseDto> {
            lastListAuth = authorization
            lastListStatus = status
            lastListGroup = group
            return listResponse
        }

        override suspend fun getHostBookingDetail(
            authorization: String,
            bookingId: String
        ): Response<HostBookingResponseDto> {
            lastDetailBookingId = bookingId
            return detailResponse
        }

        override suspend fun confirmHostBooking(
            authorization: String,
            bookingId: String
        ): Response<ConfirmHostBookingResponseDto> {
            lastConfirmAuth = authorization
            throwOnConfirm?.let { throw it }
            return confirmResponse
        }

        override suspend fun declineHostBooking(
            authorization: String,
            bookingId: String,
            body: DeclineHostBookingRequestDto
        ): Response<HostBookingResponseDto> {
            lastDeclineBody = body
            return declineResponse
        }

        override suspend fun cancelHostBooking(
            authorization: String,
            bookingId: String,
            body: HostCancelBookingRequestDto
        ): Response<HostBookingResponseDto> {
            lastCancelAuth = authorization
            lastCancelBookingId = bookingId
            lastCancelBody = body
            throwOnCancel?.let { throw it }
            return cancelResponse
        }
    }
}
