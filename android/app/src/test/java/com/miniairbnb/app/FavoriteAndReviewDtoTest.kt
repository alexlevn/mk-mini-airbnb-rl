package com.miniairbnb.app

import com.miniairbnb.app.data.AddFavoriteResponseDto
import com.miniairbnb.app.data.BookingApi
import com.miniairbnb.app.data.BookingRequestResponseDto
import com.miniairbnb.app.data.CancelBookingPreviewResponseDto
import com.miniairbnb.app.data.CreateBookingRequestDto
import com.miniairbnb.app.data.CreateBookingReviewRequestDto
import com.miniairbnb.app.data.CreateBookingReviewResponseDto
import com.miniairbnb.app.data.ExploreApi
import com.miniairbnb.app.data.FavoriteApi
import com.miniairbnb.app.data.FavoriteItemDto
import com.miniairbnb.app.data.FavoritesListResponseDto
import com.miniairbnb.app.data.GuestCancelBookingRequestDto
import com.miniairbnb.app.data.GuestTripsResponseDto
import com.miniairbnb.app.data.HostReviewItemDto
import com.miniairbnb.app.data.HostReviewListingSummaryDto
import com.miniairbnb.app.data.HostReviewsResponseDto
import com.miniairbnb.app.data.InMemoryTokenStore
import com.miniairbnb.app.data.ListingPhotoDto
import com.miniairbnb.app.data.ListingQuoteResponseDto
import com.miniairbnb.app.data.ListingRatingSummaryDto
import com.miniairbnb.app.data.PublicListingDetailResponseDto
import com.miniairbnb.app.data.PublicListingSummaryDto
import com.miniairbnb.app.data.PublicListingsResponseDto
import com.miniairbnb.app.data.RemoteBookingRepository
import com.miniairbnb.app.data.RemoteExploreRepository
import com.miniairbnb.app.data.RemoteFavoriteRepository
import com.miniairbnb.app.data.RemoteReviewRepository
import com.miniairbnb.app.data.RemoveFavoriteResponseDto
import com.miniairbnb.app.data.ReplyToReviewRequestDto
import com.miniairbnb.app.data.ReplyToReviewResponseDto
import com.miniairbnb.app.data.ReviewApi
import com.miniairbnb.app.data.ReviewAuthorDto
import com.miniairbnb.app.data.ReviewItemDto
import com.miniairbnb.app.domain.BookingResult
import com.miniairbnb.app.domain.ExploreResult
import com.miniairbnb.app.domain.FavoriteResult
import com.miniairbnb.app.domain.HostReviewItem
import com.miniairbnb.app.domain.HostReviewListingSummary
import com.miniairbnb.app.domain.MAX_HOST_REPLY_LENGTH
import com.miniairbnb.app.domain.MAX_REVIEW_COMMENT_LENGTH
import com.miniairbnb.app.domain.MAX_REVIEW_RATING
import com.miniairbnb.app.domain.MIN_REVIEW_COMMENT_LENGTH
import com.miniairbnb.app.domain.MIN_REVIEW_RATING
import com.miniairbnb.app.domain.ReviewAuthor
import com.miniairbnb.app.domain.ReviewItem
import com.miniairbnb.app.domain.ReviewResult
import com.miniairbnb.app.domain.countUnicodeCodePoints
import com.miniairbnb.app.domain.validateHostReplyInput
import com.miniairbnb.app.domain.validateReviewInput
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response

class FavoriteAndReviewDtoTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val apiBaseUrl = "http://10.0.2.2:23313"
    private val sampleListingId = "110e8400-e29b-41d4-a716-446655440001"
    private val sampleHostId = "220e8400-e29b-41d4-a716-446655440001"
    private val sampleGuestId = "330e8400-e29b-41d4-a716-446655440001"
    private val sampleBookingId = "440e8400-e29b-41d4-a716-446655440001"
    private val sampleReviewId = "550e8400-e29b-41d4-a716-446655440001"
    private val samplePhotoId = "660e8400-e29b-41d4-a716-446655440001"

    private val samplePublicSummaryDto = PublicListingSummaryDto(
        id = sampleListingId,
        hostId = sampleHostId,
        title = "Sunny Marina Loft",
        description = "Bright coastal apartment with harbor views.",
        propertyType = "apartment",
        city = "San Francisco",
        neighborhood = "Marina",
        houseRules = "No smoking.",
        maxGuests = 4,
        bedrooms = 2,
        beds = 2,
        bathrooms = 1.5,
        amenities = listOf("wifi", "kitchen"),
        nightlyPriceCents = 15_000L,
        cleaningFeeCents = 3_500L,
        minNights = 2,
        cancellationPolicy = "moderate",
        status = "published",
        avgRating = 4.75,
        reviewCount = 4,
        photos = listOf(
            ListingPhotoDto(
                id = samplePhotoId,
                listingId = sampleListingId,
                url = "/uploads/listings/marina-1.jpg",
                sortOrder = 0,
                createdAt = "2027-06-01T10:00:00.000Z"
            )
        ),
        createdAt = "2027-06-01T10:00:00.000Z",
        updatedAt = "2027-06-02T10:00:00.000Z",
        isFavorited = true
    )

    private val sampleReviewAuthorDto = ReviewAuthorDto(
        id = sampleGuestId,
        fullName = "Alex Guest",
        avatarUrl = "/uploads/avatars/alex.jpg"
    )

    private val sampleReviewItemDto = ReviewItemDto(
        id = sampleReviewId,
        bookingId = sampleBookingId,
        listingId = sampleListingId,
        guestId = sampleGuestId,
        rating = 5,
        comment = "Spotless loft with an easy self check-in and great light.",
        hostReply = "Thank you for staying with us, Alex!",
        hostRepliedAt = "2027-06-15T12:30:00.000Z",
        createdAt = "2027-06-14T18:00:00.000Z",
        guest = sampleReviewAuthorDto
    )

    private val sampleHostReviewItemDto = HostReviewItemDto(
        id = sampleReviewId,
        bookingId = sampleBookingId,
        listingId = sampleListingId,
        guestId = sampleGuestId,
        rating = 5,
        comment = "Spotless loft with an easy self check-in and great light.",
        hostReply = null,
        hostRepliedAt = null,
        createdAt = "2027-06-14T18:00:00.000Z",
        guest = sampleReviewAuthorDto,
        listing = HostReviewListingSummaryDto(
            id = sampleListingId,
            title = "Sunny Marina Loft",
            city = "San Francisco",
            neighborhood = "Marina",
            coverPhotoUrl = "/uploads/listings/marina-1.jpg"
        )
    )

    @Test
    fun `decodes all six favorites and reviews endpoints matching openapi without private fields`() {
        val favoritesListJson = """
            {
              "favorites": [
                {
                  "listing": {
                    "id": "$sampleListingId",
                    "host_id": "$sampleHostId",
                    "title": "Sunny Marina Loft",
                    "description": "Bright coastal apartment.",
                    "property_type": "apartment",
                    "city": "San Francisco",
                    "neighborhood": "Marina",
                    "house_rules": null,
                    "max_guests": 4,
                    "bedrooms": 2,
                    "beds": 2,
                    "bathrooms": 1.5,
                    "amenities": ["wifi"],
                    "nightly_price_cents": 15000,
                    "cleaning_fee_cents": 3500,
                    "min_nights": 2,
                    "cancellation_policy": "moderate",
                    "status": "published",
                    "avg_rating": 4.75,
                    "review_count": 4,
                    "photos": [],
                    "created_at": "2027-06-01T10:00:00.000Z",
                    "updated_at": "2027-06-02T10:00:00.000Z",
                    "is_favorited": true,
                    "future_field": "ignored"
                  },
                  "favorited_at": "2027-06-09T11:00:00.000Z"
                }
              ]
            }
        """.trimIndent()
        val decodedFavorites = json.decodeFromString<FavoritesListResponseDto>(favoritesListJson)
        assertEquals(1, decodedFavorites.favorites.size)
        assertTrue(decodedFavorites.favorites.first().listing.isFavorited)
        assertEquals("2027-06-09T11:00:00.000Z", decodedFavorites.favorites.first().favoritedAt)

        val addFavoriteJson = """
            {
              "favorite": {
                "listing": ${json.encodeToString(samplePublicSummaryDto)},
                "favorited_at": "2027-06-09T11:00:00.000Z"
              },
              "is_favorited": true
            }
        """.trimIndent()
        val decodedAdd = json.decodeFromString<AddFavoriteResponseDto>(addFavoriteJson)
        assertTrue(decodedAdd.isFavorited)
        assertEquals(sampleListingId, decodedAdd.favorite.listing.id)

        val removeFavoriteJson = """
            {
              "listing_id": "$sampleListingId",
              "is_favorited": false
            }
        """.trimIndent()
        val decodedRemove = json.decodeFromString<RemoveFavoriteResponseDto>(removeFavoriteJson)
        assertEquals(sampleListingId, decodedRemove.listingId)
        assertFalse(decodedRemove.isFavorited)

        val createReviewJson = """
            {
              "review": {
                "id": "$sampleReviewId",
                "booking_id": "$sampleBookingId",
                "listing_id": "$sampleListingId",
                "guest_id": "$sampleGuestId",
                "rating": 5,
                "comment": "Spotless loft with an easy self check-in.",
                "host_reply": null,
                "host_replied_at": null,
                "created_at": "2027-06-14T18:00:00.000Z",
                "guest": {
                  "id": "$sampleGuestId",
                  "full_name": "Alex Guest",
                  "avatar_url": "/uploads/avatars/alex.jpg"
                }
              },
              "listing_rating": {
                "listing_id": "$sampleListingId",
                "avg_rating": 4.5,
                "review_count": 2
              }
            }
        """.trimIndent()
        val decodedCreateReview = json.decodeFromString<CreateBookingReviewResponseDto>(createReviewJson)
        assertEquals(5, decodedCreateReview.review.rating)
        assertEquals(4.5, decodedCreateReview.listingRating.avgRating)
        assertEquals(2, decodedCreateReview.listingRating.reviewCount)

        val replyJson = """
            {
              "review": {
                "id": "$sampleReviewId",
                "booking_id": "$sampleBookingId",
                "listing_id": "$sampleListingId",
                "guest_id": "$sampleGuestId",
                "rating": 5,
                "comment": "Spotless loft with an easy self check-in.",
                "host_reply": "Thanks for being a wonderful guest!",
                "host_replied_at": "2027-06-15T12:30:00.000Z",
                "created_at": "2027-06-14T18:00:00.000Z",
                "guest": {
                  "id": "$sampleGuestId",
                  "full_name": "Alex Guest",
                  "avatar_url": null
                }
              }
            }
        """.trimIndent()
        val decodedReply = json.decodeFromString<ReplyToReviewResponseDto>(replyJson)
        assertEquals("Thanks for being a wonderful guest!", decodedReply.review.hostReply)
        assertEquals("2027-06-15T12:30:00.000Z", decodedReply.review.hostRepliedAt)

        val hostReviewsJson = """
            {
              "reviews": [
                {
                  "id": "$sampleReviewId",
                  "booking_id": "$sampleBookingId",
                  "listing_id": "$sampleListingId",
                  "guest_id": "$sampleGuestId",
                  "rating": 4,
                  "comment": "Great neighborhood and very comfortable beds.",
                  "host_reply": null,
                  "host_replied_at": null,
                  "created_at": "2027-06-14T18:00:00.000Z",
                  "guest": {
                    "id": "$sampleGuestId",
                    "full_name": "Alex Guest",
                    "avatar_url": "/uploads/avatars/alex.jpg"
                  },
                  "listing": {
                    "id": "$sampleListingId",
                    "title": "Sunny Marina Loft",
                    "city": "San Francisco",
                    "neighborhood": "Marina",
                    "cover_photo_url": "/uploads/listings/marina-1.jpg"
                  }
                }
              ]
            }
        """.trimIndent()
        val decodedHostReviews = json.decodeFromString<HostReviewsResponseDto>(hostReviewsJson)
        assertEquals(1, decodedHostReviews.reviews.size)
        assertEquals("Sunny Marina Loft", decodedHostReviews.reviews.first().listing.title)

        // Verify privacy: no full_address, check_in_instructions, email, or phone on review DTOs or domain classes.
        val encodedReviewObj = json.parseToJsonElement(json.encodeToString(sampleReviewItemDto)).jsonObject
        val encodedHostReviewObj = json.parseToJsonElement(json.encodeToString(sampleHostReviewItemDto)).jsonObject
        val encodedAuthorObj = json.parseToJsonElement(json.encodeToString(sampleReviewAuthorDto)).jsonObject
        val encodedListingObj = json.parseToJsonElement(
            json.encodeToString(sampleHostReviewItemDto.listing)
        ).jsonObject
        listOf(encodedReviewObj, encodedHostReviewObj, encodedAuthorObj, encodedListingObj).forEach { obj ->
            assertFalse(obj.containsKey("full_address"))
            assertFalse(obj.containsKey("check_in_instructions"))
            assertFalse(obj.containsKey("email"))
            assertFalse(obj.containsKey("phone"))
        }

        listOf(
            ReviewAuthor::class.java,
            ReviewItem::class.java,
            HostReviewListingSummary::class.java,
            HostReviewItem::class.java
        ).forEach { clazz ->
            val fieldNames = clazz.declaredFields.map { it.name }.toSet()
            assertFalse("fullAddress" in fieldNames)
            assertFalse("checkInInstructions" in fieldNames)
            assertFalse("email" in fieldNames)
            assertFalse("phone" in fieldNames)
        }
    }

    @Test
    fun `decodes extended search, detail, and booking schemas with backward-compatible defaults`() = runTest {
        val searchJson = """
            {
              "listings": [
                {
                  "id": "$sampleListingId",
                  "host_id": "$sampleHostId",
                  "title": "Sunny Marina Loft",
                  "description": "Bright coastal apartment.",
                  "property_type": "apartment",
                  "city": "San Francisco",
                  "neighborhood": "Marina",
                  "house_rules": null,
                  "max_guests": 4,
                  "bedrooms": 2,
                  "beds": 2,
                  "bathrooms": 1.5,
                  "amenities": ["wifi"],
                  "nightly_price_cents": 15000,
                  "cleaning_fee_cents": 3500,
                  "min_nights": 2,
                  "cancellation_policy": "moderate",
                  "status": "published",
                  "avg_rating": 5.0,
                  "review_count": 1,
                  "photos": [],
                  "created_at": "2027-06-01T10:00:00.000Z",
                  "updated_at": "2027-06-02T10:00:00.000Z",
                  "is_favorited": true
                }
              ]
            }
        """.trimIndent()
        val decodedSearch = json.decodeFromString<PublicListingsResponseDto>(searchJson)
        assertTrue(decodedSearch.listings.first().isFavorited)

        val detailJson = """
            {
              "listing": {
                "id": "$sampleListingId",
                "host_id": "$sampleHostId",
                "title": "Sunny Marina Loft",
                "description": "Bright coastal apartment.",
                "property_type": "apartment",
                "city": "San Francisco",
                "neighborhood": "Marina",
                "house_rules": null,
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi"],
                "nightly_price_cents": 15000,
                "cleaning_fee_cents": 3500,
                "min_nights": 2,
                "cancellation_policy": "moderate",
                "status": "published",
                "avg_rating": 5.0,
                "review_count": 1,
                "photos": [],
                "created_at": "2027-06-01T10:00:00.000Z",
                "updated_at": "2027-06-02T10:00:00.000Z",
                "host": {
                  "id": "$sampleHostId",
                  "full_name": "Host Maya",
                  "avatar_url": null
                },
                "is_favorited": true
              },
              "calendar": {
                "month": "2027-06",
                "unavailable_dates": []
              },
              "reviews": [
                ${json.encodeToString(sampleReviewItemDto)}
              ]
            }
        """.trimIndent()
        val decodedDetail = json.decodeFromString<PublicListingDetailResponseDto>(detailJson)
        assertTrue(decodedDetail.listing.isFavorited)
        assertEquals(1, decodedDetail.reviews.size)

        val tokenStore = InMemoryTokenStore("explore-token")
        val fakeExploreApi = FakeExploreApi(
            searchResponse = Response.success(decodedSearch),
            detailResponse = Response.success(decodedDetail)
        )
        val exploreRepo = RemoteExploreRepository(
            api = fakeExploreApi,
            json = json,
            apiBaseUrl = apiBaseUrl,
            tokenStore = tokenStore
        )

        val searchResult = exploreRepo.searchListings()
        assertEquals("Bearer explore-token", fakeExploreApi.lastSearchAuth)
        assertTrue(searchResult is ExploreResult.Success)
        assertTrue((searchResult as ExploreResult.Success).data.first().isFavorited)

        tokenStore.clearToken()
        exploreRepo.searchListings()
        assertNull(fakeExploreApi.lastSearchAuth)

        val detailResult = exploreRepo.fetchListingDetail(sampleListingId)
        assertTrue(detailResult is ExploreResult.Success)
        val payload = (detailResult as ExploreResult.Success).data
        assertTrue(payload.listing.isFavorited)
        assertEquals(1, payload.reviews.size)
        assertTrue(payload.reviews.first().hasHostReply)

        // Verify booking trips + detail decoding and GuestBookingDetail.toSummary() invariant.
        val tripsJson = """
            {
              "trips": [
                {
                  "id": "$sampleBookingId",
                  "listing_id": "$sampleListingId",
                  "guest_id": "$sampleGuestId",
                  "check_in": "2027-06-10",
                  "check_out": "2027-06-12",
                  "nights": 2,
                  "guests_count": 2,
                  "nightly_price_snapshot_cents": 15000,
                  "cleaning_fee_snapshot_cents": 3500,
                  "total_price_cents": 33500,
                  "cancellation_policy_snapshot": "moderate",
                  "status": "completed",
                  "expires_at": "2027-06-09T10:00:00.000Z",
                  "created_at": "2027-06-08T10:00:00.000Z",
                  "listing": {
                    "id": "$sampleListingId",
                    "title": "Sunny Marina Loft",
                    "property_type": "apartment",
                    "city": "San Francisco",
                    "neighborhood": "Marina",
                    "cover_photo_url": "/uploads/listings/marina-1.jpg"
                  },
                  "host": {
                    "id": "$sampleHostId",
                    "full_name": "Host Maya",
                    "avatar_url": null
                  },
                  "has_review": true
                }
              ]
            }
        """.trimIndent()
        val bookingDetailJson = """
            {
              "booking": {
                "id": "$sampleBookingId",
                "listing_id": "$sampleListingId",
                "guest_id": "$sampleGuestId",
                "check_in": "2027-06-10",
                "check_out": "2027-06-12",
                "nights": 2,
                "guests_count": 2,
                "nightly_price_snapshot_cents": 15000,
                "cleaning_fee_snapshot_cents": 3500,
                "total_price_cents": 33500,
                "cancellation_policy_snapshot": "moderate",
                "status": "completed",
                "expires_at": "2027-06-09T10:00:00.000Z",
                "created_at": "2027-06-08T10:00:00.000Z",
                "listing": {
                  "id": "$sampleListingId",
                  "title": "Sunny Marina Loft",
                  "property_type": "apartment",
                  "city": "San Francisco",
                  "neighborhood": "Marina",
                  "cover_photo_url": "/uploads/listings/marina-1.jpg"
                },
                "host": {
                  "id": "$sampleHostId",
                  "full_name": "Host Maya",
                  "avatar_url": null
                },
                "guest_note": null,
                "host_decline_reason": null,
                "cancel_reason": null,
                "cancel_penalty_type": null,
                "cancel_penalty_cents": null,
                "confirmed_at": "2027-06-08T12:00:00.000Z",
                "cancelled_at": null,
                "updated_at": "2027-06-13T00:00:00.000Z",
                "full_address": "123 Marina Blvd, San Francisco, CA",
                "check_in_instructions": "Keypad code 4242",
                "has_review": false,
                "review": ${json.encodeToString(sampleReviewItemDto)}
              }
            }
        """.trimIndent()
        val decodedTrips = json.decodeFromString<GuestTripsResponseDto>(tripsJson)
        val decodedBookingDetail = json.decodeFromString<BookingRequestResponseDto>(bookingDetailJson)

        val bookingTokenStore = InMemoryTokenStore("booking-token")
        val bookingRepo = RemoteBookingRepository(
            api = FakeBookingApi(
                tripsResponse = Response.success(decodedTrips),
                detailResponse = Response.success(decodedBookingDetail)
            ),
            tokenStore = bookingTokenStore,
            json = json,
            apiBaseUrl = apiBaseUrl
        )

        val tripsResult = bookingRepo.fetchGuestTrips()
        assertTrue(tripsResult is BookingResult.Success)
        assertTrue((tripsResult as BookingResult.Success).data.first().hasReview)

        val bookingResult = bookingRepo.fetchGuestBookingDetail(sampleBookingId)
        assertTrue(bookingResult is BookingResult.Success)
        val bookingDetail = (bookingResult as BookingResult.Success).data
        // Invariant: review != null implies hasReview == true on both detail and toSummary().
        assertNotNull(bookingDetail.review)
        assertTrue(bookingDetail.hasReview)
        assertTrue(bookingDetail.toSummary().hasReview)
    }

    @Test
    fun `review and host reply validation enforces bounds, trimming, NUL bytes, and unicode code points`() {
        assertEquals(1, MIN_REVIEW_RATING)
        assertEquals(5, MAX_REVIEW_RATING)
        assertEquals(10, MIN_REVIEW_COMMENT_LENGTH)
        assertEquals(1500, MAX_REVIEW_COMMENT_LENGTH)
        assertEquals(1000, MAX_HOST_REPLY_LENGTH)

        // Rating bounds
        val ratingTooLow = validateReviewInput(rating = 0, comment = "Valid ten+ character comment")
        assertTrue(ratingTooLow is ReviewResult.ApiError)
        assertTrue((ratingTooLow as ReviewResult.ApiError).fieldErrors.containsKey("rating"))

        val ratingTooHigh = validateReviewInput(rating = 6, comment = "Valid ten+ character comment")
        assertTrue(ratingTooHigh is ReviewResult.ApiError)
        assertTrue((ratingTooHigh as ReviewResult.ApiError).fieldErrors.containsKey("rating"))

        // Comment bounds and whitespace trimming
        val commentTooShort = validateReviewInput(rating = 4, comment = "   short   ")
        assertTrue(commentTooShort is ReviewResult.ApiError)
        assertTrue((commentTooShort as ReviewResult.ApiError).fieldErrors.containsKey("comment"))

        val commentNul = validateReviewInput(rating = 5, comment = "Clean stay\u0000 with view")
        assertTrue(commentNul is ReviewResult.ApiError)
        assertTrue((commentNul as ReviewResult.ApiError).fieldErrors.containsKey("comment"))

        // Surrogate-pair emojis count as 1 code point each (matching PostgreSQL length(text)).
        val nineEmojis = "\uD83C\uDF1F".repeat(9)
        assertEquals(9, countUnicodeCodePoints(nineEmojis))
        assertTrue(validateReviewInput(rating = 5, comment = nineEmojis) is ReviewResult.ApiError)

        val tenEmojis = "\uD83C\uDF1F".repeat(10)
        assertEquals(10, countUnicodeCodePoints(tenEmojis))
        val validEmojiReview = validateReviewInput(rating = 5, comment = "  $tenEmojis  ")
        assertTrue(validEmojiReview is ReviewResult.Success)
        assertEquals(tenEmojis, (validEmojiReview as ReviewResult.Success).data.comment)

        val maxComment = "a".repeat(MAX_REVIEW_COMMENT_LENGTH)
        assertTrue(validateReviewInput(rating = 1, comment = maxComment) is ReviewResult.Success)
        assertTrue(validateReviewInput(rating = 1, comment = "${maxComment}a") is ReviewResult.ApiError)

        // Host reply bounds
        val blankReply = validateHostReplyInput("   \n\t  ")
        assertTrue(blankReply is ReviewResult.ApiError)
        assertTrue((blankReply as ReviewResult.ApiError).fieldErrors.containsKey("host_reply"))

        val nulReply = validateHostReplyInput("Thank you\u0000!")
        assertTrue(nulReply is ReviewResult.ApiError)
        assertTrue((nulReply as ReviewResult.ApiError).fieldErrors.containsKey("host_reply"))

        val maxReply = "\uD83D\uDE4F".repeat(MAX_HOST_REPLY_LENGTH)
        assertEquals(MAX_HOST_REPLY_LENGTH, countUnicodeCodePoints(maxReply))
        val validReply = validateHostReplyInput("  $maxReply  ")
        assertTrue(validReply is ReviewResult.Success)
        assertEquals(maxReply, (validReply as ReviewResult.Success).data)

        val overMaxReply = "${maxReply}x"
        assertTrue(validateHostReplyInput(overMaxReply) is ReviewResult.ApiError)
    }

    @Test
    fun `remote favorite repository handles happy paths, path traversal, 401 token preservation, and errors`() =
        runTest {
            val tokenStore = InMemoryTokenStore("fav-token")
            val favoriteItemDto = FavoriteItemDto(
                listing = samplePublicSummaryDto.copy(isFavorited = false),
                favoritedAt = "2027-06-09T11:00:00.000Z"
            )
            val fakeApi = FakeFavoriteApi(
                listResponse = Response.success(FavoritesListResponseDto(listOf(favoriteItemDto))),
                addResponse = Response.success(AddFavoriteResponseDto(favorite = favoriteItemDto, isFavorited = true)),
                removeResponse = Response.success(
                    RemoveFavoriteResponseDto(listingId = sampleListingId, isFavorited = false)
                )
            )
            val repo = RemoteFavoriteRepository(
                api = fakeApi,
                tokenStore = tokenStore,
                json = json,
                apiBaseUrl = apiBaseUrl
            )

            // Happy paths
            val listResult = repo.fetchFavorites()
            assertEquals("Bearer fav-token", fakeApi.lastAuthHeader)
            assertTrue(listResult is FavoriteResult.Success)
            val favorite = (listResult as FavoriteResult.Success).data.first()
            assertEquals(sampleListingId, favorite.id)
            assertTrue(favorite.listing.isFavorited)

            val addResult = repo.addFavorite("  $sampleListingId  ")
            assertEquals(sampleListingId, fakeApi.lastListingId)
            assertTrue(addResult is FavoriteResult.Success)

            val removeResult = repo.removeFavorite(sampleListingId)
            assertTrue(removeResult is FavoriteResult.Success)
            assertEquals(sampleListingId, (removeResult as FavoriteResult.Success).data)

            assertEquals(
                "http://10.0.2.2:23313/uploads/listings/marina-1.jpg",
                repo.resolveMediaUrl("/uploads/listings/marina-1.jpg")
            )

            // Path traversal guard blocks before hitting API
            fakeApi.callCount = 0
            listOf("", "   ", ".", "..", "../secret", "a/b", "a\\b", "id?x=1", "id#frag").forEach { badId ->
                val result = repo.addFavorite(badId)
                assertTrue(result is FavoriteResult.ApiError)
                assertEquals("VALIDATION_ERROR", (result as FavoriteResult.ApiError).code)
            }
            assertEquals(0, fakeApi.callCount)

            // 401 returns Unauthorized and does NOT clear tokenStore
            fakeApi.listResponse = errorResponse(
                code = 401,
                body = """{"error":{"code":"UNAUTHORIZED","message":"Authentication required."}}"""
            )
            assertEquals(FavoriteResult.Unauthorized, repo.fetchFavorites())
            assertEquals("fav-token", tokenStore.readToken())

            // 404 maps to ApiError with isNotFound = true
            fakeApi.addResponse = errorResponse(
                code = 404,
                body = """{"error":{"code":"NOT_FOUND","message":"Listing not found."}}"""
            )
            val notFound = repo.addFavorite(sampleListingId)
            assertTrue(notFound is FavoriteResult.ApiError)
            assertTrue((notFound as FavoriteResult.ApiError).isNotFound)

            // 400 with fieldErrors
            fakeApi.removeResponse = errorResponse(
                code = 400,
                body = """
                    {
                      "error": {
                        "code": "VALIDATION_ERROR",
                        "message": "Invalid listing ID.",
                        "details": {
                          "issues": [{"path": "listingId", "message": "Invalid UUID"}]
                        }
                      }
                    }
                """.trimIndent()
            )
            val badRequest = repo.removeFavorite(sampleListingId)
            assertTrue(badRequest is FavoriteResult.ApiError)
            assertEquals("Invalid UUID", (badRequest as FavoriteResult.ApiError).fieldErrors["listingId"])

            // Inconsistent boolean flags rejected as INVALID_RESPONSE
            fakeApi.addResponse = Response.success(
                AddFavoriteResponseDto(favorite = favoriteItemDto, isFavorited = false)
            )
            val badAdd = repo.addFavorite(sampleListingId)
            assertEquals("INVALID_RESPONSE", (badAdd as FavoriteResult.ApiError).code)

            fakeApi.removeResponse = Response.success(
                RemoveFavoriteResponseDto(listingId = sampleListingId, isFavorited = true)
            )
            val badRemove = repo.removeFavorite(sampleListingId)
            assertEquals("INVALID_RESPONSE", (badRemove as FavoriteResult.ApiError).code)

            // Network error
            fakeApi.throwable = IOException("Connection refused")
            assertTrue(repo.fetchFavorites() is FavoriteResult.NetworkError)

            // CancellationException is rethrown, never swallowed
            fakeApi.throwable = CancellationException("cancelled")
            var rethrown = false
            try {
                repo.fetchFavorites()
            } catch (_: CancellationException) {
                rethrown = true
            }
            assertTrue(rethrown)
        }

    @Test
    fun `remote review repository handles create, reply, host list, 401 preservation, and error codes`() = runTest {
        val tokenStore = InMemoryTokenStore("review-token")
        val fakeApi = FakeReviewApi(
            createResponse = Response.success(
                201,
                CreateBookingReviewResponseDto(
                    review = sampleReviewItemDto.copy(hostReply = null, hostRepliedAt = null),
                    listingRating = ListingRatingSummaryDto(
                        listingId = sampleListingId,
                        avgRating = 4.5,
                        reviewCount = 2
                    )
                )
            ),
            replyResponse = Response.success(ReplyToReviewResponseDto(review = sampleReviewItemDto)),
            hostReviewsResponse = Response.success(HostReviewsResponseDto(reviews = listOf(sampleHostReviewItemDto)))
        )
        val repo = RemoteReviewRepository(
            api = fakeApi,
            tokenStore = tokenStore,
            json = json,
            apiBaseUrl = apiBaseUrl
        )

        // Create review (201)
        val created = repo.createBookingReview(
            bookingId = "  $sampleBookingId  ",
            rating = 5,
            comment = "  Spotless loft with an easy self check-in and great light.  "
        )
        assertEquals("Bearer review-token", fakeApi.lastAuthHeader)
        assertEquals(sampleBookingId, fakeApi.lastBookingId)
        assertEquals(
            "Spotless loft with an easy self check-in and great light.",
            fakeApi.lastCreateBody?.comment
        )
        assertTrue(created is ReviewResult.Success)
        val createdData = (created as ReviewResult.Success).data
        assertEquals(4.5, createdData.listingRating.avgRating)
        assertEquals(2, createdData.listingRating.reviewCount)

        // Reply to review (200)
        val replied = repo.replyToReview(
            reviewId = sampleReviewId,
            hostReply = "  Thank you for staying with us, Alex!  "
        )
        assertEquals("Thank you for staying with us, Alex!", fakeApi.lastReplyBody?.hostReply)
        assertTrue(replied is ReviewResult.Success)
        assertTrue((replied as ReviewResult.Success).data.hasHostReply)

        // Host reviews (200) with blank listingId normalized to null and explicit listingId forwarded
        val allHostReviews = repo.fetchHostReviews(listingId = "   ")
        assertNull(fakeApi.lastListingFilter)
        assertTrue(allHostReviews is ReviewResult.Success)
        val firstHostReview = (allHostReviews as ReviewResult.Success).data.first()
        assertFalse(firstHostReview.hasHostReply)
        assertEquals(sampleReviewId, firstHostReview.toReviewItem().id)

        repo.fetchHostReviews(listingId = sampleListingId)
        assertEquals(sampleListingId, fakeApi.lastListingFilter)

        assertEquals(
            "http://10.0.2.2:23313/uploads/avatars/alex.jpg",
            repo.resolveMediaUrl("/uploads/avatars/alex.jpg")
        )

        // Client-side validation & path traversal short-circuit without calling API
        fakeApi.callCount = 0
        val badComment = repo.createBookingReview(sampleBookingId, rating = 5, comment = "Too short")
        assertTrue(badComment is ReviewResult.ApiError)
        assertTrue((badComment as ReviewResult.ApiError).fieldErrors.containsKey("comment"))
        val badPath = repo.replyToReview("../escape", "Thanks!")
        assertTrue(badPath is ReviewResult.ApiError)
        val badListingFilter = repo.fetchHostReviews("../escape")
        assertTrue(badListingFilter is ReviewResult.ApiError)
        assertEquals(0, fakeApi.callCount)

        // 401 returns Unauthorized and does NOT clear tokenStore
        fakeApi.hostReviewsResponse = errorResponse(
            code = 401,
            body = """{"error":{"code":"UNAUTHORIZED","message":"Authentication required."}}"""
        )
        assertEquals(ReviewResult.Unauthorized, repo.fetchHostReviews())
        assertEquals("review-token", tokenStore.readToken())

        // 403 Forbidden
        fakeApi.replyResponse = errorResponse(
            code = 403,
            body = """{"error":{"code":"FORBIDDEN","message":"Only the listing host can reply."}}"""
        )
        val forbidden = repo.replyToReview(sampleReviewId, "Thanks!")
        assertTrue(forbidden is ReviewResult.ApiError)
        assertTrue((forbidden as ReviewResult.ApiError).isForbidden)

        // 404 Not Found
        fakeApi.createResponse = errorResponse(
            code = 404,
            body = """{"error":{"code":"NOT_FOUND","message":"Booking not found."}}"""
        )
        val notFound = repo.createBookingReview(sampleBookingId, 5, "Great apartment in a quiet street.")
        assertTrue(notFound is ReviewResult.ApiError)
        assertTrue((notFound as ReviewResult.ApiError).isNotFound)

        // 409 Conflict (BOOKING_NOT_COMPLETED / REVIEW_ALREADY_EXISTS / HOST_REPLY_ALREADY_EXISTS)
        fakeApi.createResponse = errorResponse(
            code = 409,
            body = """{"error":{"code":"REVIEW_ALREADY_EXISTS","message":"Booking already reviewed."}}"""
        )
        val conflict = repo.createBookingReview(sampleBookingId, 5, "Great apartment in a quiet street.")
        assertTrue(conflict is ReviewResult.ApiError)
        assertTrue((conflict as ReviewResult.ApiError).isConflict)
        assertEquals("REVIEW_ALREADY_EXISTS", conflict.code)

        // Wrong status code on create (200 instead of 201) -> ApiError
        fakeApi.createResponse = Response.success(
            200,
            CreateBookingReviewResponseDto(
                review = sampleReviewItemDto,
                listingRating = ListingRatingSummaryDto(sampleListingId, 5.0, 1)
            )
        )
        val wrongStatus = repo.createBookingReview(sampleBookingId, 5, "Great apartment in a quiet street.")
        assertTrue(wrongStatus is ReviewResult.ApiError)

        // Inconsistent hostRepliedAt without hostReply rejected as INVALID_RESPONSE
        fakeApi.replyResponse = Response.success(
            ReplyToReviewResponseDto(
                review = sampleReviewItemDto.copy(
                    hostReply = null,
                    hostRepliedAt = "2027-06-15T12:30:00.000Z"
                )
            )
        )
        val orphanReplyTimestamp = repo.replyToReview(sampleReviewId, "Thank you!")
        assertEquals("INVALID_RESPONSE", (orphanReplyTimestamp as ReviewResult.ApiError).code)

        // Network error & CancellationException rethrow
        fakeApi.throwable = IOException("timeout")
        assertTrue(repo.fetchHostReviews() is ReviewResult.NetworkError)

        fakeApi.throwable = CancellationException("cancelled")
        var rethrown = false
        try {
            repo.fetchHostReviews()
        } catch (_: CancellationException) {
            rethrown = true
        }
        assertTrue(rethrown)
    }

    @Test
    fun `app container wires favorite and review repositories lazily`() {
        val container = AppContainer(context = null, apiBaseUrl = apiBaseUrl)
        assertNotNull(container.favoriteRepository)
        assertNotNull(container.reviewRepository)
    }

    private fun <T> errorResponse(code: Int, body: String): Response<T> =
        Response.error(code, body.toResponseBody("application/json".toMediaType()))

    private class FakeFavoriteApi(
        var listResponse: Response<FavoritesListResponseDto>,
        var addResponse: Response<AddFavoriteResponseDto>,
        var removeResponse: Response<RemoveFavoriteResponseDto>
    ) : FavoriteApi {
        var lastAuthHeader: String? = null
        var lastListingId: String? = null
        var callCount: Int = 0
        var throwable: Throwable? = null

        override suspend fun listFavorites(authorization: String): Response<FavoritesListResponseDto> {
            callCount += 1
            lastAuthHeader = authorization
            throwable?.let { throw it }
            return listResponse
        }

        override suspend fun addFavorite(authorization: String, listingId: String): Response<AddFavoriteResponseDto> {
            callCount += 1
            lastAuthHeader = authorization
            lastListingId = listingId
            throwable?.let { throw it }
            return addResponse
        }

        override suspend fun removeFavorite(
            authorization: String,
            listingId: String
        ): Response<RemoveFavoriteResponseDto> {
            callCount += 1
            lastAuthHeader = authorization
            lastListingId = listingId
            throwable?.let { throw it }
            return removeResponse
        }
    }

    private class FakeReviewApi(
        var createResponse: Response<CreateBookingReviewResponseDto>,
        var replyResponse: Response<ReplyToReviewResponseDto>,
        var hostReviewsResponse: Response<HostReviewsResponseDto>
    ) : ReviewApi {
        var lastAuthHeader: String? = null
        var lastBookingId: String? = null
        var lastReviewId: String? = null
        var lastListingFilter: String? = null
        var lastCreateBody: CreateBookingReviewRequestDto? = null
        var lastReplyBody: ReplyToReviewRequestDto? = null
        var callCount: Int = 0
        var throwable: Throwable? = null

        override suspend fun createBookingReview(
            authorization: String,
            bookingId: String,
            body: CreateBookingReviewRequestDto
        ): Response<CreateBookingReviewResponseDto> {
            callCount += 1
            lastAuthHeader = authorization
            lastBookingId = bookingId
            lastCreateBody = body
            throwable?.let { throw it }
            return createResponse
        }

        override suspend fun replyToReview(
            authorization: String,
            reviewId: String,
            body: ReplyToReviewRequestDto
        ): Response<ReplyToReviewResponseDto> {
            callCount += 1
            lastAuthHeader = authorization
            lastReviewId = reviewId
            lastReplyBody = body
            throwable?.let { throw it }
            return replyResponse
        }

        override suspend fun listHostReviews(
            authorization: String,
            listingId: String?
        ): Response<HostReviewsResponseDto> {
            callCount += 1
            lastAuthHeader = authorization
            lastListingFilter = listingId
            throwable?.let { throw it }
            return hostReviewsResponse
        }
    }

    private class FakeExploreApi(
        private val searchResponse: Response<PublicListingsResponseDto>,
        private val detailResponse: Response<PublicListingDetailResponseDto>
    ) : ExploreApi {
        var lastSearchAuth: String? = null

        override suspend fun searchPublicListings(
            q: String?,
            checkIn: String?,
            checkOut: String?,
            guests: Int?,
            minPriceCents: Long?,
            maxPriceCents: Long?,
            propertyType: String?,
            amenities: String?,
            sort: String?,
            authorization: String?
        ): Response<PublicListingsResponseDto> {
            lastSearchAuth = authorization
            return searchResponse
        }

        override suspend fun getPublicListingDetail(
            listingId: String,
            month: String?,
            authorization: String?
        ): Response<PublicListingDetailResponseDto> = detailResponse

        override suspend fun getListingQuote(
            listingId: String,
            checkIn: String,
            checkOut: String,
            guests: Int
        ): Response<ListingQuoteResponseDto> {
            error("Not used in this test")
        }
    }

    private class FakeBookingApi(
        private val tripsResponse: Response<GuestTripsResponseDto>,
        private val detailResponse: Response<BookingRequestResponseDto>
    ) : BookingApi {
        override suspend fun createBookingRequest(
            authorization: String,
            body: CreateBookingRequestDto
        ): Response<BookingRequestResponseDto> = detailResponse

        override suspend fun listGuestTrips(
            authorization: String,
            status: String?,
            group: String?
        ): Response<GuestTripsResponseDto> = tripsResponse

        override suspend fun getGuestBookingDetail(
            authorization: String,
            bookingId: String
        ): Response<BookingRequestResponseDto> = detailResponse

        override suspend fun previewGuestBookingCancellation(
            authorization: String,
            bookingId: String
        ): Response<CancelBookingPreviewResponseDto> {
            error("Not used in this test")
        }

        override suspend fun cancelGuestBooking(
            authorization: String,
            bookingId: String,
            body: GuestCancelBookingRequestDto
        ): Response<BookingRequestResponseDto> = detailResponse
    }
}
