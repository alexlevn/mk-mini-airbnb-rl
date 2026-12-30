import Foundation
import MiniAirbnbCore
import Testing

private let sampleNotificationID = "77777777-7777-4777-8777-777777777777"
private let sampleUserID = "11111111-1111-4111-8111-111111111111"
private let sampleBookingID = "44444444-4444-4444-8444-444444444444"
private let sampleConversationID = "55555555-5555-4555-8555-555555555555"
private let sampleListingID = "22222222-2222-4222-8222-222222222222"

private func makeNotificationBaseURL() throws -> URL {
    try #require(URL(string: "http://127.0.0.1:23313"))
}

private func makeNotificationHTTPResponse(url: URL, statusCode: Int) throws -> HTTPURLResponse {
    try #require(
        HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )
    )
}

private struct NotificationStaticTokenStore: TokenStore, Sendable {
    private let token: String?

    init(token: String?) {
        self.token = token
    }

    func readToken() -> String? { token }
    func writeToken(_ token: String) throws {}
    func clearToken() throws {}
}

private actor CapturedNotificationRequestBox {
    private(set) var request: URLRequest?

    func store(_ request: URLRequest) {
        self.request = request
    }
}

@Suite("Notification DTOs, Constraints, and Navigation")
struct NotificationDtoTests {
    @Test("All 4 notification response DTOs and 8 NotificationType values decode from OpenAPI JSON")
    func decodeAllNotificationResponsesAndTypes() throws {
        let allTypes: [(raw: String, expected: NotificationType, label: String)] = [
            ("booking_requested", .bookingRequested, "Booking request"),
            ("booking_confirmed", .bookingConfirmed, "Booking confirmed"),
            ("booking_declined", .bookingDeclined, "Booking declined"),
            ("booking_cancelled", .bookingCancelled, "Booking cancelled"),
            ("booking_expired", .bookingExpired, "Request expired"),
            ("booking_completed", .bookingCompleted, "Stay completed"),
            ("new_message", .newMessage, "New message"),
            ("new_review", .newReview, "New review"),
        ]
        #expect(NotificationType.allCases.count == 8)

        for entry in allTypes {
            let decoded = try JSONDecoder().decode(
                NotificationType.self,
                from: Data("\"\(entry.raw)\"".utf8)
            )
            #expect(decoded == entry.expected)
            #expect(decoded.displayLabel == entry.label)
        }

        let listJSON = """
            {
              "notifications": [
                {
                  "id": "77777777-7777-4777-8777-777777777777",
                  "user_id": "11111111-1111-4111-8111-111111111111",
                  "type": "booking_requested",
                  "title": "New booking request for Sunny Mission Loft",
                  "body": "Alex Guest requested Jun 10, 2027 - Jun 13, 2027 ($425 total).",
                  "reference_type": "booking",
                  "reference_id": "44444444-4444-4444-8444-444444444444",
                  "target_role": "host",
                  "read_at": null,
                  "created_at": "2027-06-08T15:00:00.000Z"
                },
                {
                  "id": "88888888-8888-4888-8888-888888888888",
                  "user_id": "11111111-1111-4111-8111-111111111111",
                  "type": "booking_confirmed",
                  "title": "Booking confirmed for Sunny Mission Loft",
                  "body": "Your stay is confirmed. Open trip details for check-in instructions.",
                  "reference_type": "booking",
                  "reference_id": "44444444-4444-4444-8444-444444444444",
                  "target_role": "guest",
                  "read_at": "2027-06-08T16:00:00.000Z",
                  "created_at": "2027-06-08T15:30:00.000Z"
                },
                {
                  "id": "99999999-9999-4999-8999-999999999999",
                  "user_id": "11111111-1111-4111-8111-111111111111",
                  "type": "new_message",
                  "title": "New message from Jordan Host",
                  "body": "Welcome! Let me know your arrival time.",
                  "reference_type": "conversation",
                  "reference_id": "55555555-5555-4555-8555-555555555555",
                  "target_role": null,
                  "read_at": null,
                  "created_at": "2027-06-08T15:45:00.000Z"
                }
              ],
              "unread_count": 2
            }
            """

        let listResponse = try JSONDecoder().decode(
            NotificationsListResponse.self,
            from: Data(listJSON.utf8)
        )
        #expect(listResponse.unreadCount == 2)
        #expect(listResponse.notifications.count == 3)

        let hostItem = listResponse.notifications[0]
        #expect(hostItem.id == sampleNotificationID)
        #expect(hostItem.userID == sampleUserID)
        #expect(hostItem.type == .bookingRequested)
        #expect(hostItem.referenceType == .booking)
        #expect(hostItem.referenceID == sampleBookingID)
        #expect(hostItem.targetRole == .host)
        #expect(hostItem.readAt == nil)
        #expect(hostItem.isUnread == true)

        let guestItem = listResponse.notifications[1]
        #expect(guestItem.type == .bookingConfirmed)
        #expect(guestItem.targetRole == .guest)
        #expect(guestItem.readAt == "2027-06-08T16:00:00.000Z")
        #expect(guestItem.isUnread == false)

        let messageItem = listResponse.notifications[2]
        #expect(messageItem.type == .newMessage)
        #expect(messageItem.referenceType == .conversation)
        #expect(messageItem.targetRole == nil)
        #expect(messageItem.isUnread == true)

        // Encoded DTO never emits private fields.
        let reencoded = try JSONEncoder().encode(listResponse)
        let reencodedText = try #require(String(data: reencoded, encoding: .utf8))
        #expect(!reencodedText.contains("full_address"))
        #expect(!reencodedText.contains("check_in_instructions"))
        #expect(!reencodedText.contains("email"))
        #expect(!reencodedText.contains("phone"))

        let countResponse = try JSONDecoder().decode(
            UnreadNotificationCountResponse.self,
            from: Data(#"{"unread_count": 7}"#.utf8)
        )
        #expect(countResponse.unreadCount == 7)

        let markReadJSON = """
            {
              "notification": {
                "id": "77777777-7777-4777-8777-777777777777",
                "user_id": "11111111-1111-4111-8111-111111111111",
                "type": "booking_requested",
                "title": "New booking request for Sunny Mission Loft",
                "body": "Alex Guest requested Jun 10, 2027 - Jun 13, 2027 ($425 total).",
                "reference_type": "booking",
                "reference_id": "44444444-4444-4444-8444-444444444444",
                "target_role": "host",
                "read_at": "2027-06-08T16:10:00.000Z",
                "created_at": "2027-06-08T15:00:00.000Z"
              },
              "unread_count": 1
            }
            """
        let markReadResponse = try JSONDecoder().decode(
            MarkNotificationReadResponse.self,
            from: Data(markReadJSON.utf8)
        )
        #expect(markReadResponse.notification.isUnread == false)
        #expect(markReadResponse.notification.readAt == "2027-06-08T16:10:00.000Z")
        #expect(markReadResponse.unreadCount == 1)

        let markAllJSON = """
            {
              "marked_count": 3,
              "unread_count": 0,
              "read_at": "2027-06-08T16:15:00.000Z"
            }
            """
        let markAllResponse = try JSONDecoder().decode(
            MarkAllNotificationsReadResponse.self,
            from: Data(markAllJSON.utf8)
        )
        #expect(markAllResponse.markedCount == 3)
        #expect(markAllResponse.unreadCount == 0)
        #expect(markAllResponse.readAt == "2027-06-08T16:15:00.000Z")
    }

    @Test("formatBadgeCount handles zero, negative, 1..99, and 100+ unread counts")
    func formatBadgeCountBoundaries() {
        #expect(NotificationConstraints.pollInterval == .seconds(5))
        #expect(NotificationConstraints.defaultLimit == 50)
        #expect(NotificationConstraints.formatBadgeCount(-3) == nil)
        #expect(NotificationConstraints.formatBadgeCount(0) == nil)
        #expect(NotificationConstraints.formatBadgeCount(1) == "1")
        #expect(NotificationConstraints.formatBadgeCount(99) == "99")
        #expect(NotificationConstraints.formatBadgeCount(100) == "99+")
        #expect(NotificationConstraints.formatBadgeCount(250) == "99+")
    }

    @Test("navigationTarget resolves conversation, guest trip, host booking, and listing targets")
    func resolveNavigationTargets() {
        let conversationItem = NotificationItem(
            id: sampleNotificationID,
            userID: sampleUserID,
            type: .newMessage,
            title: "New message",
            body: "Hello there",
            referenceType: .conversation,
            referenceID: sampleConversationID,
            targetRole: nil,
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        #expect(conversationItem.navigationTarget == .conversation(id: sampleConversationID))

        let guestBookingItem = NotificationItem(
            id: sampleNotificationID,
            userID: sampleUserID,
            type: .bookingConfirmed,
            title: "Booking confirmed",
            body: "Your stay is confirmed.",
            referenceType: .booking,
            referenceID: sampleBookingID,
            targetRole: .guest,
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        #expect(guestBookingItem.navigationTarget == .guestTrip(bookingID: sampleBookingID))

        let hostBookingItem = NotificationItem(
            id: sampleNotificationID,
            userID: sampleUserID,
            type: .bookingRequested,
            title: "New booking request",
            body: "Review pending request.",
            referenceType: .booking,
            referenceID: sampleBookingID,
            targetRole: .host,
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        #expect(hostBookingItem.navigationTarget == .hostBooking(bookingID: sampleBookingID))

        let cancelledFallbackHost = NotificationItem(
            id: sampleNotificationID,
            userID: sampleUserID,
            type: .bookingCancelled,
            title: "Booking cancelled",
            body: "Guest cancelled.",
            referenceType: .booking,
            referenceID: sampleBookingID,
            targetRole: .host,
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        #expect(cancelledFallbackHost.navigationTarget == .hostBooking(bookingID: sampleBookingID))

        let missingRoleCancelled = NotificationItem(
            id: sampleNotificationID,
            userID: sampleUserID,
            type: .bookingCancelled,
            title: "Booking cancelled",
            body: "Booking removed.",
            referenceType: .booking,
            referenceID: sampleBookingID,
            targetRole: nil,
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        #expect(missingRoleCancelled.navigationTarget == .guestTrip(bookingID: sampleBookingID))

        let missingRoleRequested = NotificationItem(
            id: sampleNotificationID,
            userID: sampleUserID,
            type: .bookingRequested,
            title: "New booking request",
            body: "Review request.",
            referenceType: .booking,
            referenceID: sampleBookingID,
            targetRole: nil,
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        #expect(missingRoleRequested.navigationTarget == .hostBooking(bookingID: sampleBookingID))

        let listingItem = NotificationItem(
            id: sampleNotificationID,
            userID: sampleUserID,
            type: .newReview,
            title: "New review",
            body: "Alex left a 5-star review.",
            referenceType: .listing,
            referenceID: sampleListingID,
            targetRole: .host,
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        #expect(listingItem.navigationTarget == .listing(id: sampleListingID))
    }
}

@Suite("Notification APIClient and RemoteNotificationRepository")
struct NotificationAPIClientTests {
    private static let sampleNotificationJSON = """
        {
          "id": "77777777-7777-4777-8777-777777777777",
          "user_id": "11111111-1111-4111-8111-111111111111",
          "type": "booking_requested",
          "title": "New booking request for Sunny Mission Loft",
          "body": "Alex Guest requested Jun 10, 2027 - Jun 13, 2027 ($425 total).",
          "reference_type": "booking",
          "reference_id": "44444444-4444-4444-8444-444444444444",
          "target_role": "host",
          "read_at": null,
          "created_at": "2027-06-08T15:00:00.000Z"
        }
        """

    @Test("All 4 notification endpoints send expected methods, paths, query params, and auth")
    func notificationEndpointsSendExpectedRequests() async throws {
        let baseURL = try makeNotificationBaseURL()

        // GET /api/v1/notifications with unread_only & limit
        let listCaptured = CapturedNotificationRequestBox()
        let listClient = APIClient(baseURL: baseURL) { request in
            await listCaptured.store(request)
            let url = try #require(request.url)
            let body = Data(
                "{\"notifications\":[\(Self.sampleNotificationJSON)],\"unread_count\":1}".utf8
            )
            return (body, try makeNotificationHTTPResponse(url: url, statusCode: 200))
        }
        let listRepo = RemoteNotificationRepository(
            apiClient: listClient,
            tokenStore: NotificationStaticTokenStore(token: "session-token")
        )
        let defaultList = try await listRepo.fetchNotifications()
        #expect(defaultList.notifications.count == 1)
        #expect(defaultList.unreadCount == 1)

        let defaultRequest = try #require(await listCaptured.request)
        #expect(defaultRequest.httpMethod == "GET")
        #expect(defaultRequest.url?.path == "/api/v1/notifications")
        #expect(defaultRequest.value(forHTTPHeaderField: "Authorization") == "Bearer session-token")
        #expect(defaultRequest.httpShouldHandleCookies == false)
        #expect(defaultRequest.cachePolicy == .reloadIgnoringLocalCacheData)

        let defaultURL = try #require(defaultRequest.url)
        let defaultQuery = try #require(
            URLComponents(url: defaultURL, resolvingAgainstBaseURL: false)?.queryItems
        )
        #expect(defaultQuery.contains(URLQueryItem(name: "unread_only", value: "false")))
        #expect(defaultQuery.contains(URLQueryItem(name: "limit", value: "50")))

        _ = try await listRepo.fetchNotifications(unreadOnly: true)
        let unreadOnlyRequest = try #require(await listCaptured.request)
        let unreadOnlyURL = try #require(unreadOnlyRequest.url)
        let unreadOnlyQuery = try #require(
            URLComponents(url: unreadOnlyURL, resolvingAgainstBaseURL: false)?.queryItems
        )
        #expect(unreadOnlyQuery.contains(URLQueryItem(name: "unread_only", value: "true")))
        #expect(unreadOnlyQuery.contains(URLQueryItem(name: "limit", value: "50")))

        _ = try await listRepo.fetchNotifications(limit: 20)
        let limitRequest = try #require(await listCaptured.request)
        let limitURL = try #require(limitRequest.url)
        let limitQuery = try #require(
            URLComponents(url: limitURL, resolvingAgainstBaseURL: false)?.queryItems
        )
        #expect(limitQuery.contains(URLQueryItem(name: "unread_only", value: "false")))
        #expect(limitQuery.contains(URLQueryItem(name: "limit", value: "20")))

        // GET /api/v1/notifications/unread-count
        let countCaptured = CapturedNotificationRequestBox()
        let countClient = APIClient(baseURL: baseURL) { request in
            await countCaptured.store(request)
            let url = try #require(request.url)
            let body = Data(#"{"unread_count":4}"#.utf8)
            return (body, try makeNotificationHTTPResponse(url: url, statusCode: 200))
        }
        let countRepo = RemoteNotificationRepository(
            apiClient: countClient,
            tokenStore: NotificationStaticTokenStore(token: "session-token")
        )
        let unreadCount = try await countRepo.fetchUnreadNotificationCount()
        #expect(unreadCount == 4)
        #expect(await countCaptured.request?.httpMethod == "GET")
        #expect(await countCaptured.request?.url?.path == "/api/v1/notifications/unread-count")

        // POST /api/v1/notifications/{id}/read
        let readCaptured = CapturedNotificationRequestBox()
        let readClient = APIClient(baseURL: baseURL) { request in
            await readCaptured.store(request)
            let url = try #require(request.url)
            let readJSON = """
                {
                  "notification": {
                    "id": "77777777-7777-4777-8777-777777777777",
                    "user_id": "11111111-1111-4111-8111-111111111111",
                    "type": "booking_requested",
                    "title": "New booking request for Sunny Mission Loft",
                    "body": "Alex Guest requested Jun 10 - Jun 13, 2027 ($425 total).",
                    "reference_type": "booking",
                    "reference_id": "44444444-4444-4444-8444-444444444444",
                    "target_role": "host",
                    "read_at": "2027-06-08T16:10:00.000Z",
                    "created_at": "2027-06-08T15:00:00.000Z"
                  },
                  "unread_count": 3
                }
                """
            return (
                Data(readJSON.utf8),
                try makeNotificationHTTPResponse(url: url, statusCode: 200)
            )
        }
        let readRepo = RemoteNotificationRepository(
            apiClient: readClient,
            tokenStore: NotificationStaticTokenStore(token: "session-token")
        )
        let readResult = try await readRepo.markNotificationRead(id: sampleNotificationID)
        #expect(readResult.notification.isUnread == false)
        #expect(readResult.unreadCount == 3)
        #expect(await readCaptured.request?.httpMethod == "POST")
        #expect(
            await readCaptured.request?.url?.path
                == "/api/v1/notifications/\(sampleNotificationID)/read"
        )

        // POST /api/v1/notifications/read-all
        let readAllCaptured = CapturedNotificationRequestBox()
        let readAllClient = APIClient(baseURL: baseURL) { request in
            await readAllCaptured.store(request)
            let url = try #require(request.url)
            let body = Data(
                #"{"marked_count":3,"unread_count":0,"read_at":"2027-06-08T16:15:00.000Z"}"#.utf8
            )
            return (body, try makeNotificationHTTPResponse(url: url, statusCode: 200))
        }
        let readAllRepo = RemoteNotificationRepository(
            apiClient: readAllClient,
            tokenStore: NotificationStaticTokenStore(token: "session-token")
        )
        let readAllResult = try await readAllRepo.markAllNotificationsRead()
        #expect(readAllResult.markedCount == 3)
        #expect(readAllResult.unreadCount == 0)
        #expect(readAllResult.readAt == "2027-06-08T16:15:00.000Z")
        #expect(await readAllCaptured.request?.httpMethod == "POST")
        #expect(await readAllCaptured.request?.url?.path == "/api/v1/notifications/read-all")
    }

    @Test("RemoteNotificationRepository maps 401, 403, 404, 400, 500, network, and cancellation")
    func repositoryMapsErrorsAccurately() async throws {
        let baseURL = try makeNotificationBaseURL()

        // 401 UNAUTHORIZED from server and missing/blank token in TokenStore
        let unauthorizedClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (Data(), try makeNotificationHTTPResponse(url: url, statusCode: 401))
        }
        let expiredRepo = RemoteNotificationRepository(
            apiClient: unauthorizedClient,
            tokenStore: NotificationStaticTokenStore(token: "expired-token")
        )
        await #expect(throws: NotificationError.unauthorized) {
            _ = try await expiredRepo.fetchNotifications()
        }

        let missingTokenRepo = RemoteNotificationRepository(
            apiClient: unauthorizedClient,
            tokenStore: NotificationStaticTokenStore(token: nil)
        )
        await #expect(throws: NotificationError.unauthorized) {
            _ = try await missingTokenRepo.fetchUnreadNotificationCount()
        }

        let blankTokenRepo = RemoteNotificationRepository(
            apiClient: unauthorizedClient,
            tokenStore: NotificationStaticTokenStore(token: "   ")
        )
        await #expect(throws: NotificationError.unauthorized) {
            _ = try await blankTokenRepo.markAllNotificationsRead()
        }

        // 403 FORBIDDEN
        let forbiddenJSON = """
            {
              "error": {
                "code": "FORBIDDEN",
                "message": "You do not have permission to update this notification."
              }
            }
            """
        let forbiddenRepo = RemoteNotificationRepository(
            apiClient: APIClient(baseURL: baseURL) { request in
                let url = try #require(request.url)
                return (
                    Data(forbiddenJSON.utf8),
                    try makeNotificationHTTPResponse(url: url, statusCode: 403)
                )
            },
            tokenStore: NotificationStaticTokenStore(token: "token")
        )
        do {
            _ = try await forbiddenRepo.markNotificationRead(id: sampleNotificationID)
            Issue.record("Expected NotificationError.forbidden")
        } catch let error as NotificationError {
            #expect(
                error == .forbidden("You do not have permission to update this notification.")
            )
            #expect(error.isForbidden == true)
            #expect(error.isNetworkError == false)
            #expect(error.userMessage == "You do not have permission to update this notification.")
        }

        // 404 NOTIFICATION_NOT_FOUND
        let notFoundJSON = """
            {
              "error": {
                "code": "NOTIFICATION_NOT_FOUND",
                "message": "Notification not found."
              }
            }
            """
        let notFoundRepo = RemoteNotificationRepository(
            apiClient: APIClient(baseURL: baseURL) { request in
                let url = try #require(request.url)
                return (
                    Data(notFoundJSON.utf8),
                    try makeNotificationHTTPResponse(url: url, statusCode: 404)
                )
            },
            tokenStore: NotificationStaticTokenStore(token: "token")
        )
        do {
            _ = try await notFoundRepo.markNotificationRead(id: sampleNotificationID)
            Issue.record("Expected NotificationError.notFound")
        } catch let error as NotificationError {
            #expect(error == .notFound("Notification not found."))
            #expect(error.isNotFound == true)
            #expect(error.userMessage == "Notification not found.")
        }

        // 400 VALIDATION_ERROR
        let validationJSON = """
            {
              "error": {
                "code": "VALIDATION_ERROR",
                "message": "Limit must be an integer between 1 and 100."
              }
            }
            """
        let validationRepo = RemoteNotificationRepository(
            apiClient: APIClient(baseURL: baseURL) { request in
                let url = try #require(request.url)
                return (
                    Data(validationJSON.utf8),
                    try makeNotificationHTTPResponse(url: url, statusCode: 400)
                )
            },
            tokenStore: NotificationStaticTokenStore(token: "token")
        )
        await #expect(
            throws: NotificationError.validation("Limit must be an integer between 1 and 100.")
        ) {
            _ = try await validationRepo.fetchNotifications(limit: 200)
        }

        // 500 server error
        let serverRepo = RemoteNotificationRepository(
            apiClient: APIClient(baseURL: baseURL) { request in
                let url = try #require(request.url)
                return (Data(), try makeNotificationHTTPResponse(url: url, statusCode: 503))
            },
            tokenStore: NotificationStaticTokenStore(token: "token")
        )
        do {
            _ = try await serverRepo.fetchNotifications()
            Issue.record("Expected NotificationError.server")
        } catch let error as NotificationError {
            if case .server(let message) = error {
                #expect(message.contains("503"))
            } else {
                Issue.record("Expected .server error, got \(error)")
            }
            #expect(error.isNetworkError == false)
        }

        // Network error
        let offlineRepo = RemoteNotificationRepository(
            apiClient: APIClient(baseURL: baseURL) { _ in
                throw URLError(.cannotConnectToHost)
            },
            tokenStore: NotificationStaticTokenStore(token: "token")
        )
        do {
            _ = try await offlineRepo.fetchNotifications()
            Issue.record("Expected NotificationError.network")
        } catch let error as NotificationError {
            #expect(error.isNetworkError == true)
            #expect(error.userMessage == NotificationError.defaultNetworkMessage)
        }

        // Cancellation rethrows CancellationError without converting to network error
        let cancelledRepo = RemoteNotificationRepository(
            apiClient: APIClient(baseURL: baseURL) { _ in
                throw URLError(.cancelled)
            },
            tokenStore: NotificationStaticTokenStore(token: "token")
        )
        await #expect(throws: CancellationError.self) {
            _ = try await cancelledRepo.fetchUnreadNotificationCount()
        }

        // Malformed JSON -> invalidResponse
        let malformedRepo = RemoteNotificationRepository(
            apiClient: APIClient(baseURL: baseURL) { request in
                let url = try #require(request.url)
                return (
                    Data("{not-json".utf8),
                    try makeNotificationHTTPResponse(url: url, statusCode: 200)
                )
            },
            tokenStore: NotificationStaticTokenStore(token: "token")
        )
        await #expect(throws: NotificationError.invalidResponse) {
            _ = try await malformedRepo.fetchNotifications()
        }
    }

    @Test("APIClient rejects unsafe notification IDs before calling network")
    func rejectsUnsafeNotificationIDs() async throws {
        let baseURL = try makeNotificationBaseURL()
        let client = APIClient(baseURL: baseURL) { _ in
            Issue.record("Network should not be called for unsafe notification ID")
            throw URLError(.badURL)
        }

        await #expect(throws: NotificationError.invalidResponse) {
            _ = try await client.markNotificationRead(token: "token", id: "../read-all")
        }
        await #expect(throws: NotificationError.invalidResponse) {
            _ = try await client.markNotificationRead(token: "token", id: "abc/def")
        }
        await #expect(throws: NotificationError.invalidResponse) {
            _ = try await client.markNotificationRead(token: "token", id: "   ")
        }

        // Default fallback messages when error strings are blank.
        #expect(NotificationError.unauthorized.isUnauthorized == true)
        #expect(!NotificationError.unauthorized.userMessage.isEmpty)
        #expect(!NotificationError.forbidden("  ").userMessage.isEmpty)
        #expect(!NotificationError.notFound("").userMessage.isEmpty)
        #expect(!NotificationError.validation("").userMessage.isEmpty)
        #expect(!NotificationError.server("").userMessage.isEmpty)
        #expect(
            NotificationError.network("").userMessage == NotificationError.defaultNetworkMessage
        )
        #expect(!NotificationError.invalidResponse.userMessage.isEmpty)
    }
}
