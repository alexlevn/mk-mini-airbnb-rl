package com.miniairbnb.app

import com.miniairbnb.app.data.ExploreApi
import com.miniairbnb.app.data.InMemoryTokenStore
import com.miniairbnb.app.data.ListingPhotoDto
import com.miniairbnb.app.data.ListingQuoteDto
import com.miniairbnb.app.data.ListingQuoteResponseDto
import com.miniairbnb.app.data.PublicListingCalendarMonthDto
import com.miniairbnb.app.data.PublicListingDetailDto
import com.miniairbnb.app.data.PublicListingDetailResponseDto
import com.miniairbnb.app.data.PublicListingHostDto
import com.miniairbnb.app.data.PublicListingSummaryDto
import com.miniairbnb.app.data.PublicListingsResponseDto
import com.miniairbnb.app.data.QuoteValidationReasonDto
import com.miniairbnb.app.data.RemoteExploreRepository
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.ExploreResult
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingSearchQuery
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingCalendarMonth
import com.miniairbnb.app.domain.PublicListingDetail
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.PublicListingSort
import com.miniairbnb.app.domain.QuoteReasonCode
import com.miniairbnb.app.domain.buildPublicCalendarMonthCells
import com.miniairbnb.app.domain.calculateStayNights
import com.miniairbnb.app.domain.calculateStayQuoteCents
import com.miniairbnb.app.domain.formatNightlyRate
import com.miniairbnb.app.domain.formatUsdCents
import com.miniairbnb.app.domain.monthFromIsoDate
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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response

class ExploreDtoTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val apiBaseUrl = "http://10.0.2.2:23313"
    private val sampleListingId = "110e8400-e29b-41d4-a716-446655440001"
    private val sampleHostId = "550e8400-e29b-41d4-a716-446655440000"

    private val samplePhotoDtoFirst = ListingPhotoDto(
        id = "220e8400-e29b-41d4-a716-446655440002",
        listingId = sampleListingId,
        url = "/uploads/listings/220e8400-e29b-41d4-a716-446655440002.jpg",
        sortOrder = 1,
        createdAt = "2027-06-01T10:05:00.000Z"
    )

    private val samplePhotoDtoCover = ListingPhotoDto(
        id = "220e8400-e29b-41d4-a716-446655440001",
        listingId = sampleListingId,
        url = "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
        sortOrder = 0,
        createdAt = "2027-06-01T10:00:00.000Z"
    )

    private val sampleSummaryDto = PublicListingSummaryDto(
        id = sampleListingId,
        hostId = sampleHostId,
        title = "Sunny Marina Loft",
        description = "Bright loft overlooking the bay.",
        propertyType = "apartment",
        city = "San Francisco",
        neighborhood = "Marina",
        houseRules = "No smoking indoors.",
        maxGuests = 4,
        bedrooms = 2,
        beds = 2,
        bathrooms = 1.5,
        amenities = listOf("wifi", "kitchen", "self_checkin"),
        nightlyPriceCents = 12000L,
        cleaningFeeCents = 4500L,
        minNights = 2,
        cancellationPolicy = "moderate",
        status = "published",
        avgRating = 4.9,
        reviewCount = 14,
        photos = listOf(samplePhotoDtoFirst, samplePhotoDtoCover),
        createdAt = "2027-06-01T09:00:00.000Z",
        updatedAt = "2027-06-01T10:10:00.000Z"
    )

    private val sampleDetailResponseDto = PublicListingDetailResponseDto(
        listing = PublicListingDetailDto(
            id = sampleListingId,
            hostId = sampleHostId,
            title = "Sunny Marina Loft",
            description = "Bright loft overlooking the bay.",
            propertyType = "apartment",
            city = "San Francisco",
            neighborhood = "Marina",
            houseRules = "No smoking indoors.",
            maxGuests = 4,
            bedrooms = 2,
            beds = 2,
            bathrooms = 1.5,
            amenities = listOf("wifi", "kitchen", "self_checkin"),
            nightlyPriceCents = 12000L,
            cleaningFeeCents = 4500L,
            minNights = 2,
            cancellationPolicy = "moderate",
            status = "published",
            avgRating = 4.9,
            reviewCount = 14,
            photos = listOf(samplePhotoDtoFirst, samplePhotoDtoCover),
            createdAt = "2027-06-01T09:00:00.000Z",
            updatedAt = "2027-06-01T10:10:00.000Z",
            host = PublicListingHostDto(
                id = sampleHostId,
                fullName = "Jordan Rivera",
                avatarUrl = "/uploads/avatars/jordan.jpg"
            )
        ),
        calendar = PublicListingCalendarMonthDto(
            month = "2027-06",
            unavailableDates = listOf("2027-06-14", "2027-06-10")
        )
    )

    private val sampleQuoteDto = ListingQuoteDto(
        listingId = sampleListingId,
        checkIn = "2027-06-10",
        checkOut = "2027-06-13",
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

    @Test
    fun `decodes public detail and quote DTOs matching openapi and omits private fields`() {
        val detailJson = """
            {
              "listing": {
                "id": "$sampleListingId",
                "host_id": "$sampleHostId",
                "title": "Sunny Marina Loft",
                "description": "Bright loft overlooking the bay.",
                "property_type": "apartment",
                "city": "San Francisco",
                "neighborhood": "Marina",
                "house_rules": "No smoking indoors.",
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi", "kitchen", "self_checkin"],
                "nightly_price_cents": 12000,
                "cleaning_fee_cents": 4500,
                "min_nights": 2,
                "cancellation_policy": "moderate",
                "status": "published",
                "avg_rating": 4.9,
                "review_count": 14,
                "photos": [
                  {
                    "id": "220e8400-e29b-41d4-a716-446655440002",
                    "listing_id": "$sampleListingId",
                    "url": "/uploads/listings/220e8400-e29b-41d4-a716-446655440002.jpg",
                    "sort_order": 1,
                    "created_at": "2027-06-01T10:05:00.000Z"
                  },
                  {
                    "id": "220e8400-e29b-41d4-a716-446655440001",
                    "listing_id": "$sampleListingId",
                    "url": "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
                    "sort_order": 0,
                    "created_at": "2027-06-01T10:00:00.000Z"
                  }
                ],
                "created_at": "2027-06-01T09:00:00.000Z",
                "updated_at": "2027-06-01T10:10:00.000Z",
                "host": {
                  "id": "$sampleHostId",
                  "full_name": "Jordan Rivera",
                  "avatar_url": "/uploads/avatars/jordan.jpg"
                },
                "future_extra_field": "ignored"
              },
              "calendar": {
                "month": "2027-06",
                "unavailable_dates": ["2027-06-14", "2027-06-10"]
              }
            }
        """.trimIndent()

        val decodedDetail = json.decodeFromString<PublicListingDetailResponseDto>(detailJson)
        assertEquals(sampleDetailResponseDto, decodedDetail)

        val encodedListingObj = json.parseToJsonElement(json.encodeToString(decodedDetail.listing)).jsonObject
        assertFalse(encodedListingObj.containsKey("full_address"))
        assertFalse(encodedListingObj.containsKey("check_in_instructions"))
        val encodedHostObj = json.parseToJsonElement(json.encodeToString(decodedDetail.listing.host)).jsonObject
        assertFalse(encodedHostObj.containsKey("email"))
        assertFalse(encodedHostObj.containsKey("phone"))
        val encodedCalObj = json.parseToJsonElement(json.encodeToString(decodedDetail.calendar)).jsonObject
        assertFalse(encodedCalObj.containsKey("reason"))

        assertNull(decodedDetail.listing.fullAddress)
        assertNull(decodedDetail.listing.checkInInstructions)
        val hostFieldNames = PublicListingHost::class.java.declaredFields.map { it.name }.toSet()
        assertFalse("email" in hostFieldNames)
        assertFalse("phone" in hostFieldNames)
        val calendarFieldNames = PublicListingCalendarMonth::class.java.declaredFields.map { it.name }.toSet()
        assertFalse("reason" in calendarFieldNames)

        val quoteJson = """
            {
              "quote": {
                "listing_id": "$sampleListingId",
                "check_in": "2027-06-10",
                "check_out": "2027-06-13",
                "guests": 6,
                "nights": 3,
                "nightly_price_cents": 12000,
                "subtotal_cents": 36000,
                "cleaning_fee_cents": 4500,
                "total_price_cents": 40500,
                "available": false,
                "unavailable_dates": ["2027-06-11"],
                "reasons": [
                  { "code": "DATES_UNAVAILABLE", "message": "Selected dates include unavailable nights." },
                  { "code": "BELOW_MIN_NIGHTS", "message": "Minimum stay is 4 nights." },
                  { "code": "EXCEEDS_MAX_GUESTS", "message": "Maximum guest capacity is 4." }
                ]
              }
            }
        """.trimIndent()
        val decodedQuote = json.decodeFromString<ListingQuoteResponseDto>(quoteJson)
        assertEquals(sampleListingId, decodedQuote.quote.listingId)
        assertEquals(36000L, decodedQuote.quote.subtotalCents)
        assertEquals(40500L, decodedQuote.quote.totalPriceCents)
        assertFalse(decodedQuote.quote.available)
        assertEquals(
            listOf("DATES_UNAVAILABLE", "BELOW_MIN_NIGHTS", "EXCEEDS_MAX_GUESTS"),
            decodedQuote.quote.reasons.map { it.code }
        )
    }

    @Test
    fun `enum wire mappings, query filter counts, and photo sorting match contract`() {
        assertEquals(PublicListingSort.NEWEST, PublicListingSort.fromWireValue("newest"))
        assertEquals(PublicListingSort.PRICE_ASC, PublicListingSort.fromWireValue("price_asc"))
        assertEquals(PublicListingSort.PRICE_DESC, PublicListingSort.fromWireValue("price_desc"))
        assertEquals(PublicListingSort.RATING_DESC, PublicListingSort.fromWireValue("rating_desc"))
        assertNull(PublicListingSort.fromWireValue("unknown"))
        assertEquals("Top rated", PublicListingSort.RATING_DESC.displayLabel)

        assertEquals(QuoteReasonCode.DATES_UNAVAILABLE, QuoteReasonCode.fromWireValue("DATES_UNAVAILABLE"))
        assertEquals(QuoteReasonCode.BELOW_MIN_NIGHTS, QuoteReasonCode.fromWireValue("BELOW_MIN_NIGHTS"))
        assertEquals(QuoteReasonCode.EXCEEDS_MAX_GUESTS, QuoteReasonCode.fromWireValue("EXCEEDS_MAX_GUESTS"))
        assertNull(QuoteReasonCode.fromWireValue("OTHER"))

        val defaultQuery = ListingSearchQuery()
        assertFalse(defaultQuery.hasActiveFilters)
        assertEquals(0, defaultQuery.activeFilterCount)

        val sortOnlyQuery = ListingSearchQuery(query = "   ", sort = PublicListingSort.PRICE_ASC)
        assertFalse(sortOnlyQuery.hasActiveFilters)
        assertEquals(0, sortOnlyQuery.activeFilterCount)

        val filteredQuery = ListingSearchQuery(
            query = "San Francisco",
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            guests = 2,
            minPriceCents = 10000L,
            maxPriceCents = 25000L,
            propertyType = PropertyType.APARTMENT,
            amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN, ListingAmenity.WIFI),
            sort = PublicListingSort.PRICE_DESC
        )
        assertTrue(filteredQuery.hasActiveFilters)
        // query + date range + guests + price range + propertyType + 2 unique amenities = 7
        assertEquals(7, filteredQuery.activeFilterCount)

        val detail = PublicListingDetail(
            id = sampleListingId,
            hostId = sampleHostId,
            title = "Sunny Marina Loft",
            description = "Bright loft.",
            propertyType = PropertyType.APARTMENT,
            city = "San Francisco",
            neighborhood = "Marina",
            houseRules = null,
            maxGuests = 4,
            bedrooms = 2,
            beds = 2,
            bathrooms = 1.5,
            amenities = listOf(ListingAmenity.WIFI),
            nightlyPriceCents = 12000L,
            cleaningFeeCents = 0L,
            minNights = 1,
            cancellationPolicy = CancellationPolicy.FLEXIBLE,
            status = ListingStatus.PUBLISHED,
            avgRating = null,
            reviewCount = 0,
            photos = listOf(
                ListingPhoto(
                    id = "p2",
                    listingId = sampleListingId,
                    url = "/uploads/listings/2.jpg",
                    sortOrder = 2,
                    createdAt = "2027-06-01T00:00:00Z"
                ),
                ListingPhoto(
                    id = "p0",
                    listingId = sampleListingId,
                    url = "/uploads/listings/0.jpg",
                    sortOrder = 0,
                    createdAt = "2027-06-01T00:01:00Z"
                ),
                ListingPhoto(
                    id = "p1",
                    listingId = sampleListingId,
                    url = "/uploads/listings/1.jpg",
                    sortOrder = 0,
                    createdAt = "2027-06-01T00:00:00Z"
                )
            ),
            createdAt = "2027-06-01T00:00:00Z",
            updatedAt = "2027-06-01T00:00:00Z",
            host = PublicListingHost(id = sampleHostId, fullName = "Jordan Rivera", avatarUrl = null)
        )
        assertEquals(listOf("p1", "p0", "p2"), detail.sortedPhotos.map { it.id })
        assertEquals("p1", detail.coverPhoto?.id)
    }

    @Test
    fun `calculateStayNights, calculateStayQuoteCents, and formatUsdCents satisfy AC-P0-4_2`() {
        assertEquals(1, calculateStayNights("2027-06-10", "2027-06-11"))
        assertEquals(3, calculateStayNights("2027-06-10", "2027-06-13"))
        assertEquals(2, calculateStayNights("2028-02-28", "2028-03-01"))
        assertEquals(365, calculateStayNights("2027-01-01", "2028-01-01"))
        assertNull(calculateStayNights("2027-06-10", "2027-06-10"))
        assertNull(calculateStayNights("2027-06-13", "2027-06-10"))
        assertNull(calculateStayNights("2027-02-29", "2027-03-01"))
        assertNull(calculateStayNights("", "2027-06-13"))

        assertEquals("2027-06", monthFromIsoDate("2027-06-10"))
        assertNull(monthFromIsoDate("2027-02-29"))

        val withCleaning = calculateStayQuoteCents(
            nightlyPriceCents = 12000L,
            cleaningFeeCents = 4500L,
            nights = 3
        )
        assertEquals(36000L to 40500L, withCleaning)
        assertEquals("$120 / night", formatNightlyRate(12000L))
        assertEquals("$360", formatUsdCents(36000L))
        assertEquals("$45", formatUsdCents(4500L))
        assertEquals("$405", formatUsdCents(40500L))

        val zeroCleaning = calculateStayQuoteCents(
            nightlyPriceCents = 12050L,
            cleaningFeeCents = 0L,
            nights = 2
        )
        assertEquals(24100L to 24100L, zeroCleaning)
        assertEquals("$241", formatUsdCents(24100L))

        assertNull(calculateStayQuoteCents(nightlyPriceCents = 0L, cleaningFeeCents = 1000L, nights = 2))
        assertNull(calculateStayQuoteCents(nightlyPriceCents = 12000L, cleaningFeeCents = -1L, nights = 2))
        assertNull(calculateStayQuoteCents(nightlyPriceCents = 12000L, cleaningFeeCents = 0L, nights = 0))
        assertNull(calculateStayQuoteCents(nightlyPriceCents = Long.MAX_VALUE / 2L, cleaningFeeCents = 0L, nights = 3))
        assertNull(calculateStayQuoteCents(nightlyPriceCents = Long.MAX_VALUE, cleaningFeeCents = 1L, nights = 1))
    }

    @Test
    fun `buildPublicCalendarMonthCells handles leap years, empty unavailable dates, and invalid months`() {
        // Leap year Feb 2028: 2028-02-01 is Tuesday -> 2 leading nulls, 29 days, 4 trailing nulls = 35 cells.
        val feb2028Cells = buildPublicCalendarMonthCells(
            month = "2028-02",
            unavailableDates = listOf("2028-02-14", "2028-02-29", "2028-03-01")
        )
        assertEquals(35, feb2028Cells.size)
        assertEquals(0, feb2028Cells.size % 7)
        assertNull(feb2028Cells[0])
        assertNull(feb2028Cells[1])
        assertEquals("2028-02-01", feb2028Cells[2]?.date)
        assertFalse(feb2028Cells[2]?.isUnavailable ?: true)
        assertEquals("Available", feb2028Cells[2]?.displayLabel)
        assertEquals("2028-02-14", feb2028Cells[15]?.date)
        assertTrue(feb2028Cells[15]?.isUnavailable ?: false)
        assertEquals("Unavailable", feb2028Cells[15]?.displayLabel)
        assertEquals("2028-02-29", feb2028Cells[30]?.date)
        assertTrue(feb2028Cells[30]?.isUnavailable ?: false)
        assertNull(feb2028Cells[31])

        // Non-leap year Feb 2027 with no unavailable dates still builds full 28-day grid.
        val feb2027Cells = buildPublicCalendarMonthCells(month = "2027-02", unavailableDates = emptyList())
        assertEquals(35, feb2027Cells.size)
        assertNull(feb2027Cells[0])
        assertEquals("2027-02-01", feb2027Cells[1]?.date)
        assertEquals("2027-02-28", feb2027Cells[28]?.date)
        assertTrue(feb2027Cells.filterNotNull().none { it.isUnavailable })

        assertTrue(buildPublicCalendarMonthCells(month = "2027-13", unavailableDates = emptyList()).isEmpty())
        assertTrue(buildPublicCalendarMonthCells(month = "invalid", unavailableDates = emptyList()).isEmpty())
    }

    @Test
    fun `remote repository forwards search filters, maps 200, 400, 404, IOException, and rethrows cancellation`() =
        runTest {
            val fakeApi = FakeExploreApi(
                searchResponse = Response.success(PublicListingsResponseDto(listings = listOf(sampleSummaryDto))),
                detailResponse = Response.success(sampleDetailResponseDto),
                quoteResponse = Response.success(ListingQuoteResponseDto(quote = sampleQuoteDto))
            )
            val repository = RemoteExploreRepository(api = fakeApi, json = json, apiBaseUrl = apiBaseUrl)

            val searchResult = repository.searchListings(
                ListingSearchQuery(
                    query = "  Marina  ",
                    checkIn = " 2027-06-10 ",
                    checkOut = " 2027-06-13 ",
                    guests = 2,
                    minPriceCents = 10000L,
                    maxPriceCents = 25000L,
                    propertyType = PropertyType.APARTMENT,
                    amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN, ListingAmenity.WIFI),
                    sort = PublicListingSort.PRICE_ASC
                )
            )
            assertEquals("Marina", fakeApi.lastQuery)
            assertEquals("2027-06-10", fakeApi.lastCheckIn)
            assertEquals("2027-06-13", fakeApi.lastCheckOut)
            assertEquals(2, fakeApi.lastGuests)
            assertEquals(10000L, fakeApi.lastMinPriceCents)
            assertEquals(25000L, fakeApi.lastMaxPriceCents)
            assertEquals("apartment", fakeApi.lastPropertyType)
            assertEquals("wifi,kitchen", fakeApi.lastAmenities)
            assertEquals("price_asc", fakeApi.lastSort)
            assertTrue(searchResult is ExploreResult.Success)
            assertEquals(1, (searchResult as ExploreResult.Success).data.size)

            // Default sort (NEWEST) omits sort query parameter so URL stays clean.
            repository.searchListings(ListingSearchQuery())
            assertNull(fakeApi.lastSort)
            assertNull(fakeApi.lastQuery)
            assertNull(fakeApi.lastAmenities)

            val detailResult = repository.fetchListingDetail(sampleListingId, month = " 2027-06 ")
            assertEquals("2027-06", fakeApi.lastDetailMonth)
            assertTrue(detailResult is ExploreResult.Success)
            val payload = (detailResult as ExploreResult.Success).data
            assertEquals(sampleListingId, payload.listing.id)
            assertEquals("Jordan Rivera", payload.listing.host.fullName)
            assertEquals(listOf("2027-06-10", "2027-06-14"), payload.calendar.unavailableDates)
            assertEquals(
                "http://10.0.2.2:23313/uploads/avatars/jordan.jpg",
                repository.resolveMediaUrl(payload.listing.host.avatarUrl)
            )
            assertEquals(
                "http://10.0.2.2:23313/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
                repository.resolveMediaUrl(payload.listing.coverPhoto?.url)
            )
            assertNull(repository.resolveMediaUrl(null))

            val quoteResult = repository.fetchListingQuote(
                listingId = sampleListingId,
                checkIn = "2027-06-10",
                checkOut = "2027-06-13",
                guests = 2
            )
            assertTrue(quoteResult is ExploreResult.Success)
            val quote = (quoteResult as ExploreResult.Success).data
            assertEquals(40500L, quote.totalPriceCents)
            assertTrue(quote.available)

            // 404 maps to ExploreResult.NotFound on both detail and quote.
            val notFoundJson = """{"error":{"code":"NOT_FOUND","message":"Listing not found."}}"""
            fakeApi.detailResponse = Response.error(
                404,
                notFoundJson.toResponseBody("application/json".toMediaType())
            )
            assertEquals(ExploreResult.NotFound, repository.fetchListingDetail(sampleListingId, "2027-06"))

            fakeApi.quoteResponse = Response.error(
                404,
                notFoundJson.toResponseBody("application/json".toMediaType())
            )
            assertEquals(
                ExploreResult.NotFound,
                repository.fetchListingQuote(sampleListingId, "2027-06-10", "2027-06-13", 2)
            )

            // Unexpected 404 on the collection search route surfaces as ApiError rather than stay NotFound.
            fakeApi.searchResponse = Response.error(
                404,
                notFoundJson.toResponseBody("application/json".toMediaType())
            )
            val searchNotFound = repository.searchListings()
            assertTrue(searchNotFound is ExploreResult.ApiError)
            assertEquals(404, (searchNotFound as ExploreResult.ApiError).statusCode)

            // 400 VALIDATION_ERROR maps to ApiError with fieldErrors.
            val validationJson = """
                {
                  "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Invalid search filters.",
                    "details": {
                      "issues": [
                        { "path": "check_out", "message": "Check-out date must be after check-in date." }
                      ]
                    }
                  }
                }
            """.trimIndent()
            fakeApi.searchResponse = Response.error(
                400,
                validationJson.toResponseBody("application/json".toMediaType())
            )
            val validationResult = repository.searchListings(
                ListingSearchQuery(checkIn = "2027-06-13", checkOut = "2027-06-10")
            )
            assertTrue(validationResult is ExploreResult.ApiError)
            val validationError = validationResult as ExploreResult.ApiError
            assertEquals(400, validationError.statusCode)
            assertEquals("VALIDATION_ERROR", validationError.code)
            assertEquals(
                mapOf("check_out" to "Check-out date must be after check-in date."),
                validationError.fieldErrors
            )

            // IOException maps to NetworkError.
            fakeApi.throwOnSearch = IOException("offline")
            assertEquals(ExploreResult.NetworkError, repository.searchListings())

            // CancellationException is never swallowed.
            fakeApi.throwOnSearch = CancellationException("cancelled")
            var caughtCancellation = false
            try {
                repository.searchListings()
            } catch (_: CancellationException) {
                caughtCancellation = true
            }
            assertTrue(caughtCancellation)
        }

    @Test
    fun `remote repository rejects invalid payloads and path traversal and wires through AppContainer`() = runTest {
        val badCalendarDetail = sampleDetailResponseDto.copy(
            calendar = PublicListingCalendarMonthDto(
                month = "2027-06",
                unavailableDates = listOf("2027-07-01")
            )
        )
        val badQuote = sampleQuoteDto.copy(
            available = false,
            reasons = listOf(QuoteValidationReasonDto(code = "UNKNOWN_CODE", message = "Unknown"))
        )
        val fakeApi = FakeExploreApi(
            searchResponse = Response.success(
                PublicListingsResponseDto(listings = listOf(sampleSummaryDto.copy(propertyType = "castle")))
            ),
            detailResponse = Response.success(badCalendarDetail),
            quoteResponse = Response.success(ListingQuoteResponseDto(quote = badQuote))
        )
        val repository = RemoteExploreRepository(api = fakeApi, json = json, apiBaseUrl = apiBaseUrl)

        val invalidSearch = repository.searchListings()
        assertEquals("INVALID_RESPONSE", (invalidSearch as ExploreResult.ApiError).code)

        val invalidDetail = repository.fetchListingDetail(sampleListingId, "2027-06")
        assertEquals("INVALID_RESPONSE", (invalidDetail as ExploreResult.ApiError).code)

        val invalidQuote = repository.fetchListingQuote(sampleListingId, "2027-06-10", "2027-06-13", 2)
        assertEquals("INVALID_RESPONSE", (invalidQuote as ExploreResult.ApiError).code)

        val unsafeIdResult = repository.fetchListingDetail("../secret", "2027-06")
        assertEquals("VALIDATION_ERROR", (unsafeIdResult as ExploreResult.ApiError).code)

        val container = AppContainer(apiBaseUrl = apiBaseUrl)
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/photo.jpg",
            container.exploreRepository.resolveMediaUrl("/uploads/listings/photo.jpg")
        )
    }

    @Test
    fun `fetchListingDetail attaches optional Bearer token and decodes unlocked address`() = runTest {
        val unlockedDetailJson = """
            {
              "listing": {
                "id": "$sampleListingId",
                "host_id": "$sampleHostId",
                "title": "Sunny Marina Loft",
                "description": "Bright loft overlooking the bay.",
                "property_type": "apartment",
                "city": "San Francisco",
                "neighborhood": "Marina",
                "house_rules": "No smoking indoors.",
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi", "kitchen", "self_checkin"],
                "nightly_price_cents": 12000,
                "cleaning_fee_cents": 4500,
                "min_nights": 2,
                "cancellation_policy": "moderate",
                "status": "published",
                "avg_rating": 4.9,
                "review_count": 14,
                "photos": [],
                "created_at": "2027-06-01T09:00:00.000Z",
                "updated_at": "2027-06-01T10:10:00.000Z",
                "host": {
                  "id": "$sampleHostId",
                  "full_name": "Jordan Rivera",
                  "avatar_url": "/uploads/avatars/jordan.jpg"
                },
                "full_address": "  2450 Chestnut St, Apt 4B, San Francisco, CA  ",
                "check_in_instructions": "  Keypad code 4821 on the front gate.  "
              },
              "calendar": {
                "month": "2027-06",
                "unavailable_dates": ["2027-06-10"]
              }
            }
        """.trimIndent()
        val decodedUnlocked = json.decodeFromString<PublicListingDetailResponseDto>(unlockedDetailJson)

        val tokenStore = InMemoryTokenStore()
        tokenStore.writeToken("  host-or-guest-token  ")
        val fakeApi = FakeExploreApi(
            searchResponse = Response.success(PublicListingsResponseDto(listOf(sampleSummaryDto))),
            detailResponse = Response.success(decodedUnlocked),
            quoteResponse = Response.success(ListingQuoteResponseDto(sampleQuoteDto))
        )
        val repository = RemoteExploreRepository(
            api = fakeApi,
            json = json,
            apiBaseUrl = apiBaseUrl,
            tokenStore = tokenStore
        )

        val unlockedResult = repository.fetchListingDetail(sampleListingId, month = "2027-06")
        assertEquals("Bearer host-or-guest-token", fakeApi.lastDetailAuth)
        assertTrue(unlockedResult is ExploreResult.Success)
        val listing = (unlockedResult as ExploreResult.Success).data.listing
        assertEquals("2450 Chestnut St, Apt 4B, San Francisco, CA", listing.fullAddress)
        assertEquals("Keypad code 4821 on the front gate.", listing.checkInInstructions)
        assertTrue(listing.hasUnlockedAddress)

        // When unauthenticated, omit Authorization header and keep private fields absent.
        tokenStore.clearToken()
        fakeApi.detailResponse = Response.success(sampleDetailResponseDto)
        val lockedResult = repository.fetchListingDetail(sampleListingId)
        assertNull(fakeApi.lastDetailAuth)
        val lockedListing = (lockedResult as ExploreResult.Success).data.listing
        assertNull(lockedListing.fullAddress)
        assertNull(lockedListing.checkInInstructions)
        assertFalse(lockedListing.hasUnlockedAddress)

        // Unsafe token containing CRLF is cleared and omitted instead of failing header encoding.
        tokenStore.writeToken("bad\ntoken")
        repository.fetchListingDetail(sampleListingId)
        assertNull(fakeApi.lastDetailAuth)
        assertNull(tokenStore.readToken())

        // Reject inconsistent payload where check-in instructions are sent without full_address.
        fakeApi.detailResponse = Response.success(
            sampleDetailResponseDto.copy(
                listing = sampleDetailResponseDto.listing.copy(
                    fullAddress = null,
                    checkInInstructions = "Code 1234"
                )
            )
        )
        val leakedInstructions = repository.fetchListingDetail(sampleListingId)
        assertEquals("INVALID_RESPONSE", (leakedInstructions as ExploreResult.ApiError).code)
    }

    private class FakeExploreApi(
        var searchResponse: Response<PublicListingsResponseDto>,
        var detailResponse: Response<PublicListingDetailResponseDto>,
        var quoteResponse: Response<ListingQuoteResponseDto>
    ) : ExploreApi {
        var lastQuery: String? = null
        var lastCheckIn: String? = null
        var lastCheckOut: String? = null
        var lastGuests: Int? = null
        var lastMinPriceCents: Long? = null
        var lastMaxPriceCents: Long? = null
        var lastPropertyType: String? = null
        var lastAmenities: String? = null
        var lastSort: String? = null
        var lastSearchAuth: String? = null
        var lastDetailMonth: String? = null
        var lastDetailAuth: String? = null
        var throwOnSearch: Throwable? = null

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
            lastQuery = q
            lastCheckIn = checkIn
            lastCheckOut = checkOut
            lastGuests = guests
            lastMinPriceCents = minPriceCents
            lastMaxPriceCents = maxPriceCents
            lastPropertyType = propertyType
            lastAmenities = amenities
            lastSort = sort
            lastSearchAuth = authorization
            throwOnSearch?.let { throw it }
            return searchResponse
        }

        override suspend fun getPublicListingDetail(
            listingId: String,
            month: String?,
            authorization: String?
        ): Response<PublicListingDetailResponseDto> {
            lastDetailMonth = month
            lastDetailAuth = authorization
            return detailResponse
        }

        override suspend fun getListingQuote(
            listingId: String,
            checkIn: String,
            checkOut: String,
            guests: Int
        ): Response<ListingQuoteResponseDto> = quoteResponse
    }
}
