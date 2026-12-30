import Foundation
import MiniAirbnbCore
import SwiftUI

struct NotificationsRoute: View {
    private let viewModel: NotificationsViewModel
    private let onNavigateToTarget: (NotificationNavigationTarget) -> Void
    private let onClose: () -> Void

    @State private var pendingAction: PendingNotificationsAction?
    @State private var nextActionID = 0

    init(
        viewModel: NotificationsViewModel,
        onNavigateToTarget: @escaping (NotificationNavigationTarget) -> Void,
        onClose: @escaping () -> Void
    ) {
        self.viewModel = viewModel
        self.onNavigateToTarget = onNavigateToTarget
        self.onClose = onClose
    }

    var body: some View {
        NavigationStack {
            NotificationsScreen(
                state: screenState,
                onSelectFilter: { filter in
                    viewModel.selectedFilter = filter
                },
                onSelectNotification: { notificationID in
                    enqueue(.openNotification(id: notificationID))
                },
                onMarkRead: { notificationID in
                    enqueue(.markRead(id: notificationID))
                },
                onMarkAllRead: {
                    enqueue(.markAllRead)
                },
                onRefresh: {
                    // Skip pull-to-refresh while a read mutation is in flight to avoid stale overwrites.
                    guard !viewModel.isMarkingAllRead, viewModel.markingReadIDs.isEmpty else {
                        return
                    }
                    await viewModel.refresh()
                },
                onRetry: {
                    enqueue(.retry)
                },
                onClose: onClose
            )
        }
        .task {
            if viewModel.hasLoaded {
                await viewModel.refresh()
            } else {
                await viewModel.loadInitialIfNeeded()
            }
            await viewModel.runListPollingLoop()
        }
        .task(id: pendingAction) {
            guard let action = pendingAction else {
                return
            }
            defer {
                if pendingAction == action {
                    pendingAction = nil
                }
            }
            await perform(action.kind)
        }
    }

    private var screenState: NotificationsScreenState {
        NotificationsScreenState(
            items: viewModel.filteredNotifications.map(NotificationRowItem.init(notification:)),
            totalCount: viewModel.notifications.count,
            unreadCount: viewModel.unreadCount,
            selectedFilter: viewModel.selectedFilter,
            isLoading: viewModel.isLoading,
            hasLoaded: viewModel.hasLoaded,
            isMarkingAllRead: viewModel.isMarkingAllRead,
            markingReadIDs: viewModel.markingReadIDs,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            canRetry: viewModel.canRetry
        )
    }

    private func enqueue(_ kind: PendingNotificationsAction.Kind) {
        // Ignore rapid duplicate taps while a notification action is already running.
        guard pendingAction == nil else {
            return
        }
        nextActionID += 1
        pendingAction = PendingNotificationsAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingNotificationsAction.Kind) async {
        switch kind {
        case .openNotification(let id):
            guard let item = viewModel.notifications.first(where: { $0.id == id }) else {
                return
            }
            let target = await viewModel.openNotification(item)
            guard !Task.isCancelled else {
                return
            }
            onNavigateToTarget(target)
        case .markRead(let id):
            _ = await viewModel.markAsRead(id: id)
        case .markAllRead:
            await viewModel.markAllAsRead()
        case .retry:
            await viewModel.retry()
        }
    }
}

private struct PendingNotificationsAction: Equatable {
    enum Kind: Equatable {
        case openNotification(id: String)
        case markRead(id: String)
        case markAllRead
        case retry
    }

    let id: Int
    let kind: Kind
}
