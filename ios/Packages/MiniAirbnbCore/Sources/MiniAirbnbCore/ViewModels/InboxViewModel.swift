import Foundation
import Observation

// Share ISO 8601 timestamp ordering across messaging view models without duplicating parsing rules.
func compareIsoTimestampsAscending(_ lhs: String, _ rhs: String) -> ComparisonResult {
    if let lhsDate = parseIso8601Timestamp(lhs), let rhsDate = parseIso8601Timestamp(rhs) {
        return lhsDate.compare(rhsDate)
    }
    if lhs < rhs {
        return .orderedAscending
    }
    if lhs > rhs {
        return .orderedDescending
    }
    return .orderedSame
}

private func parseIso8601Timestamp(_ raw: String) -> Date? {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else {
        return nil
    }

    // Use value-type ISO8601FormatStyle to avoid allocating Objective-C formatters during sorting.
    let withFractional = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
    if let date = try? withFractional.parse(trimmed) {
        return date
    }

    let withoutFractional = Date.ISO8601FormatStyle(includingFractionalSeconds: false)
    return try? withoutFractional.parse(trimmed)
}

@MainActor
@Observable
public final class InboxViewModel {
    public private(set) var conversations: [ConversationSummary] = []
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false

    public var canRetry: Bool {
        bannerError != nil && !isLoading
    }

    private let repository: any ConversationRepository
    private let pollInterval: Duration
    private let sleep: @Sendable (Duration) async throws -> Void
    private var latestRequestID = 0
    private var activeForegroundLoads = 0
    private var isPolling = false

    public init(
        repository: any ConversationRepository,
        pollInterval: Duration = ConversationConstraints.pollInterval,
        sleep: @escaping @Sendable (Duration) async throws -> Void = {
            try await Task.sleep(for: $0)
        }
    ) {
        self.repository = repository
        self.pollInterval = pollInterval
        self.sleep = sleep
    }

    public func resolveMediaURL(path: String?) -> URL? {
        repository.resolveMediaURL(path: path)
    }

    public func clearError() {
        bannerError = nil
        isNetworkError = false
    }

    public func loadInitialIfNeeded() async {
        guard !hasLoaded, !isLoading else {
            return
        }
        await loadConversations(isBackgroundPoll: false)
    }

    public func refresh() async {
        await loadConversations(isBackgroundPoll: false)
    }

    public func pollOnce() async {
        guard !Task.isCancelled, !isLoading, !isPolling else {
            return
        }
        await loadConversations(isBackgroundPoll: true)
    }

    public func retry() async {
        guard !isLoading else {
            return
        }
        await loadConversations(isBackgroundPoll: false)
    }

    public func upsert(_ conversation: ConversationSummary) {
        // Invalidate older in-flight fetches so stale polling data cannot overwrite fresher local updates.
        latestRequestID += 1
        var updated = conversations
        if let existingIndex = updated.firstIndex(where: { $0.id == conversation.id }) {
            updated[existingIndex] = conversation
        } else {
            updated.append(conversation)
        }
        conversations = Self.sortConversations(updated)
    }

    public func markLocallyRead(conversationID: String) {
        guard let index = conversations.firstIndex(where: { $0.id == conversationID }) else {
            return
        }
        let existing = conversations[index]
        guard existing.unreadCount > 0 else {
            return
        }
        latestRequestID += 1
        conversations[index] = ConversationSummary(
            id: existing.id,
            listingID: existing.listingID,
            bookingID: existing.bookingID,
            guestID: existing.guestID,
            hostID: existing.hostID,
            viewerRole: existing.viewerRole,
            listing: existing.listing,
            booking: existing.booking,
            counterpart: existing.counterpart,
            lastMessage: existing.lastMessage,
            unreadCount: 0,
            lastMessageAt: existing.lastMessageAt,
            createdAt: existing.createdAt
        )
    }

    public func runPollingLoop() async {
        while !Task.isCancelled {
            do {
                try await sleep(pollInterval)
            } catch is CancellationError {
                return
            } catch {
                return
            }

            guard !Task.isCancelled else {
                return
            }
            await pollOnce()
        }
    }

    private func loadConversations(isBackgroundPoll: Bool) async {
        latestRequestID += 1
        let requestID = latestRequestID

        if isBackgroundPoll {
            isPolling = true
        } else {
            activeForegroundLoads += 1
            isLoading = true
            bannerError = nil
            isNetworkError = false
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
            let fetched = try await repository.fetchConversations()
            guard !Task.isCancelled, latestRequestID == requestID else {
                return
            }
            conversations = Self.sortConversations(fetched)
            hasLoaded = true
            bannerError = nil
            isNetworkError = false
        } catch is CancellationError {
            return
        } catch let error as ConversationError {
            guard !Task.isCancelled, latestRequestID == requestID else {
                return
            }
            bannerError = error.displayMessage
            isNetworkError = error.isNetworkError
        } catch {
            guard !Task.isCancelled, latestRequestID == requestID else {
                return
            }
            bannerError = ConversationError.invalidResponse.displayMessage
            isNetworkError = false
        }
    }

    // Match backend ordering: COALESCE(last_message_at, created_at) DESC, created_at DESC, id DESC.
    private static func sortConversations(
        _ items: [ConversationSummary]
    ) -> [ConversationSummary] {
        var uniqueByID: [String: ConversationSummary] = [:]
        for item in items {
            uniqueByID[item.id] = item
        }
        return uniqueByID.values.sorted { lhs, rhs in
            let lhsActivity = lhs.lastMessageAt ?? lhs.createdAt
            let rhsActivity = rhs.lastMessageAt ?? rhs.createdAt
            let activityOrder = compareIsoTimestampsAscending(rhsActivity, lhsActivity)
            if activityOrder != .orderedSame {
                return activityOrder == .orderedAscending
            }

            let createdOrder = compareIsoTimestampsAscending(rhs.createdAt, lhs.createdAt)
            if createdOrder != .orderedSame {
                return createdOrder == .orderedAscending
            }

            return rhs.id < lhs.id
        }
    }
}
