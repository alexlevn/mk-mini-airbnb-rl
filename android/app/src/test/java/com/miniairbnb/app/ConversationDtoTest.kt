package com.miniairbnb.app

import com.miniairbnb.app.data.BookingListingSummaryDto
import com.miniairbnb.app.data.ConversationApi
import com.miniairbnb.app.data.ConversationBookingSummaryDto
import com.miniairbnb.app.data.ConversationDetailResponseDto
import com.miniairbnb.app.data.ConversationLastMessageDto
import com.miniairbnb.app.data.ConversationMessageDto
import com.miniairbnb.app.data.ConversationParticipantDto
import com.miniairbnb.app.data.ConversationResponseDto
import com.miniairbnb.app.data.ConversationSummaryDto
import com.miniairbnb.app.data.ConversationsListResponseDto
import com.miniairbnb.app.data.CreateOrOpenConversationRequestDto
import com.miniairbnb.app.data.InMemoryTokenStore
import com.miniairbnb.app.data.MarkConversationReadResponseDto
import com.miniairbnb.app.data.RemoteConversationRepository
import com.miniairbnb.app.data.SendConversationMessageRequestDto
import com.miniairbnb.app.data.SendConversationMessageResponseDto
import com.miniairbnb.app.data.createOrOpenConversation
import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.CONVERSATION_POLL_INTERVAL_MS
import com.miniairbnb.app.domain.ConversationParticipant
import com.miniairbnb.app.domain.ConversationResult
import com.miniairbnb.app.domain.ConversationRole
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.CreateOrOpenConversationRequest
import com.miniairbnb.app.domain.MAX_MESSAGE_BODY_LENGTH
import com.miniairbnb.app.domain.MessageBodyValidationResult
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.validateMessageBody
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response

class ConversationDtoTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val apiBaseUrl = "http://10.0.2.2:23313"
    private val sampleConversationId = "660e8400-e29b-41d4-a716-446655440001"
    private val sampleListingId = "110e8400-e29b-41d4-a716-446655440001"
    private val sampleBookingId = "330e8400-e29b-41d4-a716-446655440001"
    private val sampleGuestId = "440e8400-e29b-41d4-a716-446655440001"
    private val sampleHostId = "550e8400-e29b-41d4-a716-446655440000"
    private val sampleMessageId = "770e8400-e29b-41d4-a716-446655440001"

    private val sampleListingDto = BookingListingSummaryDto(
        id = sampleListingId,
        title = "Sunny Marina Loft",
        propertyType = "apartment",
        city = "San Francisco",
        neighborhood = "Marina",
        coverPhotoUrl = "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg"
    )

    private val sampleBookingSummaryDto = ConversationBookingSummaryDto(
        id = sampleBookingId,
        checkIn = "2027-06-10",
        checkOut = "2027-06-13",
        status = "confirmed"
    )

    private val sampleCounterpartDto = ConversationParticipantDto(
        id = sampleHostId,
        fullName = "Jordan Rivera",
        avatarUrl = "/uploads/avatars/jordan.jpg"
    )

    private val sampleLastMessageDto = ConversationLastMessageDto(
        id = sampleMessageId,
        senderId = sampleHostId,
        body = "Welcome! Early bag drop is fine.",
        createdAt = "2027-06-08T15:00:00.000Z"
    )

    private val sampleSummaryDto = ConversationSummaryDto(
        id = sampleConversationId,
        listingId = sampleListingId,
        bookingId = sampleBookingId,
        guestId = sampleGuestId,
        hostId = sampleHostId,
        viewerRole = "guest",
        listing = sampleListingDto,
        booking = sampleBookingSummaryDto,
        counterpart = sampleCounterpartDto,
        lastMessage = sampleLastMessageDto,
        unreadCount = 2,
        lastMessageAt = "2027-06-08T15:00:00.000Z",
        createdAt = "2027-06-08T14:30:00.000Z"
    )

    private val sampleMessageDto = ConversationMessageDto(
        id = sampleMessageId,
        conversationId = sampleConversationId,
        senderId = sampleHostId,
        body = "Welcome! Early bag drop is fine.",
        readAt = null,
        createdAt = "2027-06-08T15:00:00.000Z"
    )

    @Test
    fun `decodes all five conversation responses and encodes requests matching openapi without private fields`() {
        val conversationJson = """
            {
              "conversation": {
                "id": "$sampleConversationId",
                "listing_id": "$sampleListingId",
                "booking_id": "$sampleBookingId",
                "guest_id": "$sampleGuestId",
                "host_id": "$sampleHostId",
                "viewer_role": "guest",
                "listing": {
                  "id": "$sampleListingId",
                  "title": "Sunny Marina Loft",
                  "property_type": "apartment",
                  "city": "San Francisco",
                  "neighborhood": "Marina",
                  "cover_photo_url": "/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg"
                },
                "booking": {
                  "id": "$sampleBookingId",
                  "check_in": "2027-06-10",
                  "check_out": "2027-06-13",
                  "status": "confirmed"
                },
                "counterpart": {
                  "id": "$sampleHostId",
                  "full_name": "Jordan Rivera",
                  "avatar_url": "/uploads/avatars/jordan.jpg"
                },
                "last_message": {
                  "id": "$sampleMessageId",
                  "sender_id": "$sampleHostId",
                  "body": "Welcome! Early bag drop is fine.",
                  "created_at": "2027-06-08T15:00:00.000Z"
                },
                "unread_count": 2,
                "last_message_at": "2027-06-08T15:00:00.000Z",
                "created_at": "2027-06-08T14:30:00.000Z",
                "future_extra_field": "ignored"
              }
            }
        """.trimIndent()
        val decodedConversation = json.decodeFromString<ConversationResponseDto>(conversationJson)
        assertEquals(sampleSummaryDto, decodedConversation.conversation)

        // Verify null booking and null last_message decode cleanly for a brand-new listing inquiry.
        val emptyThreadListJson = """
            {
              "conversations": [
                {
                  "id": "$sampleConversationId",
                  "listing_id": "$sampleListingId",
                  "booking_id": null,
                  "guest_id": "$sampleGuestId",
                  "host_id": "$sampleHostId",
                  "viewer_role": "host",
                  "listing": {
                    "id": "$sampleListingId",
                    "title": "Sunny Marina Loft",
                    "property_type": "apartment",
                    "city": "San Francisco",
                    "neighborhood": "Marina",
                    "cover_photo_url": null
                  },
                  "booking": null,
                  "counterpart": {
                    "id": "$sampleGuestId",
                    "full_name": "Alex Morgan",
                    "avatar_url": null
                  },
                  "last_message": null,
                  "unread_count": 0,
                  "last_message_at": null,
                  "created_at": "2027-06-08T14:30:00.000Z"
                }
              ]
            }
        """.trimIndent()
        val decodedList = json.decodeFromString<ConversationsListResponseDto>(emptyThreadListJson)
        assertEquals(1, decodedList.conversations.size)
        val emptyThread = decodedList.conversations.first()
        assertEquals("host", emptyThread.viewerRole)
        assertNull(emptyThread.bookingId)
        assertNull(emptyThread.booking)
        assertNull(emptyThread.lastMessage)
        assertNull(emptyThread.lastMessageAt)
        assertNull(emptyThread.listing.coverPhotoUrl)
        assertNull(emptyThread.counterpart.avatarUrl)

        val detailJson = """
            {
              "conversation": ${json.encodeToString(sampleSummaryDto)},
              "messages": [
                {
                  "id": "$sampleMessageId",
                  "conversation_id": "$sampleConversationId",
                  "sender_id": "$sampleHostId",
                  "body": "Welcome! Early bag drop is fine.",
                  "read_at": null,
                  "created_at": "2027-06-08T15:00:00.000Z"
                }
              ]
            }
        """.trimIndent()
        val decodedDetail = json.decodeFromString<ConversationDetailResponseDto>(detailJson)
        assertEquals(sampleSummaryDto, decodedDetail.conversation)
        assertEquals(listOf(sampleMessageDto), decodedDetail.messages)

        val sendResponseJson = """
            {
              "message": {
                "id": "$sampleMessageId",
                "conversation_id": "$sampleConversationId",
                "sender_id": "$sampleGuestId",
                "body": "Thanks! See you Friday.",
                "read_at": null,
                "created_at": "2027-06-08T15:05:00.000Z"
              },
              "conversation": ${json.encodeToString(sampleSummaryDto)}
            }
        """.trimIndent()
        val decodedSend = json.decodeFromString<SendConversationMessageResponseDto>(sendResponseJson)
        assertEquals("Thanks! See you Friday.", decodedSend.message.body)
        assertEquals(sampleSummaryDto, decodedSend.conversation)

        val markReadJson = """
            {
              "conversation_id": "$sampleConversationId",
              "marked_count": 2,
              "read_at": "2027-06-08T15:06:00.000Z"
            }
        """.trimIndent()
        val decodedRead = json.decodeFromString<MarkConversationReadResponseDto>(markReadJson)
        assertEquals(
            MarkConversationReadResponseDto(
                conversationId = sampleConversationId,
                markedCount = 2,
                readAt = "2027-06-08T15:06:00.000Z"
            ),
            decodedRead
        )

        // Verify CreateOrOpenConversationRequestDto omits null optional fields when unset.
        val listingOnlyObj = json.parseToJsonElement(
            json.encodeToString(CreateOrOpenConversationRequestDto(listingId = sampleListingId))
        ).jsonObject
        assertEquals(sampleListingId, listingOnlyObj["listing_id"]?.jsonPrimitive?.content)
        assertFalse(listingOnlyObj.containsKey("booking_id"))

        val bookingOnlyObj = json.parseToJsonElement(
            json.encodeToString(CreateOrOpenConversationRequestDto(bookingId = sampleBookingId))
        ).jsonObject
        assertEquals(sampleBookingId, bookingOnlyObj["booking_id"]?.jsonPrimitive?.content)
        assertFalse(bookingOnlyObj.containsKey("listing_id"))

        val sendBodyObj = json.parseToJsonElement(
            json.encodeToString(SendConversationMessageRequestDto(body = "Hello there"))
        ).jsonObject
        assertEquals("Hello there", sendBodyObj["body"]?.jsonPrimitive?.content)

        // Verify privacy: no full_address, check_in_instructions, email, or phone on DTOs or domain classes.
        val encodedSummaryObj = json.parseToJsonElement(json.encodeToString(sampleSummaryDto)).jsonObject
        assertFalse(encodedSummaryObj.containsKey("full_address"))
        assertFalse(encodedSummaryObj.containsKey("check_in_instructions"))
        assertFalse(encodedSummaryObj.containsKey("email"))
        assertFalse(encodedSummaryObj.containsKey("phone"))

        val encodedCounterpartObj = json.parseToJsonElement(json.encodeToString(sampleCounterpartDto)).jsonObject
        assertFalse(encodedCounterpartObj.containsKey("email"))
        assertFalse(encodedCounterpartObj.containsKey("phone"))

        val summaryFields = ConversationSummary::class.java.declaredFields.map { it.name }.toSet()
        assertFalse("fullAddress" in summaryFields)
        assertFalse("checkInInstructions" in summaryFields)
        assertFalse("email" in summaryFields)
        assertFalse("phone" in summaryFields)
        val participantFields = ConversationParticipant::class.java.declaredFields.map { it.name }.toSet()
        assertFalse("email" in participantFields)
        assertFalse("phone" in participantFields)
        val listingFields = BookingListingSummary::class.java.declaredFields.map { it.name }.toSet()
        assertFalse("fullAddress" in listingFields)
        assertFalse("checkInInstructions" in listingFields)
    }

    @Test
    fun `constants, ConversationRole mappings, and validateMessageBody enforce all boundaries`() {
        assertEquals(2_000, MAX_MESSAGE_BODY_LENGTH)
        assertEquals(5_000L, CONVERSATION_POLL_INTERVAL_MS)

        assertEquals(ConversationRole.GUEST, ConversationRole.fromApiValue("guest"))
        assertEquals(ConversationRole.HOST, ConversationRole.fromApiValue("host"))
        assertNull(ConversationRole.fromApiValue("admin"))
        assertEquals("As Guest", ConversationRole.GUEST.displayLabel)
        assertEquals("As Host", ConversationRole.HOST.displayLabel)

        assertTrue(validateMessageBody("") is MessageBodyValidationResult.Invalid)
        assertTrue(validateMessageBody("   \n\t  ") is MessageBodyValidationResult.Invalid)
        assertTrue(validateMessageBody("bad\u0000message") is MessageBodyValidationResult.Invalid)
        assertTrue(validateMessageBody("\u0000") is MessageBodyValidationResult.Invalid)

        val singleChar = validateMessageBody("  a  ")
        assertEquals(MessageBodyValidationResult.Valid("a"), singleChar)

        val maxLengthBody = "x".repeat(MAX_MESSAGE_BODY_LENGTH)
        assertEquals(
            MessageBodyValidationResult.Valid(maxLengthBody),
            validateMessageBody("  $maxLengthBody  ")
        )

        val overLimit = validateMessageBody("x".repeat(MAX_MESSAGE_BODY_LENGTH + 1))
        assertTrue(overLimit is MessageBodyValidationResult.Invalid)
    }

    @Test
    fun `remote repository handles 201 and 200 createOrOpen, list, detail, send, markRead, and resolveMediaUrl`() =
        runTest {
            val fakeApi = FakeConversationApi(
                createResponse = Response.success(201, ConversationResponseDto(conversation = sampleSummaryDto)),
                listResponse = Response.success(
                    ConversationsListResponseDto(
                        conversations = listOf(
                            sampleSummaryDto,
                            sampleSummaryDto.copy(
                                id = "660e8400-e29b-41d4-a716-446655440002",
                                bookingId = null,
                                booking = null,
                                lastMessage = null,
                                lastMessageAt = null,
                                unreadCount = 0,
                                viewerRole = "host"
                            )
                        )
                    )
                ),
                detailResponse = Response.success(
                    ConversationDetailResponseDto(
                        conversation = sampleSummaryDto,
                        messages = listOf(
                            sampleMessageDto,
                            sampleMessageDto.copy(
                                id = "770e8400-e29b-41d4-a716-446655440002",
                                senderId = sampleGuestId,
                                body = "Sounds great!",
                                readAt = "2027-06-08T15:02:00.000Z",
                                createdAt = "2027-06-08T15:01:00.000Z"
                            )
                        )
                    )
                ),
                sendResponse = Response.success(
                    201,
                    SendConversationMessageResponseDto(
                        message = sampleMessageDto.copy(
                            senderId = sampleGuestId,
                            body = "See you soon!"
                        ),
                        conversation = sampleSummaryDto.copy(
                            lastMessage = sampleLastMessageDto.copy(
                                senderId = sampleGuestId,
                                body = "See you soon!"
                            )
                        )
                    )
                ),
                markReadResponse = Response.success(
                    MarkConversationReadResponseDto(
                        conversationId = sampleConversationId,
                        markedCount = 2,
                        readAt = "2027-06-08T15:10:00.000Z"
                    )
                )
            )
            val tokenStore = InMemoryTokenStore(initialToken = "session-token-123")
            val repository = RemoteConversationRepository(
                api = fakeApi,
                tokenStore = tokenStore,
                json = json,
                apiBaseUrl = apiBaseUrl
            )

            // 201 Created for new conversation via listingId
            val createdResult = repository.createOrOpenConversation(listingId = " $sampleListingId ")
            assertEquals("Bearer session-token-123", fakeApi.lastCreateAuth)
            assertEquals(
                CreateOrOpenConversationRequestDto(listingId = sampleListingId, bookingId = null),
                fakeApi.lastCreateBody
            )
            assertTrue(createdResult is ConversationResult.Success)
            val created = (createdResult as ConversationResult.Success).data
            assertEquals(sampleConversationId, created.id)
            assertEquals(ConversationRole.GUEST, created.viewerRole)
            assertEquals(PropertyType.APARTMENT, created.listing.propertyType)
            assertEquals(BookingStatus.CONFIRMED, created.booking?.status)
            assertEquals(2, created.unreadCount)

            // 200 OK when reopening existing conversation via bookingId and request helper
            fakeApi.createResponse = Response.success(200, ConversationResponseDto(conversation = sampleSummaryDto))
            val reopenedResult = repository.createOrOpenConversation(
                CreateOrOpenConversationRequest(bookingId = " $sampleBookingId ")
            )
            assertEquals(
                CreateOrOpenConversationRequestDto(listingId = null, bookingId = sampleBookingId),
                fakeApi.lastCreateBody
            )
            assertTrue(reopenedResult is ConversationResult.Success)
            assertEquals(sampleConversationId, (reopenedResult as ConversationResult.Success).data.id)

            // List conversations including null booking & null last_message
            val listResult = repository.fetchConversations()
            assertEquals("Bearer session-token-123", fakeApi.lastListAuth)
            assertTrue(listResult is ConversationResult.Success)
            val conversations = (listResult as ConversationResult.Success).data
            assertEquals(2, conversations.size)
            assertEquals(ConversationRole.HOST, conversations[1].viewerRole)
            assertNull(conversations[1].booking)
            assertNull(conversations[1].lastMessage)

            // Detail
            val detailResult = repository.fetchConversationDetail(" $sampleConversationId ")
            assertEquals("Bearer session-token-123", fakeApi.lastDetailAuth)
            assertEquals(sampleConversationId, fakeApi.lastDetailConversationId)
            assertTrue(detailResult is ConversationResult.Success)
            val detail = (detailResult as ConversationResult.Success).data
            assertEquals(2, detail.messages.size)
            assertNull(detail.messages[0].readAt)
            assertEquals("2027-06-08T15:02:00.000Z", detail.messages[1].readAt)

            // Send message (201)
            val sendResult = repository.sendMessage(" $sampleConversationId ", "See you soon!")
            assertEquals("Bearer session-token-123", fakeApi.lastSendAuth)
            assertEquals(sampleConversationId, fakeApi.lastSendConversationId)
            assertEquals(SendConversationMessageRequestDto(body = "See you soon!"), fakeApi.lastSendBody)
            assertTrue(sendResult is ConversationResult.Success)
            assertEquals("See you soon!", (sendResult as ConversationResult.Success).data.message.body)

            // Mark read (200)
            val markReadResult = repository.markConversationRead(" $sampleConversationId ")
            assertEquals("Bearer session-token-123", fakeApi.lastMarkReadAuth)
            assertEquals(sampleConversationId, fakeApi.lastMarkReadConversationId)
            assertTrue(markReadResult is ConversationResult.Success)
            val readData = (markReadResult as ConversationResult.Success).data
            assertEquals(sampleConversationId, readData.conversationId)
            assertEquals(2, readData.markedCount)
            assertEquals("2027-06-08T15:10:00.000Z", readData.readAt)

            // Media URL resolution against http://10.0.2.2:23313
            assertEquals(
                "http://10.0.2.2:23313/uploads/listings/220e8400-e29b-41d4-a716-446655440001.jpg",
                repository.resolveMediaUrl(created.listing.coverPhotoUrl)
            )
            assertEquals(
                "http://10.0.2.2:23313/uploads/avatars/jordan.jpg",
                repository.resolveMediaUrl(created.counterpart.avatarUrl)
            )
            assertNull(repository.resolveMediaUrl(null))
            assertNull(repository.resolveMediaUrl("https://evil.example/a.jpg"))
        }

    @Test
    fun `remote repository maps 401, 403, 404, 400 fieldErrors, IOException, invalid payload, and Cancellation`() =
        runTest {
            val fakeApi = FakeConversationApi(
                createResponse = Response.success(201, ConversationResponseDto(conversation = sampleSummaryDto)),
                listResponse = Response.success(ConversationsListResponseDto(conversations = emptyList())),
                detailResponse = Response.success(
                    ConversationDetailResponseDto(conversation = sampleSummaryDto, messages = emptyList())
                ),
                sendResponse = Response.success(
                    201,
                    SendConversationMessageResponseDto(message = sampleMessageDto, conversation = sampleSummaryDto)
                ),
                markReadResponse = Response.success(
                    MarkConversationReadResponseDto(
                        conversationId = sampleConversationId,
                        markedCount = 0,
                        readAt = "2027-06-08T15:10:00.000Z"
                    )
                )
            )
            val jsonMediaType = "application/json".toMediaType()

            // Missing token -> Unauthorized without network call
            val unauthRepo = RemoteConversationRepository(
                api = fakeApi,
                tokenStore = InMemoryTokenStore(initialToken = null),
                json = json,
                apiBaseUrl = apiBaseUrl
            )
            assertEquals(ConversationResult.Unauthorized, unauthRepo.fetchConversations())
            assertNull(fakeApi.lastListAuth)

            // Malformed token is cleared and mapped to Unauthorized
            val badTokenStore = InMemoryTokenStore(initialToken = "bad\ntoken")
            val badTokenRepo = RemoteConversationRepository(
                api = fakeApi,
                tokenStore = badTokenStore,
                json = json,
                apiBaseUrl = apiBaseUrl
            )
            assertEquals(ConversationResult.Unauthorized, badTokenRepo.fetchConversationDetail(sampleConversationId))
            assertNull(badTokenStore.readToken())

            val repository = RemoteConversationRepository(
                api = fakeApi,
                tokenStore = InMemoryTokenStore(initialToken = "valid-token"),
                json = json,
                apiBaseUrl = apiBaseUrl
            )

            // Missing both listingId and bookingId fails locally with 400 VALIDATION_ERROR
            val missingIds = repository.createOrOpenConversation(listingId = "  ", bookingId = null)
            assertEquals(
                ConversationResult.ApiError(
                    statusCode = 400,
                    code = "VALIDATION_ERROR",
                    message = "Either listing_id or booking_id is required."
                ),
                missingIds
            )
            assertNull(fakeApi.lastCreateAuth)

            // 401 Unauthorized
            fakeApi.listResponse = Response.error(
                401,
                """{"error":{"code":"UNAUTHORIZED","message":"Authentication is required."}}"""
                    .toResponseBody(jsonMediaType)
            )
            assertEquals(ConversationResult.Unauthorized, repository.fetchConversations())

            // 403 FORBIDDEN on detail
            fakeApi.detailResponse = Response.error(
                403,
                """{"error":{"code":"FORBIDDEN","message":"You do not have permission to access this conversation."}}"""
                    .toResponseBody(jsonMediaType)
            )
            val forbiddenResult = repository.fetchConversationDetail(sampleConversationId)
            assertTrue(forbiddenResult is ConversationResult.ApiError)
            val forbiddenError = forbiddenResult as ConversationResult.ApiError
            assertEquals(403, forbiddenError.statusCode)
            assertTrue(forbiddenError.isForbidden)
            assertFalse(forbiddenError.isNotFound)
            assertEquals("FORBIDDEN", forbiddenError.code)

            // 403 SELF_CONVERSATION_NOT_ALLOWED on create
            val selfConvBody = """
                {"error":{"code":"SELF_CONVERSATION_NOT_ALLOWED","message":"You cannot message your own listing."}}
            """.trimIndent()
            fakeApi.createResponse = Response.error(403, selfConvBody.toResponseBody(jsonMediaType))
            val selfConv = repository.createOrOpenConversation(listingId = sampleListingId)
            assertEquals(
                ConversationResult.ApiError(
                    statusCode = 403,
                    code = "SELF_CONVERSATION_NOT_ALLOWED",
                    message = "You cannot message your own listing."
                ),
                selfConv
            )

            // 404 CONVERSATION_NOT_FOUND
            fakeApi.detailResponse = Response.error(
                404,
                """{"error":{"code":"CONVERSATION_NOT_FOUND","message":"Conversation not found."}}"""
                    .toResponseBody(jsonMediaType)
            )
            val notFoundResult = repository.fetchConversationDetail(sampleConversationId)
            assertTrue(notFoundResult is ConversationResult.ApiError)
            val notFoundError = notFoundResult as ConversationResult.ApiError
            assertEquals(404, notFoundError.statusCode)
            assertTrue(notFoundError.isNotFound)
            assertFalse(notFoundError.isForbidden)
            assertEquals("CONVERSATION_NOT_FOUND", notFoundError.code)

            // 400 VALIDATION_ERROR with both details.field and details.issues
            val validationBody = """
                {
                  "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Message body must be at most 2000 characters.",
                    "details": {
                      "field": "body",
                      "issues": [
                        { "path": "body", "message": "Message must be 2000 characters or fewer." }
                      ]
                    }
                  }
                }
            """.trimIndent()
            fakeApi.sendResponse = Response.error(400, validationBody.toResponseBody(jsonMediaType))
            val validationResult = repository.sendMessage(sampleConversationId, "a".repeat(2001))
            assertEquals(
                ConversationResult.ApiError(
                    statusCode = 400,
                    code = "VALIDATION_ERROR",
                    message = "Message body must be at most 2000 characters.",
                    fieldErrors = mapOf("body" to "Message must be 2000 characters or fewer.")
                ),
                validationResult
            )

            // 400 VALIDATION_ERROR with details.field only (no issues array)
            val fieldOnlyBody = """
                {
                  "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Listing does not match booking.",
                    "details": {
                      "field": "listing_id"
                    }
                  }
                }
            """.trimIndent()
            fakeApi.createResponse = Response.error(400, fieldOnlyBody.toResponseBody(jsonMediaType))
            val fieldOnlyResult = repository.createOrOpenConversation(
                listingId = sampleListingId,
                bookingId = sampleBookingId
            )
            assertEquals(
                ConversationResult.ApiError(
                    statusCode = 400,
                    code = "VALIDATION_ERROR",
                    message = "Listing does not match booking.",
                    fieldErrors = mapOf("listing_id" to "Listing does not match booking.")
                ),
                fieldOnlyResult
            )

            // Unexpected details shape preserves top-level code and message
            val unexpectedDetails = """
                {
                  "error": {
                    "code": "LISTING_NOT_MESSAGEABLE",
                    "message": "Only published listings can start a new conversation.",
                    "details": {
                      "issues": "unexpected-shape"
                    }
                  }
                }
            """.trimIndent()
            fakeApi.createResponse = Response.error(400, unexpectedDetails.toResponseBody(jsonMediaType))
            assertEquals(
                ConversationResult.ApiError(
                    statusCode = 400,
                    code = "LISTING_NOT_MESSAGEABLE",
                    message = "Only published listings can start a new conversation.",
                    fieldErrors = emptyMap()
                ),
                repository.createOrOpenConversation(listingId = sampleListingId)
            )

            // Path traversal rejection
            val unsafePath = repository.fetchConversationDetail("../secret")
            assertEquals("VALIDATION_ERROR", (unsafePath as ConversationResult.ApiError).code)

            // Invalid response payload rejection (unknown role or negative unreadCount)
            fakeApi.listResponse = Response.success(
                ConversationsListResponseDto(
                    conversations = listOf(sampleSummaryDto.copy(viewerRole = "unknown"))
                )
            )
            assertEquals(
                "INVALID_RESPONSE",
                (repository.fetchConversations() as ConversationResult.ApiError).code
            )

            fakeApi.markReadResponse = Response.success(
                MarkConversationReadResponseDto(
                    conversationId = sampleConversationId,
                    markedCount = -1,
                    readAt = "2027-06-08T15:10:00.000Z"
                )
            )
            assertEquals(
                "INVALID_RESPONSE",
                (repository.markConversationRead(sampleConversationId) as ConversationResult.ApiError).code
            )

            // IOException maps to NetworkError
            fakeApi.throwOnSend = IOException("connection refused")
            val networkResult = repository.sendMessage(sampleConversationId, "Hello")
            assertTrue(networkResult is ConversationResult.NetworkError)
            assertTrue((networkResult as ConversationResult.NetworkError).message.isNotBlank())

            // CancellationException is rethrown, never swallowed
            fakeApi.throwOnSend = CancellationException("cancelled")
            var caughtCancellation = false
            try {
                repository.sendMessage(sampleConversationId, "Hello")
            } catch (_: CancellationException) {
                caughtCancellation = true
            }
            assertTrue(caughtCancellation)

            // AppContainer wires conversationRepository with configured apiBaseUrl
            val container = AppContainer(apiBaseUrl = apiBaseUrl)
            assertEquals(
                "http://10.0.2.2:23313/uploads/avatars/jordan.jpg",
                container.conversationRepository.resolveMediaUrl("/uploads/avatars/jordan.jpg")
            )
        }
}

private class FakeConversationApi(
    var createResponse: Response<ConversationResponseDto>,
    var listResponse: Response<ConversationsListResponseDto>,
    var detailResponse: Response<ConversationDetailResponseDto>,
    var sendResponse: Response<SendConversationMessageResponseDto>,
    var markReadResponse: Response<MarkConversationReadResponseDto>,
    var throwOnSend: Throwable? = null
) : ConversationApi {
    var lastCreateAuth: String? = null
    var lastCreateBody: CreateOrOpenConversationRequestDto? = null
    var lastListAuth: String? = null
    var lastDetailAuth: String? = null
    var lastDetailConversationId: String? = null
    var lastSendAuth: String? = null
    var lastSendConversationId: String? = null
    var lastSendBody: SendConversationMessageRequestDto? = null
    var lastMarkReadAuth: String? = null
    var lastMarkReadConversationId: String? = null

    override suspend fun createOrOpenConversation(
        authorization: String,
        body: CreateOrOpenConversationRequestDto
    ): Response<ConversationResponseDto> {
        lastCreateAuth = authorization
        lastCreateBody = body
        return createResponse
    }

    override suspend fun listConversations(authorization: String): Response<ConversationsListResponseDto> {
        lastListAuth = authorization
        return listResponse
    }

    override suspend fun getConversationDetail(
        authorization: String,
        conversationId: String
    ): Response<ConversationDetailResponseDto> {
        lastDetailAuth = authorization
        lastDetailConversationId = conversationId
        return detailResponse
    }

    override suspend fun sendConversationMessage(
        authorization: String,
        conversationId: String,
        body: SendConversationMessageRequestDto
    ): Response<SendConversationMessageResponseDto> {
        lastSendAuth = authorization
        lastSendConversationId = conversationId
        lastSendBody = body
        throwOnSend?.let { throw it }
        return sendResponse
    }

    override suspend fun markConversationRead(
        authorization: String,
        conversationId: String
    ): Response<MarkConversationReadResponseDto> {
        lastMarkReadAuth = authorization
        lastMarkReadConversationId = conversationId
        return markReadResponse
    }
}
