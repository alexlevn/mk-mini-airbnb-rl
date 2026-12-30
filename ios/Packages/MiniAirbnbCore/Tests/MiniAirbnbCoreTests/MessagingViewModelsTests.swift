import Foundation
import MiniAirbnbCore
import Testing

private let sampleChatConversationID = "55555555-5555-4555-8555-555555555555"
private let sampleSecondConversationID = "55555555-5555-4555-8555-555555555556"
private let sampleChatListingID = "22222222-2222-4222-8222-222222222222"
private let sampleChatBookingID = "44444444-4444-4444-8444-444444444444"
private let sampleChatGuestID = "11111111-1111-4111-8111-111111111111"
private let sampleChatHostID = "33333333-3333-4333-8333-333333333333"

private func makeMessagingBaseURL() throws -> URL {
    try #require(URL(string: "http://127.0.0.1:23313"))
}

private func makeSampleListingSummary(
    id: String = sampleChatListingID,
    title: String = "Sunny Mission Loft"
) -> BookingListingSummary {
    BookingListingSummary(
        id: id,
        title: title,
        propertyType: .apartment,
        city: "San Francisco",
        neighborhood: "Mission District",
        coverPhotoURL: "/uploads/listings/cover.jpg"
    )
}

private func makeSampleConversationSummary(
    id: String = sampleChatConversationID,
    viewerRole: ConversationRole = .guest,
    counterpartName: String = "Jordan Host",
    lastMessage: ConversationLastMessage? = nil,
    unreadCount: Int = 0,
    lastMessageAt: String? = nil,
    createdAt: String = "2027-06-08T14:00:00.000Z"
) -> ConversationSummary {
    ConversationSummary(
        id: id,
        listingID: sampleChatListingID,
        bookingID: sampleChatBookingID,
        guestID: sampleChatGuestID,
        hostID: sampleChatHostID,
        viewerRole: viewerRole,
        listing: makeSampleListingSummary(),
        booking: ConversationBookingSummary(
            id: sampleChatBookingID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            status: .confirmed
        ),
        counterpart: ConversationParticipant(
            id: viewerRole == .guest ? sampleChatHostID : sampleChatGuestID,
            fullName: counterpartName,
            avatarURL: "/uploads/avatars/counterpart.jpg"
        ),
        lastMessage: lastMessage,
        unreadCount: unreadCount,
        lastMessageAt: lastMessageAt,
        createdAt: createdAt
    )
}

private func makeSampleMessage(
    id: String,
    conversationID: String = sampleChatConversationID,
    senderID: String,
    body: String,
    readAt: String? = nil,
    createdAt: String
) -> ConversationMessage {
    ConversationMessage(
        id: id,
        conversationID: conversationID,
        senderID: senderID,
        body: body,
        readAt: readAt,
        createdAt: createdAt
    )
}

// Deterministic sleep gate for polling loop tests without wall-clock delays.
private actor PollingGate {
    private var nextID = 0
    private var sleepers: [Int: CheckedContinuation<Void, Error>] = [:]
    private var cancelledIDs: Set<Int> = []
    private var sleepRequests: [Duration] = []
    private var sleepWaiters: [(targetCount: Int, continuation: CheckedContinuation<Void, Never>)] =
        []

    var recordedIntervals: [Duration] { sleepRequests }

    func sleep(for duration: Duration) async throws {
        try Task.checkCancellation()
        nextID += 1
        let id = nextID

        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                registerSleeper(
                    id: id,
                    duration: duration,
                    continuation: continuation
                )
            }
        } onCancel: {
            Task {
                await self.cancelSleeper(id: id)
            }
        }
    }

    func waitUntilSleepCount(_ target: Int) async {
        if sleepRequests.count >= target {
            return
        }
        await withCheckedContinuation { continuation in
            registerSleepWaiter(target: target, continuation: continuation)
        }
    }

    func advanceOneTick() {
        guard let nextKey = sleepers.keys.min(),
            let continuation = sleepers.removeValue(forKey: nextKey)
        else {
            return
        }
        continuation.resume()
    }

    private func registerSleeper(
        id: Int,
        duration: Duration,
        continuation: CheckedContinuation<Void, Error>
    ) {
        sleepRequests.append(duration)
        if cancelledIDs.remove(id) != nil {
            continuation.resume(throwing: CancellationError())
        } else {
            sleepers[id] = continuation
        }
        notifySleepWaiters()
    }

    private func registerSleepWaiter(
        target: Int,
        continuation: CheckedContinuation<Void, Never>
    ) {
        if sleepRequests.count >= target {
            continuation.resume()
        } else {
            sleepWaiters.append((targetCount: target, continuation: continuation))
        }
    }

    private func cancelSleeper(id: Int) {
        if let continuation = sleepers.removeValue(forKey: id) {
            continuation.resume(throwing: CancellationError())
        } else {
            cancelledIDs.insert(id)
        }
    }

    private func notifySleepWaiters() {
        var remaining: [(targetCount: Int, continuation: CheckedContinuation<Void, Never>)] = []
        for waiter in sleepWaiters {
            if sleepRequests.count >= waiter.targetCount {
                waiter.continuation.resume()
            } else {
                remaining.append(waiter)
            }
        }
        sleepWaiters = remaining
    }
}

private actor FakeConversationRepository: ConversationRepository {
    nonisolated let apiBaseURL: URL

    var listResponses: [Result<[ConversationSummary], Error>] = []
    var detailResponses: [Result<ConversationDetailResponse, Error>] = []
    var sendResponses: [Result<SendConversationMessageResponse, Error>] = []
    var markReadResponses: [Result<MarkConversationReadResponse, Error>] = []

    var detailHandler: (@Sendable (String) async throws -> ConversationDetailResponse)?
    var sendHandler: (@Sendable (String, String) async throws -> SendConversationMessageResponse)?

    private(set) var listCallCount = 0
    private(set) var detailCalls: [String] = []
    private(set) var sendCalls: [(conversationID: String, body: String)] = []
    private(set) var markReadCalls: [String] = []

    init(baseURL: URL) {
        self.apiBaseURL = baseURL
    }

    nonisolated func resolveMediaURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return APIClient(baseURL: apiBaseURL).resolveMediaURL(path: path)
    }

    func createOrOpenConversation(
        listingID: String?,
        bookingID: String?
    ) async throws -> ConversationSummary {
        throw ConversationError.invalidResponse
    }

    func fetchConversations() async throws -> [ConversationSummary] {
        listCallCount += 1
        guard !listResponses.isEmpty else {
            throw ConversationError.invalidResponse
        }
        return try listResponses.removeFirst().get()
    }

    func fetchConversationDetail(id: String) async throws -> ConversationDetailResponse {
        detailCalls.append(id)
        if let detailHandler {
            return try await detailHandler(id)
        }
        guard !detailResponses.isEmpty else {
            throw ConversationError.invalidResponse
        }
        return try detailResponses.removeFirst().get()
    }

    func sendMessage(
        conversationID: String,
        body: String
    ) async throws -> SendConversationMessageResponse {
        sendCalls.append((conversationID: conversationID, body: body))
        if let sendHandler {
            return try await sendHandler(conversationID, body)
        }
        guard !sendResponses.isEmpty else {
            throw ConversationError.invalidResponse
        }
        return try sendResponses.removeFirst().get()
    }

    func markConversationRead(
        conversationID: String
    ) async throws -> MarkConversationReadResponse {
        markReadCalls.append(conversationID)
        guard !markReadResponses.isEmpty else {
            throw ConversationError.invalidResponse
        }
        return try markReadResponses.removeFirst().get()
    }

    func enqueueList(_ result: Result<[ConversationSummary], Error>) {
        listResponses.append(result)
    }

    func enqueueDetail(_ result: Result<ConversationDetailResponse, Error>) {
        detailResponses.append(result)
    }

    func enqueueSend(_ result: Result<SendConversationMessageResponse, Error>) {
        sendResponses.append(result)
    }

    func enqueueMarkRead(_ result: Result<MarkConversationReadResponse, Error>) {
        markReadResponses.append(result)
    }

    func setDetailHandler(
        _ handler: (@Sendable (String) async throws -> ConversationDetailResponse)?
    ) {
        detailHandler = handler
    }

    func setSendHandler(
        _ handler: (@Sendable (String, String) async throws -> SendConversationMessageResponse)?
    ) {
        sendHandler = handler
    }
}

@Suite("InboxViewModel")
@MainActor
struct InboxViewModelTests {
    @Test("Loads initial conversations once, resolves media URLs, and marks read locally")
    func initialLoadAndMarkLocallyRead() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let older = makeSampleConversationSummary(
            id: sampleChatConversationID,
            unreadCount: 2,
            lastMessageAt: "2027-06-08T15:00:00.000Z",
            createdAt: "2027-06-08T14:00:00.000Z"
        )
        let newer = makeSampleConversationSummary(
            id: sampleSecondConversationID,
            viewerRole: .host,
            counterpartName: "Alex Guest",
            unreadCount: 1,
            lastMessageAt: "2027-06-08T16:00:00.000Z",
            createdAt: "2027-06-08T14:30:00.000Z"
        )
        await repo.enqueueList(.success([older, newer]))

        let viewModel = InboxViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.isLoading == false)
        #expect(viewModel.bannerError == nil)
        #expect(
            viewModel.conversations.map(\.id) == [
                sampleSecondConversationID, sampleChatConversationID,
            ])
        #expect(await repo.listCallCount == 1)

        // Subsequent initial load is ignored once loaded.
        await viewModel.loadInitialIfNeeded()
        #expect(await repo.listCallCount == 1)

        viewModel.markLocallyRead(conversationID: sampleChatConversationID)
        #expect(viewModel.conversations[1].unreadCount == 0)
        #expect(viewModel.conversations[0].unreadCount == 1)

        #expect(
            viewModel.resolveMediaURL(path: "/uploads/listings/cover.jpg")?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/cover.jpg"
        )
        #expect(viewModel.resolveMediaURL(path: nil) == nil)
    }

    @Test(
        "Upsert inserts and updates conversations sorted by lastMessageAt or createdAt descending")
    func upsertSortsByMostRecentActivity() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let first = makeSampleConversationSummary(
            id: "conv-a",
            lastMessageAt: "2027-06-08T15:00:00.000Z",
            createdAt: "2027-06-08T12:00:00.000Z"
        )
        let second = makeSampleConversationSummary(
            id: "conv-b",
            lastMessageAt: nil,
            createdAt: "2027-06-08T16:00:00.000Z"
        )
        await repo.enqueueList(.success([first, second]))

        let viewModel = InboxViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.conversations.map(\.id) == ["conv-b", "conv-a"])

        // New message moves conv-a to the top.
        let updatedFirst = makeSampleConversationSummary(
            id: "conv-a",
            lastMessage: ConversationLastMessage(
                id: "msg-1",
                senderID: sampleChatGuestID,
                body: "Just landed!",
                createdAt: "2027-06-08T17:00:00.000Z"
            ),
            lastMessageAt: "2027-06-08T17:00:00.000Z",
            createdAt: "2027-06-08T12:00:00.000Z"
        )
        viewModel.upsert(updatedFirst)
        #expect(viewModel.conversations.map(\.id) == ["conv-a", "conv-b"])
        #expect(viewModel.conversations[0].lastMessage?.body == "Just landed!")

        // Inserting a brand-new conversation with the latest timestamp puts it first.
        let newest = makeSampleConversationSummary(
            id: "conv-c",
            lastMessageAt: nil,
            createdAt: "2027-06-08T18:00:00.000Z"
        )
        viewModel.upsert(newest)
        #expect(viewModel.conversations.map(\.id) == ["conv-c", "conv-a", "conv-b"])
    }

    @Test("Background network error preserves loaded conversations and retry recovers cleanly")
    func networkErrorKeepsListAndRetrySucceeds() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let existing = makeSampleConversationSummary(
            id: sampleChatConversationID,
            lastMessageAt: "2027-06-08T15:00:00.000Z"
        )
        let recovered = makeSampleConversationSummary(
            id: sampleChatConversationID,
            unreadCount: 1,
            lastMessageAt: "2027-06-08T15:30:00.000Z"
        )
        await repo.enqueueList(.success([existing]))
        await repo.enqueueList(.failure(ConversationError.network("")))
        await repo.enqueueList(.success([recovered]))

        let viewModel = InboxViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.conversations == [existing])

        await viewModel.pollOnce()
        #expect(viewModel.conversations == [existing])
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)
        #expect(viewModel.bannerError == ConversationError.defaultNetworkMessage)

        await viewModel.retry()
        #expect(viewModel.conversations == [recovered])
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)
    }

    @Test("Polling loop fetches new conversations on tick and stops cleanly on task cancellation")
    func pollingLoopUpdatesAndStopsCleanlyOnCancel() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let gate = PollingGate()
        let first = makeSampleConversationSummary(
            id: sampleChatConversationID,
            lastMessageAt: "2027-06-08T15:00:00.000Z"
        )
        let second = makeSampleConversationSummary(
            id: sampleSecondConversationID,
            viewerRole: .host,
            counterpartName: "Alex Guest",
            unreadCount: 1,
            lastMessageAt: "2027-06-08T15:05:00.000Z"
        )
        await repo.enqueueList(.success([first]))
        await repo.enqueueList(.success([second, first]))

        let viewModel = InboxViewModel(
            repository: repo,
            sleep: { duration in try await gate.sleep(for: duration) }
        )
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.conversations.map(\.id) == [sampleChatConversationID])

        let pollingTask = Task {
            await viewModel.runPollingLoop()
        }

        await gate.waitUntilSleepCount(1)
        #expect(await gate.recordedIntervals == [.seconds(5)])

        await gate.advanceOneTick()
        await gate.waitUntilSleepCount(2)

        #expect(
            viewModel.conversations.map(\.id) == [
                sampleSecondConversationID, sampleChatConversationID,
            ])
        #expect(await repo.listCallCount == 2)

        // Cancelling the polling task exits silently with no extra repository calls.
        pollingTask.cancel()
        await pollingTask.value

        #expect(await repo.listCallCount == 2)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
    }
}

@Suite("ChatViewModel")
@MainActor
struct ChatViewModelTests {
    @Test(
        "Loads detail, auto marks counterpart messages read, and skips markRead when unreadCount is 0"
    )
    func loadDetailAutoMarkReadAndNoOpWhenRead() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let unreadSummary = makeSampleConversationSummary(
            unreadCount: 1,
            lastMessageAt: "2027-06-08T15:00:00.000Z"
        )
        let hostMessage = makeSampleMessage(
            id: "msg-host-1",
            senderID: sampleChatHostID,
            body: "Welcome! Check-in is at 3 PM.",
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        await repo.enqueueDetail(
            .success(
                ConversationDetailResponse(conversation: unreadSummary, messages: [hostMessage]))
        )
        await repo.enqueueMarkRead(
            .success(
                MarkConversationReadResponse(
                    conversationID: sampleChatConversationID,
                    markedCount: 1,
                    readAt: "2027-06-08T15:01:00.000Z"
                )
            )
        )

        var updatedSummaries: [ConversationSummary] = []
        let viewModel = ChatViewModel(
            conversationID: sampleChatConversationID,
            currentUserID: sampleChatGuestID,
            repository: repo,
            onConversationUpdated: { summary in
                updatedSummaries.append(summary)
            }
        )

        await viewModel.loadInitialIfNeeded()

        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.conversation?.unreadCount == 0)
        #expect(viewModel.messages.count == 1)
        #expect(viewModel.messages[0].readAt == "2027-06-08T15:01:00.000Z")
        #expect(await repo.markReadCalls == [sampleChatConversationID])
        #expect(updatedSummaries.last?.unreadCount == 0)

        // When unreadCount is 0 and only the current user's own message is unread, markRead is not called.
        let readSummary = makeSampleConversationSummary(
            unreadCount: 0,
            lastMessageAt: "2027-06-08T15:02:00.000Z"
        )
        let ownUnreadMessage = makeSampleMessage(
            id: "msg-guest-1",
            senderID: sampleChatGuestID,
            body: "Sounds great, thank you!",
            readAt: nil,
            createdAt: "2027-06-08T15:02:00.000Z"
        )
        let alreadyReadHostMessage = makeSampleMessage(
            id: "msg-host-1",
            senderID: sampleChatHostID,
            body: "Welcome! Check-in is at 3 PM.",
            readAt: "2027-06-08T15:01:00.000Z",
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        await repo.enqueueDetail(
            .success(
                ConversationDetailResponse(
                    conversation: readSummary,
                    messages: [alreadyReadHostMessage, ownUnreadMessage]
                )
            )
        )

        await viewModel.refresh()
        #expect(await repo.markReadCalls.count == 1)
        #expect(viewModel.messages.map(\.id) == ["msg-host-1", "msg-guest-1"])
    }

    @Test(
        "Rejects empty, whitespace, NUL-byte, and over-2000-character drafts without calling repo")
    func validatesMessageBodyBeforeCallingRepo() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let viewModel = ChatViewModel(
            conversationID: sampleChatConversationID,
            currentUserID: sampleChatGuestID,
            repository: repo
        )

        viewModel.draftBody = "   \n  "
        await viewModel.sendMessage()
        #expect(viewModel.validationError == "Message body cannot be empty.")
        #expect(await repo.sendCalls.isEmpty)

        viewModel.draftBody = "Hello\0world"
        await viewModel.sendMessage()
        #expect(viewModel.validationError == "Message body contains invalid characters.")
        #expect(await repo.sendCalls.isEmpty)

        viewModel.draftBody = String(repeating: "a", count: 2_001)
        await viewModel.sendMessage()
        #expect(viewModel.validationError == "Message body must be at most 2000 characters.")
        #expect(await repo.sendCalls.isEmpty)
        #expect(viewModel.canRetry == false)
    }

    @Test(
        "Sends valid message, appends to thread, clears draft, and notifies onConversationUpdated")
    func sendMessageSucceedsAndNotifies() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let sentMessage = makeSampleMessage(
            id: "msg-guest-1",
            senderID: sampleChatGuestID,
            body: "Is parking included?",
            readAt: nil,
            createdAt: "2027-06-08T15:05:00.000Z"
        )
        let updatedConversation = makeSampleConversationSummary(
            lastMessage: ConversationLastMessage(
                id: sentMessage.id,
                senderID: sentMessage.senderID,
                body: sentMessage.body,
                createdAt: sentMessage.createdAt
            ),
            unreadCount: 0,
            lastMessageAt: sentMessage.createdAt
        )
        await repo.enqueueSend(
            .success(
                SendConversationMessageResponse(
                    message: sentMessage,
                    conversation: updatedConversation
                )
            )
        )

        var notifiedSummary: ConversationSummary?
        let viewModel = ChatViewModel(
            conversationID: sampleChatConversationID,
            currentUserID: sampleChatGuestID,
            repository: repo,
            onConversationUpdated: { summary in
                notifiedSummary = summary
            }
        )

        viewModel.draftBody = "  Is parking included?  "
        await viewModel.sendMessage()

        #expect(viewModel.draftBody.isEmpty)
        #expect(viewModel.validationError == nil)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isSending == false)
        #expect(viewModel.messages == [sentMessage])
        #expect(viewModel.conversation == updatedConversation)
        #expect(notifiedSummary == updatedConversation)

        let calls = await repo.sendCalls
        #expect(calls.count == 1)
        #expect(calls[0].conversationID == sampleChatConversationID)
        #expect(calls[0].body == "Is parking included?")
    }

    @Test(
        "Preserves draft on network error and retries sending successfully even after a background poll"
    )
    func sendNetworkErrorPreservesDraftAndRetrySucceeds() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let initialSummary = makeSampleConversationSummary(unreadCount: 0)
        let sentMessage = makeSampleMessage(
            id: "msg-guest-retry",
            senderID: sampleChatGuestID,
            body: "Checking on Wi-Fi speed.",
            readAt: nil,
            createdAt: "2027-06-08T15:10:00.000Z"
        )
        let updatedSummary = makeSampleConversationSummary(
            lastMessage: ConversationLastMessage(
                id: sentMessage.id,
                senderID: sentMessage.senderID,
                body: sentMessage.body,
                createdAt: sentMessage.createdAt
            ),
            unreadCount: 0,
            lastMessageAt: sentMessage.createdAt
        )
        await repo.enqueueDetail(
            .success(ConversationDetailResponse(conversation: initialSummary, messages: []))
        )
        await repo.enqueueSend(.failure(ConversationError.network("")))
        await repo.enqueueDetail(
            .success(ConversationDetailResponse(conversation: initialSummary, messages: []))
        )
        await repo.enqueueSend(
            .success(
                SendConversationMessageResponse(
                    message: sentMessage,
                    conversation: updatedSummary
                )
            )
        )

        let viewModel = ChatViewModel(
            conversationID: sampleChatConversationID,
            currentUserID: sampleChatGuestID,
            repository: repo
        )
        await viewModel.loadInitialIfNeeded()

        viewModel.draftBody = "Checking on Wi-Fi speed."
        await viewModel.sendMessage()

        #expect(viewModel.draftBody == "Checking on Wi-Fi speed.")
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)
        #expect(viewModel.bannerError == ConversationError.defaultNetworkMessage)

        // A background poll must not wipe the pending send-retry banner or action.
        await viewModel.pollOnce()
        #expect(viewModel.canRetry == true)
        #expect(viewModel.draftBody == "Checking on Wi-Fi speed.")

        await viewModel.retry()
        #expect(viewModel.draftBody.isEmpty)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)
        #expect(viewModel.messages == [sentMessage])
        #expect(await repo.sendCalls.count == 2)
    }

    @Test("403 forbidden sets isForbidden, disables retry, and stops polling loop")
    func forbiddenSetsFlagAndStopsPolling() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let gate = PollingGate()
        await repo.enqueueDetail(
            .failure(ConversationError.forbidden("You do not have access to this conversation."))
        )

        let viewModel = ChatViewModel(
            conversationID: sampleChatConversationID,
            currentUserID: sampleChatGuestID,
            repository: repo,
            sleep: { duration in try await gate.sleep(for: duration) }
        )

        let pollingTask = Task {
            await viewModel.runPollingLoop()
        }

        await gate.waitUntilSleepCount(1)
        await gate.advanceOneTick()
        await pollingTask.value

        #expect(viewModel.isForbidden == true)
        #expect(viewModel.isNotFound == false)
        #expect(viewModel.canRetry == false)
        #expect(viewModel.bannerError == "You do not have access to this conversation.")
        #expect(await repo.detailCalls.count == 1)
        #expect(await gate.recordedIntervals.count == 1)
    }

    @Test("Polling loop receives counterpart reply, marks read automatically, and cancels cleanly")
    func pollingLoopReceivesReplyMarksReadAndCancelsCleanly() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let gate = PollingGate()

        let initialSummary = makeSampleConversationSummary(
            unreadCount: 0,
            lastMessageAt: "2027-06-08T15:00:00.000Z"
        )
        let guestMessage = makeSampleMessage(
            id: "msg-1",
            senderID: sampleChatGuestID,
            body: "Hi, is the loft quiet at night?",
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        let hostReply = makeSampleMessage(
            id: "msg-2",
            senderID: sampleChatHostID,
            body: "Yes, the street is very quiet after 9 PM.",
            readAt: nil,
            createdAt: "2027-06-08T15:01:00.000Z"
        )
        let replySummary = makeSampleConversationSummary(
            lastMessage: ConversationLastMessage(
                id: hostReply.id,
                senderID: hostReply.senderID,
                body: hostReply.body,
                createdAt: hostReply.createdAt
            ),
            unreadCount: 1,
            lastMessageAt: hostReply.createdAt
        )

        await repo.enqueueDetail(
            .success(
                ConversationDetailResponse(conversation: initialSummary, messages: [guestMessage])
            )
        )
        await repo.enqueueDetail(
            .success(
                ConversationDetailResponse(
                    conversation: replySummary,
                    messages: [guestMessage, hostReply]
                )
            )
        )
        await repo.enqueueMarkRead(
            .success(
                MarkConversationReadResponse(
                    conversationID: sampleChatConversationID,
                    markedCount: 1,
                    readAt: "2027-06-08T15:01:05.000Z"
                )
            )
        )

        var lastNotifiedSummary: ConversationSummary?
        let viewModel = ChatViewModel(
            conversationID: sampleChatConversationID,
            currentUserID: sampleChatGuestID,
            repository: repo,
            sleep: { duration in try await gate.sleep(for: duration) },
            onConversationUpdated: { summary in
                lastNotifiedSummary = summary
            }
        )

        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.messages.map(\.id) == ["msg-1"])
        #expect(await repo.markReadCalls.isEmpty)

        let pollingTask = Task {
            await viewModel.runPollingLoop()
        }

        await gate.waitUntilSleepCount(1)
        #expect(await gate.recordedIntervals == [.seconds(5)])

        await gate.advanceOneTick()
        await gate.waitUntilSleepCount(2)

        #expect(viewModel.messages.map(\.id) == ["msg-1", "msg-2"])
        #expect(viewModel.messages[1].readAt == "2027-06-08T15:01:05.000Z")
        #expect(viewModel.conversation?.unreadCount == 0)
        #expect(await repo.markReadCalls == [sampleChatConversationID])
        #expect(lastNotifiedSummary?.unreadCount == 0)
        #expect(await repo.detailCalls.count == 2)

        // Leaving the screen cancels polling immediately with no extra calls or error banner.
        pollingTask.cancel()
        await pollingTask.value

        #expect(await repo.detailCalls.count == 2)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
    }

    @Test("Polling loop skips tick while a message send is in flight")
    func pollingLoopSkipsTickWhileSending() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let gate = PollingGate()
        let sendGate = PollingGate()

        let sentMessage = makeSampleMessage(
            id: "msg-in-flight",
            senderID: sampleChatGuestID,
            body: "Holding send open.",
            readAt: nil,
            createdAt: "2027-06-08T15:12:00.000Z"
        )
        let updatedSummary = makeSampleConversationSummary(
            lastMessage: ConversationLastMessage(
                id: sentMessage.id,
                senderID: sentMessage.senderID,
                body: sentMessage.body,
                createdAt: sentMessage.createdAt
            ),
            unreadCount: 0,
            lastMessageAt: sentMessage.createdAt
        )
        await repo.setSendHandler { _, _ in
            try await sendGate.sleep(for: .seconds(1))
            return SendConversationMessageResponse(
                message: sentMessage,
                conversation: updatedSummary
            )
        }

        let viewModel = ChatViewModel(
            conversationID: sampleChatConversationID,
            currentUserID: sampleChatGuestID,
            repository: repo,
            sleep: { duration in try await gate.sleep(for: duration) }
        )

        viewModel.draftBody = "Holding send open."
        let sendTask = Task {
            await viewModel.sendMessage()
        }
        await sendGate.waitUntilSleepCount(1)
        #expect(viewModel.isSending == true)

        let pollingTask = Task {
            await viewModel.runPollingLoop()
        }
        await gate.waitUntilSleepCount(1)
        await gate.advanceOneTick()
        await gate.waitUntilSleepCount(2)

        // Poll was skipped while isSending was true.
        #expect(await repo.detailCalls.isEmpty)

        pollingTask.cancel()
        await pollingTask.value

        await sendGate.advanceOneTick()
        await sendTask.value

        #expect(viewModel.isSending == false)
        #expect(viewModel.messages == [sentMessage])
    }

    @Test(
        "404 not found stops polling, initial load network error retries, and send invalidates stale refresh"
    )
    func notFoundStopsPollingAndSendInvalidatesStaleRefresh() async throws {
        let repo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let gate = PollingGate()
        let loadedSummary = makeSampleConversationSummary(unreadCount: 0)

        await repo.enqueueDetail(.failure(ConversationError.network("")))
        await repo.enqueueDetail(
            .success(ConversationDetailResponse(conversation: loadedSummary, messages: []))
        )
        await repo.enqueueDetail(
            .failure(ConversationError.notFound("Conversation not found."))
        )

        let viewModel = ChatViewModel(
            conversationID: sampleChatConversationID,
            currentUserID: sampleChatGuestID,
            repository: repo,
            sleep: { duration in try await gate.sleep(for: duration) }
        )

        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)

        await viewModel.retry()
        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.bannerError == nil)

        let pollingTask = Task {
            await viewModel.runPollingLoop()
        }
        await gate.waitUntilSleepCount(1)
        await gate.advanceOneTick()
        await pollingTask.value

        #expect(viewModel.isNotFound == true)
        #expect(viewModel.isForbidden == false)
        #expect(viewModel.canRetry == false)
        #expect(await gate.recordedIntervals.count == 1)

        // An earlier slow foreground refresh finishing after sendMessage fails must not clear send error.
        let raceRepo = FakeConversationRepository(baseURL: try makeMessagingBaseURL())
        let refreshGate = PollingGate()
        await raceRepo.setDetailHandler { _ in
            try await refreshGate.sleep(for: .seconds(1))
            return ConversationDetailResponse(conversation: loadedSummary, messages: [])
        }
        await raceRepo.enqueueSend(.failure(ConversationError.network("")))

        let raceVM = ChatViewModel(
            conversationID: sampleChatConversationID,
            currentUserID: sampleChatGuestID,
            repository: raceRepo
        )
        let refreshTask = Task {
            await raceVM.refresh()
        }
        await refreshGate.waitUntilSleepCount(1)
        #expect(raceVM.isLoading == true)

        raceVM.draftBody = "Keep this error visible."
        await raceVM.sendMessage()
        #expect(raceVM.isNetworkError == true)
        #expect(raceVM.bannerError == ConversationError.defaultNetworkMessage)

        await refreshGate.advanceOneTick()
        await refreshTask.value

        #expect(raceVM.isLoading == false)
        #expect(raceVM.isNetworkError == true)
        #expect(raceVM.canRetry == true)
        #expect(raceVM.draftBody == "Keep this error visible.")
    }
}
