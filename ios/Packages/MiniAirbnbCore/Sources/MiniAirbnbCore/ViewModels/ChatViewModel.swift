import Foundation
import Observation

@MainActor
@Observable
public final class ChatViewModel {
    public let conversationID: String
    public let currentUserID: String

    public private(set) var conversation: ConversationSummary?
    public private(set) var messages: [ConversationMessage] = []
    public var draftBody = "" {
        didSet {
            if draftBody != oldValue, validationError != nil {
                validationError = nil
            }
        }
    }
    public private(set) var validationError: String?
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    public private(set) var isSending = false
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false
    public private(set) var isForbidden = false
    public private(set) var isNotFound = false

    public var canRetry: Bool {
        bannerError != nil
            && lastRetryAction != nil
            && !isForbidden
            && !isNotFound
            && !isLoading
            && !isSending
    }

    private enum RetryAction: Equatable {
        case loadDetail
        case sendMessage
    }

    private let repository: any ConversationRepository
    private let pollInterval: Duration
    private let sleep: @Sendable (Duration) async throws -> Void
    private let onConversationUpdated: (@MainActor (ConversationSummary) -> Void)?

    private var latestRequestID = 0
    private var activeForegroundLoads = 0
    private var isPolling = false
    private var isMarkingRead = false
    private var lastRetryAction: RetryAction?

    public init(
        conversationID: String,
        currentUserID: String,
        repository: any ConversationRepository,
        initialConversation: ConversationSummary? = nil,
        pollInterval: Duration = ConversationConstraints.pollInterval,
        sleep: @escaping @Sendable (Duration) async throws -> Void = {
            try await Task.sleep(for: $0)
        },
        onConversationUpdated: (@MainActor (ConversationSummary) -> Void)? = nil
    ) {
        self.conversationID = conversationID
        self.currentUserID = currentUserID
        self.repository = repository
        let matchingInitial = initialConversation?.id == conversationID ? initialConversation : nil
        self.conversation = matchingInitial
        self.pollInterval = pollInterval
        self.sleep = sleep
        self.onConversationUpdated = onConversationUpdated
    }

    public func resolveMediaURL(path: String?) -> URL? {
        repository.resolveMediaURL(path: path)
    }

    public func clearError() {
        bannerError = nil
        isNetworkError = false
        lastRetryAction = nil
    }

    public func loadInitialIfNeeded() async {
        guard !hasLoaded, !isLoading else {
            return
        }
        await loadDetail(isBackgroundPoll: false)
    }

    public func refresh() async {
        await loadDetail(isBackgroundPoll: false)
    }

    public func pollOnce() async {
        guard !Task.isCancelled,
            !isLoading,
            !isSending,
            !isPolling,
            !isForbidden,
            !isNotFound
        else {
            return
        }
        await loadDetail(isBackgroundPoll: true)
    }

    public func sendMessage() async {
        guard !isSending, !isForbidden, !isNotFound else {
            return
        }

        let validatedBody: String
        switch validateMessageBody(draftBody) {
        case .success(let trimmed):
            validatedBody = trimmed
        case .failure(let error):
            validationError = error.fieldErrors["body"] ?? error.displayMessage
            bannerError = nil
            isNetworkError = false
            lastRetryAction = nil
            return
        }

        // Invalidate earlier in-flight fetches so stale refresh/poll results cannot wipe send state.
        latestRequestID += 1
        validationError = nil
        bannerError = nil
        isNetworkError = false
        lastRetryAction = nil
        isSending = true

        defer {
            isSending = false
        }

        do {
            let response = try await repository.sendMessage(
                conversationID: conversationID,
                body: validatedBody
            )
            // Invalidate any earlier in-flight detail fetch so stale polling cannot erase the sent message.
            latestRequestID += 1
            messages = Self.mergeMessages(existing: messages, incoming: [response.message])
            conversation = response.conversation
            hasLoaded = true
            draftBody = ""
            validationError = nil
            bannerError = nil
            isNetworkError = false
            lastRetryAction = nil
            onConversationUpdated?(response.conversation)
        } catch is CancellationError {
            return
        } catch let error as ConversationError {
            applySendError(error)
        } catch {
            bannerError = ConversationError.invalidResponse.displayMessage
            isNetworkError = false
            lastRetryAction = .sendMessage
        }
    }

    public func retry() async {
        guard !isLoading,
            !isSending,
            !isForbidden,
            !isNotFound,
            let action = lastRetryAction
        else {
            return
        }

        switch action {
        case .loadDetail:
            await loadDetail(isBackgroundPoll: false)
        case .sendMessage:
            await sendMessage()
        }
    }

    public func runPollingLoop() async {
        while !Task.isCancelled && !isForbidden && !isNotFound {
            do {
                try await sleep(pollInterval)
            } catch is CancellationError {
                return
            } catch {
                return
            }

            guard !Task.isCancelled, !isForbidden, !isNotFound else {
                return
            }

            if isSending {
                continue
            }

            await pollOnce()
        }
    }

    private func loadDetail(isBackgroundPoll: Bool) async {
        latestRequestID += 1
        let requestID = latestRequestID

        if isBackgroundPoll {
            isPolling = true
        } else {
            activeForegroundLoads += 1
            isLoading = true
            bannerError = nil
            isNetworkError = false
            isForbidden = false
            isNotFound = false
            lastRetryAction = nil
        }

        defer {
            if isBackgroundPoll {
                isPolling = false
            } else {
                activeForegroundLoads -= 1
                isLoading = activeForegroundLoads > 0
            }
        }

        do {
            let detail = try await repository.fetchConversationDetail(id: conversationID)
            guard !Task.isCancelled, latestRequestID == requestID else {
                return
            }

            let previousConversation = conversation
            conversation = detail.conversation
            messages = Self.mergeMessages(existing: [], incoming: detail.messages)
            hasLoaded = true
            isForbidden = false
            isNotFound = false
            if !isBackgroundPoll || lastRetryAction != .sendMessage {
                bannerError = nil
                isNetworkError = false
                lastRetryAction = nil
            }

            let hasUnreadFromCounterpart =
                detail.conversation.unreadCount > 0
                || detail.messages.contains {
                    $0.senderID != currentUserID && $0.readAt == nil
                }

            if hasUnreadFromCounterpart {
                let markedRead = await markReadIfNeeded()
                if !markedRead, detail.conversation != previousConversation {
                    onConversationUpdated?(detail.conversation)
                }
            } else if detail.conversation != previousConversation {
                onConversationUpdated?(detail.conversation)
            }
        } catch is CancellationError {
            return
        } catch let error as ConversationError {
            guard !Task.isCancelled, latestRequestID == requestID else {
                return
            }
            applyLoadError(error, isBackgroundPoll: isBackgroundPoll)
        } catch {
            guard !Task.isCancelled, latestRequestID == requestID else {
                return
            }
            if !isBackgroundPoll || lastRetryAction != .sendMessage {
                bannerError = ConversationError.invalidResponse.displayMessage
                isNetworkError = false
                lastRetryAction = .loadDetail
            }
        }
    }

    private func markReadIfNeeded() async -> Bool {
        guard !Task.isCancelled, !isMarkingRead, !isForbidden, !isNotFound else {
            return false
        }

        isMarkingRead = true
        defer {
            isMarkingRead = false
        }

        do {
            let response = try await repository.markConversationRead(conversationID: conversationID)
            guard !Task.isCancelled else {
                return false
            }

            messages = messages.map { message in
                let arrivedBeforeRead =
                    compareIsoTimestampsAscending(message.createdAt, response.readAt)
                    != .orderedDescending
                if message.senderID != currentUserID && message.readAt == nil && arrivedBeforeRead {
                    return ConversationMessage(
                        id: message.id,
                        conversationID: message.conversationID,
                        senderID: message.senderID,
                        body: message.body,
                        readAt: response.readAt,
                        createdAt: message.createdAt
                    )
                }
                return message
            }

            let remainingUnreadCount = messages.count {
                $0.senderID != currentUserID && $0.readAt == nil
            }

            if let current = conversation {
                let updated = ConversationSummary(
                    id: current.id,
                    listingID: current.listingID,
                    bookingID: current.bookingID,
                    guestID: current.guestID,
                    hostID: current.hostID,
                    viewerRole: current.viewerRole,
                    listing: current.listing,
                    booking: current.booking,
                    counterpart: current.counterpart,
                    lastMessage: current.lastMessage,
                    unreadCount: remainingUnreadCount,
                    lastMessageAt: current.lastMessageAt,
                    createdAt: current.createdAt
                )
                conversation = updated
                onConversationUpdated?(updated)
            }

            return true
        } catch is CancellationError {
            return false
        } catch let error as ConversationError {
            switch error {
            case .forbidden:
                applyTerminalAccessError(isForbidden: true, message: error.displayMessage)
            case .notFound:
                applyTerminalAccessError(isForbidden: false, message: error.displayMessage)
            case .unauthorized, .validation, .api, .network, .invalidResponse:
                // Keep loaded messages visible; the next poll or refresh can retry marking read.
                break
            }
            return false
        } catch {
            return false
        }
    }

    private func applyLoadError(_ error: ConversationError, isBackgroundPoll: Bool) {
        switch error {
        case .forbidden:
            applyTerminalAccessError(isForbidden: true, message: error.displayMessage)
        case .notFound:
            applyTerminalAccessError(isForbidden: false, message: error.displayMessage)
        case .network:
            if !isBackgroundPoll || lastRetryAction != .sendMessage {
                bannerError = error.displayMessage
                isNetworkError = true
                lastRetryAction = .loadDetail
            }
        case .unauthorized:
            if !isBackgroundPoll || lastRetryAction != .sendMessage {
                bannerError = error.displayMessage
                isNetworkError = false
                lastRetryAction = nil
            }
        case .validation, .api, .invalidResponse:
            if !isBackgroundPoll || lastRetryAction != .sendMessage {
                bannerError = error.displayMessage
                isNetworkError = false
                lastRetryAction = .loadDetail
            }
        }
    }

    private func applySendError(_ error: ConversationError) {
        switch error {
        case .validation(let fieldErrors, _):
            if let bodyError = fieldErrors["body"]?.trimmingCharacters(
                in: .whitespacesAndNewlines
            ),
                !bodyError.isEmpty
            {
                validationError = bodyError
                bannerError = nil
            } else {
                bannerError = error.displayMessage
            }
            isNetworkError = false
            lastRetryAction = nil
        case .network:
            bannerError = error.displayMessage
            isNetworkError = true
            lastRetryAction = .sendMessage
        case .forbidden:
            applyTerminalAccessError(isForbidden: true, message: error.displayMessage)
        case .notFound:
            applyTerminalAccessError(isForbidden: false, message: error.displayMessage)
        case .unauthorized:
            bannerError = error.displayMessage
            isNetworkError = false
            lastRetryAction = nil
        case .api, .invalidResponse:
            bannerError = error.displayMessage
            isNetworkError = false
            lastRetryAction = .sendMessage
        }
    }

    private func applyTerminalAccessError(isForbidden: Bool, message: String) {
        conversation = nil
        messages = []
        self.isForbidden = isForbidden
        self.isNotFound = !isForbidden
        bannerError = message
        isNetworkError = false
        lastRetryAction = nil
    }

    // Match backend chronological ordering: created_at ASC, id ASC.
    private static func mergeMessages(
        existing: [ConversationMessage],
        incoming: [ConversationMessage]
    ) -> [ConversationMessage] {
        var byID: [String: ConversationMessage] = [:]
        for message in existing {
            byID[message.id] = message
        }
        for message in incoming {
            byID[message.id] = message
        }
        return byID.values.sorted { lhs, rhs in
            let createdOrder = compareIsoTimestampsAscending(lhs.createdAt, rhs.createdAt)
            if createdOrder != .orderedSame {
                return createdOrder == .orderedAscending
            }
            return lhs.id < rhs.id
        }
    }
}
