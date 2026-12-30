package com.miniairbnb.app

import com.miniairbnb.app.data.CreateHostListingRequestDto
import com.miniairbnb.app.data.HostListingDto
import com.miniairbnb.app.data.HostListingResponseDto
import com.miniairbnb.app.data.HostListingsResponseDto
import com.miniairbnb.app.data.InMemoryTokenStore
import com.miniairbnb.app.data.ListingApi
import com.miniairbnb.app.data.ListingPhotoCreatedResponseDto
import com.miniairbnb.app.data.ListingPhotoDto
import com.miniairbnb.app.data.PublicListingSummaryDto
import com.miniairbnb.app.data.PublicListingsResponseDto
import com.miniairbnb.app.data.RemoteListingRepository
import com.miniairbnb.app.data.ReorderListingPhotosRequestDto
import com.miniairbnb.app.data.UpdateHostListingRequestDto
import com.miniairbnb.app.data.UpdateListingStatusRequestDto
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.HostListing
import com.miniairbnb.app.domain.HostListingInput
import com.miniairbnb.app.domain.HostMutableListingStatus
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingFieldKey
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingPhotoUploadPayload
import com.miniairbnb.app.domain.ListingResult
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.MAX_LISTING_PHOTOS
import com.miniairbnb.app.domain.MAX_LISTING_PHOTO_BYTES
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingSummary
import com.miniairbnb.app.domain.UploadedListingPhoto
import com.miniairbnb.app.domain.evaluatePublishRequirements
import com.miniairbnb.app.domain.formatCentsForInput
import com.miniairbnb.app.domain.isValidBathroomCount
import com.miniairbnb.app.domain.parseUsdDollarsToCents
import com.miniairbnb.app.domain.publishFieldLabel
import com.miniairbnb.app.domain.resolveMediaUrl
import com.miniairbnb.app.domain.validateListingDraft
import com.miniairbnb.app.domain.validateListingPhotoUpload
import java.io.IOException
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response

class ListingDtoTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val apiBaseUrl = "http://10.0.2.2:23313"

    private val samplePhotoDto = ListingPhotoDto(
        id = "220e8400-e29b-41d4-a716-446655440001",
        listingId = "110e8400-e29b-41d4-a716-446655440001",
        url = "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
        sortOrder = 0,
        createdAt = "2026-12-30T10:00:00.000Z"
    )

    private val sampleListingDto = HostListingDto(
        id = "110e8400-e29b-41d4-a716-446655440001",
        hostId = "550e8400-e29b-41d4-a716-446655440000",
        title = "Sunny Marina Loft",
        description = "Bright loft overlooking the marina.",
        propertyType = "apartment",
        city = "San Francisco",
        neighborhood = "Marina",
        fullAddress = "123 Bay St, Apt 4B",
        checkInInstructions = "Keypad code 4412",
        houseRules = "No smoking indoors.",
        maxGuests = 4,
        bedrooms = 2,
        beds = 2,
        bathrooms = 1.5,
        amenities = listOf("wifi", "kitchen", "self_checkin"),
        nightlyPriceCents = 18500L,
        cleaningFeeCents = 4500L,
        minNights = 2,
        cancellationPolicy = "moderate",
        status = "published",
        avgRating = 4.85,
        reviewCount = 12,
        photos = listOf(samplePhotoDto),
        createdAt = "2026-12-30T09:00:00.000Z",
        updatedAt = "2026-12-30T10:05:00.000Z"
    )

    private val samplePublicSummaryDto = PublicListingSummaryDto(
        id = sampleListingDto.id,
        hostId = sampleListingDto.hostId,
        title = sampleListingDto.title,
        description = sampleListingDto.description,
        propertyType = sampleListingDto.propertyType,
        city = sampleListingDto.city,
        neighborhood = sampleListingDto.neighborhood,
        houseRules = sampleListingDto.houseRules,
        maxGuests = sampleListingDto.maxGuests,
        bedrooms = sampleListingDto.bedrooms,
        beds = sampleListingDto.beds,
        bathrooms = sampleListingDto.bathrooms,
        amenities = sampleListingDto.amenities,
        nightlyPriceCents = sampleListingDto.nightlyPriceCents,
        cleaningFeeCents = sampleListingDto.cleaningFeeCents,
        minNights = sampleListingDto.minNights,
        cancellationPolicy = sampleListingDto.cancellationPolicy,
        status = sampleListingDto.status,
        avgRating = sampleListingDto.avgRating,
        reviewCount = sampleListingDto.reviewCount,
        photos = sampleListingDto.photos,
        createdAt = sampleListingDto.createdAt,
        updatedAt = sampleListingDto.updatedAt
    )

    private val expectedPhoto = ListingPhoto(
        id = samplePhotoDto.id,
        listingId = samplePhotoDto.listingId,
        url = samplePhotoDto.url,
        sortOrder = samplePhotoDto.sortOrder,
        createdAt = samplePhotoDto.createdAt
    )

    private val expectedHostListing = HostListing(
        id = sampleListingDto.id,
        hostId = sampleListingDto.hostId,
        title = sampleListingDto.title,
        description = sampleListingDto.description,
        propertyType = PropertyType.APARTMENT,
        city = sampleListingDto.city,
        neighborhood = sampleListingDto.neighborhood,
        fullAddress = sampleListingDto.fullAddress,
        checkInInstructions = sampleListingDto.checkInInstructions,
        houseRules = sampleListingDto.houseRules,
        maxGuests = sampleListingDto.maxGuests,
        bedrooms = sampleListingDto.bedrooms,
        beds = sampleListingDto.beds,
        bathrooms = sampleListingDto.bathrooms,
        amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN, ListingAmenity.SELF_CHECKIN),
        nightlyPriceCents = sampleListingDto.nightlyPriceCents,
        cleaningFeeCents = sampleListingDto.cleaningFeeCents,
        minNights = sampleListingDto.minNights,
        cancellationPolicy = CancellationPolicy.MODERATE,
        status = ListingStatus.PUBLISHED,
        avgRating = sampleListingDto.avgRating,
        reviewCount = sampleListingDto.reviewCount,
        photos = listOf(expectedPhoto),
        createdAt = sampleListingDto.createdAt,
        updatedAt = sampleListingDto.updatedAt
    )

    private val sampleInput = HostListingInput(
        title = "  Sunny Marina Loft  ",
        description = "  Bright loft overlooking the marina.  ",
        propertyType = PropertyType.APARTMENT,
        city = "  San Francisco ",
        neighborhood = " Marina ",
        fullAddress = " 123 Bay St, Apt 4B ",
        checkInInstructions = "   ",
        houseRules = "",
        maxGuests = 4,
        bedrooms = 2,
        beds = 2,
        bathrooms = 1.5,
        amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN, ListingAmenity.WIFI),
        nightlyPriceCents = 18500L,
        cleaningFeeCents = 4500L,
        minNights = 2,
        cancellationPolicy = CancellationPolicy.MODERATE
    )

    @Test
    fun `decodes HostListingResponseDto and PublicListingsResponseDto matching OpenAPI`() {
        val hostResponseJson = """
            {
              "listing": {
                "id": "110e8400-e29b-41d4-a716-446655440001",
                "host_id": "550e8400-e29b-41d4-a716-446655440000",
                "title": "Sunny Marina Loft",
                "description": "Bright loft overlooking the marina.",
                "property_type": "apartment",
                "city": "San Francisco",
                "neighborhood": "Marina",
                "full_address": "123 Bay St, Apt 4B",
                "check_in_instructions": "Keypad code 4412",
                "house_rules": "No smoking indoors.",
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi", "kitchen", "self_checkin"],
                "nightly_price_cents": 18500,
                "cleaning_fee_cents": 4500,
                "min_nights": 2,
                "cancellation_policy": "moderate",
                "status": "published",
                "avg_rating": 4.85,
                "review_count": 12,
                "photos": [
                  {
                    "id": "220e8400-e29b-41d4-a716-446655440001",
                    "listing_id": "110e8400-e29b-41d4-a716-446655440001",
                    "url": "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
                    "sort_order": 0,
                    "created_at": "2026-12-30T10:00:00.000Z"
                  }
                ],
                "created_at": "2026-12-30T09:00:00.000Z",
                "updated_at": "2026-12-30T10:05:00.000Z",
                "future_field": "ignored"
              }
            }
        """.trimIndent()
        val decodedHost = json.decodeFromString<HostListingResponseDto>(hostResponseJson)
        assertEquals(sampleListingDto, decodedHost.listing)

        val publicResponseJson = """
            {
              "listings": [
                {
                  "id": "110e8400-e29b-41d4-a716-446655440001",
                  "host_id": "550e8400-e29b-41d4-a716-446655440000",
                  "title": "Sunny Marina Loft",
                  "description": "Bright loft overlooking the marina.",
                  "property_type": "apartment",
                  "city": "San Francisco",
                  "neighborhood": "Marina",
                  "house_rules": "No smoking indoors.",
                  "max_guests": 4,
                  "bedrooms": 2,
                  "beds": 2,
                  "bathrooms": 1.5,
                  "amenities": ["wifi", "kitchen", "self_checkin"],
                  "nightly_price_cents": 18500,
                  "cleaning_fee_cents": 4500,
                  "min_nights": 2,
                  "cancellation_policy": "moderate",
                  "status": "published",
                  "avg_rating": 4.85,
                  "review_count": 12,
                  "photos": [
                    {
                      "id": "220e8400-e29b-41d4-a716-446655440001",
                      "listing_id": "110e8400-e29b-41d4-a716-446655440001",
                      "url": "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
                      "sort_order": 0,
                      "created_at": "2026-12-30T10:00:00.000Z"
                    }
                  ],
                  "created_at": "2026-12-30T09:00:00.000Z",
                  "updated_at": "2026-12-30T10:05:00.000Z"
                }
              ]
            }
        """.trimIndent()
        val decodedPublic = json.decodeFromString<PublicListingsResponseDto>(publicResponseJson)
        assertEquals(listOf(samplePublicSummaryDto), decodedPublic.listings)

        val encodedPublic = json.parseToJsonElement(json.encodeToString(samplePublicSummaryDto)).jsonObject
        assertFalse(encodedPublic.containsKey("full_address"))
        assertFalse(encodedPublic.containsKey("check_in_instructions"))
    }

    @Test
    fun `encodes UpdateHostListingRequestDto with explicit nulls and matches snake_case keys`() {
        val patchPayload = UpdateHostListingRequestDto(
            title = "Sunny Marina Loft",
            description = "Updated description.",
            propertyType = PropertyType.PRIVATE_ROOM.wireValue,
            city = "San Francisco",
            neighborhood = "Marina",
            fullAddress = "123 Bay St",
            checkInInstructions = null,
            houseRules = null,
            maxGuests = 2,
            bedrooms = 1,
            beds = 1,
            bathrooms = 1.0,
            amenities = listOf("wifi", "pet_friendly"),
            nightlyPriceCents = 12050L,
            cleaningFeeCents = 0L,
            minNights = 1,
            cancellationPolicy = CancellationPolicy.FLEXIBLE.wireValue
        )
        val parsed = json.parseToJsonElement(json.encodeToString(patchPayload)).jsonObject

        assertEquals("private_room", parsed["property_type"]?.jsonPrimitive?.content)
        assertTrue(parsed.containsKey("check_in_instructions"))
        assertEquals(JsonNull, parsed["check_in_instructions"])
        assertTrue(parsed.containsKey("house_rules"))
        assertEquals(JsonNull, parsed["house_rules"])
        assertEquals("12050", parsed["nightly_price_cents"]?.jsonPrimitive?.content)
        assertEquals("flexible", parsed["cancellation_policy"]?.jsonPrimitive?.content)

        val statusObj = json.parseToJsonElement(
            json.encodeToString(UpdateListingStatusRequestDto(status = HostMutableListingStatus.UNLISTED.wireValue))
        ).jsonObject
        assertEquals("unlisted", statusObj["status"]?.jsonPrimitive?.content)

        val reorderObj = json.parseToJsonElement(
            json.encodeToString(ReorderListingPhotosRequestDto(photoIds = listOf("p2", "p1")))
        ).jsonObject
        assertEquals(
            listOf("p2", "p1"),
            reorderObj["photo_ids"]?.jsonArray?.map { it.jsonPrimitive.content }
        )
    }

    @Test
    fun `resolves relative listing photo paths against Android emulator base URL`() {
        val resolved = resolveMediaUrl(
            relativePath = "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
            apiBaseUrl = apiBaseUrl
        )
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
            resolved
        )
        assertNull(resolveMediaUrl("/uploads/listings/../secret.jpg", apiBaseUrl))
        assertNull(resolveMediaUrl("http://evil.example.com/uploads/listings/a.jpg", apiBaseUrl))
    }

    @Test
    fun `parseUsdDollarsToCents and formatCentsForInput use exact integer math without Double`() {
        assertEquals(0L, parseUsdDollarsToCents("0"))
        assertEquals(0L, parseUsdDollarsToCents("0.00"))
        assertEquals(12000L, parseUsdDollarsToCents("120"))
        assertEquals(12050L, parseUsdDollarsToCents("120.5"))
        assertEquals(12005L, parseUsdDollarsToCents("120.05"))
        assertEquals(1999L, parseUsdDollarsToCents("  19.99  "))
        assertEquals(100_000_000L, parseUsdDollarsToCents("1000000"))

        assertNull(parseUsdDollarsToCents(""))
        assertNull(parseUsdDollarsToCents("   "))
        assertNull(parseUsdDollarsToCents("-10"))
        assertNull(parseUsdDollarsToCents("12.345"))
        assertNull(parseUsdDollarsToCents("12."))
        assertNull(parseUsdDollarsToCents(".50"))
        assertNull(parseUsdDollarsToCents("1,200"))
        assertNull(parseUsdDollarsToCents("12.5a"))
        assertNull(parseUsdDollarsToCents("999999999999999999999"))

        assertEquals("0", formatCentsForInput(0L))
        assertEquals("0", formatCentsForInput(-50L))
        assertEquals("120", formatCentsForInput(12000L))
        assertEquals("120.50", formatCentsForInput(12050L))
        assertEquals("120.05", formatCentsForInput(12005L))
    }

    @Test
    fun `pure listing validators check draft fields, bathrooms, photo limits, and publish preconditions`() {
        assertTrue(isValidBathroomCount(0.5))
        assertTrue(isValidBathroomCount(1.0))
        assertTrue(isValidBathroomCount(2.5))
        assertFalse(isValidBathroomCount(0.0))
        assertFalse(isValidBathroomCount(1.3))
        assertFalse(isValidBathroomCount(50.5))
        assertFalse(isValidBathroomCount(Double.NaN))

        val errors = validateListingDraft(
            title = "Hi",
            description = "d".repeat(4001),
            city = "",
            neighborhood = " ",
            fullAddress = "a".repeat(251),
            checkInInstructions = "c".repeat(1001),
            houseRules = "r\u0000rule",
            maxGuests = 0,
            bedrooms = -1,
            beds = 0,
            bathrooms = 1.25,
            nightlyPriceInput = "-5",
            cleaningFeeInput = "10.999",
            minNights = 0
        )
        assertEquals(
            setOf(
                ListingFieldKey.TITLE,
                ListingFieldKey.DESCRIPTION,
                ListingFieldKey.CITY,
                ListingFieldKey.NEIGHBORHOOD,
                ListingFieldKey.FULL_ADDRESS,
                ListingFieldKey.CHECK_IN_INSTRUCTIONS,
                ListingFieldKey.HOUSE_RULES,
                ListingFieldKey.MAX_GUESTS,
                ListingFieldKey.BEDROOMS,
                ListingFieldKey.BEDS,
                ListingFieldKey.BATHROOMS,
                ListingFieldKey.NIGHTLY_PRICE_CENTS,
                ListingFieldKey.CLEANING_FEE_CENTS,
                ListingFieldKey.MIN_NIGHTS
            ),
            errors.keys
        )

        assertNotNull(validateListingPhotoUpload(byteArrayOf(1, 2, 3), "image/jpeg", MAX_LISTING_PHOTOS))
        assertNotNull(validateListingPhotoUpload(ByteArray(0), "image/jpeg", 0))
        assertNotNull(validateListingPhotoUpload(ByteArray(MAX_LISTING_PHOTO_BYTES + 1), "image/png", 0))
        assertNotNull(validateListingPhotoUpload(byteArrayOf(1, 2, 3), "image/gif", 0))
        assertNull(validateListingPhotoUpload(byteArrayOf(1, 2, 3), "IMAGE/WEBP", 14))

        val first = ListingPhotoUploadPayload(byteArrayOf(1, 2, 3), "room.jpg", "image/jpeg")
        val same = ListingPhotoUploadPayload(byteArrayOf(1, 2, 3), "room.jpg", "image/jpeg")
        val other = ListingPhotoUploadPayload(byteArrayOf(1, 2, 4), "room.jpg", "image/jpeg")
        assertEquals(first, same)
        assertEquals(first.hashCode(), same.hashCode())
        assertNotEquals(first, other)

        val incompleteDraft = expectedHostListing.copy(
            description = "",
            fullAddress = "   ",
            nightlyPriceCents = 0L,
            photos = emptyList()
        )
        assertEquals(
            listOf(
                ListingFieldKey.DESCRIPTION,
                ListingFieldKey.FULL_ADDRESS,
                ListingFieldKey.NIGHTLY_PRICE_CENTS,
                ListingFieldKey.PHOTOS
            ),
            evaluatePublishRequirements(incompleteDraft)
        )
        assertTrue(evaluatePublishRequirements(expectedHostListing).isEmpty())
        assertEquals("At least 1 listing photo", publishFieldLabel(ListingFieldKey.PHOTOS))
        assertEquals("Nightly price (greater than $0)", publishFieldLabel(ListingFieldKey.NIGHTLY_PRICE_CENTS))
    }

    @Test
    fun `remote listing repository handles all 10 operations, Bearer auth, multipart photo, and URL resolution`() =
        runTest {
            val tokenStore = InMemoryTokenStore(initialToken = "tok_host_1")
            var capturedAuth: String? = null
            var capturedCreate: CreateHostListingRequestDto? = null
            var capturedPatch: UpdateHostListingRequestDto? = null
            var capturedPart: MultipartBody.Part? = null
            var capturedReorder: ReorderListingPhotosRequestDto? = null

            val api = FakeListingApi(
                onListHostListings = { auth ->
                    capturedAuth = auth
                    Response.success(HostListingsResponseDto(listings = listOf(sampleListingDto)))
                },
                onCreateHostListing = { auth, body ->
                    capturedAuth = auth
                    capturedCreate = body
                    Response.success(201, HostListingResponseDto(listing = sampleListingDto))
                },
                onGetHostListing = { auth, _ ->
                    capturedAuth = auth
                    Response.success(HostListingResponseDto(listing = sampleListingDto))
                },
                onUpdateHostListing = { auth, _, body ->
                    capturedAuth = auth
                    capturedPatch = body
                    Response.success(HostListingResponseDto(listing = sampleListingDto))
                },
                onUpdateHostListingStatus = { auth, _, body ->
                    capturedAuth = auth
                    Response.success(
                        HostListingResponseDto(listing = sampleListingDto.copy(status = body.status))
                    )
                },
                onUploadListingPhoto = { auth, _, part ->
                    capturedAuth = auth
                    capturedPart = part
                    Response.success(
                        201,
                        ListingPhotoCreatedResponseDto(listing = sampleListingDto, photo = samplePhotoDto)
                    )
                },
                onReorderListingPhotos = { auth, _, body ->
                    capturedAuth = auth
                    capturedReorder = body
                    Response.success(HostListingResponseDto(listing = sampleListingDto))
                },
                onSetListingCoverPhoto = { auth, _, _ ->
                    capturedAuth = auth
                    Response.success(HostListingResponseDto(listing = sampleListingDto))
                },
                onDeleteListingPhoto = { auth, _, _ ->
                    capturedAuth = auth
                    Response.success(HostListingResponseDto(listing = sampleListingDto.copy(photos = emptyList())))
                },
                onListPublicListings = {
                    Response.success(PublicListingsResponseDto(listings = listOf(samplePublicSummaryDto)))
                }
            )
            val repository = RemoteListingRepository(
                api = api,
                tokenStore = tokenStore,
                json = json,
                apiBaseUrl = apiBaseUrl
            )

            assertEquals(ListingResult.Success(listOf(expectedHostListing)), repository.fetchHostListings())
            assertEquals("Bearer tok_host_1", capturedAuth)

            assertEquals(ListingResult.Success(expectedHostListing), repository.createHostListing(sampleInput))
            assertEquals("Sunny Marina Loft", capturedCreate?.title)
            assertNull(capturedCreate?.checkInInstructions)
            assertNull(capturedCreate?.houseRules)
            assertEquals(listOf("wifi", "kitchen"), capturedCreate?.amenities)

            assertEquals(
                ListingResult.Success(expectedHostListing),
                repository.fetchHostListing(expectedHostListing.id)
            )
            assertEquals(
                ListingResult.Success(expectedHostListing),
                repository.updateHostListing(expectedHostListing.id, sampleInput)
            )
            assertNull(capturedPatch?.checkInInstructions)

            assertEquals(
                ListingResult.Success(expectedHostListing.copy(status = ListingStatus.UNLISTED)),
                repository.updateHostListingStatus(expectedHostListing.id, HostMutableListingStatus.UNLISTED)
            )

            val uploaded = repository.uploadListingPhoto(
                listingId = expectedHostListing.id,
                payload = ListingPhotoUploadPayload(
                    bytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte()),
                    filename = "living\"room\n.jpg",
                    mimeType = "image/jpeg"
                )
            )
            assertEquals(
                ListingResult.Success(UploadedListingPhoto(listing = expectedHostListing, photo = expectedPhoto)),
                uploaded
            )
            val disposition = requireNotNull(capturedPart?.headers?.get("Content-Disposition")) {
                "Expected Content-Disposition header on listing photo multipart part"
            }
            assertTrue(disposition.contains("name=\"photo\""))
            assertFalse(disposition.contains("\n"))
            assertEquals("image/jpeg", capturedPart?.body?.contentType()?.toString())

            assertEquals(
                ListingResult.Success(expectedHostListing),
                repository.reorderListingPhotos(expectedHostListing.id, listOf(expectedPhoto.id))
            )
            assertEquals(listOf(expectedPhoto.id), capturedReorder?.photoIds)

            assertEquals(
                ListingResult.Success(expectedHostListing),
                repository.setListingCoverPhoto(expectedHostListing.id, expectedPhoto.id)
            )
            assertEquals(
                ListingResult.Success(expectedHostListing.copy(photos = emptyList())),
                repository.deleteListingPhoto(expectedHostListing.id, expectedPhoto.id)
            )

            val publicResult = repository.fetchPublicListings()
            assertTrue(publicResult is ListingResult.Success)
            val summary = (publicResult as ListingResult.Success<List<PublicListingSummary>>).data.single()
            assertEquals(expectedHostListing.id, summary.id)
            assertEquals(
                "http://10.0.2.2:23313/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
                repository.resolvePhotoUrl(expectedPhoto.url)
            )
        }

    @Test
    fun `remote listing repository maps missing token, publish requirements, photo errors, 403, and offline`() =
        runTest {
            val unauthRepo = RemoteListingRepository(
                api = FakeListingApi(),
                tokenStore = InMemoryTokenStore(),
                json = json,
                apiBaseUrl = apiBaseUrl
            )
            assertEquals(
                ListingResult.ApiError(
                    statusCode = 401,
                    code = "UNAUTHORIZED",
                    message = "Authentication is required."
                ),
                unauthRepo.fetchHostListings()
            )

            val errorRepo = RemoteListingRepository(
                api = FakeListingApi(
                    onUpdateHostListingStatus = { _, _, _ ->
                        errorResponse(
                            400,
                            """
                            {
                              "error": {
                                "code": "PUBLISH_REQUIREMENTS_NOT_MET",
                                "message": "Listing is missing required publish fields.",
                                "details": {
                                  "missing_fields": ["description", "photos", "photos"],
                                  "issues": [
                                    {"path": "description", "message": "Description is required to publish."}
                                  ]
                                }
                              }
                            }
                            """.trimIndent()
                        )
                    },
                    onUploadListingPhoto = { _, _, _ ->
                        errorResponse(
                            400,
                            """
                            {
                              "error": {
                                "code": "PHOTO_LIMIT_EXCEEDED",
                                "message": "A listing can have at most 15 photos.",
                                "details": {}
                              }
                            }
                            """.trimIndent()
                        )
                    },
                    onDeleteListingPhoto = { _, _, _ ->
                        errorResponse(
                            403,
                            """
                            {
                              "error": {
                                "code": "FORBIDDEN",
                                "message": "You do not have permission to modify this listing.",
                                "details": {}
                              }
                            }
                            """.trimIndent()
                        )
                    },
                    onListHostListings = { _ -> throw IOException("Connection refused") },
                    onGetHostListing = { _, _ ->
                        Response.success(HostListingResponseDto(listing = sampleListingDto.copy(status = "unknown")))
                    }
                ),
                tokenStore = InMemoryTokenStore(initialToken = "tok_host_2"),
                json = json,
                apiBaseUrl = apiBaseUrl
            )

            assertEquals(
                ListingResult.ApiError(
                    statusCode = 400,
                    code = "PUBLISH_REQUIREMENTS_NOT_MET",
                    message = "Listing is missing required publish fields.",
                    fieldErrors = mapOf("description" to "Description is required to publish."),
                    missingFields = listOf("description", "photos")
                ),
                errorRepo.updateHostListingStatus(expectedHostListing.id, HostMutableListingStatus.PUBLISHED)
            )
            assertEquals(
                ListingResult.ApiError(
                    statusCode = 400,
                    code = "PHOTO_LIMIT_EXCEEDED",
                    message = "A listing can have at most 15 photos."
                ),
                errorRepo.uploadListingPhoto(
                    listingId = expectedHostListing.id,
                    payload = ListingPhotoUploadPayload(byteArrayOf(1, 2), "a.jpg", "image/jpeg")
                )
            )
            assertEquals(
                ListingResult.ApiError(
                    statusCode = 403,
                    code = "FORBIDDEN",
                    message = "You do not have permission to modify this listing."
                ),
                errorRepo.deleteListingPhoto(expectedHostListing.id, expectedPhoto.id)
            )
            assertEquals(ListingResult.NetworkError, errorRepo.fetchHostListings())
            assertEquals(
                ListingResult.ApiError(statusCode = 200, code = "INVALID_RESPONSE", message = ""),
                errorRepo.fetchHostListing(expectedHostListing.id)
            )
        }

    private fun <T> errorResponse(statusCode: Int, jsonBody: String): Response<T> =
        Response.error(statusCode, jsonBody.toResponseBody("application/json".toMediaType()))

    private class FakeListingApi(
        private val onListHostListings: suspend (String) -> Response<HostListingsResponseDto> = {
            throw AssertionError("Unexpected listHostListings call")
        },
        private val onCreateHostListing: suspend (
            String,
            CreateHostListingRequestDto
        ) -> Response<HostListingResponseDto> = { _, _ ->
            throw AssertionError("Unexpected createHostListing call")
        },
        private val onGetHostListing: suspend (String, String) -> Response<HostListingResponseDto> = { _, _ ->
            throw AssertionError("Unexpected getHostListing call")
        },
        private val onUpdateHostListing: suspend (
            String,
            String,
            UpdateHostListingRequestDto
        ) -> Response<HostListingResponseDto> = { _, _, _ ->
            throw AssertionError("Unexpected updateHostListing call")
        },
        private val onUpdateHostListingStatus: suspend (
            String,
            String,
            UpdateListingStatusRequestDto
        ) -> Response<HostListingResponseDto> = { _, _, _ ->
            throw AssertionError("Unexpected updateHostListingStatus call")
        },
        private val onUploadListingPhoto: suspend (
            String,
            String,
            MultipartBody.Part
        ) -> Response<ListingPhotoCreatedResponseDto> = { _, _, _ ->
            throw AssertionError("Unexpected uploadListingPhoto call")
        },
        private val onReorderListingPhotos: suspend (
            String,
            String,
            ReorderListingPhotosRequestDto
        ) -> Response<HostListingResponseDto> = { _, _, _ ->
            throw AssertionError("Unexpected reorderListingPhotos call")
        },
        private val onSetListingCoverPhoto: suspend (
            String,
            String,
            String
        ) -> Response<HostListingResponseDto> = { _, _, _ ->
            throw AssertionError("Unexpected setListingCoverPhoto call")
        },
        private val onDeleteListingPhoto: suspend (
            String,
            String,
            String
        ) -> Response<HostListingResponseDto> = { _, _, _ ->
            throw AssertionError("Unexpected deleteListingPhoto call")
        },
        private val onListPublicListings: suspend () -> Response<PublicListingsResponseDto> = {
            throw AssertionError("Unexpected listPublicListings call")
        }
    ) : ListingApi {
        override suspend fun listHostListings(authorization: String): Response<HostListingsResponseDto> =
            onListHostListings(authorization)

        override suspend fun createHostListing(
            authorization: String,
            body: CreateHostListingRequestDto
        ): Response<HostListingResponseDto> = onCreateHostListing(authorization, body)

        override suspend fun getHostListing(
            authorization: String,
            listingId: String
        ): Response<HostListingResponseDto> = onGetHostListing(authorization, listingId)

        override suspend fun updateHostListing(
            authorization: String,
            listingId: String,
            body: UpdateHostListingRequestDto
        ): Response<HostListingResponseDto> = onUpdateHostListing(authorization, listingId, body)

        override suspend fun updateHostListingStatus(
            authorization: String,
            listingId: String,
            body: UpdateListingStatusRequestDto
        ): Response<HostListingResponseDto> = onUpdateHostListingStatus(authorization, listingId, body)

        override suspend fun uploadListingPhoto(
            authorization: String,
            listingId: String,
            photo: MultipartBody.Part
        ): Response<ListingPhotoCreatedResponseDto> = onUploadListingPhoto(authorization, listingId, photo)

        override suspend fun reorderListingPhotos(
            authorization: String,
            listingId: String,
            body: ReorderListingPhotosRequestDto
        ): Response<HostListingResponseDto> = onReorderListingPhotos(authorization, listingId, body)

        override suspend fun setListingCoverPhoto(
            authorization: String,
            listingId: String,
            photoId: String
        ): Response<HostListingResponseDto> = onSetListingCoverPhoto(authorization, listingId, photoId)

        override suspend fun deleteListingPhoto(
            authorization: String,
            listingId: String,
            photoId: String
        ): Response<HostListingResponseDto> = onDeleteListingPhoto(authorization, listingId, photoId)

        override suspend fun listPublicListings(): Response<PublicListingsResponseDto> = onListPublicListings()
    }
}
