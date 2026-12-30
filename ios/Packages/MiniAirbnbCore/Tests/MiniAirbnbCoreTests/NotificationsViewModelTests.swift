import Foundation
import MiniAirbnbCore
import Testing

private let sampleNotifUserID = "11111111-1111-4111-8111-111111111111"
private let sampleNotifBookingID = "44444444-4444-4444-8444-444444444444"
private let sampleNotifConversationID = "55555555-5555-4555-8555-555555555555"
private let sampleNotifListingID = "22222222-2222-4222-8222-222222222222"

private func makeSampleNotification(
    id: String,
    type: NotificationType = .bookingRequested,
    title: String = "New booking request for Sunny Mission Loft",
    body: String = "Alex Guest requested Jun 10, 2027 - Jun 13, 2027 ($425 total).",
    referenceType: NotificationReferenceType = .booking,
    referenceID: String = sampleNotifBookingID,
    targetRole: NotificationTargetRole? = .host,
    readAt: String? = nil,
    createdAt: String = "2027-06-08T15:00:00.000Z"
) -> NotificationItem {
    NotificationItem(
        id: id,
        userID: sampleNotifUserID,
        type: type,
        title: title,
        body: body,
        referenceType: referenceType,
        referenceID: referenceID,
        targetRole: targetRole,
        readAt: readAt,
        createdAt: createdAt
    )
}

// Deterministic sleep gate for notification polling loop tests without wall-clock waits.
private actor NotificationPollingGate {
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
                registerSleeper(id: id, duration: duration, continuation: continuation)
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

// Suspends an in-flight request until the test explicitly releases it to verify race protection.
private actor RequestBarrier {
    private var hasEntered = false
    private var entryWaiters: [CheckedContinuation<Void, Never>] = []
    private var isReleased = false
    private var releaseWaiters: [CheckedContinuation<Void, Never>] = []

    func enterAndWaitForRelease() async {
        hasEntered = true
        let pendingEntryWaiters = entryWaiters
        entryWaiters.removeAll()
        for waiter in pendingEntryWaiters {
            waiter.resume()
        }

        if isReleased {
            return
        }
        await withCheckedContinuation { continuation in
            releaseWaiters.append(continuation)
        }
    }

    func waitUntilEntered() async {
        if hasEntered {
            return
        }
        await withCheckedContinuation { continuation in
            entryWaiters.append(continuation)
        }
    }

    func release() {
        isReleased = true
        let pendingReleaseWaiters = releaseWaiters
        releaseWaiters.removeAll()
        for waiter in pendingReleaseWaiters {
            waiter.resume()
        }
    }
}

private actor FakeNotificationRepository: NotificationRepository {
    var listResponses: [Result<NotificationsListResponse, Error>] = []
    var unreadCountResponses: [Result<Int, Error>] = []
    var markReadResponses: [Result<MarkNotificationReadResponse, Error>] = []
    var markAllReadResponses: [Result<MarkAllNotificationsReadResponse, Error>] = []

    var listHandler: (@Sendable (Bool, Int) async throws -> NotificationsListResponse)?
    var markReadHandler: (@Sendable (String) async throws -> MarkNotificationReadResponse)?

    private(set) var listCalls: [(unreadOnly: Bool, limit: Int)] = []
    private(set) var unreadCountCallCount = 0
    private(set) var markReadCalls: [String] = []
    private(set) var markAllReadCallCount = 0

    func fetchNotifications(
        unreadOnly: Bool,
        limit: Int
    ) async throws -> NotificationsListResponse {
        listCalls.append((unreadOnly: unreadOnly, limit: limit))
        if let listHandler {
            return try await listHandler(unreadOnly, limit)
        }
        guard !listResponses.isEmpty else {
            throw NotificationError.invalidResponse
        }
        return try listResponses.removeFirst().get()
    }

    func fetchUnreadNotificationCount() async throws -> Int {
        unreadCountCallCount += 1
        guard !unreadCountResponses.isEmpty else {
            throw NotificationError.invalidResponse
        }
        return try unreadCountResponses.removeFirst().get()
    }

    func markNotificationRead(id: String) async throws -> MarkNotificationReadResponse {
        markReadCalls.append(id)
        if let markReadHandler {
            return try await markReadHandler(id)
        }
        guard !markReadResponses.isEmpty else {
            throw NotificationError.invalidResponse
        }
        return try markReadResponses.removeFirst().get()
    }

    func markAllNotificationsRead() async throws -> MarkAllNotificationsReadResponse {
        markAllReadCallCount += 1
        guard !markAllReadResponses.isEmpty else {
            throw NotificationError.invalidResponse
        }
        return try markAllReadResponses.removeFirst().get()
    }

    func enqueueList(_ result: Result<NotificationsListResponse, Error>) {
        listResponses.append(result)
    }

    func enqueueUnreadCount(_ result: Result<Int, Error>) {
        unreadCountResponses.append(result)
    }

    func enqueueMarkRead(_ result: Result<MarkNotificationReadResponse, Error>) {
        markReadResponses.append(result)
    }

    func enqueueMarkAllRead(_ result: Result<MarkAllNotificationsReadResponse, Error>) {
        markAllReadResponses.append(result)
    }

    func setListHandler(
        _ handler: (@Sendable (Bool, Int) async throws -> NotificationsListResponse)?
    ) {
        listHandler = handler
    }

    func setMarkReadHandler(
        _ handler: (@Sendable (String) async throws -> MarkNotificationReadResponse)?
    ) {
        markReadHandler = handler
    }
}

@Suite("NotificationsViewModel")
@MainActor
struct NotificationsViewModelTests {
    @Test("Loads initial notifications once, sorts newest first, and filters All vs Unread")
    func initialLoadSortingAndFiltering() async {
        let repo = FakeNotificationRepository()
        let olderRead = makeSampleNotification(
            id: "notif-1",
            type: .bookingConfirmed,
            targetRole: .guest,
            readAt: "2027-06-08T15:30:00.000Z",
            createdAt: "2027-06-08T14:00:00.000Z"
        )
        let newerUnread = makeSampleNotification(
            id: "notif-2",
            type: .bookingRequested,
            targetRole: .host,
            readAt: nil,
            createdAt: "2027-06-08T16:00:00.000Z"
        )
        let tiedUnreadHigherID = makeSampleNotification(
            id: "notif-3",
            type: .newMessage,
            referenceType: .conversation,
            referenceID: sampleNotifConversationID,
            targetRole: nil,
            readAt: nil,
            createdAt: "2027-06-08T16:00:00.000Z"
        )
        await repo.enqueueList(
            .success(
                NotificationsListResponse(
                    notifications: [olderRead, newerUnread, tiedUnreadHigherID],
                    unreadCount: 2
                )
            )
        )

        let viewModel = NotificationsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.isLoading == false)
        #expect(viewModel.unreadCount == 2)
        #expect(viewModel.hasUnread == true)
        #expect(viewModel.badgeText == "2")
        #expect(viewModel.notifications.map(\.id) == ["notif-3", "notif-2", "notif-1"])
        #expect(viewModel.filteredNotifications.map(\.id) == ["notif-3", "notif-2", "notif-1"])
        #expect(await repo.listCalls.count == 1)

        // Calling loadInitialIfNeeded a second time does not refetch once loaded.
        await viewModel.loadInitialIfNeeded()
        #expect(await repo.listCalls.count == 1)

        viewModel.selectedFilter = .unread
        #expect(viewModel.filteredNotifications.map(\.id) == ["notif-3", "notif-2"])

        viewModel.selectedFilter = .all
        #expect(viewModel.filteredNotifications.count == 3)
    }

    @Test("refreshUnreadCount updates unreadCount and badgeText across 0, 3, and 99+ boundaries")
    func refreshUnreadCountAndBadgeText() async {
        let repo = FakeNotificationRepository()
        await repo.enqueueUnreadCount(.success(0))
        await repo.enqueueUnreadCount(.success(3))
        await repo.enqueueUnreadCount(.success(120))
        await repo.enqueueUnreadCount(.failure(NotificationError.network("")))

        let viewModel = NotificationsViewModel(repository: repo)

        await viewModel.refreshUnreadCount()
        #expect(viewModel.unreadCount == 0)
        #expect(viewModel.hasUnread == false)
        #expect(viewModel.badgeText == nil)

        await viewModel.refreshUnreadCount()
        #expect(viewModel.unreadCount == 3)
        #expect(viewModel.hasUnread == true)
        #expect(viewModel.badgeText == "3")

        await viewModel.refreshUnreadCount()
        #expect(viewModel.unreadCount == 120)
        #expect(viewModel.badgeText == "99+")

        // Transient network failure preserves the last known badge count without showing a banner.
        await viewModel.refreshUnreadCount()
        #expect(viewModel.unreadCount == 120)
        #expect(viewModel.badgeText == "99+")
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isUnauthorized == false)
    }

    @Test("markAsRead decrements unreadCount and discards an older in-flight poll response")
    func markAsReadProtectsAgainstStalePoll() async {
        let repo = FakeNotificationRepository()
        let unreadFirst = makeSampleNotification(
            id: "notif-unread-1",
            readAt: nil,
            createdAt: "2027-06-08T16:00:00.000Z"
        )
        let unreadSecond = makeSampleNotification(
            id: "notif-unread-2",
            type: .newMessage,
            referenceType: .conversation,
            referenceID: sampleNotifConversationID,
            targetRole: nil,
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        let markedFirst = makeSampleNotification(
            id: "notif-unread-1",
            readAt: "2027-06-08T16:05:00.000Z",
            createdAt: "2027-06-08T16:00:00.000Z"
        )

        await repo.enqueueList(
            .success(
                NotificationsListResponse(
                    notifications: [unreadFirst, unreadSecond],
                    unreadCount: 2
                )
            )
        )
        await repo.enqueueMarkRead(
            .success(
                MarkNotificationReadResponse(notification: markedFirst, unreadCount: 1)
            )
        )

        let viewModel = NotificationsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.unreadCount == 2)

        // Start a background poll that suspends with stale unread data before markAsRead runs.
        let barrier = RequestBarrier()
        await repo.setListHandler { _, _ in
            await barrier.enterAndWaitForRelease()
            return NotificationsListResponse(
                notifications: [unreadFirst, unreadSecond],
                unreadCount: 2
            )
        }

        let stalePollTask = Task {
            await viewModel.pollListOnce()
        }
        await barrier.waitUntilEntered()

        let updated = await viewModel.markAsRead(id: unreadFirst.id)
        #expect(updated == markedFirst)
        #expect(viewModel.unreadCount == 1)
        #expect(viewModel.markingReadIDs.isEmpty)
        #expect(viewModel.notifications[0].isUnread == false)
        #expect(viewModel.notifications[0].readAt == "2027-06-08T16:05:00.000Z")

        // Release the slower poll and verify its stale unread state is ignored.
        await barrier.release()
        await stalePollTask.value

        #expect(viewModel.unreadCount == 1)
        #expect(viewModel.notifications[0].isUnread == false)

        viewModel.selectedFilter = .unread
        #expect(viewModel.filteredNotifications.map(\.id) == [unreadSecond.id])
    }

    @Test("markAllAsRead marks every loaded unread item read and zeroes unreadCount")
    func markAllAsReadUpdatesAllItemsAndSkipsWhenClean() async {
        let repo = FakeNotificationRepository()
        let unreadA = makeSampleNotification(
            id: "notif-a",
            readAt: nil,
            createdAt: "2027-06-08T16:00:00.000Z"
        )
        let unreadB = makeSampleNotification(
            id: "notif-b",
            type: .newMessage,
            referenceType: .conversation,
            referenceID: sampleNotifConversationID,
            targetRole: nil,
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        let alreadyRead = makeSampleNotification(
            id: "notif-c",
            type: .bookingConfirmed,
            targetRole: .guest,
            readAt: "2027-06-08T14:30:00.000Z",
            createdAt: "2027-06-08T14:00:00.000Z"
        )

        await repo.enqueueList(
            .success(
                NotificationsListResponse(
                    notifications: [unreadA, unreadB, alreadyRead],
                    unreadCount: 2
                )
            )
        )
        await repo.enqueueMarkAllRead(
            .success(
                MarkAllNotificationsReadResponse(
                    markedCount: 2,
                    unreadCount: 0,
                    readAt: "2027-06-08T17:00:00.000Z"
                )
            )
        )

        let viewModel = NotificationsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()
        await viewModel.markAllAsRead()

        #expect(viewModel.isMarkingAllRead == false)
        #expect(viewModel.unreadCount == 0)
        #expect(viewModel.hasUnread == false)
        #expect(viewModel.badgeText == nil)
        #expect(viewModel.notifications[0].readAt == "2027-06-08T17:00:00.000Z")
        #expect(viewModel.notifications[1].readAt == "2027-06-08T17:00:00.000Z")
        #expect(viewModel.notifications[2].readAt == "2027-06-08T14:30:00.000Z")

        viewModel.selectedFilter = .unread
        #expect(viewModel.filteredNotifications.isEmpty)

        // Calling markAllAsRead again when nothing is unread avoids extra API requests.
        await viewModel.markAllAsRead()
        #expect(await repo.markAllReadCallCount == 1)
    }

    @Test("openNotification marks unread items read first and resolves all 4 navigation targets")
    func openNotificationMarksReadAndResolvesTargets() async {
        let repo = FakeNotificationRepository()
        let conversationItem = makeSampleNotification(
            id: "notif-conv",
            type: .newMessage,
            referenceType: .conversation,
            referenceID: sampleNotifConversationID,
            targetRole: nil,
            readAt: nil,
            createdAt: "2027-06-08T16:30:00.000Z"
        )
        let guestTripItem = makeSampleNotification(
            id: "notif-guest",
            type: .bookingConfirmed,
            referenceType: .booking,
            referenceID: sampleNotifBookingID,
            targetRole: .guest,
            readAt: nil,
            createdAt: "2027-06-08T16:20:00.000Z"
        )
        let hostBookingItem = makeSampleNotification(
            id: "notif-host",
            type: .bookingRequested,
            referenceType: .booking,
            referenceID: sampleNotifBookingID,
            targetRole: .host,
            readAt: "2027-06-08T16:15:00.000Z",
            createdAt: "2027-06-08T16:10:00.000Z"
        )
        let listingItem = makeSampleNotification(
            id: "notif-listing",
            type: .newReview,
            referenceType: .listing,
            referenceID: sampleNotifListingID,
            targetRole: .host,
            readAt: nil,
            createdAt: "2027-06-08T16:00:00.000Z"
        )

        let readConversationItem = makeSampleNotification(
            id: "notif-conv",
            type: .newMessage,
            referenceType: .conversation,
            referenceID: sampleNotifConversationID,
            targetRole: nil,
            readAt: "2027-06-08T17:00:00.000Z",
            createdAt: "2027-06-08T16:30:00.000Z"
        )
        let readGuestTripItem = makeSampleNotification(
            id: "notif-guest",
            type: .bookingConfirmed,
            referenceType: .booking,
            referenceID: sampleNotifBookingID,
            targetRole: .guest,
            readAt: "2027-06-08T17:01:00.000Z",
            createdAt: "2027-06-08T16:20:00.000Z"
        )

        await repo.enqueueList(
            .success(
                NotificationsListResponse(
                    notifications: [conversationItem, guestTripItem, hostBookingItem, listingItem],
                    unreadCount: 3
                )
            )
        )
        await repo.enqueueMarkRead(
            .success(
                MarkNotificationReadResponse(
                    notification: readConversationItem,
                    unreadCount: 2
                )
            )
        )
        await repo.enqueueMarkRead(
            .success(MarkNotificationReadResponse(notification: readGuestTripItem, unreadCount: 1))
        )
        // Simulate a network failure on mark-read for listingItem: target still resolves safely.
        await repo.enqueueMarkRead(.failure(NotificationError.network("")))

        let viewModel = NotificationsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        let convTarget = await viewModel.openNotification(conversationItem)
        #expect(convTarget == .conversation(id: sampleNotifConversationID))
        #expect(viewModel.unreadCount == 2)

        let guestTarget = await viewModel.openNotification(guestTripItem)
        #expect(guestTarget == .guestTrip(bookingID: sampleNotifBookingID))
        #expect(viewModel.unreadCount == 1)

        // Already-read host booking notification does not call markRead again.
        let hostTarget = await viewModel.openNotification(hostBookingItem)
        #expect(hostTarget == .hostBooking(bookingID: sampleNotifBookingID))

        // Failed markRead still returns the listing target and surfaces a retryable banner error.
        let listingTarget = await viewModel.openNotification(listingItem)
        #expect(listingTarget == .listing(id: sampleNotifListingID))
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)
        #expect(viewModel.unreadCount == 1)

        #expect(await repo.markReadCalls == ["notif-conv", "notif-guest", "notif-listing"])
    }

    @Test("Preserves notifications on poll network failure and recovers via retry")
    func networkErrorPreservesListAndRetryRecovers() async {
        let repo = FakeNotificationRepository()
        let initial = makeSampleNotification(
            id: "notif-1",
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        let refreshed = makeSampleNotification(
            id: "notif-2",
            type: .bookingConfirmed,
            targetRole: .guest,
            readAt: nil,
            createdAt: "2027-06-08T16:00:00.000Z"
        )

        await repo.enqueueList(
            .success(NotificationsListResponse(notifications: [initial], unreadCount: 1))
        )
        await repo.enqueueList(.failure(NotificationError.network("")))
        await repo.enqueueList(
            .success(
                NotificationsListResponse(notifications: [refreshed, initial], unreadCount: 2)
            )
        )

        let viewModel = NotificationsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.notifications == [initial])

        await viewModel.pollListOnce()
        #expect(viewModel.notifications == [initial])
        #expect(viewModel.unreadCount == 1)
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)
        #expect(viewModel.bannerError == NotificationError.defaultNetworkMessage)

        await viewModel.retry()
        #expect(viewModel.notifications == [refreshed, initial])
        #expect(viewModel.unreadCount == 2)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)
    }

    @Test("Handles 403 forbidden error on markAsRead without mutating state or offering retry")
    func forbiddenErrorHandling() async {
        let repo = FakeNotificationRepository()
        let existing = makeSampleNotification(id: "notif-own", readAt: nil)
        await repo.enqueueList(
            .success(NotificationsListResponse(notifications: [existing], unreadCount: 1))
        )
        await repo.enqueueMarkRead(
            .failure(
                NotificationError.forbidden("You cannot mark another user's notification as read.")
            )
        )

        let viewModel = NotificationsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        let result = await viewModel.markAsRead(id: "notif-other-user")
        #expect(result == nil)
        #expect(viewModel.markingReadIDs.isEmpty)
        #expect(viewModel.notifications == [existing])
        #expect(viewModel.unreadCount == 1)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)
        #expect(viewModel.bannerError == "You cannot mark another user's notification as read.")

        viewModel.clearError()
        #expect(viewModel.bannerError == nil)
    }

    @Test("runUnreadPollingLoop polls every 5s, stops on cancel, and stops on unauthorized")
    func unreadPollingLoopCancelsAndStopsOnUnauthorized() async {
        let repo = FakeNotificationRepository()
        let gate = NotificationPollingGate()
        await repo.enqueueUnreadCount(.success(1))
        await repo.enqueueUnreadCount(.success(4))

        let viewModel = NotificationsViewModel(
            repository: repo,
            sleep: { duration in try await gate.sleep(for: duration) }
        )

        let pollingTask = Task {
            await viewModel.runUnreadPollingLoop()
        }

        await gate.waitUntilSleepCount(1)
        #expect(await gate.recordedIntervals == [.seconds(5)])

        await gate.advanceOneTick()
        await gate.waitUntilSleepCount(2)
        #expect(viewModel.unreadCount == 1)
        #expect(viewModel.badgeText == "1")

        await gate.advanceOneTick()
        await gate.waitUntilSleepCount(3)
        #expect(viewModel.unreadCount == 4)
        #expect(await repo.unreadCountCallCount == 2)

        pollingTask.cancel()
        await pollingTask.value
        #expect(await repo.unreadCountCallCount == 2)
        #expect(viewModel.bannerError == nil)

        // A 401 unauthorized response stops the unread polling loop without sleeping again.
        let authRepo = FakeNotificationRepository()
        let authGate = NotificationPollingGate()
        await authRepo.enqueueUnreadCount(.failure(NotificationError.unauthorized))

        let authViewModel = NotificationsViewModel(
            repository: authRepo,
            sleep: { duration in try await authGate.sleep(for: duration) }
        )

        let authTask = Task {
            await authViewModel.runUnreadPollingLoop()
        }
        await authGate.waitUntilSleepCount(1)
        await authGate.advanceOneTick()
        await authTask.value

        #expect(authViewModel.isUnauthorized == true)
        #expect(await authRepo.unreadCountCallCount == 1)
        #expect(await authGate.recordedIntervals.count == 1)
    }

    @Test("runListPollingLoop polls every 5s, stops cleanly on cancel, and halts on unauthorized")
    func listPollingLoopCancelsAndStopsOnUnauthorized() async {
        let repo = FakeNotificationRepository()
        let gate = NotificationPollingGate()
        let first = makeSampleNotification(
            id: "notif-1",
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        let second = makeSampleNotification(
            id: "notif-2",
            type: .newMessage,
            referenceType: .conversation,
            referenceID: sampleNotifConversationID,
            targetRole: nil,
            readAt: nil,
            createdAt: "2027-06-08T15:05:00.000Z"
        )
        await repo.enqueueList(
            .success(NotificationsListResponse(notifications: [first], unreadCount: 1))
        )
        await repo.enqueueList(
            .success(NotificationsListResponse(notifications: [second, first], unreadCount: 2))
        )

        let viewModel = NotificationsViewModel(
            repository: repo,
            sleep: { duration in try await gate.sleep(for: duration) }
        )
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.notifications.map(\.id) == ["notif-1"])

        let pollingTask = Task {
            await viewModel.runListPollingLoop()
        }

        await gate.waitUntilSleepCount(1)
        #expect(await gate.recordedIntervals == [.seconds(5)])

        await gate.advanceOneTick()
        await gate.waitUntilSleepCount(2)
        #expect(viewModel.notifications.map(\.id) == ["notif-2", "notif-1"])
        #expect(viewModel.unreadCount == 2)
        #expect(await repo.listCalls.count == 2)

        pollingTask.cancel()
        await pollingTask.value
        #expect(await repo.listCalls.count == 2)
        #expect(viewModel.bannerError == nil)

        // A 401 unauthorized response stops the list polling loop cleanly.
        let authRepo = FakeNotificationRepository()
        let authGate = NotificationPollingGate()
        await authRepo.enqueueList(.failure(NotificationError.unauthorized))

        let authViewModel = NotificationsViewModel(
            repository: authRepo,
            sleep: { duration in try await authGate.sleep(for: duration) }
        )

        let authTask = Task {
            await authViewModel.runListPollingLoop()
        }
        await authGate.waitUntilSleepCount(1)
        await authGate.advanceOneTick()
        await authTask.value

        #expect(authViewModel.isUnauthorized == true)
        #expect(authViewModel.unreadCount == 0)
        #expect(authViewModel.bannerError == NotificationError.unauthorized.userMessage)
        #expect(authViewModel.canRetry == false)
        #expect(await authRepo.listCalls.count == 1)
        #expect(await authGate.recordedIntervals.count == 1)
    }

    @Test("Out-of-order concurrent markAsRead responses never regress unreadCount upward")
    func concurrentMarkAsReadOutOfOrderPreservesLowestUnreadCount() async {
        let repo = FakeNotificationRepository()
        let firstUnread = makeSampleNotification(
            id: "notif-first",
            readAt: nil,
            createdAt: "2027-06-08T16:00:00.000Z"
        )
        let secondUnread = makeSampleNotification(
            id: "notif-second",
            type: .newMessage,
            referenceType: .conversation,
            referenceID: sampleNotifConversationID,
            targetRole: nil,
            readAt: nil,
            createdAt: "2027-06-08T15:00:00.000Z"
        )
        let firstRead = makeSampleNotification(
            id: "notif-first",
            readAt: "2027-06-08T16:05:00.000Z",
            createdAt: "2027-06-08T16:00:00.000Z"
        )
        let secondRead = makeSampleNotification(
            id: "notif-second",
            type: .newMessage,
            referenceType: .conversation,
            referenceID: sampleNotifConversationID,
            targetRole: nil,
            readAt: "2027-06-08T16:06:00.000Z",
            createdAt: "2027-06-08T15:00:00.000Z"
        )

        await repo.enqueueList(
            .success(
                NotificationsListResponse(
                    notifications: [firstUnread, secondUnread],
                    unreadCount: 2
                )
            )
        )

        let firstBarrier = RequestBarrier()
        await repo.setMarkReadHandler { id in
            if id == "notif-first" {
                await firstBarrier.enterAndWaitForRelease()
                return MarkNotificationReadResponse(notification: firstRead, unreadCount: 1)
            }
            return MarkNotificationReadResponse(notification: secondRead, unreadCount: 0)
        }

        let viewModel = NotificationsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        let firstTask = Task {
            await viewModel.markAsRead(id: "notif-first")
        }
        await firstBarrier.waitUntilEntered()

        let secondResult = await viewModel.markAsRead(id: "notif-second")
        #expect(secondResult == secondRead)
        #expect(viewModel.unreadCount == 0)

        await firstBarrier.release()
        let firstResult = await firstTask.value
        #expect(firstResult == firstRead)
        #expect(viewModel.unreadCount == 0)
        #expect(viewModel.notifications.allSatisfy { !$0.isUnread })
        #expect(viewModel.markingReadIDs.isEmpty)
    }
}
