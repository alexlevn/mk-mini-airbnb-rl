package com.miniairbnb.app

import com.miniairbnb.app.data.InMemoryTokenStore
import com.miniairbnb.app.data.MarkAllNotificationsReadResponseDto
import com.miniairbnb.app.data.MarkNotificationReadResponseDto
import com.miniairbnb.app.data.NotificationApi
import com.miniairbnb.app.data.NotificationItemDto
import com.miniairbnb.app.data.NotificationsListResponseDto
import com.miniairbnb.app.data.RemoteNotificationRepository
import com.miniairbnb.app.data.UnreadNotificationCountResponseDto
import com.miniairbnb.app.domain.DEFAULT_NOTIFICATIONS_LIMIT
import com.miniairbnb.app.domain.MAX_NOTIFICATIONS_LIMIT
import com.miniairbnb.app.domain.MAX_NOTIFICATION_BADGE_COUNT
import com.miniairbnb.app.domain.MIN_NOTIFICATIONS_LIMIT
import com.miniairbnb.app.domain.NOTIFICATION_POLL_INTERVAL_MS
import com.miniairbnb.app.domain.NotificationItem
import com.miniairbnb.app.domain.NotificationNavigationTarget
import com.miniairbnb.app.domain.NotificationReferenceType
import com.miniairbnb.app.domain.NotificationResult
import com.miniairbnb.app.domain.NotificationTargetRole
import com.miniairbnb.app.domain.NotificationType
import com.miniairbnb.app.domain.formatNotificationBadgeCount
import com.miniairbnb.app.domain.resolveNotificationNavigationTarget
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

class NotificationDtoTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val apiBaseUrl = "http://10.0.2.2:23313"
    private val sampleUserId = "440e8400-e29b-41d4-a716-446655440001"
    private val sampleNotificationId = "880e8400-e29b-41d4-a716-446655440001"
    private val sampleBookingId = "330e8400-e29b-41d4-a716-446655440001"
    private val sampleConversationId = "660e8400-e29b-41d4-a716-446655440001"
    private val sampleListingId = "110e8400-e29b-41d4-a716-446655440001"

    private val sampleNotificationDto = NotificationItemDto(
        id = sampleNotificationId,
        userId = sampleUserId,
        type = "booking_requested",
        title = "New booking request for Sunny Marina Loft",
        body = "Alex requested Jun 10, 2027 – Jun 13, 2027 ($450).",
        referenceType = "booking",
        referenceId = sampleBookingId,
        targetRole = "host",
        readAt = null,
        createdAt = "2027-06-08T15:00:00.000Z"
    )

    @Test
    fun `decodes all four notification responses and all eight types matching openapi without private fields`() {
        val allTypes = listOf(
            Triple("booking_requested", "booking", "host"),
            Triple("booking_confirmed", "booking", "guest"),
            Triple("booking_declined", "booking", "guest"),
            Triple("booking_cancelled", "booking", "guest"),
            Triple("booking_expired", "booking", "guest"),
            Triple("booking_completed", "booking", "guest"),
            Triple("new_message", "conversation", null),
            Triple("new_review", "listing", "host")
        )

        val notificationsJsonArray = allTypes.mapIndexed { index, (type, refType, role) ->
            val refId = when (refType) {
                "conversation" -> sampleConversationId
                "listing" -> sampleListingId
                else -> sampleBookingId
            }
            val roleJson = role?.let { "\"$it\"" } ?: "null"
            val readAtJson = if (index % 2 == 0) "null" else "\"2027-06-08T16:0$index:00.000Z\""
            """
                {
                  "id": "880e8400-e29b-41d4-a716-44665544000${index + 1}",
                  "user_id": "$sampleUserId",
                  "type": "$type",
                  "title": "Title $index",
                  "body": "Body $index",
                  "reference_type": "$refType",
                  "reference_id": "$refId",
                  "target_role": $roleJson,
                  "read_at": $readAtJson,
                  "created_at": "2027-06-08T15:0$index:00.000Z",
                  "future_extra_field": "ignored"
                }
            """.trimIndent()
        }.joinToString(",")

        val listJson = """
            {
              "notifications": [$notificationsJsonArray],
              "unread_count": 4
            }
        """.trimIndent()

        val decodedList = json.decodeFromString<NotificationsListResponseDto>(listJson)
        assertEquals(8, decodedList.notifications.size)
        assertEquals(4, decodedList.unreadCount)
        assertEquals(NotificationType.entries.map { it.wireValue }, decodedList.notifications.map { it.type })
        assertNull(decodedList.notifications[0].readAt)
        assertEquals("2027-06-08T16:01:00.000Z", decodedList.notifications[1].readAt)
        assertEquals("host", decodedList.notifications[0].targetRole)
        assertEquals("guest", decodedList.notifications[1].targetRole)
        assertNull(decodedList.notifications[6].targetRole)

        val unreadCountJson = """{"unread_count": 12}"""
        val decodedCount = json.decodeFromString<UnreadNotificationCountResponseDto>(unreadCountJson)
        assertEquals(12, decodedCount.unreadCount)

        val markReadJson = """
            {
              "notification": {
                "id": "$sampleNotificationId",
                "user_id": "$sampleUserId",
                "type": "booking_confirmed",
                "title": "Booking confirmed",
                "body": "Your stay at Sunny Marina Loft is confirmed.",
                "reference_type": "booking",
                "reference_id": "$sampleBookingId",
                "target_role": "guest",
                "read_at": "2027-06-08T16:00:00.000Z",
                "created_at": "2027-06-08T15:00:00.000Z"
              },
              "unread_count": 3
            }
        """.trimIndent()
        val decodedMarkRead = json.decodeFromString<MarkNotificationReadResponseDto>(markReadJson)
        assertEquals(sampleNotificationId, decodedMarkRead.notification.id)
        assertEquals("2027-06-08T16:00:00.000Z", decodedMarkRead.notification.readAt)
        assertEquals(3, decodedMarkRead.unreadCount)

        val markAllJson = """
            {
              "marked_count": 4,
              "unread_count": 0,
              "read_at": "2027-06-08T16:05:00.000Z"
            }
        """.trimIndent()
        val decodedMarkAll = json.decodeFromString<MarkAllNotificationsReadResponseDto>(markAllJson)
        assertEquals(
            MarkAllNotificationsReadResponseDto(
                markedCount = 4,
                unreadCount = 0,
                readAt = "2027-06-08T16:05:00.000Z"
            ),
            decodedMarkAll
        )

        // Verify privacy: no full_address, check_in_instructions, email, or phone on DTO or domain class.
        val encodedItemObj = json.parseToJsonElement(json.encodeToString(sampleNotificationDto)).jsonObject
        assertFalse(encodedItemObj.containsKey("full_address"))
        assertFalse(encodedItemObj.containsKey("check_in_instructions"))
        assertFalse(encodedItemObj.containsKey("email"))
        assertFalse(encodedItemObj.containsKey("phone"))

        val itemFields = NotificationItem::class.java.declaredFields.map { it.name }.toSet()
        assertFalse("fullAddress" in itemFields)
        assertFalse("checkInInstructions" in itemFields)
        assertFalse("email" in itemFields)
        assertFalse("phone" in itemFields)
    }

    @Test
    fun `enum mappings, badge formatting, and navigation target resolution cover all branches`() {
        assertEquals(5_000L, NOTIFICATION_POLL_INTERVAL_MS)
        assertEquals(1, MIN_NOTIFICATIONS_LIMIT)
        assertEquals(50, DEFAULT_NOTIFICATIONS_LIMIT)
        assertEquals(100, MAX_NOTIFICATIONS_LIMIT)
        assertEquals(99, MAX_NOTIFICATION_BADGE_COUNT)

        NotificationType.entries.forEach { type ->
            assertEquals(type, NotificationType.fromWireValue(type.wireValue))
            assertTrue(type.displayLabel.isNotBlank())
        }
        assertNull(NotificationType.fromWireValue("unknown_event"))

        NotificationReferenceType.entries.forEach { refType ->
            assertEquals(refType, NotificationReferenceType.fromWireValue(refType.wireValue))
        }
        assertNull(NotificationReferenceType.fromWireValue("review"))

        NotificationTargetRole.entries.forEach { role ->
            assertEquals(role, NotificationTargetRole.fromWireValue(role.wireValue))
        }
        assertNull(NotificationTargetRole.fromWireValue("admin"))

        // Badge count formatting
        assertNull(formatNotificationBadgeCount(-3))
        assertNull(formatNotificationBadgeCount(0))
        assertEquals("1", formatNotificationBadgeCount(1))
        assertEquals("42", formatNotificationBadgeCount(42))
        assertEquals("99", formatNotificationBadgeCount(99))
        assertEquals("99+", formatNotificationBadgeCount(100))
        assertEquals("99+", formatNotificationBadgeCount(512))

        // Navigation target resolution across all 4 target branches + null targetRole fallbacks
        val baseItem = NotificationItem(
            id = sampleNotificationId,
            userId = sampleUserId,
            type = NotificationType.NEW_MESSAGE,
            title = "New message",
            body = "Hello there",
            referenceType = NotificationReferenceType.CONVERSATION,
            referenceId = sampleConversationId,
            targetRole = null,
            readAt = null,
            createdAt = "2027-06-08T15:00:00.000Z"
        )
        assertTrue(baseItem.isUnread)
        assertFalse(baseItem.copy(readAt = "2027-06-08T15:05:00.000Z").isUnread)

        assertEquals(
            NotificationNavigationTarget.Conversation(conversationId = sampleConversationId),
            resolveNotificationNavigationTarget(baseItem)
        )
        assertEquals(
            NotificationNavigationTarget.GuestTrip(bookingId = sampleBookingId),
            resolveNotificationNavigationTarget(
                baseItem.copy(
                    type = NotificationType.BOOKING_CONFIRMED,
                    referenceType = NotificationReferenceType.BOOKING,
                    referenceId = sampleBookingId,
                    targetRole = NotificationTargetRole.GUEST
                )
            )
        )
        assertEquals(
            NotificationNavigationTarget.HostBooking(bookingId = sampleBookingId),
            resolveNotificationNavigationTarget(
                baseItem.copy(
                    type = NotificationType.BOOKING_REQUESTED,
                    referenceType = NotificationReferenceType.BOOKING,
                    referenceId = sampleBookingId,
                    targetRole = NotificationTargetRole.HOST
                )
            )
        )
        assertEquals(
            NotificationNavigationTarget.HostBooking(bookingId = sampleBookingId),
            resolveNotificationNavigationTarget(
                baseItem.copy(
                    type = NotificationType.BOOKING_REQUESTED,
                    referenceType = NotificationReferenceType.BOOKING,
                    referenceId = sampleBookingId,
                    targetRole = null
                )
            )
        )
        assertEquals(
            NotificationNavigationTarget.GuestTrip(bookingId = sampleBookingId),
            resolveNotificationNavigationTarget(
                baseItem.copy(
                    type = NotificationType.BOOKING_CANCELLED,
                    referenceType = NotificationReferenceType.BOOKING,
                    referenceId = sampleBookingId,
                    targetRole = null
                )
            )
        )
        assertEquals(
            NotificationNavigationTarget.Listing(listingId = sampleListingId),
            resolveNotificationNavigationTarget(
                baseItem.copy(
                    type = NotificationType.NEW_REVIEW,
                    referenceType = NotificationReferenceType.LISTING,
                    referenceId = sampleListingId,
                    targetRole = NotificationTargetRole.HOST
                )
            )
        )
    }

    @Test
    fun `remote repository handles list, unreadCount, markRead, and markAllRead happy paths`() = runTest {
        val readItemDto = sampleNotificationDto.copy(readAt = "2027-06-08T15:10:00.000Z")
        val messageItemDto = sampleNotificationDto.copy(
            id = "880e8400-e29b-41d4-a716-446655440002",
            type = "new_message",
            referenceType = "conversation",
            referenceId = sampleConversationId,
            targetRole = null,
            readAt = "2027-06-08T15:05:00.000Z"
        )
        val fakeApi = FakeNotificationApi(
            listResponse = Response.success(
                NotificationsListResponseDto(
                    notifications = listOf(sampleNotificationDto, messageItemDto),
                    unreadCount = 1
                )
            ),
            unreadCountResponse = Response.success(UnreadNotificationCountResponseDto(unreadCount = 5)),
            markReadResponse = Response.success(
                MarkNotificationReadResponseDto(
                    notification = readItemDto,
                    unreadCount = 0
                )
            ),
            markAllReadResponse = Response.success(
                MarkAllNotificationsReadResponseDto(
                    markedCount = 3,
                    unreadCount = 0,
                    readAt = "2027-06-08T15:12:00.000Z"
                )
            )
        )
        val repository = RemoteNotificationRepository(
            api = fakeApi,
            tokenStore = InMemoryTokenStore(initialToken = "session-token-123"),
            json = json
        )

        val listResult = repository.fetchNotifications(unreadOnly = true, limit = 25)
        assertEquals("Bearer session-token-123", fakeApi.lastListAuth)
        assertEquals(true, fakeApi.lastUnreadOnly)
        assertEquals(25, fakeApi.lastLimit)
        assertTrue(listResult is NotificationResult.Success)
        val page = (listResult as NotificationResult.Success).data
        assertEquals(1, page.unreadCount)
        assertEquals(2, page.notifications.size)
        assertEquals(NotificationType.BOOKING_REQUESTED, page.notifications[0].type)
        assertEquals(NotificationTargetRole.HOST, page.notifications[0].targetRole)
        assertTrue(page.notifications[0].isUnread)
        assertEquals(NotificationType.NEW_MESSAGE, page.notifications[1].type)
        assertNull(page.notifications[1].targetRole)
        assertFalse(page.notifications[1].isUnread)

        val countResult = repository.fetchUnreadCount()
        assertEquals("Bearer session-token-123", fakeApi.lastUnreadCountAuth)
        assertEquals(NotificationResult.Success(5), countResult)

        val markReadResult = repository.markNotificationRead("  $sampleNotificationId  ")
        assertEquals("Bearer session-token-123", fakeApi.lastMarkReadAuth)
        assertEquals(sampleNotificationId, fakeApi.lastMarkReadNotificationId)
        assertTrue(markReadResult is NotificationResult.Success)
        val marked = (markReadResult as NotificationResult.Success).data
        assertEquals(0, marked.unreadCount)
        assertFalse(marked.notification.isUnread)
        assertEquals("2027-06-08T15:10:00.000Z", marked.notification.readAt)

        val markAllResult = repository.markAllNotificationsRead()
        assertEquals("Bearer session-token-123", fakeApi.lastMarkAllAuth)
        assertTrue(markAllResult is NotificationResult.Success)
        val markedAll = (markAllResult as NotificationResult.Success).data
        assertEquals(3, markedAll.markedCount)
        assertEquals(0, markedAll.unreadCount)
        assertEquals("2027-06-08T15:12:00.000Z", markedAll.readAt)
    }

    @Test
    fun `remote repository maps 401, 403, 404, 400, invalid payload, IOException, and Cancellation`() = runTest {
        val fakeApi = FakeNotificationApi(
            listResponse = Response.success(
                NotificationsListResponseDto(notifications = emptyList(), unreadCount = 0)
            ),
            unreadCountResponse = Response.success(UnreadNotificationCountResponseDto(unreadCount = 0)),
            markReadResponse = Response.success(
                MarkNotificationReadResponseDto(notification = sampleNotificationDto, unreadCount = 0)
            ),
            markAllReadResponse = Response.success(
                MarkAllNotificationsReadResponseDto(
                    markedCount = 0,
                    unreadCount = 0,
                    readAt = "2027-06-08T15:12:00.000Z"
                )
            )
        )
        val jsonMediaType = "application/json".toMediaType()

        // Missing token -> Unauthorized without calling API
        val unauthRepo = RemoteNotificationRepository(
            api = fakeApi,
            tokenStore = InMemoryTokenStore(initialToken = null),
            json = json
        )
        assertEquals(NotificationResult.Unauthorized, unauthRepo.fetchNotifications())
        assertNull(fakeApi.lastListAuth)

        // Malformed token is cleared and mapped to Unauthorized
        val badTokenStore = InMemoryTokenStore(initialToken = "bad\ntoken")
        val badTokenRepo = RemoteNotificationRepository(
            api = fakeApi,
            tokenStore = badTokenStore,
            json = json
        )
        assertEquals(NotificationResult.Unauthorized, badTokenRepo.fetchUnreadCount())
        assertNull(badTokenStore.readToken())

        val repository = RemoteNotificationRepository(
            api = fakeApi,
            tokenStore = InMemoryTokenStore(initialToken = "valid-token"),
            json = json
        )

        // Local limit validation -> 400 VALIDATION_ERROR without calling API
        val invalidLimit = repository.fetchNotifications(limit = 0)
        assertEquals(400, (invalidLimit as NotificationResult.ApiError).statusCode)
        assertEquals("VALIDATION_ERROR", invalidLimit.code)
        assertNull(fakeApi.lastListAuth)

        // Path traversal guard -> 400 VALIDATION_ERROR without calling API
        val unsafePath = repository.markNotificationRead("../secret")
        assertEquals(400, (unsafePath as NotificationResult.ApiError).statusCode)
        assertEquals("VALIDATION_ERROR", unsafePath.code)
        assertNull(fakeApi.lastMarkReadAuth)

        // 401 Unauthorized from API
        fakeApi.unreadCountResponse = Response.error(
            401,
            """{"error":{"code":"UNAUTHORIZED","message":"Authentication is required."}}"""
                .toResponseBody(jsonMediaType)
        )
        assertEquals(NotificationResult.Unauthorized, repository.fetchUnreadCount())

        // 403 FORBIDDEN on markNotificationRead
        fakeApi.markReadResponse = Response.error(
            403,
            """{"error":{"code":"FORBIDDEN","message":"You do not have permission to access this notification."}}"""
                .toResponseBody(jsonMediaType)
        )
        val forbiddenResult = repository.markNotificationRead(sampleNotificationId)
        assertTrue(forbiddenResult is NotificationResult.ApiError)
        val forbiddenError = forbiddenResult as NotificationResult.ApiError
        assertEquals(403, forbiddenError.statusCode)
        assertTrue(forbiddenError.isForbidden)
        assertFalse(forbiddenError.isNotFound)
        assertEquals("FORBIDDEN", forbiddenError.code)

        // 404 NOTIFICATION_NOT_FOUND on markNotificationRead
        fakeApi.markReadResponse = Response.error(
            404,
            """{"error":{"code":"NOTIFICATION_NOT_FOUND","message":"Notification not found."}}"""
                .toResponseBody(jsonMediaType)
        )
        val notFoundResult = repository.markNotificationRead(sampleNotificationId)
        assertTrue(notFoundResult is NotificationResult.ApiError)
        val notFoundError = notFoundResult as NotificationResult.ApiError
        assertEquals(404, notFoundError.statusCode)
        assertTrue(notFoundError.isNotFound)
        assertFalse(notFoundError.isForbidden)
        assertEquals("NOTIFICATION_NOT_FOUND", notFoundError.code)

        // 400 VALIDATION_ERROR with non-object details preserves code & message
        fakeApi.listResponse = Response.error(
            400,
            """{"error":{"code":"VALIDATION_ERROR","message":"Invalid query parameters.","details":["bad"]}}"""
                .toResponseBody(jsonMediaType)
        )
        assertEquals(
            NotificationResult.ApiError(
                statusCode = 400,
                code = "VALIDATION_ERROR",
                message = "Invalid query parameters."
            ),
            repository.fetchNotifications()
        )

        // Invalid payloads map to INVALID_RESPONSE
        fakeApi.listResponse = Response.success(
            NotificationsListResponseDto(
                notifications = listOf(sampleNotificationDto.copy(type = "unknown_type")),
                unreadCount = 1
            )
        )
        assertEquals(
            "INVALID_RESPONSE",
            (repository.fetchNotifications() as NotificationResult.ApiError).code
        )

        fakeApi.listResponse = Response.success(
            NotificationsListResponseDto(
                notifications = listOf(sampleNotificationDto.copy(targetRole = "admin")),
                unreadCount = 1
            )
        )
        assertEquals(
            "INVALID_RESPONSE",
            (repository.fetchNotifications() as NotificationResult.ApiError).code
        )

        fakeApi.unreadCountResponse = Response.success(UnreadNotificationCountResponseDto(unreadCount = -1))
        assertEquals(
            "INVALID_RESPONSE",
            (repository.fetchUnreadCount() as NotificationResult.ApiError).code
        )

        fakeApi.markAllReadResponse = Response.success(
            MarkAllNotificationsReadResponseDto(
                markedCount = -1,
                unreadCount = 0,
                readAt = "2027-06-08T15:12:00.000Z"
            )
        )
        assertEquals(
            "INVALID_RESPONSE",
            (repository.markAllNotificationsRead() as NotificationResult.ApiError).code
        )

        // IOException maps to NetworkError
        fakeApi.throwOnMarkAll = IOException("connection refused")
        val networkResult = repository.markAllNotificationsRead()
        assertTrue(networkResult is NotificationResult.NetworkError)
        assertTrue((networkResult as NotificationResult.NetworkError).message.isNotBlank())

        // CancellationException is rethrown, never swallowed
        fakeApi.throwOnMarkAll = CancellationException("cancelled")
        var caughtCancellation = false
        try {
            repository.markAllNotificationsRead()
        } catch (_: CancellationException) {
            caughtCancellation = true
        }
        assertTrue(caughtCancellation)

        // AppContainer wires notificationRepository
        val container = AppContainer(apiBaseUrl = apiBaseUrl)
        assertNotNull(container.notificationRepository)
        assertEquals(NotificationResult.Unauthorized, container.notificationRepository.fetchUnreadCount())
    }
}

private class FakeNotificationApi(
    var listResponse: Response<NotificationsListResponseDto>,
    var unreadCountResponse: Response<UnreadNotificationCountResponseDto>,
    var markReadResponse: Response<MarkNotificationReadResponseDto>,
    var markAllReadResponse: Response<MarkAllNotificationsReadResponseDto>,
    var throwOnMarkAll: Throwable? = null
) : NotificationApi {
    var lastListAuth: String? = null
    var lastUnreadOnly: Boolean? = null
    var lastLimit: Int? = null
    var lastUnreadCountAuth: String? = null
    var lastMarkReadAuth: String? = null
    var lastMarkReadNotificationId: String? = null
    var lastMarkAllAuth: String? = null

    override suspend fun listNotifications(
        authorization: String,
        unreadOnly: Boolean?,
        limit: Int?
    ): Response<NotificationsListResponseDto> {
        lastListAuth = authorization
        lastUnreadOnly = unreadOnly
        lastLimit = limit
        return listResponse
    }

    override suspend fun getUnreadNotificationCount(
        authorization: String
    ): Response<UnreadNotificationCountResponseDto> {
        lastUnreadCountAuth = authorization
        return unreadCountResponse
    }

    override suspend fun markNotificationRead(
        authorization: String,
        notificationId: String
    ): Response<MarkNotificationReadResponseDto> {
        lastMarkReadAuth = authorization
        lastMarkReadNotificationId = notificationId
        return markReadResponse
    }

    override suspend fun markAllNotificationsRead(
        authorization: String
    ): Response<MarkAllNotificationsReadResponseDto> {
        lastMarkAllAuth = authorization
        throwOnMarkAll?.let { throw it }
        return markAllReadResponse
    }
}
