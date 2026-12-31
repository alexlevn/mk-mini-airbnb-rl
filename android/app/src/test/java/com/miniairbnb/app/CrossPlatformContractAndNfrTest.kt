package com.miniairbnb.app

import com.miniairbnb.app.data.AuthMeResponseDto
import com.miniairbnb.app.data.AuthSessionResponseDto
import com.miniairbnb.app.data.BookingErrorEnvelopeDto
import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.data.BookingRequestResponseDto
import com.miniairbnb.app.data.CancelBookingPreviewResponseDto
import com.miniairbnb.app.data.ConversationDetailResponseDto
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.data.CreateBookingReviewResponseDto
import com.miniairbnb.app.data.ErrorResponseDto
import com.miniairbnb.app.data.ExploreRepository
import com.miniairbnb.app.data.FavoriteRepository
import com.miniairbnb.app.data.FavoritesListResponseDto
import com.miniairbnb.app.data.GuestTripsResponseDto
import com.miniairbnb.app.data.HealthResponseDto
import com.miniairbnb.app.data.HostCalendarMonthResponseDto
import com.miniairbnb.app.data.HostListingResponseDto
import com.miniairbnb.app.data.HostReviewsResponseDto
import com.miniairbnb.app.data.ListingQuoteResponseDto
import com.miniairbnb.app.data.NotificationsListResponseDto
import com.miniairbnb.app.data.PublicListingDetailResponseDto
import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.BookingStatusGroup
import com.miniairbnb.app.domain.CancelBookingPreview
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.ConversationBookingSummary
import com.miniairbnb.app.domain.ConversationDetail
import com.miniairbnb.app.domain.ConversationLastMessage
import com.miniairbnb.app.domain.ConversationParticipant
import com.miniairbnb.app.domain.ConversationResult
import com.miniairbnb.app.domain.ConversationRole
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.CreateBookingRequest
import com.miniairbnb.app.domain.ExploreResult
import com.miniairbnb.app.domain.FavoriteItem
import com.miniairbnb.app.domain.FavoriteResult
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.domain.GuestBookingSummary
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingQuote
import com.miniairbnb.app.domain.ListingSearchQuery
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.MarkConversationReadResult
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingDetailPayload
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.PublicListingSummary
import com.miniairbnb.app.domain.SendMessageResult
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.domain.formatNightlyRate
import com.miniairbnb.app.domain.formatUsdCents
import com.miniairbnb.app.domain.resolveMediaUrl as resolveDomainMediaUrl
import com.miniairbnb.app.ui.explore.SearchViewModel
import com.miniairbnb.app.ui.inbox.InboxViewModel
import com.miniairbnb.app.ui.trips.TripsViewModel
import com.miniairbnb.app.ui.wishlist.WishlistViewModel
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class CrossPlatformContractAndNfrTest {
    // Matches the exact kotlinx.serialization Json configuration built inside AppContainer.
    private val json = Json { ignoreUnknownKeys = true }

    private val emulatorApiBaseUrl = "http://10.0.2.2:23313"
    private val hostId = "a1300000-0000-4000-8000-000000000001"
    private val guestId = "a1300000-0000-4000-8000-000000000003"
    private val listingId = "a1300000-0000-4000-8000-000000000011"
    private val photoId = "a1300000-0000-4000-8000-000000000021"
    private val bookingId = "a1300000-0000-4000-8000-000000000041"
    private val conversationId = "a1300000-0000-4000-8000-000000000051"
    private val messageId = "a1300000-0000-4000-8000-000000000061"
    private val notificationId = "a1300000-0000-4000-8000-000000000071"
    private val reviewId = "a1300000-0000-4000-8000-000000000081"

    @Test
    fun `decodes health, error envelope, and auth session OpenAPI payloads`() {
        val healthJson = """
            {
              "status": "ok",
              "database": "connected",
              "mailer": {
                "configured": true,
                "host": "127.0.0.1",
                "port": 11414
              },
              "timestamp": "2027-05-01T10:00:00.000Z",
              "future_field": "ignored"
            }
        """.trimIndent()
        val health = json.decodeFromString<HealthResponseDto>(healthJson)
        assertEquals("ok", health.status)
        assertEquals("connected", health.database)
        assertTrue(health.mailer.configured)
        assertEquals(11_414, health.mailer.port)

        val errorJson = """
            {
              "error": {
                "code": "CONFLICT",
                "message": "Selected dates overlap a confirmed booking.",
                "details": {
                  "field": "check_in"
                }
              }
            }
        """.trimIndent()
        val errorEnvelope = json.decodeFromString<ErrorResponseDto>(errorJson)
        assertEquals("CONFLICT", errorEnvelope.error.code)
        assertEquals("Selected dates overlap a confirmed booking.", errorEnvelope.error.message)
        assertEquals("check_in", errorEnvelope.error.details?.get("field")?.jsonPrimitive?.content)

        val authSessionJson = """
            {
              "user": {
                "id": "$hostId",
                "email": "elena.host@mini-airbnb.local",
                "full_name": "Elena Vance",
                "phone": "+1 512 555 0101",
                "avatar_url": "/uploads/avatars/seed-host-elena.png",
                "bio": "Design-minded host in Austin.",
                "active_mode": "host",
                "role": "user",
                "created_at": "2027-04-01T08:00:00.000Z",
                "future_user_field": true
              },
              "token": "bearer-session-token-01"
            }
        """.trimIndent()
        val session = json.decodeFromString<AuthSessionResponseDto>(authSessionJson)
        assertEquals("bearer-session-token-01", session.token)
        assertEquals("elena.host@mini-airbnb.local", session.user.email)
        assertEquals("host", session.user.activeMode)
        assertEquals("/uploads/avatars/seed-host-elena.png", session.user.avatarUrl)

        val authMeJson = """
            {
              "user": {
                "id": "$guestId",
                "email": "marcus.guest@mini-airbnb.local",
                "full_name": "Marcus Chen",
                "phone": null,
                "avatar_url": "/uploads/avatars/seed-guest-marcus.png",
                "bio": null,
                "active_mode": "guest",
                "role": "user",
                "created_at": "2027-04-02T09:00:00.000Z"
              }
            }
        """.trimIndent()
        val me = json.decodeFromString<AuthMeResponseDto>(authMeJson)
        assertEquals(guestId, me.user.id)
        assertEquals("guest", me.user.activeMode)
        assertNull(me.user.phone)
    }

    @Test
    fun `decodes host listing, calendar, public listing detail privacy branches, and quote OpenAPI payloads`() {
        val hostListingJson = """
            {
              "listing": {
                "id": "$listingId",
                "host_id": "$hostId",
                "title": "Sunlit South Congress Loft",
                "description": "Bright loft steps from local coffee shops and parks.",
                "property_type": "apartment",
                "city": "Austin",
                "neighborhood": "South Congress",
                "full_address": "1420 S Congress Ave, Unit 3B, Austin, TX 78704",
                "check_in_instructions": "Keypad entry code 4821 on the courtyard gate.",
                "house_rules": "Quiet hours after 10 PM.",
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi", "kitchen", "ac", "workspace", "self_checkin"],
                "nightly_price_cents": 14500,
                "cleaning_fee_cents": 3500,
                "min_nights": 2,
                "cancellation_policy": "flexible",
                "status": "published",
                "avg_rating": 5.0,
                "review_count": 1,
                "photos": [
                  {
                    "id": "$photoId",
                    "listing_id": "$listingId",
                    "url": "/uploads/listings/seed-austin-loft-1.png",
                    "sort_order": 0,
                    "created_at": "2027-04-01T10:00:00.000Z"
                  }
                ],
                "created_at": "2027-04-01T10:00:00.000Z",
                "updated_at": "2027-04-02T10:00:00.000Z"
              }
            }
        """.trimIndent()
        val hostListing = json.decodeFromString<HostListingResponseDto>(hostListingJson)
        assertEquals(14_500L, hostListing.listing.nightlyPriceCents)
        assertEquals(3_500L, hostListing.listing.cleaningFeeCents)
        assertEquals("1420 S Congress Ave, Unit 3B, Austin, TX 78704", hostListing.listing.fullAddress)
        assertEquals("/uploads/listings/seed-austin-loft-1.png", hostListing.listing.photos.first().url)

        val hostCalendarJson = """
            {
              "listing_id": "$listingId",
              "month": "2027-05",
              "days": [
                { "date": "2027-05-10", "status": "available", "reason": null },
                { "date": "2027-05-11", "status": "blocked", "reason": "Seasonal deep maintenance" },
                { "date": "2027-05-12", "status": "confirmed", "reason": null }
              ]
            }
        """.trimIndent()
        val calendar = json.decodeFromString<HostCalendarMonthResponseDto>(hostCalendarJson)
        assertEquals("2027-05", calendar.month)
        assertEquals(3, calendar.days.size)
        assertEquals("blocked", calendar.days[1].status)
        assertEquals("Seasonal deep maintenance", calendar.days[1].reason)
        assertEquals("confirmed", calendar.days[2].status)

        val hiddenDetailJson = """
            {
              "listing": {
                "id": "$listingId",
                "host_id": "$hostId",
                "title": "Sunlit South Congress Loft",
                "description": "Bright loft steps from local coffee shops and parks.",
                "property_type": "apartment",
                "city": "Austin",
                "neighborhood": "South Congress",
                "house_rules": "Quiet hours after 10 PM.",
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi", "kitchen", "self_checkin"],
                "nightly_price_cents": 14500,
                "cleaning_fee_cents": 3500,
                "min_nights": 2,
                "cancellation_policy": "flexible",
                "status": "published",
                "avg_rating": 5.0,
                "review_count": 1,
                "photos": [
                  {
                    "id": "$photoId",
                    "listing_id": "$listingId",
                    "url": "/uploads/listings/seed-austin-loft-1.png",
                    "sort_order": 0,
                    "created_at": "2027-04-01T10:00:00.000Z"
                  }
                ],
                "created_at": "2027-04-01T10:00:00.000Z",
                "updated_at": "2027-04-02T10:00:00.000Z",
                "host": {
                  "id": "$hostId",
                  "full_name": "Elena Vance",
                  "avatar_url": "/uploads/avatars/seed-host-elena.png"
                },
                "is_favorited": true
              },
              "calendar": {
                "month": "2027-05",
                "unavailable_dates": ["2027-05-11", "2027-05-12"]
              },
              "reviews": []
            }
        """.trimIndent()
        val hiddenDetail = json.decodeFromString<PublicListingDetailResponseDto>(hiddenDetailJson)
        assertNull(hiddenDetail.listing.fullAddress)
        assertNull(hiddenDetail.listing.checkInInstructions)
        assertTrue(hiddenDetail.listing.isFavorited)
        assertEquals(listOf("2027-05-11", "2027-05-12"), hiddenDetail.calendar.unavailableDates)

        val unlockedDetailJson = """
            {
              "listing": {
                "id": "$listingId",
                "host_id": "$hostId",
                "title": "Sunlit South Congress Loft",
                "description": "Bright loft steps from local coffee shops and parks.",
                "property_type": "apartment",
                "city": "Austin",
                "neighborhood": "South Congress",
                "house_rules": "Quiet hours after 10 PM.",
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi", "kitchen", "self_checkin"],
                "nightly_price_cents": 14500,
                "cleaning_fee_cents": 3500,
                "min_nights": 2,
                "cancellation_policy": "flexible",
                "status": "published",
                "avg_rating": 5.0,
                "review_count": 1,
                "photos": [],
                "created_at": "2027-04-01T10:00:00.000Z",
                "updated_at": "2027-04-02T10:00:00.000Z",
                "host": {
                  "id": "$hostId",
                  "full_name": "Elena Vance",
                  "avatar_url": "/uploads/avatars/seed-host-elena.png"
                },
                "full_address": "1420 S Congress Ave, Unit 3B, Austin, TX 78704",
                "check_in_instructions": "Keypad entry code 4821 on the courtyard gate.",
                "is_favorited": false
              },
              "calendar": {
                "month": "2027-05",
                "unavailable_dates": ["2027-05-10", "2027-05-11"]
              },
              "reviews": []
            }
        """.trimIndent()
        val unlockedDetail = json.decodeFromString<PublicListingDetailResponseDto>(unlockedDetailJson)
        assertEquals("1420 S Congress Ave, Unit 3B, Austin, TX 78704", unlockedDetail.listing.fullAddress)
        assertEquals(
            "Keypad entry code 4821 on the courtyard gate.",
            unlockedDetail.listing.checkInInstructions
        )

        val quoteJson = """
            {
              "quote": {
                "listing_id": "$listingId",
                "check_in": "2027-05-10",
                "check_out": "2027-05-12",
                "guests": 2,
                "nights": 2,
                "nightly_price_cents": 14500,
                "subtotal_cents": 29000,
                "cleaning_fee_cents": 3500,
                "total_price_cents": 32500,
                "available": true,
                "unavailable_dates": [],
                "reasons": []
              }
            }
        """.trimIndent()
        val quote = json.decodeFromString<ListingQuoteResponseDto>(quoteJson)
        assertEquals(2, quote.quote.nights)
        assertEquals(29_000L, quote.quote.subtotalCents)
        assertEquals(32_500L, quote.quote.totalPriceCents)
        assertTrue(quote.quote.available)

        val unavailableQuoteJson = """
            {
              "quote": {
                "listing_id": "$listingId",
                "check_in": "2027-05-10",
                "check_out": "2027-05-12",
                "guests": 6,
                "nights": 2,
                "nightly_price_cents": 14500,
                "subtotal_cents": 29000,
                "cleaning_fee_cents": 3500,
                "total_price_cents": 32500,
                "available": false,
                "unavailable_dates": ["2027-05-11"],
                "reasons": [
                  {
                    "code": "DATES_UNAVAILABLE",
                    "message": "One or more selected dates are unavailable."
                  },
                  {
                    "code": "EXCEEDS_MAX_GUESTS",
                    "message": "Maximum guests allowed is 4."
                  }
                ]
              }
            }
        """.trimIndent()
        val unavailableQuote = json.decodeFromString<ListingQuoteResponseDto>(unavailableQuoteJson)
        assertFalse(unavailableQuote.quote.available)
        assertEquals(listOf("2027-05-11"), unavailableQuote.quote.unavailableDates)
        assertEquals(2, unavailableQuote.quote.reasons.size)
        assertEquals("DATES_UNAVAILABLE", unavailableQuote.quote.reasons[0].code)
        assertEquals("EXCEEDS_MAX_GUESTS", unavailableQuote.quote.reasons[1].code)
    }

    @Test
    fun `decodes bookings, trips, cancel preview, and booking conflict error OpenAPI payloads`() {
        val pendingBookingJson = """
            {
              "booking": {
                "id": "$bookingId",
                "listing_id": "$listingId",
                "guest_id": "$guestId",
                "check_in": "2027-05-10",
                "check_out": "2027-05-12",
                "nights": 2,
                "guests_count": 2,
                "nightly_price_snapshot_cents": 14500,
                "cleaning_fee_snapshot_cents": 3500,
                "total_price_cents": 32500,
                "cancellation_policy_snapshot": "moderate",
                "status": "pending",
                "expires_at": "2027-05-02T10:00:00.000Z",
                "created_at": "2027-05-01T10:00:00.000Z",
                "listing": {
                  "id": "$listingId",
                  "title": "Sunlit South Congress Loft",
                  "property_type": "apartment",
                  "city": "Austin",
                  "neighborhood": "South Congress",
                  "cover_photo_url": "/uploads/listings/seed-austin-loft-1.png"
                },
                "host": {
                  "id": "$hostId",
                  "full_name": "Elena Vance",
                  "avatar_url": "/uploads/avatars/seed-host-elena.png"
                },
                "guest_note": "Arriving around 4 PM.",
                "host_decline_reason": null,
                "cancel_reason": null,
                "cancel_penalty_type": null,
                "cancel_penalty_cents": null,
                "confirmed_at": null,
                "cancelled_at": null,
                "updated_at": "2027-05-01T10:00:00.000Z",
                "has_review": false,
                "review": null
              }
            }
        """.trimIndent()
        val pendingBooking = json.decodeFromString<BookingRequestResponseDto>(pendingBookingJson)
        assertEquals("pending", pendingBooking.booking.status)
        assertNull(pendingBooking.booking.fullAddress)
        assertNull(pendingBooking.booking.checkInInstructions)

        val bookingDetailJson = """
            {
              "booking": {
                "id": "$bookingId",
                "listing_id": "$listingId",
                "guest_id": "$guestId",
                "check_in": "2027-05-10",
                "check_out": "2027-05-12",
                "nights": 2,
                "guests_count": 2,
                "nightly_price_snapshot_cents": 14500,
                "cleaning_fee_snapshot_cents": 3500,
                "total_price_cents": 32500,
                "cancellation_policy_snapshot": "moderate",
                "status": "confirmed",
                "expires_at": "2027-05-02T10:00:00.000Z",
                "created_at": "2027-05-01T10:00:00.000Z",
                "listing": {
                  "id": "$listingId",
                  "title": "Sunlit South Congress Loft",
                  "property_type": "apartment",
                  "city": "Austin",
                  "neighborhood": "South Congress",
                  "cover_photo_url": "/uploads/listings/seed-austin-loft-1.png"
                },
                "host": {
                  "id": "$hostId",
                  "full_name": "Elena Vance",
                  "avatar_url": "/uploads/avatars/seed-host-elena.png"
                },
                "guest_note": "Arriving around 4 PM.",
                "host_decline_reason": null,
                "cancel_reason": null,
                "cancel_penalty_type": null,
                "cancel_penalty_cents": null,
                "confirmed_at": "2027-05-01T12:00:00.000Z",
                "cancelled_at": null,
                "updated_at": "2027-05-01T12:00:00.000Z",
                "full_address": "1420 S Congress Ave, Unit 3B, Austin, TX 78704",
                "check_in_instructions": "Keypad entry code 4821 on the courtyard gate.",
                "has_review": false,
                "review": null
              }
            }
        """.trimIndent()
        val bookingDetail = json.decodeFromString<BookingRequestResponseDto>(bookingDetailJson)
        assertEquals("confirmed", bookingDetail.booking.status)
        assertEquals(32_500L, bookingDetail.booking.totalPriceCents)
        assertEquals("1420 S Congress Ave, Unit 3B, Austin, TX 78704", bookingDetail.booking.fullAddress)
        assertEquals(
            "Keypad entry code 4821 on the courtyard gate.",
            bookingDetail.booking.checkInInstructions
        )

        val tripsJson = """
            {
              "trips": [
                {
                  "id": "$bookingId",
                  "listing_id": "$listingId",
                  "guest_id": "$guestId",
                  "check_in": "2027-05-10",
                  "check_out": "2027-05-12",
                  "nights": 2,
                  "guests_count": 2,
                  "nightly_price_snapshot_cents": 14500,
                  "cleaning_fee_snapshot_cents": 3500,
                  "total_price_cents": 32500,
                  "cancellation_policy_snapshot": "moderate",
                  "status": "confirmed",
                  "expires_at": "2027-05-02T10:00:00.000Z",
                  "created_at": "2027-05-01T10:00:00.000Z",
                  "listing": {
                    "id": "$listingId",
                    "title": "Sunlit South Congress Loft",
                    "property_type": "apartment",
                    "city": "Austin",
                    "neighborhood": "South Congress",
                    "cover_photo_url": "/uploads/listings/seed-austin-loft-1.png"
                  },
                  "host": {
                    "id": "$hostId",
                    "full_name": "Elena Vance",
                    "avatar_url": "/uploads/avatars/seed-host-elena.png"
                  },
                  "has_review": false
                }
              ]
            }
        """.trimIndent()
        val trips = json.decodeFromString<GuestTripsResponseDto>(tripsJson)
        assertEquals(1, trips.trips.size)
        assertEquals("2027-05-10", trips.trips.first().checkIn)
        assertEquals(32_500L, trips.trips.first().totalPriceCents)

        val cancelPreviewJson = """
            {
              "preview": {
                "booking_id": "$bookingId",
                "status": "confirmed",
                "cancellation_policy": "moderate",
                "cancel_penalty_type": "late_cancel",
                "cancel_penalty_cents": 16250,
                "total_price_cents": 32500,
                "nightly_price_snapshot_cents": 14500,
                "free_cancel_deadline": "2027-05-05T00:00:00.000Z",
                "evaluated_at": "2027-05-08T12:00:00.000Z"
              }
            }
        """.trimIndent()
        val preview = json.decodeFromString<CancelBookingPreviewResponseDto>(cancelPreviewJson)
        assertEquals("late_cancel", preview.preview.cancelPenaltyType)
        assertEquals(16_250L, preview.preview.cancelPenaltyCents)
        assertEquals("2027-05-05T00:00:00.000Z", preview.preview.freeCancelDeadline)

        val bookingErrorJson = """
            {
              "error": {
                "code": "DATES_UNAVAILABLE",
                "message": "One or more selected dates are no longer available.",
                "details": {
                  "unavailable_dates": ["2027-05-10", "2027-05-11"],
                  "issues": [
                    { "path": "check_in", "message": "Overlaps an existing confirmed booking." }
                  ]
                }
              }
            }
        """.trimIndent()
        val bookingError = json.decodeFromString<BookingErrorEnvelopeDto>(bookingErrorJson)
        assertEquals("DATES_UNAVAILABLE", bookingError.error.code)
        assertEquals(listOf("2027-05-10", "2027-05-11"), bookingError.error.details?.unavailableDates)
        assertEquals("check_in", bookingError.error.details?.issues?.firstOrNull()?.path)
    }

    @Test
    fun `decodes conversations, notifications, favorites, and reviews OpenAPI payloads`() {
        val conversationDetailJson = """
            {
              "conversation": {
                "id": "$conversationId",
                "listing_id": "$listingId",
                "booking_id": "$bookingId",
                "guest_id": "$guestId",
                "host_id": "$hostId",
                "viewer_role": "guest",
                "listing": {
                  "id": "$listingId",
                  "title": "Sunlit South Congress Loft",
                  "property_type": "apartment",
                  "city": "Austin",
                  "neighborhood": "South Congress",
                  "cover_photo_url": "/uploads/listings/seed-austin-loft-1.png"
                },
                "booking": {
                  "id": "$bookingId",
                  "check_in": "2027-05-10",
                  "check_out": "2027-05-12",
                  "status": "confirmed"
                },
                "counterpart": {
                  "id": "$hostId",
                  "full_name": "Elena Vance",
                  "avatar_url": "/uploads/avatars/seed-host-elena.png"
                },
                "last_message": {
                  "id": "$messageId",
                  "sender_id": "$hostId",
                  "body": "Welcome! Check-in details are unlocked in your trip page.",
                  "created_at": "2027-05-01T14:00:00.000Z"
                },
                "unread_count": 1,
                "last_message_at": "2027-05-01T14:00:00.000Z",
                "created_at": "2027-05-01T12:00:00.000Z"
              },
              "messages": [
                {
                  "id": "$messageId",
                  "conversation_id": "$conversationId",
                  "sender_id": "$hostId",
                  "body": "Welcome! Check-in details are unlocked in your trip page.",
                  "read_at": null,
                  "created_at": "2027-05-01T14:00:00.000Z"
                }
              ]
            }
        """.trimIndent()
        val conversationDetail = json.decodeFromString<ConversationDetailResponseDto>(conversationDetailJson)
        assertEquals(conversationId, conversationDetail.conversation.id)
        assertEquals(1, conversationDetail.conversation.unreadCount)
        assertEquals(1, conversationDetail.messages.size)
        assertNull(conversationDetail.messages.first().readAt)

        val notificationsJson = """
            {
              "notifications": [
                {
                  "id": "$notificationId",
                  "user_id": "$guestId",
                  "type": "booking_confirmed",
                  "title": "Booking confirmed",
                  "body": "Your stay at Sunlit South Congress Loft is confirmed.",
                  "reference_type": "booking",
                  "reference_id": "$bookingId",
                  "target_role": "guest",
                  "read_at": null,
                  "created_at": "2027-05-01T12:05:00.000Z"
                }
              ],
              "unread_count": 1
            }
        """.trimIndent()
        val notifications = json.decodeFromString<NotificationsListResponseDto>(notificationsJson)
        assertEquals(1, notifications.unreadCount)
        assertEquals("booking_confirmed", notifications.notifications.first().type)
        assertEquals("guest", notifications.notifications.first().targetRole)

        val favoritesJson = """
            {
              "favorites": [
                {
                  "listing": {
                    "id": "$listingId",
                    "host_id": "$hostId",
                    "title": "Sunlit South Congress Loft",
                    "description": "Bright loft steps from local coffee shops and parks.",
                    "property_type": "apartment",
                    "city": "Austin",
                    "neighborhood": "South Congress",
                    "house_rules": "Quiet hours after 10 PM.",
                    "max_guests": 4,
                    "bedrooms": 2,
                    "beds": 2,
                    "bathrooms": 1.5,
                    "amenities": ["wifi", "kitchen", "self_checkin"],
                    "nightly_price_cents": 14500,
                    "cleaning_fee_cents": 3500,
                    "min_nights": 2,
                    "cancellation_policy": "flexible",
                    "status": "published",
                    "avg_rating": 5.0,
                    "review_count": 1,
                    "photos": [
                      {
                        "id": "$photoId",
                        "listing_id": "$listingId",
                        "url": "/uploads/listings/seed-austin-loft-1.png",
                        "sort_order": 0,
                        "created_at": "2027-04-01T10:00:00.000Z"
                      }
                    ],
                    "created_at": "2027-04-01T10:00:00.000Z",
                    "updated_at": "2027-04-02T10:00:00.000Z",
                    "is_favorited": true
                  },
                  "favorited_at": "2027-05-01T15:00:00.000Z"
                }
              ]
            }
        """.trimIndent()
        val favorites = json.decodeFromString<FavoritesListResponseDto>(favoritesJson)
        assertEquals(1, favorites.favorites.size)
        assertTrue(favorites.favorites.first().listing.isFavorited)
        assertEquals(14_500L, favorites.favorites.first().listing.nightlyPriceCents)

        val createReviewJson = """
            {
              "review": {
                "id": "$reviewId",
                "booking_id": "$bookingId",
                "listing_id": "$listingId",
                "guest_id": "$guestId",
                "rating": 5,
                "comment": "Spotless loft with smooth check-in and natural light.",
                "host_reply": null,
                "host_replied_at": null,
                "created_at": "2027-05-14T16:00:00.000Z",
                "guest": {
                  "id": "$guestId",
                  "full_name": "Marcus Chen",
                  "avatar_url": "/uploads/avatars/seed-guest-marcus.png"
                }
              },
              "listing_rating": {
                "listing_id": "$listingId",
                "avg_rating": 5.0,
                "review_count": 1
              }
            }
        """.trimIndent()
        val createReview = json.decodeFromString<CreateBookingReviewResponseDto>(createReviewJson)
        assertEquals(5, createReview.review.rating)
        assertEquals(5.0, createReview.listingRating.avgRating)
        assertEquals(1, createReview.listingRating.reviewCount)

        val hostReviewsJson = """
            {
              "reviews": [
                {
                  "id": "$reviewId",
                  "booking_id": "$bookingId",
                  "listing_id": "$listingId",
                  "guest_id": "$guestId",
                  "rating": 5,
                  "comment": "Spotless loft with smooth check-in and natural light.",
                  "host_reply": "Thank you for being a thoughtful guest, Marcus!",
                  "host_replied_at": "2027-05-15T09:00:00.000Z",
                  "created_at": "2027-05-14T16:00:00.000Z",
                  "guest": {
                    "id": "$guestId",
                    "full_name": "Marcus Chen",
                    "avatar_url": "/uploads/avatars/seed-guest-marcus.png"
                  },
                  "listing": {
                    "id": "$listingId",
                    "title": "Sunlit South Congress Loft",
                    "city": "Austin",
                    "neighborhood": "South Congress",
                    "cover_photo_url": "/uploads/listings/seed-austin-loft-1.png"
                  }
                }
              ]
            }
        """.trimIndent()
        val hostReviews = json.decodeFromString<HostReviewsResponseDto>(hostReviewsJson)
        assertEquals(1, hostReviews.reviews.size)
        assertEquals(
            "Thank you for being a thoughtful guest, Marcus!",
            hostReviews.reviews.first().hostReply
        )
        assertEquals("/uploads/listings/seed-austin-loft-1.png", hostReviews.reviews.first().listing.coverPhotoUrl)
    }

    @Test
    fun `resolves seeded media paths on emulator host and formats USD cents and ISO dates per NFR`() {
        assertEquals(emulatorApiBaseUrl, BuildConfig.API_BASE_URL)
        assertEquals(emulatorApiBaseUrl, AppContainer().apiBaseUrl)

        assertEquals(
            "http://10.0.2.2:23313/uploads/avatars/seed-host-elena.png",
            resolveDomainMediaUrl("/uploads/avatars/seed-host-elena.png", emulatorApiBaseUrl)
        )
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/seed-austin-loft-1.png",
            resolveDomainMediaUrl("/uploads/listings/seed-austin-loft-1.png", "$emulatorApiBaseUrl/")
        )

        // Reject path traversal, external URLs, non-upload paths, and malformed inputs.
        listOf(
            "../etc/passwd",
            "/uploads/../secrets.txt",
            "/uploads/listings/..",
            "https://evil.example/uploads/seed-austin-loft-1.png",
            "//evil.example/uploads/seed-austin-loft-1.png",
            "/api/v1/health",
            "/uploads/listings\\seed-austin-loft-1.png",
            "/uploads/listings/seed\u0000.png",
            "",
            "   "
        ).forEach { invalidPath ->
            assertNull("Expected null for $invalidPath", resolveDomainMediaUrl(invalidPath, emulatorApiBaseUrl))
        }

        // USD integer cents formatting (no floating-point calculations).
        assertEquals("$145", formatUsdCents(14_500L))
        assertEquals("$145 / night", formatNightlyRate(14_500L))
        assertEquals("$265", formatUsdCents(26_500L))
        assertEquals("$0", formatUsdCents(0L))
        assertEquals("$1,250.50", formatUsdCents(125_050L))

        // Calendar ISO YYYY-MM-DD formatting in en_US locale without timezone drift.
        assertEquals("May 10, 2027", formatIsoDate("2027-05-10"))
        assertEquals("Feb 29, 2028", formatIsoDate("2028-02-29"))
        assertNull(formatIsoDate("2027-02-29"))
        assertNull(formatIsoDate("2027-05-10T00:00:00Z"))
    }

    @Test
    fun `search, trips, inbox, and wishlist view models recover from offline errors via retry`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)

        // 1. SearchViewModel: NetworkError -> retryLastAction() -> Success
        val exploreRepo = FakeRetryExploreRepository(
            apiBaseUrl = emulatorApiBaseUrl,
            listings = listOf(sampleSeededPublicListing())
        )
        val searchViewModel = SearchViewModel(repository = exploreRepo, dispatcher = dispatcher)
        searchViewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        val searchOffline = searchViewModel.uiState.value
        assertTrue(searchOffline.isNetworkError)
        assertTrue(searchOffline.canRetry)
        assertNotNull(searchOffline.bannerError)
        assertFalse(searchOffline.hasLoaded)
        assertTrue(searchOffline.listings.isEmpty())

        exploreRepo.failNextSearch = false
        searchViewModel.retryLastAction()
        advanceUntilIdle()

        val searchRecovered = searchViewModel.uiState.value
        assertTrue(searchRecovered.hasLoaded)
        assertFalse(searchRecovered.isNetworkError)
        assertFalse(searchRecovered.canRetry)
        assertNull(searchRecovered.bannerError)
        assertEquals(1, searchRecovered.listings.size)
        assertEquals(2, exploreRepo.searchCallCount)
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/seed-austin-loft-1.png",
            searchViewModel.resolveCoverUrl(searchRecovered.listings.first())
        )

        // 2. TripsViewModel: NetworkError -> retry() -> Success
        val bookingRepo = FakeRetryBookingRepository(
            apiBaseUrl = emulatorApiBaseUrl,
            trips = listOf(sampleSeededGuestTrip())
        )
        val tripsViewModel = TripsViewModel(repository = bookingRepo, dispatcher = dispatcher)
        tripsViewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        val tripsOffline = tripsViewModel.uiState.value
        assertTrue(tripsOffline.isNetworkError)
        assertTrue(tripsOffline.canRetry)
        assertNotNull(tripsOffline.bannerError)
        assertFalse(tripsOffline.hasLoaded)

        bookingRepo.failNextTripsFetch = false
        tripsViewModel.retry()
        advanceUntilIdle()

        val tripsRecovered = tripsViewModel.uiState.value
        assertTrue(tripsRecovered.hasLoaded)
        assertFalse(tripsRecovered.isNetworkError)
        assertFalse(tripsRecovered.canRetry)
        assertNull(tripsRecovered.bannerError)
        assertEquals(1, tripsRecovered.trips.size)
        assertEquals(2, bookingRepo.fetchTripsCallCount)
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/seed-austin-loft-1.png",
            tripsViewModel.resolveMediaUrl(tripsRecovered.trips.first().listing.coverPhotoUrl)
        )

        // 3. InboxViewModel: NetworkError -> retry() -> Success
        val conversationRepo = FakeRetryConversationRepository(
            apiBaseUrl = emulatorApiBaseUrl,
            conversations = listOf(sampleSeededConversation())
        )
        val inboxViewModel = InboxViewModel(repository = conversationRepo, dispatcher = dispatcher)
        inboxViewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        val inboxOffline = inboxViewModel.uiState.value
        assertTrue(inboxOffline.isNetworkError)
        assertTrue(inboxOffline.canRetry)
        assertNotNull(inboxOffline.bannerError)
        assertFalse(inboxOffline.hasLoaded)

        conversationRepo.failNextFetch = false
        inboxViewModel.retry()
        advanceUntilIdle()

        val inboxRecovered = inboxViewModel.uiState.value
        assertTrue(inboxRecovered.hasLoaded)
        assertFalse(inboxRecovered.isNetworkError)
        assertFalse(inboxRecovered.canRetry)
        assertNull(inboxRecovered.bannerError)
        assertEquals(1, inboxRecovered.conversations.size)
        assertEquals(2, conversationRepo.fetchConversationsCallCount)
        assertEquals(
            "http://10.0.2.2:23313/uploads/avatars/seed-host-elena.png",
            inboxViewModel.resolveMediaUrl(inboxRecovered.conversations.first().counterpart.avatarUrl)
        )

        // 4. WishlistViewModel: NetworkError -> retry() -> Success
        val favoriteRepo = FakeRetryFavoriteRepository(
            apiBaseUrl = emulatorApiBaseUrl,
            favorites = listOf(
                FavoriteItem(
                    listing = sampleSeededPublicListing(),
                    favoritedAt = "2027-05-01T15:00:00.000Z"
                )
            )
        )
        val wishlistViewModel = WishlistViewModel(repository = favoriteRepo, dispatcher = dispatcher)
        wishlistViewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        val wishlistOffline = wishlistViewModel.uiState.value
        assertTrue(wishlistOffline.isNetworkError)
        assertTrue(wishlistOffline.canRetry)
        assertNotNull(wishlistOffline.bannerError)
        assertFalse(wishlistOffline.hasLoaded)

        favoriteRepo.failNextFetch = false
        wishlistViewModel.retry()
        advanceUntilIdle()

        val wishlistRecovered = wishlistViewModel.uiState.value
        assertTrue(wishlistRecovered.hasLoaded)
        assertFalse(wishlistRecovered.isNetworkError)
        assertFalse(wishlistRecovered.canRetry)
        assertNull(wishlistRecovered.bannerError)
        assertEquals(1, wishlistRecovered.favorites.size)
        assertTrue(wishlistViewModel.isFavorited(listingId))
        assertEquals(2, favoriteRepo.fetchFavoritesCallCount)
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/seed-austin-loft-1.png",
            wishlistViewModel.resolveMediaUrl(wishlistRecovered.favorites.first().listing.coverPhoto?.url)
        )
    }

    private fun sampleSeededPublicListing(): PublicListingSummary = PublicListingSummary(
        id = listingId,
        hostId = hostId,
        title = "Sunlit South Congress Loft",
        description = "Bright loft steps from local coffee shops and parks.",
        propertyType = PropertyType.APARTMENT,
        city = "Austin",
        neighborhood = "South Congress",
        houseRules = "Quiet hours after 10 PM.",
        maxGuests = 4,
        bedrooms = 2,
        beds = 2,
        bathrooms = 1.5,
        amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN, ListingAmenity.SELF_CHECKIN),
        nightlyPriceCents = 14_500L,
        cleaningFeeCents = 3_500L,
        minNights = 2,
        cancellationPolicy = CancellationPolicy.FLEXIBLE,
        status = ListingStatus.PUBLISHED,
        avgRating = 5.0,
        reviewCount = 1,
        photos = listOf(
            ListingPhoto(
                id = photoId,
                listingId = listingId,
                url = "/uploads/listings/seed-austin-loft-1.png",
                sortOrder = 0,
                createdAt = "2027-04-01T10:00:00.000Z"
            )
        ),
        createdAt = "2027-04-01T10:00:00.000Z",
        updatedAt = "2027-04-02T10:00:00.000Z",
        isFavorited = true
    )

    private fun sampleSeededBookingListing(): BookingListingSummary = BookingListingSummary(
        id = listingId,
        title = "Sunlit South Congress Loft",
        propertyType = PropertyType.APARTMENT,
        city = "Austin",
        neighborhood = "South Congress",
        coverPhotoUrl = "/uploads/listings/seed-austin-loft-1.png"
    )

    private fun sampleSeededGuestTrip(): GuestBookingSummary = GuestBookingSummary(
        id = bookingId,
        listingId = listingId,
        guestId = guestId,
        checkIn = "2027-05-10",
        checkOut = "2027-05-12",
        nights = 2,
        guestsCount = 2,
        nightlyPriceSnapshotCents = 14_500L,
        cleaningFeeSnapshotCents = 3_500L,
        totalPriceCents = 32_500L,
        cancellationPolicySnapshot = CancellationPolicy.MODERATE,
        status = BookingStatus.CONFIRMED,
        expiresAt = "2027-05-02T10:00:00.000Z",
        createdAt = "2027-05-01T10:00:00.000Z",
        listing = sampleSeededBookingListing(),
        host = PublicListingHost(
            id = hostId,
            fullName = "Elena Vance",
            avatarUrl = "/uploads/avatars/seed-host-elena.png"
        ),
        hasReview = false
    )

    private fun sampleSeededConversation(): ConversationSummary = ConversationSummary(
        id = conversationId,
        listingId = listingId,
        bookingId = bookingId,
        guestId = guestId,
        hostId = hostId,
        viewerRole = ConversationRole.GUEST,
        listing = sampleSeededBookingListing(),
        booking = ConversationBookingSummary(
            id = bookingId,
            checkIn = "2027-05-10",
            checkOut = "2027-05-12",
            status = BookingStatus.CONFIRMED
        ),
        counterpart = ConversationParticipant(
            id = hostId,
            fullName = "Elena Vance",
            avatarUrl = "/uploads/avatars/seed-host-elena.png"
        ),
        lastMessage = ConversationLastMessage(
            id = messageId,
            senderId = hostId,
            body = "Welcome! Check-in details are unlocked in your trip page.",
            createdAt = "2027-05-01T14:00:00.000Z"
        ),
        unreadCount = 1,
        lastMessageAt = "2027-05-01T14:00:00.000Z",
        createdAt = "2027-05-01T12:00:00.000Z"
    )

    private class FakeRetryExploreRepository(
        private val apiBaseUrl: String,
        private val listings: List<PublicListingSummary>
    ) : ExploreRepository {
        var failNextSearch: Boolean = true
        var searchCallCount: Int = 0
            private set

        override suspend fun searchListings(query: ListingSearchQuery): ExploreResult<List<PublicListingSummary>> {
            searchCallCount += 1
            return if (failNextSearch) {
                ExploreResult.NetworkError
            } else {
                ExploreResult.Success(listings)
            }
        }

        override suspend fun fetchListingDetail(
            listingId: String,
            month: String?
        ): ExploreResult<PublicListingDetailPayload> = ExploreResult.NetworkError

        override suspend fun fetchListingQuote(
            listingId: String,
            checkIn: String,
            checkOut: String,
            guests: Int
        ): ExploreResult<ListingQuote> = ExploreResult.NetworkError

        override fun resolveMediaUrl(path: String?): String? =
            path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }
    }

    private class FakeRetryBookingRepository(
        private val apiBaseUrl: String,
        private val trips: List<GuestBookingSummary>
    ) : BookingRepository {
        var failNextTripsFetch: Boolean = true
        var fetchTripsCallCount: Int = 0
            private set

        override fun resolveMediaUrl(path: String?): String? =
            path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

        override suspend fun createBookingRequest(request: CreateBookingRequest): BookingResult<GuestBookingDetail> =
            BookingResult.NetworkError()

        override suspend fun fetchGuestTrips(group: BookingStatusGroup?): BookingResult<List<GuestBookingSummary>> {
            fetchTripsCallCount += 1
            return if (failNextTripsFetch) {
                BookingResult.NetworkError()
            } else {
                BookingResult.Success(trips)
            }
        }

        override suspend fun fetchGuestBookingDetail(bookingId: String): BookingResult<GuestBookingDetail> =
            BookingResult.NetworkError()

        override suspend fun fetchGuestBookingCancelPreview(bookingId: String): BookingResult<CancelBookingPreview> =
            BookingResult.NetworkError()

        override suspend fun cancelGuestBooking(bookingId: String, reason: String?): BookingResult<GuestBookingDetail> =
            BookingResult.NetworkError()
    }

    private class FakeRetryConversationRepository(
        private val apiBaseUrl: String,
        private val conversations: List<ConversationSummary>
    ) : ConversationRepository {
        var failNextFetch: Boolean = true
        var fetchConversationsCallCount: Int = 0
            private set

        override fun resolveMediaUrl(path: String?): String? =
            path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

        override suspend fun createOrOpenConversation(
            listingId: String?,
            bookingId: String?
        ): ConversationResult<ConversationSummary> = ConversationResult.NetworkError()

        override suspend fun fetchConversations(): ConversationResult<List<ConversationSummary>> {
            fetchConversationsCallCount += 1
            return if (failNextFetch) {
                ConversationResult.NetworkError()
            } else {
                ConversationResult.Success(conversations)
            }
        }

        override suspend fun fetchConversationDetail(conversationId: String): ConversationResult<ConversationDetail> =
            ConversationResult.NetworkError()

        override suspend fun sendMessage(conversationId: String, body: String): ConversationResult<SendMessageResult> =
            ConversationResult.NetworkError()

        override suspend fun markConversationRead(
            conversationId: String
        ): ConversationResult<MarkConversationReadResult> = ConversationResult.NetworkError()
    }

    private class FakeRetryFavoriteRepository(
        private val apiBaseUrl: String,
        private val favorites: List<FavoriteItem>
    ) : FavoriteRepository {
        var failNextFetch: Boolean = true
        var fetchFavoritesCallCount: Int = 0
            private set

        override suspend fun fetchFavorites(): FavoriteResult<List<FavoriteItem>> {
            fetchFavoritesCallCount += 1
            return if (failNextFetch) {
                FavoriteResult.NetworkError()
            } else {
                FavoriteResult.Success(favorites)
            }
        }

        override suspend fun addFavorite(listingId: String): FavoriteResult<FavoriteItem> =
            FavoriteResult.NetworkError()

        override suspend fun removeFavorite(listingId: String): FavoriteResult<String> = FavoriteResult.NetworkError()

        override fun resolveMediaUrl(path: String?): String? =
            path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }
    }
}
