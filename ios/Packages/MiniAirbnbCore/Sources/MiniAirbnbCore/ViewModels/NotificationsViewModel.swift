import Foundation
import Observation

public enum NotificationsFilter: String, CaseIterable, Equatable, Hashable, Sendable, Identifiable {
    case all
    case unread

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .all:
            return "All"
        case .unread:
            return "Unread"
        }
    }
}

@MainActor
@Observable
public final class NotificationsViewModel {
    public private(set) var notifications: [NotificationItem] = []
    public private(set) var unreadCount = 0
    public var selectedFilter: NotificationsFilter = .all
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    public private(set) var isMarkingAllRead = false
    public private(set) var markingReadIDs: Set<String> = []
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false
    public private(set) var isUnauthorized = false

    public var filteredNotifications: [NotificationItem] {
        switch selectedFilter {
        case .all:
            return notifications
        case .unread:
            return notifications.filter(\.isUnread)
        }
    }

    public var badgeText: String? {
        NotificationConstraints.formatBadgeCount(unreadCount)
    }

    public var hasUnread: Bool { unreadCount > 0 }

    public var canRetry: Bool {
        bannerError != nil
            && lastRetryAction != nil
            && !isLoading
            && !isMarkingAllRead
            && markingReadIDs.isEmpty
    }

    private enum RetryAction: Equatable {
        case loadList
        case markRead(id: String)
        case markAllRead
    }

    private let repository: any NotificationRepository
    private let pollInterval: Duration
    private let sleep: @Sendable (Duration) async throws -> Void

    private var latestListRequestID = 0
    private var latestCountRequestID = 0
    private var activeForegroundLoads = 0
    private var isListPolling = false
    private var isCountPolling = false
    private var lastRetryAction: RetryAction?

    public init(
        repository: any NotificationRepository,
        pollInterval: Duration = NotificationConstraints.pollInterval,
        sleep: @escaping @Sendable (Duration) async throws -> Void = {
            try await Task.sleep(for: $0)
        }
    ) {
        self.repository = repository
        self.pollInterval = pollInterval
        self.sleep = sleep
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
        await loadNotifications(isBackgroundPoll: false)
    }

    public func refresh() async {
        await loadNotifications(isBackgroundPoll: false)
    }

    public func pollListOnce() async {
        guard !Task.isCancelled,
            !isUnauthorized,
            !isLoading,
            !isListPolling,
            !isMarkingAllRead,
            markingReadIDs.isEmpty
        else {
            return
        }
        await loadNotifications(isBackgroundPoll: true)
    }

    public func refreshUnreadCount() async {
        await loadUnreadCount(isBackgroundPoll: false)
    }

    public func pollUnreadCountOnce() async {
        guard !Task.isCancelled,
            !isUnauthorized,
            !isCountPolling,
            !isLoading,
            !isMarkingAllRead,
            markingReadIDs.isEmpty
        else {
            return
        }
        await loadUnreadCount(isBackgroundPoll: true)
    }

    public func markAsRead(id: String) async -> NotificationItem? {
        guard !markingReadIDs.contains(id), !isMarkingAllRead else {
            return notifications.first(where: { $0.id == id })
        }

        // Invalidate older in-flight polls so stale unread payloads cannot overwrite this mutation.
        latestListRequestID += 1
        latestCountRequestID += 1
        let countRequestID = latestCountRequestID
        markingReadIDs.insert(id)
        bannerError = nil
        isNetworkError = false
        lastRetryAction = nil

        defer {
            markingReadIDs.remove(id)
        }

        do {
            let response = try await repository.markNotificationRead(id: id)
            guard !Task.isCancelled else {
                return nil
            }

            latestListRequestID += 1
            if let index = notifications.firstIndex(where: { $0.id == response.notification.id }) {
                notifications[index] = response.notification
            }
            let normalizedCount = max(0, response.unreadCount)
            if latestCountRequestID == countRequestID {
                // Only advance the count token when no newer count/mutation superseded this call.
                latestCountRequestID += 1
                unreadCount = normalizedCount
            } else {
                // Prevent an earlier mark-read response arriving late from raising unreadCount.
                unreadCount = min(unreadCount, normalizedCount)
            }
            isUnauthorized = false
            bannerError = nil
            isNetworkError = false
            lastRetryAction = nil
            return response.notification
        } catch is CancellationError {
            return nil
        } catch let urlError as URLError where urlError.code == .cancelled {
            return nil
        } catch let error as NotificationError {
            guard !Task.isCancelled else {
                return nil
            }
            applyError(error, retryAction: .markRead(id: id), isBackgroundPoll: false)
            return nil
        } catch {
            guard !Task.isCancelled else {
                return nil
            }
            applyError(.invalidResponse, retryAction: .markRead(id: id), isBackgroundPoll: false)
            return nil
        }
    }

    public func openNotification(_ item: NotificationItem) async -> NotificationNavigationTarget {
        let currentItem = notifications.first(where: { $0.id == item.id }) ?? item
        if currentItem.isUnread, let updated = await markAsRead(id: currentItem.id) {
            return updated.navigationTarget
        }
        return currentItem.navigationTarget
    }

    public func markAllAsRead() async {
        guard !isMarkingAllRead,
            markingReadIDs.isEmpty,
            unreadCount > 0 || notifications.contains(where: \.isUnread)
        else {
            return
        }

        latestListRequestID += 1
        latestCountRequestID += 1
        isMarkingAllRead = true
        bannerError = nil
        isNetworkError = false
        lastRetryAction = nil

        defer {
            isMarkingAllRead = false
        }

        do {
            let response = try await repository.markAllNotificationsRead()
            guard !Task.isCancelled else {
                return
            }

            latestListRequestID += 1
            latestCountRequestID += 1
            notifications = notifications.map { item in
                guard item.isUnread else {
                    return item
                }
                return NotificationItem(
                    id: item.id,
                    userID: item.userID,
                    type: item.type,
                    title: item.title,
                    body: item.body,
                    referenceType: item.referenceType,
                    referenceID: item.referenceID,
                    targetRole: item.targetRole,
                    readAt: response.readAt,
                    createdAt: item.createdAt
                )
            }
            unreadCount = max(0, response.unreadCount)
            isUnauthorized = false
            bannerError = nil
            isNetworkError = false
            lastRetryAction = nil
        } catch is CancellationError {
            return
        } catch let urlError as URLError where urlError.code == .cancelled {
            return
        } catch let error as NotificationError {
            guard !Task.isCancelled else {
                return
            }
            applyError(error, retryAction: .markAllRead, isBackgroundPoll: false)
        } catch {
            guard !Task.isCancelled else {
                return
            }
            applyError(.invalidResponse, retryAction: .markAllRead, isBackgroundPoll: false)
        }
    }

    public func retry() async {
        guard !isLoading,
            !isMarkingAllRead,
            markingReadIDs.isEmpty,
            let action = lastRetryAction
        else {
            return
        }

        switch action {
        case .loadList:
            await loadNotifications(isBackgroundPoll: false)
        case .markRead(let id):
            _ = await markAsRead(id: id)
        case .markAllRead:
            await markAllAsRead()
        }
    }

    public func runUnreadPollingLoop() async {
        while !Task.isCancelled && !isUnauthorized {
            do {
                try await sleep(pollInterval)
            } catch is CancellationError {
                return
            } catch {
                return
            }

            guard !Task.isCancelled, !isUnauthorized else {
                return
            }

            await pollUnreadCountOnce()
        }
    }

    public func runListPollingLoop() async {
        while !Task.isCancelled && !isUnauthorized {
            do {
                try await sleep(pollInterval)
            } catch is CancellationError {
                return
            } catch {
                return
            }

            guard !Task.isCancelled, !isUnauthorized else {
                return
            }

            await pollListOnce()
        }
    }

    private func loadNotifications(isBackgroundPoll: Bool) async {
        latestListRequestID += 1
        let requestID = latestListRequestID

        if isBackgroundPoll {
            isListPolling = true
        } else {
            activeForegroundLoads += 1
            isLoading = true
            isUnauthorized = false
            bannerError = nil
            isNetworkError = false
            lastRetryAction = nil
        }

        defer {
            if isBackgroundPoll {
                isListPolling = false
            } else {
                activeForegroundLoads -= 1
                isLoading = activeForegroundLoads > 0
            }
        }

        do {
            let response = try await repository.fetchNotifications(
                unreadOnly: false,
                limit: NotificationConstraints.defaultLimit
            )
            guard !Task.isCancelled, latestListRequestID == requestID else {
                return
            }

            latestCountRequestID += 1
            notifications = Self.sortNotifications(response.notifications)
            unreadCount = max(0, response.unreadCount)
            hasLoaded = true
            isUnauthorized = false
            if !isBackgroundPoll || shouldClearErrorAfterListSync(response: response) {
                bannerError = nil
                isNetworkError = false
                lastRetryAction = nil
            }
        } catch is CancellationError {
            return
        } catch let urlError as URLError where urlError.code == .cancelled {
            return
        } catch let error as NotificationError {
            guard !Task.isCancelled, latestListRequestID == requestID else {
                return
            }
            applyError(error, retryAction: .loadList, isBackgroundPoll: isBackgroundPoll)
        } catch {
            guard !Task.isCancelled, latestListRequestID == requestID else {
                return
            }
            applyError(.invalidResponse, retryAction: .loadList, isBackgroundPoll: isBackgroundPoll)
        }
    }

    private func loadUnreadCount(isBackgroundPoll: Bool) async {
        latestCountRequestID += 1
        let requestID = latestCountRequestID

        if isBackgroundPoll {
            isCountPolling = true
        } else {
            isUnauthorized = false
        }

        defer {
            if isBackgroundPoll {
                isCountPolling = false
            }
        }

        do {
            let count = try await repository.fetchUnreadNotificationCount()
            guard !Task.isCancelled, latestCountRequestID == requestID else {
                return
            }
            unreadCount = max(0, count)
            isUnauthorized = false
        } catch is CancellationError {
            return
        } catch let urlError as URLError where urlError.code == .cancelled {
            return
        } catch let error as NotificationError {
            guard !Task.isCancelled, latestCountRequestID == requestID else {
                return
            }
            if error.isUnauthorized {
                isUnauthorized = true
                unreadCount = 0
            }
        } catch {
            return
        }
    }

    private func shouldClearErrorAfterListSync(response: NotificationsListResponse) -> Bool {
        switch lastRetryAction {
        case .loadList:
            return true
        case .markRead(let failedID):
            return response.notifications.first(where: { $0.id == failedID })?.isUnread == false
        case .markAllRead:
            return response.unreadCount == 0
        case nil:
            return false
        }
    }

    private func applyError(
        _ error: NotificationError,
        retryAction: RetryAction,
        isBackgroundPoll: Bool
    ) {
        switch error {
        case .unauthorized:
            isUnauthorized = true
            unreadCount = 0
            bannerError = error.userMessage
            isNetworkError = false
            lastRetryAction = nil
        case .forbidden, .notFound, .validation:
            bannerError = error.userMessage
            isNetworkError = false
            lastRetryAction = nil
        case .network, .server, .invalidResponse:
            // Avoid overwriting a pending mutation error during a background list poll.
            if !isBackgroundPoll || bannerError == nil || lastRetryAction == .loadList {
                bannerError = error.userMessage
                isNetworkError = error.isNetworkError
                lastRetryAction = retryAction
            }
        }
    }

    // Match backend ordering: created_at DESC, id DESC.
    private static func sortNotifications(
        _ items: [NotificationItem]
    ) -> [NotificationItem] {
        var uniqueByID: [String: NotificationItem] = [:]
        for item in items {
            uniqueByID[item.id] = item
        }
        return uniqueByID.values.sorted { lhs, rhs in
            let createdOrder = compareIsoTimestampsAscending(rhs.createdAt, lhs.createdAt)
            if createdOrder != .orderedSame {
                return createdOrder == .orderedAscending
            }
            return rhs.id < lhs.id
        }
    }
}
