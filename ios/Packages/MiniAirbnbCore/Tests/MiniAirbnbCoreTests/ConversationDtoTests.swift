import Foundation
import MiniAirbnbCore
import Testing

private let sampleConversationID = "55555555-5555-4555-8555-555555555555"
private let sampleListingID = "22222222-2222-4222-8222-222222222222"
private let sampleBookingID = "44444444-4444-4444-8444-444444444444"
private let sampleGuestID = "11111111-1111-4111-8111-111111111111"
private let sampleHostID = "33333333-3333-4333-8333-333333333333"
private let sampleMessageID = "66666666-6666-4666-8666-666666666666"

private func makeConversationBaseURL() throws -> URL {
    try #require(URL(string: "http://127.0.0.1:23313"))
}

private func makeConversationHTTPResponse(url: URL, statusCode: Int) throws -> HTTPURLResponse {
    try #require(
        HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )
    )
}

private struct ConversationStaticTokenStore: TokenStore, Sendable {
    private let token: String?

    init(token: String?) {
        self.token = token
    }

    func readToken() -> String? { token }
    func writeToken(_ token: String) throws {}
    func clearToken() throws {}
}

private actor CapturedConversationRequestBox {
    private(set) var request: URLRequest?

    func store(_ request: URLRequest) {
        self.request = request
    }
}

@Suite("Conversation DTOs and Validation")
struct ConversationDtoTests {
    @Test("ConversationSummary and ConversationDetailResponse decode full OpenAPI payload")
    func decodeFullConversationDetailResponse() throws {
        let json = """
            {
              "conversation": {
                "id": "55555555-5555-4555-8555-555555555555",
                "listing_id": "22222222-2222-4222-8222-222222222222",
                "booking_id": "44444444-4444-4444-8444-444444444444",
                "guest_id": "11111111-1111-4111-8111-111111111111",
                "host_id": "33333333-3333-4333-8333-333333333333",
                "viewer_role": "guest",
                "listing": {
                  "id": "22222222-2222-4222-8222-222222222222",
                  "title": "Sunny Mission Loft",
                  "property_type": "apartment",
                  "city": "San Francisco",
                  "neighborhood": "Mission District",
                  "cover_photo_url": "/uploads/listings/cover.jpg"
                },
                "booking": {
                  "id": "44444444-4444-4444-8444-444444444444",
                  "check_in": "2027-06-10",
                  "check_out": "2027-06-13",
                  "status": "confirmed"
                },
                "counterpart": {
                  "id": "33333333-3333-4333-8333-333333333333",
                  "full_name": "Jordan Host",
                  "avatar_url": "/uploads/avatars/jordan.jpg"
                },
                "last_message": {
                  "id": "66666666-6666-4666-8666-666666666666",
                  "sender_id": "33333333-3333-4333-8333-333333333333",
                  "body": "Welcome! Let me know your arrival time.",
                  "created_at": "2027-06-08T15:00:00.000Z"
                },
                "unread_count": 1,
                "last_message_at": "2027-06-08T15:00:00.000Z",
                "created_at": "2027-06-08T14:30:00.000Z"
              },
              "messages": [
                {
                  "id": "66666666-6666-4666-8666-666666666666",
                  "conversation_id": "55555555-5555-4555-8555-555555555555",
                  "sender_id": "33333333-3333-4333-8333-333333333333",
                  "body": "Welcome! Let me know your arrival time.",
                  "read_at": null,
                  "created_at": "2027-06-08T15:00:00.000Z"
                }
              ]
            }
            """

        let detail = try JSONDecoder().decode(
            ConversationDetailResponse.self,
            from: Data(json.utf8)
        )

        #expect(detail.conversation.id == sampleConversationID)
        #expect(detail.conversation.listingID == sampleListingID)
        #expect(detail.conversation.bookingID == sampleBookingID)
        #expect(detail.conversation.guestID == sampleGuestID)
        #expect(detail.conversation.hostID == sampleHostID)
        #expect(detail.conversation.viewerRole == .guest)
        #expect(detail.conversation.viewerRole.displayLabel == "As Guest")
        #expect(detail.conversation.listing.title == "Sunny Mission Loft")
        #expect(detail.conversation.booking?.id == sampleBookingID)
        #expect(detail.conversation.booking?.checkIn == "2027-06-10")
        #expect(detail.conversation.booking?.checkOut == "2027-06-13")
        #expect(detail.conversation.booking?.status == .confirmed)
        #expect(detail.conversation.counterpart.fullName == "Jordan Host")
        #expect(detail.conversation.counterpart.avatarURL == "/uploads/avatars/jordan.jpg")
        #expect(detail.conversation.lastMessage?.id == sampleMessageID)
        #expect(detail.conversation.lastMessage?.body == "Welcome! Let me know your arrival time.")
        #expect(detail.conversation.unreadCount == 1)
        #expect(detail.conversation.lastMessageAt == "2027-06-08T15:00:00.000Z")
        #expect(detail.messages.count == 1)
        #expect(detail.messages[0].readAt == nil)

        // Encoded JSON never emits private fields.
        let reencoded = try JSONEncoder().encode(detail)
        let reencodedText = try #require(String(data: reencoded, encoding: .utf8))
        #expect(!reencodedText.contains("full_address"))
        #expect(!reencodedText.contains("check_in_instructions"))
        #expect(!reencodedText.contains("email"))
        #expect(!reencodedText.contains("phone"))
    }

    @Test("ConversationSummary decodes nullable booking, last_message, avatar_url, and host role")
    func decodeMinimalNullableConversationSummary() throws {
        let json = """
            {
              "conversations": [
                {
                  "id": "55555555-5555-4555-8555-555555555555",
                  "listing_id": "22222222-2222-4222-8222-222222222222",
                  "booking_id": null,
                  "guest_id": "11111111-1111-4111-8111-111111111111",
                  "host_id": "33333333-3333-4333-8333-333333333333",
                  "viewer_role": "host",
                  "listing": {
                    "id": "22222222-2222-4222-8222-222222222222",
                    "title": "Sunny Mission Loft",
                    "property_type": "apartment",
                    "city": "San Francisco",
                    "neighborhood": "Mission District",
                    "cover_photo_url": null
                  },
                  "booking": null,
                  "counterpart": {
                    "id": "11111111-1111-4111-8111-111111111111",
                    "full_name": "Alex Guest",
                    "avatar_url": null
                  },
                  "last_message": null,
                  "unread_count": 0,
                  "last_message_at": null,
                  "created_at": "2027-06-08T14:30:00.000Z"
                }
              ]
            }
            """

        let response = try JSONDecoder().decode(
            ConversationsListResponse.self,
            from: Data(json.utf8)
        )

        #expect(response.conversations.count == 1)
        let summary = response.conversations[0]
        #expect(summary.viewerRole == .host)
        #expect(summary.viewerRole.displayLabel == "As Host")
        #expect(summary.bookingID == nil)
        #expect(summary.booking == nil)
        #expect(summary.lastMessage == nil)
        #expect(summary.lastMessageAt == nil)
        #expect(summary.counterpart.avatarURL == nil)
        #expect(summary.listing.coverPhotoURL == nil)
        #expect(summary.unreadCount == 0)
    }

    @Test("Request payloads and MarkConversationReadResponse match OpenAPI field names")
    func encodePayloadsAndDecodeReadResponse() throws {
        let listingPayload = CreateOrOpenConversationPayload(listingID: sampleListingID)
        let listingData = try JSONEncoder().encode(listingPayload)
        let listingObject = try #require(
            JSONSerialization.jsonObject(with: listingData) as? [String: String]
        )
        #expect(listingObject == ["listing_id": sampleListingID])

        let bookingPayload = CreateOrOpenConversationPayload(bookingID: sampleBookingID)
        let bookingData = try JSONEncoder().encode(bookingPayload)
        let bookingObject = try #require(
            JSONSerialization.jsonObject(with: bookingData) as? [String: String]
        )
        #expect(bookingObject == ["booking_id": sampleBookingID])

        let messageData = try JSONEncoder().encode(
            SendConversationMessagePayload(body: "Is early check-in possible?")
        )
        let messageObject = try #require(
            JSONSerialization.jsonObject(with: messageData) as? [String: String]
        )
        #expect(messageObject == ["body": "Is early check-in possible?"])

        let readJSON = """
            {
              "conversation_id": "55555555-5555-4555-8555-555555555555",
              "marked_count": 2,
              "read_at": "2027-06-08T15:10:00.000Z"
            }
            """
        let readResponse = try JSONDecoder().decode(
            MarkConversationReadResponse.self,
            from: Data(readJSON.utf8)
        )
        #expect(readResponse.conversationID == sampleConversationID)
        #expect(readResponse.markedCount == 2)
        #expect(readResponse.readAt == "2027-06-08T15:10:00.000Z")
    }

    @Test("validateMessageBody enforces empty, whitespace, NUL byte, and 2000-character bounds")
    func validateMessageBodyBoundaries() throws {
        #expect(ConversationConstraints.maxMessageBodyLength == 2_000)
        #expect(ConversationConstraints.pollIntervalSeconds == 5)
        #expect(ConversationConstraints.pollInterval == .seconds(5))

        // Empty and whitespace-only inputs fail with fieldErrors["body"].
        let emptyResult = validateMessageBody("")
        if case .failure(let error) = emptyResult {
            #expect(error.fieldErrors["body"] == "Message body cannot be empty.")
            #expect(error.displayMessage == "Message body cannot be empty.")
        } else {
            Issue.record("Expected empty message body to fail validation")
        }

        let whitespaceResult = validateMessageBody("   \n\t  ")
        if case .failure(let error) = whitespaceResult {
            #expect(error.fieldErrors["body"] == "Message body cannot be empty.")
        } else {
            Issue.record("Expected whitespace-only message body to fail validation")
        }

        // Single character and trimmed input pass.
        #expect(try validateMessageBody("a").get() == "a")
        #expect(try validateMessageBody("  Hello host! \n").get() == "Hello host!")

        // Exact 2000 characters pass; 2001 characters fail.
        let exactLimit = String(repeating: "x", count: 2_000)
        #expect(try validateMessageBody(" \(exactLimit) ").get() == exactLimit)

        let overLimit = String(repeating: "x", count: 2_001)
        if case .failure(let error) = validateMessageBody(overLimit) {
            #expect(error.fieldErrors["body"] == "Message body must be at most 2000 characters.")
        } else {
            Issue.record("Expected 2001-character message body to fail validation")
        }

        // NUL byte is rejected even when embedded inside otherwise valid text.
        if case .failure(let error) = validateMessageBody("Hello\0world") {
            #expect(error.fieldErrors["body"] == "Message body contains invalid characters.")
        } else {
            Issue.record("Expected NUL-byte message body to fail validation")
        }

        // Validation displayMessage falls back to non-body field errors when message is empty.
        let fieldFallback = ConversationError.validation(
            fieldErrors: ["listing_id": "Listing ID does not match the specified booking."],
            message: ""
        )
        #expect(
            fieldFallback.displayMessage == "Listing ID does not match the specified booking."
        )
        let genericFallback = ConversationError.validation(fieldErrors: [:], message: "  ")
        #expect(genericFallback.displayMessage == "Please check your input and try again.")
    }
}

@Suite("Conversation APIClient and RemoteConversationRepository")
struct ConversationAPIClientTests {
    private static let sampleConversationSummaryJSON = """
        {
          "id": "55555555-5555-4555-8555-555555555555",
          "listing_id": "22222222-2222-4222-8222-222222222222",
          "booking_id": "44444444-4444-4444-8444-444444444444",
          "guest_id": "11111111-1111-4111-8111-111111111111",
          "host_id": "33333333-3333-4333-8333-333333333333",
          "viewer_role": "guest",
          "listing": {
            "id": "22222222-2222-4222-8222-222222222222",
            "title": "Sunny Mission Loft",
            "property_type": "apartment",
            "city": "San Francisco",
            "neighborhood": "Mission District",
            "cover_photo_url": "/uploads/listings/cover.jpg"
          },
          "booking": {
            "id": "44444444-4444-4444-8444-444444444444",
            "check_in": "2027-06-10",
            "check_out": "2027-06-13",
            "status": "pending"
          },
          "counterpart": {
            "id": "33333333-3333-4333-8333-333333333333",
            "full_name": "Jordan Host",
            "avatar_url": "/uploads/avatars/jordan.jpg"
          },
          "last_message": null,
          "unread_count": 0,
          "last_message_at": null,
          "created_at": "2027-06-08T14:30:00.000Z"
        }
        """

    @Test("createOrOpenConversation accepts both 201 Created and 200 OK with Bearer auth")
    func createOrOpenConversationAccepts200And201() async throws {
        let baseURL = try makeConversationBaseURL()
        let responseBody = Data(
            "{\"conversation\":\(Self.sampleConversationSummaryJSON)}".utf8
        )

        for statusCode in [201, 200] {
            let captured = CapturedConversationRequestBox()
            let client = APIClient(baseURL: baseURL) { request in
                await captured.store(request)
                let url = try #require(request.url)
                let response = try makeConversationHTTPResponse(url: url, statusCode: statusCode)
                return (responseBody, response)
            }
            let repo = RemoteConversationRepository(
                apiClient: client,
                tokenStore: ConversationStaticTokenStore(token: "guest-token")
            )

            let conversation = try await repo.createOrOpenConversation(listingID: sampleListingID)
            #expect(conversation.id == sampleConversationID)

            let request = try #require(await captured.request)
            #expect(request.httpMethod == "POST")
            #expect(request.url?.path == "/api/v1/conversations")
            #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer guest-token")
            #expect(request.httpShouldHandleCookies == false)
            #expect(request.cachePolicy == .reloadIgnoringLocalCacheData)

            let sentBody = try #require(request.httpBody)
            let sentPayload = try JSONDecoder().decode(
                CreateOrOpenConversationPayload.self,
                from: sentBody
            )
            #expect(sentPayload == CreateOrOpenConversationPayload(listingID: sampleListingID))
        }
    }

    @Test("fetchConversations, detail, sendMessage, and markConversationRead hit expected routes")
    func conversationEndpointsSendExpectedRequests() async throws {
        let baseURL = try makeConversationBaseURL()

        // GET /api/v1/conversations
        let listCaptured = CapturedConversationRequestBox()
        let listClient = APIClient(baseURL: baseURL) { request in
            await listCaptured.store(request)
            let url = try #require(request.url)
            let body = Data(
                "{\"conversations\":[\(Self.sampleConversationSummaryJSON)]}".utf8
            )
            return (body, try makeConversationHTTPResponse(url: url, statusCode: 200))
        }
        let listRepo = RemoteConversationRepository(
            apiClient: listClient,
            tokenStore: ConversationStaticTokenStore(token: "session-token")
        )
        let conversations = try await listRepo.fetchConversations()
        #expect(conversations.count == 1)
        #expect(await listCaptured.request?.httpMethod == "GET")
        #expect(await listCaptured.request?.url?.path == "/api/v1/conversations")
        #expect(
            listRepo.resolveMediaURL(path: conversations[0].listing.coverPhotoURL)?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/cover.jpg"
        )

        // GET /api/v1/conversations/{id}
        let detailCaptured = CapturedConversationRequestBox()
        let detailClient = APIClient(baseURL: baseURL) { request in
            await detailCaptured.store(request)
            let url = try #require(request.url)
            let body = Data(
                "{\"conversation\":\(Self.sampleConversationSummaryJSON),\"messages\":[]}".utf8
            )
            return (body, try makeConversationHTTPResponse(url: url, statusCode: 200))
        }
        let detailRepo = RemoteConversationRepository(
            apiClient: detailClient,
            tokenStore: ConversationStaticTokenStore(token: "session-token")
        )
        let detail = try await detailRepo.fetchConversationDetail(id: sampleConversationID)
        #expect(detail.conversation.id == sampleConversationID)
        #expect(detail.messages.isEmpty)
        #expect(await detailCaptured.request?.httpMethod == "GET")
        #expect(
            await detailCaptured.request?.url?.path
                == "/api/v1/conversations/\(sampleConversationID)"
        )

        // POST /api/v1/conversations/{id}/messages (201)
        let sendCaptured = CapturedConversationRequestBox()
        let sendClient = APIClient(baseURL: baseURL) { request in
            await sendCaptured.store(request)
            let url = try #require(request.url)
            let messageJSON = """
                {
                  "id": "66666666-6666-4666-8666-666666666666",
                  "conversation_id": "55555555-5555-4555-8555-555555555555",
                  "sender_id": "11111111-1111-4111-8111-111111111111",
                  "body": "Hi Jordan!",
                  "read_at": null,
                  "created_at": "2027-06-08T15:05:00.000Z"
                }
                """
            let body = Data(
                "{\"message\":\(messageJSON),\"conversation\":\(Self.sampleConversationSummaryJSON)}"
                    .utf8
            )
            return (body, try makeConversationHTTPResponse(url: url, statusCode: 201))
        }
        let sendRepo = RemoteConversationRepository(
            apiClient: sendClient,
            tokenStore: ConversationStaticTokenStore(token: "session-token")
        )
        let sent = try await sendRepo.sendMessage(
            conversationID: sampleConversationID,
            body: "Hi Jordan!"
        )
        #expect(sent.message.id == sampleMessageID)
        #expect(sent.message.body == "Hi Jordan!")
        #expect(await sendCaptured.request?.httpMethod == "POST")
        #expect(
            await sendCaptured.request?.url?.path
                == "/api/v1/conversations/\(sampleConversationID)/messages"
        )

        // POST /api/v1/conversations/{id}/read (200)
        let readCaptured = CapturedConversationRequestBox()
        let readClient = APIClient(baseURL: baseURL) { request in
            await readCaptured.store(request)
            let url = try #require(request.url)
            let body = Data(
                """
                {
                  "conversation_id": "55555555-5555-4555-8555-555555555555",
                  "marked_count": 1,
                  "read_at": "2027-06-08T15:06:00.000Z"
                }
                """.utf8
            )
            return (body, try makeConversationHTTPResponse(url: url, statusCode: 200))
        }
        let readRepo = RemoteConversationRepository(
            apiClient: readClient,
            tokenStore: ConversationStaticTokenStore(token: "session-token")
        )
        let readResult = try await readRepo.markConversationRead(
            conversationID: sampleConversationID
        )
        #expect(readResult.conversationID == sampleConversationID)
        #expect(readResult.markedCount == 1)
        #expect(await readCaptured.request?.httpMethod == "POST")
        #expect(
            await readCaptured.request?.url?.path
                == "/api/v1/conversations/\(sampleConversationID)/read"
        )
    }

    @Test("APIClient maps 403, 400 validation/api, 404, 401, network, and cancellation errors")
    func conversationApiMapsErrorsAccurately() async throws {
        let baseURL = try makeConversationBaseURL()

        // 403 FORBIDDEN
        let forbiddenJSON = """
            {
              "error": {
                "code": "FORBIDDEN",
                "message": "You do not have access to this conversation."
              }
            }
            """
        let forbiddenClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(forbiddenJSON.utf8),
                try makeConversationHTTPResponse(url: url, statusCode: 403)
            )
        }
        await #expect(
            throws: ConversationError.forbidden("You do not have access to this conversation.")
        ) {
            _ = try await forbiddenClient.fetchConversationDetail(
                bearerToken: "token",
                id: sampleConversationID
            )
        }

        // 403 SELF_CONVERSATION_NOT_ALLOWED
        let selfConversationJSON = """
            {
              "error": {
                "code": "SELF_CONVERSATION_NOT_ALLOWED",
                "message": "You cannot start a conversation with yourself on your own listing."
              }
            }
            """
        let selfConversationClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(selfConversationJSON.utf8),
                try makeConversationHTTPResponse(url: url, statusCode: 403)
            )
        }
        await #expect(
            throws: ConversationError.forbidden(
                "You cannot start a conversation with yourself on your own listing."
            )
        ) {
            _ = try await selfConversationClient.createOrOpenConversation(
                bearerToken: "token",
                payload: CreateOrOpenConversationPayload(listingID: sampleListingID)
            )
        }

        // 400 VALIDATION_ERROR with fieldErrors["body"]
        let validationJSON = """
            {
              "error": {
                "code": "VALIDATION_ERROR",
                "message": "Message body must be at most 2000 characters.",
                "details": {
                  "field": "body",
                  "issues": [
                    {
                      "path": "body",
                      "message": "Message body must be at most 2000 characters."
                    }
                  ]
                }
              }
            }
            """
        let validationClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(validationJSON.utf8),
                try makeConversationHTTPResponse(url: url, statusCode: 400)
            )
        }
        do {
            _ = try await validationClient.sendConversationMessage(
                bearerToken: "token",
                conversationID: sampleConversationID,
                payload: SendConversationMessagePayload(body: "too long")
            )
            Issue.record("Expected ConversationError.validation")
        } catch let error as ConversationError {
            #expect(
                error
                    == .validation(
                        fieldErrors: ["body": "Message body must be at most 2000 characters."],
                        message: "Message body must be at most 2000 characters."
                    )
            )
            #expect(error.fieldErrors["body"] == "Message body must be at most 2000 characters.")
            #expect(error.isNetworkError == false)
        }

        // 400 LISTING_NOT_MESSAGEABLE -> .api
        let unmessageableJSON = """
            {
              "error": {
                "code": "LISTING_NOT_MESSAGEABLE",
                "message": "Only published listings can start a new conversation."
              }
            }
            """
        let unmessageableClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(unmessageableJSON.utf8),
                try makeConversationHTTPResponse(url: url, statusCode: 400)
            )
        }
        await #expect(
            throws: ConversationError.api(
                code: "LISTING_NOT_MESSAGEABLE",
                message: "Only published listings can start a new conversation."
            )
        ) {
            _ = try await unmessageableClient.createOrOpenConversation(
                bearerToken: "token",
                payload: CreateOrOpenConversationPayload(listingID: sampleListingID)
            )
        }

        // 404 CONVERSATION_NOT_FOUND
        let notFoundJSON = """
            {
              "error": {
                "code": "CONVERSATION_NOT_FOUND",
                "message": "Conversation not found."
              }
            }
            """
        let notFoundClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(notFoundJSON.utf8),
                try makeConversationHTTPResponse(url: url, statusCode: 404)
            )
        }
        await #expect(throws: ConversationError.notFound("Conversation not found.")) {
            _ = try await notFoundClient.fetchConversationDetail(
                bearerToken: "token",
                id: sampleConversationID
            )
        }

        // 401 UNAUTHORIZED (server + missing token in repository)
        let unauthorizedClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (Data(), try makeConversationHTTPResponse(url: url, statusCode: 401))
        }
        await #expect(throws: ConversationError.unauthorized) {
            _ = try await unauthorizedClient.fetchConversations(bearerToken: "expired")
        }

        let missingTokenRepo = RemoteConversationRepository(
            apiClient: unauthorizedClient,
            tokenStore: ConversationStaticTokenStore(token: nil)
        )
        await #expect(throws: ConversationError.unauthorized) {
            _ = try await missingTokenRepo.fetchConversations()
        }

        // Network error -> ConversationError.network
        let offlineClient = APIClient(baseURL: baseURL) { _ in
            throw URLError(.cannotConnectToHost)
        }
        do {
            _ = try await offlineClient.fetchConversations(bearerToken: "token")
            Issue.record("Expected ConversationError.network")
        } catch let error as ConversationError {
            #expect(error.isNetworkError == true)
            #expect(error.displayMessage == ConversationError.defaultNetworkMessage)
        }

        // Cancellation rethrows CancellationError without mapping to network error.
        let cancelledClient = APIClient(baseURL: baseURL) { _ in
            throw URLError(.cancelled)
        }
        await #expect(throws: CancellationError.self) {
            _ = try await cancelledClient.fetchConversations(bearerToken: "token")
        }
    }

    @Test("APIClient rejects unsafe conversation IDs before hitting network")
    func rejectsUnsafeConversationIDs() async throws {
        let baseURL = try makeConversationBaseURL()
        let client = APIClient(baseURL: baseURL) { _ in
            Issue.record("Network should not be called for unsafe conversation ID")
            throw URLError(.badURL)
        }

        await #expect(throws: ConversationError.invalidResponse) {
            _ = try await client.fetchConversationDetail(bearerToken: "token", id: "../bookings")
        }
        await #expect(throws: ConversationError.invalidResponse) {
            _ = try await client.sendConversationMessage(
                bearerToken: "token",
                conversationID: "abc/def",
                payload: SendConversationMessagePayload(body: "Hi")
            )
        }
        await #expect(throws: ConversationError.invalidResponse) {
            _ = try await client.markConversationRead(bearerToken: "token", conversationID: "   ")
        }

        let repo = RemoteConversationRepository(
            apiClient: client,
            tokenStore: ConversationStaticTokenStore(token: "token")
        )
        await #expect(
            throws: ConversationError.validation(
                fieldErrors: [:],
                message: "Either listing_id or booking_id is required."
            )
        ) {
            _ = try await repo.createOrOpenConversation(listingID: "  ", bookingID: nil)
        }
    }
}
