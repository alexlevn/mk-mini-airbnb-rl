import Foundation
import MiniAirbnbCore
import SwiftUI

struct ChatRoute: View {
    @State private var viewModel: ChatViewModel
    @State private var pendingAction: PendingChatAction?
    @State private var nextActionID = 0

    init(
        conversationID: String,
        currentUserID: String,
        repository: any ConversationRepository,
        initialConversation: ConversationSummary? = nil,
        onConversationUpdated: (@MainActor (ConversationSummary) -> Void)? = nil
    ) {
        _viewModel = State(
            initialValue: ChatViewModel(
                conversationID: conversationID,
                currentUserID: currentUserID,
                repository: repository,
                initialConversation: initialConversation,
                onConversationUpdated: onConversationUpdated
            )
        )
    }

    var body: some View {
        ChatScreen(
            state: screenState,
            draftBody: draftBodyBinding,
            onRefresh: {
                guard !viewModel.isSending else {
                    return
                }
                await viewModel.refresh()
            },
            onRetry: {
                enqueue(.retry)
            },
            onSend: {
                enqueue(.sendMessage)
            }
        )
        .task(id: viewModel.conversationID) {
            await viewModel.loadInitialIfNeeded()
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
    }

    private var draftBodyBinding: Binding<String> {
        Binding(
            get: { viewModel.draftBody },
            set: { newValue in
                guard newValue != viewModel.draftBody else {
                    return
                }
                viewModel.draftBody = newValue
            }
        )
    }

    private var screenState: ChatScreenState {
        let context = viewModel.conversation.map(makeContextCardState)
        let counterpartName = viewModel.conversation?.counterpart.fullName ?? "Conversation"

        return ChatScreenState(
            navigationTitle: counterpartName,
            context: context,
            messages: viewModel.messages.map { message in
                makeMessageItem(from: message, counterpartName: counterpartName)
            },
            composer: makeComposerState(),
            isLoading: viewModel.isLoading,
            hasLoaded: viewModel.hasLoaded,
            isForbidden: viewModel.isForbidden,
            isNotFound: viewModel.isNotFound,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            canRetry: viewModel.canRetry
        )
    }

    private func makeContextCardState(
        from conversation: ConversationSummary
    ) -> ChatContextCardState {
        let bookingDateRangeSummary: String?
        if let booking = conversation.booking {
            let formattedCheckIn = formatIsoDate(booking.checkIn) ?? booking.checkIn
            let formattedCheckOut = formatIsoDate(booking.checkOut) ?? booking.checkOut
            bookingDateRangeSummary = "\(formattedCheckIn) – \(formattedCheckOut)"
        } else {
            bookingDateRangeSummary = nil
        }

        return ChatContextCardState(
            counterpartName: conversation.counterpart.fullName,
            counterpartAvatarURL: viewModel.resolveMediaURL(
                path: conversation.counterpart.avatarURL
            ),
            viewerRole: conversation.viewerRole,
            listingTitle: conversation.listing.title,
            listingLocationSummary:
                "\(conversation.listing.neighborhood), \(conversation.listing.city)",
            listingPropertyTypeLabel: conversation.listing.propertyType.displayLabel,
            listingCoverPhotoURL: viewModel.resolveMediaURL(
                path: conversation.listing.coverPhotoURL
            ),
            bookingStatus: conversation.booking?.status,
            bookingDateRangeSummary: bookingDateRangeSummary
        )
    }

    private func makeMessageItem(
        from message: ConversationMessage,
        counterpartName: String
    ) -> ChatMessageItem {
        let isFromCurrentUser = message.senderID == viewModel.currentUserID
        let timestampLabel =
            BookingDateFormatter.formatUtcTimestamp(message.createdAt) ?? message.createdAt
        let readAtLabel: String?
        if let readAt = message.readAt {
            readAtLabel = BookingDateFormatter.formatUtcTimestamp(readAt) ?? readAt
        } else {
            readAtLabel = nil
        }

        return ChatMessageItem(
            id: message.id,
            body: message.body,
            isFromCurrentUser: isFromCurrentUser,
            senderLabel: isFromCurrentUser ? "You" : counterpartName,
            timestampLabel: timestampLabel,
            isRead: message.readAt != nil,
            readAtLabel: readAtLabel
        )
    }

    private func makeComposerState() -> ChatComposerState {
        let rawDraft = viewModel.draftBody
        let trimmedDraft = rawDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        let maxLength = ConversationConstraints.maxMessageBodyLength
        let characterCount = trimmedDraft.count
        let isOverLimit = characterCount > maxLength
        let hasInvalidCharacter = rawDraft.unicodeScalars.contains("\0")

        let validationError: String?
        if hasInvalidCharacter {
            validationError = "Message body contains invalid characters."
        } else if isOverLimit {
            validationError = "Message body must be at most \(maxLength) characters."
        } else {
            validationError = viewModel.validationError
        }

        let canSend =
            !viewModel.isSending
            && !viewModel.isForbidden
            && !viewModel.isNotFound
            && !trimmedDraft.isEmpty
            && !isOverLimit
            && !hasInvalidCharacter

        return ChatComposerState(
            characterCount: characterCount,
            maxLength: maxLength,
            isOverLimit: isOverLimit,
            validationError: validationError,
            isSending: viewModel.isSending,
            canSend: canSend
        )
    }

    private func enqueue(_ kind: PendingChatAction.Kind) {
        // Ignore rapid duplicate taps while a send or retry action is already in flight.
        guard pendingAction == nil else {
            return
        }
        switch kind {
        case .retry:
            guard !viewModel.isLoading, !viewModel.isSending else {
                return
            }
        case .sendMessage:
            guard !viewModel.isSending, !viewModel.isForbidden, !viewModel.isNotFound else {
                return
            }
        }
        nextActionID += 1
        pendingAction = PendingChatAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingChatAction.Kind) async {
        switch kind {
        case .retry:
            await viewModel.retry()
        case .sendMessage:
            await viewModel.sendMessage()
        }
    }
}

private struct PendingChatAction: Equatable {
    enum Kind: Equatable {
        case retry
        case sendMessage
    }

    let id: Int
    let kind: Kind
}
