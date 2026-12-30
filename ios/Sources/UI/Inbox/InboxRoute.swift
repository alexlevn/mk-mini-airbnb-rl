import Foundation
import MiniAirbnbCore
import SwiftUI

enum InboxDestination: Hashable {
    case chat(
        conversationID: String,
        initialConversation: ConversationSummary?
    )
}

struct InboxRoute<Header: View>: View {
    @State private var viewModel: InboxViewModel
    @State private var pendingAction: PendingInboxAction?
    @State private var nextActionID = 0

    @Binding private var navigationPath: [InboxDestination]

    private let conversationRepository: any ConversationRepository
    private let currentUserID: String
    private let openedConversationEvent: ConversationSummary?
    private let onConsumeOpenedConversation: () -> Void
    @ViewBuilder private let header: () -> Header

    init(
        conversationRepository: any ConversationRepository,
        currentUserID: String,
        navigationPath: Binding<[InboxDestination]>,
        openedConversationEvent: ConversationSummary? = nil,
        onConsumeOpenedConversation: @escaping () -> Void = {},
        @ViewBuilder header: @escaping () -> Header
    ) {
        _viewModel = State(initialValue: InboxViewModel(repository: conversationRepository))
        _navigationPath = navigationPath
        self.conversationRepository = conversationRepository
        self.currentUserID = currentUserID
        self.openedConversationEvent = openedConversationEvent
        self.onConsumeOpenedConversation = onConsumeOpenedConversation
        self.header = header
    }

    var body: some View {
        InboxScreen(
            state: screenState,
            onSelectConversation: { conversationID in
                // Ignore rapid double-taps that would push duplicate chat destinations.
                guard navigationPath.isEmpty else {
                    return
                }
                let initialConversation = viewModel.conversations.first {
                    $0.id == conversationID
                }
                navigationPath.append(
                    .chat(
                        conversationID: conversationID,
                        initialConversation: initialConversation
                    )
                )
            },
            onRefresh: {
                await viewModel.refresh()
            },
            onRetry: {
                enqueue(.retry)
            },
            header: header
        )
        .task(id: navigationPath.isEmpty) {
            await viewModel.loadInitialIfNeeded()
            // Pause inbox list polling while a pushed chat screen runs its own detail poll.
            guard navigationPath.isEmpty else {
                return
            }
            await viewModel.runPollingLoop()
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
        .onChange(of: openedConversationEvent, initial: true) { _, openedConversation in
            guard let openedConversation else {
                return
            }
            viewModel.upsert(openedConversation)
            onConsumeOpenedConversation()
        }
        .navigationDestination(for: InboxDestination.self) { destination in
            switch destination {
            case .chat(let conversationID, let initialConversation):
                ChatRoute(
                    conversationID: conversationID,
                    currentUserID: currentUserID,
                    repository: conversationRepository,
                    initialConversation: initialConversation,
                    onConversationUpdated: { updatedConversation in
                        viewModel.upsert(updatedConversation)
                    }
                )
                // Force a fresh ChatViewModel when inboxPath swaps to another conversation ID.
                .id(conversationID)
            }
        }
    }

    private var screenState: InboxScreenState {
        InboxScreenState(
            items: viewModel.conversations.map(makeRowItem),
            isLoading: viewModel.isLoading,
            hasLoaded: viewModel.hasLoaded,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            canRetry: viewModel.canRetry
        )
    }

    private func makeRowItem(from conversation: ConversationSummary) -> InboxConversationRowItem {
        let bookingDateRangeSummary: String?
        if let booking = conversation.booking {
            let formattedCheckIn = formatIsoDate(booking.checkIn) ?? booking.checkIn
            let formattedCheckOut = formatIsoDate(booking.checkOut) ?? booking.checkOut
            bookingDateRangeSummary = "\(formattedCheckIn) – \(formattedCheckOut)"
        } else {
            bookingDateRangeSummary = nil
        }

        let lastMessagePreview: String?
        if let lastMessage = conversation.lastMessage {
            let trimmedBody = lastMessage.body.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmedBody.isEmpty {
                lastMessagePreview = nil
            } else if lastMessage.senderID == currentUserID {
                lastMessagePreview = "You: \(trimmedBody)"
            } else {
                lastMessagePreview = trimmedBody
            }
        } else {
            lastMessagePreview = nil
        }

        let rawTimestamp = conversation.lastMessageAt ?? conversation.createdAt
        let activityTimestampLabel =
            BookingDateFormatter.formatUtcTimestamp(rawTimestamp) ?? rawTimestamp

        return InboxConversationRowItem(
            id: conversation.id,
            counterpartName: conversation.counterpart.fullName,
            counterpartAvatarURL: viewModel.resolveMediaURL(
                path: conversation.counterpart.avatarURL
            ),
            viewerRole: conversation.viewerRole,
            listingTitle: conversation.listing.title,
            listingLocationSummary:
                "\(conversation.listing.neighborhood), \(conversation.listing.city)",
            bookingStatus: conversation.booking?.status,
            bookingDateRangeSummary: bookingDateRangeSummary,
            lastMessagePreview: lastMessagePreview,
            activityTimestampLabel: activityTimestampLabel,
            unreadCount: conversation.unreadCount
        )
    }

    private func enqueue(_ kind: PendingInboxAction.Kind) {
        // Ignore rapid duplicate taps while a retry or list load is already in flight.
        guard pendingAction == nil, !viewModel.isLoading else {
            return
        }
        nextActionID += 1
        pendingAction = PendingInboxAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingInboxAction.Kind) async {
        switch kind {
        case .retry:
            await viewModel.retry()
        }
    }
}

extension InboxRoute where Header == EmptyView {
    init(
        conversationRepository: any ConversationRepository,
        currentUserID: String,
        navigationPath: Binding<[InboxDestination]>,
        openedConversationEvent: ConversationSummary? = nil,
        onConsumeOpenedConversation: @escaping () -> Void = {}
    ) {
        self.init(
            conversationRepository: conversationRepository,
            currentUserID: currentUserID,
            navigationPath: navigationPath,
            openedConversationEvent: openedConversationEvent,
            onConsumeOpenedConversation: onConsumeOpenedConversation,
            header: { EmptyView() }
        )
    }
}

private struct PendingInboxAction: Equatable {
    enum Kind: Equatable {
        case retry
    }

    let id: Int
    let kind: Kind
}
