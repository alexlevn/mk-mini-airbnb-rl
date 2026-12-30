import Foundation
import MiniAirbnbCore
import SwiftUI

struct ChatContextCardState: Equatable {
    let counterpartName: String
    let counterpartAvatarURL: URL?
    let viewerRole: ConversationRole
    let listingTitle: String
    let listingLocationSummary: String
    let listingPropertyTypeLabel: String
    let listingCoverPhotoURL: URL?
    let bookingStatus: BookingStatus?
    let bookingDateRangeSummary: String?
}

struct ChatMessageItem: Equatable, Identifiable {
    let id: String
    let body: String
    let isFromCurrentUser: Bool
    let senderLabel: String
    let timestampLabel: String
    let isRead: Bool
    let readAtLabel: String?
}

struct ChatComposerState: Equatable {
    let characterCount: Int
    let maxLength: Int
    let isOverLimit: Bool
    let validationError: String?
    let isSending: Bool
    let canSend: Bool

    init(
        characterCount: Int = 0,
        maxLength: Int = ConversationConstraints.maxMessageBodyLength,
        isOverLimit: Bool = false,
        validationError: String? = nil,
        isSending: Bool = false,
        canSend: Bool = false
    ) {
        self.characterCount = characterCount
        self.maxLength = maxLength
        self.isOverLimit = isOverLimit
        self.validationError = validationError
        self.isSending = isSending
        self.canSend = canSend
    }
}

struct ChatScreenState: Equatable {
    let navigationTitle: String
    let context: ChatContextCardState?
    let messages: [ChatMessageItem]
    let composer: ChatComposerState
    let isLoading: Bool
    let hasLoaded: Bool
    let isForbidden: Bool
    let isNotFound: Bool
    let bannerError: String?
    let isNetworkError: Bool
    let canRetry: Bool

    init(
        navigationTitle: String = "Conversation",
        context: ChatContextCardState? = nil,
        messages: [ChatMessageItem] = [],
        composer: ChatComposerState = ChatComposerState(),
        isLoading: Bool = false,
        hasLoaded: Bool = true,
        isForbidden: Bool = false,
        isNotFound: Bool = false,
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false
    ) {
        self.navigationTitle = navigationTitle
        self.context = context
        self.messages = messages
        self.composer = composer
        self.isLoading = isLoading
        self.hasLoaded = hasLoaded
        self.isForbidden = isForbidden
        self.isNotFound = isNotFound
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
    }
}

struct ChatScreen: View {
    let state: ChatScreenState
    @Binding var draftBody: String
    let onRefresh: () async -> Void
    let onRetry: () -> Void
    let onSend: () -> Void

    @FocusState private var isComposerFocused: Bool

    private static let bottomAnchorID = "chat-bottom-anchor"

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    mainContent
                    Color.clear
                        .frame(height: 1)
                        .id(Self.bottomAnchorID)
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .refreshable {
                await onRefresh()
            }
            .onChange(of: state.messages.last?.id, initial: true) { _, lastMessageID in
                guard lastMessageID != nil else {
                    return
                }
                withAnimation(.easeOut(duration: 0.2)) {
                    proxy.scrollTo(Self.bottomAnchorID, anchor: .bottom)
                }
            }
        }
        .background(AppTheme.Colors.background)
        .safeAreaInset(edge: .bottom) {
            if !state.isForbidden && !state.isNotFound {
                ChatComposerBar(
                    draftBody: $draftBody,
                    composer: state.composer,
                    isFocused: $isComposerFocused,
                    onSend: {
                        isComposerFocused = false
                        onSend()
                    }
                )
            }
        }
        .navigationTitle(state.navigationTitle)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") {
                    isComposerFocused = false
                }
            }
        }
    }

    @ViewBuilder
    private var mainContent: some View {
        if state.isForbidden {
            ChatUnavailableCard(
                symbolName: "lock.shield",
                heading: "Access denied",
                message: state.bannerError
                    ?? "You do not have permission to access this conversation."
            )
        } else if state.isNotFound {
            ChatUnavailableCard(
                symbolName: "bubble.left.and.exclamationmark.bubble.right",
                heading: "Not found",
                message: state.bannerError ?? "This conversation could not be found."
            )
        } else {
            activeConversationContent
        }
    }

    @ViewBuilder
    private var activeConversationContent: some View {
        if let context = state.context {
            ChatContextCard(context: context)
        }

        if let bannerError = state.bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: state.isNetworkError,
                showRetry: state.isNetworkError || state.canRetry,
                isRetrying: state.isLoading || state.composer.isSending,
                onRetry: onRetry
            )
        }

        if !state.hasLoaded, state.messages.isEmpty, state.bannerError == nil {
            ChatLoadingCard()
        } else if state.hasLoaded, state.messages.isEmpty {
            ChatEmptyThreadCard()
        } else if !state.messages.isEmpty {
            ChatMessagesList(messages: state.messages)
        }
    }
}

// MARK: - Context Card

private struct ChatContextCard: View {
    let context: ChatContextCardState

    var body: some View {
        AuthCard {
            counterpartHeader
            Divider()
            listingRow
            bookingSummaryRow
        }
    }

    private var counterpartHeader: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 12) {
                counterpartIdentity
                Spacer(minLength: 8)
                ConversationRoleBadge(role: context.viewerRole)
            }

            VStack(alignment: .leading, spacing: 10) {
                counterpartIdentity
                ConversationRoleBadge(role: context.viewerRole)
            }
        }
    }

    private var counterpartIdentity: some View {
        HStack(alignment: .center, spacing: 12) {
            UserAvatarView(
                fullName: context.counterpartName,
                avatarURL: context.counterpartAvatarURL,
                size: 44
            )

            VStack(alignment: .leading, spacing: 2) {
                Text(context.counterpartName)
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .lineLimit(2)

                Text(
                    context.viewerRole == .guest
                        ? "Host of this stay"
                        : "Guest for this stay"
                )
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var listingRow: some View {
        HStack(alignment: .top, spacing: 12) {
            ChatListingThumbnail(url: context.listingCoverPhotoURL)

            VStack(alignment: .leading, spacing: 4) {
                Text(context.listingTitle)
                    .font(AppTheme.Fonts.metricValue)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .lineLimit(2)

                Text("\(context.listingPropertyTypeLabel) · \(context.listingLocationSummary)")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .lineLimit(2)
            }
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var bookingSummaryRow: some View {
        if let bookingStatus = context.bookingStatus,
            let bookingDateRangeSummary = context.bookingDateRangeSummary
        {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 8) {
                    BookingStatusBadge(status: bookingStatus)
                    Text(bookingDateRangeSummary)
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.primaryText)
                        .lineLimit(1)
                }

                VStack(alignment: .leading, spacing: 6) {
                    BookingStatusBadge(status: bookingStatus)
                    Text(bookingDateRangeSummary)
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.primaryText)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }
}

private struct ChatListingThumbnail: View {
    let url: URL?

    var body: some View {
        ZStack {
            AppTheme.Colors.subtleSurface

            if let url {
                AsyncImage(url: url) { phase in
                    switch phase {
                    case .empty:
                        ProgressView()
                            .accessibilityHidden(true)
                    case .success(let image):
                        image
                            .resizable()
                            .scaledToFill()
                    case .failure:
                        placeholderIcon
                    @unknown default:
                        placeholderIcon
                    }
                }
            } else {
                placeholderIcon
            }
        }
        .frame(width: 56, height: 56)
        .clipShape(AppTheme.Shapes.subtlePanel)
        .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityHidden(true)
    }

    private var placeholderIcon: some View {
        Image(systemName: "house")
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .accessibilityHidden(true)
    }
}

// MARK: - Messages List & Bubbles

private struct ChatMessagesList: View {
    let messages: [ChatMessageItem]

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 12) {
            ForEach(messages) { message in
                ChatMessageBubble(message: message)
            }
        }
    }
}

private struct ChatMessageBubble: View {
    let message: ChatMessageItem

    var body: some View {
        HStack(alignment: .bottom, spacing: 0) {
            if message.isFromCurrentUser {
                Spacer(minLength: 40)
            }

            VStack(
                alignment: message.isFromCurrentUser ? .trailing : .leading,
                spacing: 6
            ) {
                Text(message.senderLabel)
                    .font(AppTheme.Fonts.badge)
                    .foregroundStyle(
                        message.isFromCurrentUser
                            ? AppTheme.Colors.accent
                            : AppTheme.Colors.secondaryText
                    )

                Text(message.body)
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)

                metadataRow
            }
            .padding(12)
            .background(bubbleBackground, in: AppTheme.Shapes.card)
            .overlay(
                AppTheme.Shapes.card.stroke(
                    bubbleBorderColor,
                    lineWidth: message.isFromCurrentUser ? 1 : 0.5
                )
            )

            if !message.isFromCurrentUser {
                Spacer(minLength: 40)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(accessibilitySummary)
    }

    private var bubbleBackground: Color {
        message.isFromCurrentUser
            ? AppTheme.Colors.accent.opacity(0.12)
            : AppTheme.Colors.cardSurface
    }

    private var bubbleBorderColor: Color {
        message.isFromCurrentUser
            ? AppTheme.Colors.accent.opacity(0.45)
            : AppTheme.Colors.border
    }

    private var metadataRow: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                timestampText
                readBadge
            }

            VStack(
                alignment: message.isFromCurrentUser ? .trailing : .leading,
                spacing: 4
            ) {
                timestampText
                readBadge
            }
        }
    }

    private var timestampText: some View {
        Text(message.timestampLabel)
            .font(AppTheme.Fonts.metricLabel)
            .foregroundStyle(AppTheme.Colors.secondaryText)
    }

    @ViewBuilder
    private var readBadge: some View {
        if message.isFromCurrentUser, message.isRead {
            Label {
                Text("Read")
                    .font(AppTheme.Fonts.badge)
            } icon: {
                Image(systemName: "checkmark.circle.fill")
                    .font(AppTheme.Fonts.badge)
                    .accessibilityHidden(true)
            }
            .foregroundStyle(AppTheme.Colors.successForeground)
        }
    }

    private var accessibilitySummary: String {
        var summary = "\(message.senderLabel): \(message.body). Sent \(message.timestampLabel)."
        if message.isFromCurrentUser, message.isRead {
            if let readAtLabel = message.readAtLabel {
                summary += " Read \(readAtLabel)."
            } else {
                summary += " Read."
            }
        }
        return summary
    }
}

// MARK: - Composer Bar

private struct ChatComposerBar: View {
    @Binding var draftBody: String
    let composer: ChatComposerState
    let isFocused: FocusState<Bool>.Binding
    let onSend: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            headerRow
            inputRow
            if let validationError = composer.validationError {
                Text(validationError)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.dangerForeground)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .background(AppTheme.Colors.cardSurface)
        .overlay(alignment: .top) {
            Divider()
        }
    }

    private var headerRow: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("Message")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.primaryText)

            Spacer(minLength: 8)

            Text("\(composer.characterCount) / \(composer.maxLength)")
                .font(AppTheme.Fonts.metricLabel)
                .monospacedDigit()
                .foregroundStyle(
                    composer.isOverLimit
                        ? AppTheme.Colors.dangerForeground
                        : AppTheme.Colors.secondaryText
                )
                .accessibilityLabel(
                    "\(composer.characterCount) of \(composer.maxLength) characters"
                )
        }
    }

    private var inputRow: some View {
        HStack(alignment: .bottom, spacing: 10) {
            TextField(
                "Write a message...",
                text: $draftBody,
                axis: .vertical
            )
            .font(AppTheme.Fonts.subheadline)
            .lineLimit(1...5)
            .focused(isFocused)
            .disabled(composer.isSending)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 44, alignment: .topLeading)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(
                AppTheme.Shapes.subtlePanel.stroke(
                    fieldBorderColor,
                    lineWidth: composer.validationError != nil || composer.isOverLimit ? 1.25 : 0.5
                )
            )

            Button(action: onSend) {
                HStack(spacing: 6) {
                    if composer.isSending {
                        ProgressView()
                            .controlSize(.small)
                            .accessibilityHidden(true)
                    } else {
                        Image(systemName: "paperplane.fill")
                            .accessibilityHidden(true)
                        Text("Send")
                            .font(AppTheme.Fonts.buttonLabel)
                            .lineLimit(1)
                    }
                }
                .padding(.horizontal, 12)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.borderedProminent)
            .tint(AppTheme.Colors.accent)
            .disabled(!composer.canSend)
            .accessibilityLabel(composer.isSending ? "Sending message" : "Send message")
        }
    }

    private var fieldBorderColor: Color {
        if composer.validationError != nil || composer.isOverLimit {
            return AppTheme.Colors.dangerForeground
        }
        return AppTheme.Colors.border
    }
}

// MARK: - Status Cards

private struct ChatLoadingCard: View {
    var body: some View {
        AuthCard {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading messages...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct ChatEmptyThreadCard: View {
    var body: some View {
        AuthCard {
            Label {
                Text("No messages yet")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "bubble.left.and.text.bubble.right")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text("Send the first message below to coordinate arrival times or ask stay questions.")
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct ChatUnavailableCard: View {
    let symbolName: String
    let heading: LocalizedStringKey
    let message: String

    var body: some View {
        AuthCard {
            Label {
                Text(heading)
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: symbolName)
                    .foregroundStyle(AppTheme.Colors.dangerForeground)
                    .accessibilityHidden(true)
            }

            Text(message)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: - Previews

private enum ChatPreviewData {
    static let context = ChatContextCardState(
        counterpartName: "Jordan Lee",
        counterpartAvatarURL: nil,
        viewerRole: .guest,
        listingTitle: "Sunlit Cedar Loft",
        listingLocationSummary: "Pearl District, Portland",
        listingPropertyTypeLabel: "Loft",
        listingCoverPhotoURL: nil,
        bookingStatus: .confirmed,
        bookingDateRangeSummary: "May 10, 2027 – May 13, 2027"
    )

    static let messages: [ChatMessageItem] = [
        ChatMessageItem(
            id: "msg-1",
            body: "Hi Jordan, is self check-in available if my train arrives at 6 PM?",
            isFromCurrentUser: true,
            senderLabel: "You",
            timestampLabel: "May 8, 2027, 14:15 UTC",
            isRead: true,
            readAtLabel: "May 8, 2027, 14:20 UTC"
        ),
        ChatMessageItem(
            id: "msg-2",
            body:
                "Hi! Yes, self check-in is available any time after 3 PM. Looking forward to hosting you.",
            isFromCurrentUser: false,
            senderLabel: "Jordan Lee",
            timestampLabel: "May 8, 2027, 14:22 UTC",
            isRead: true,
            readAtLabel: "May 8, 2027, 14:25 UTC"
        ),
    ]
}

private struct ChatScreenPreviewHost: View {
    @State private var draftBody = "Sounds great, thank you!"

    var body: some View {
        NavigationStack {
            ChatScreen(
                state: ChatScreenState(
                    navigationTitle: "Jordan Lee",
                    context: ChatPreviewData.context,
                    messages: ChatPreviewData.messages,
                    composer: ChatComposerState(
                        characterCount: draftBody.trimmingCharacters(in: .whitespacesAndNewlines)
                            .count,
                        maxLength: ConversationConstraints.maxMessageBodyLength,
                        isOverLimit: false,
                        validationError: nil,
                        isSending: false,
                        canSend: !draftBody.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    )
                ),
                draftBody: $draftBody,
                onRefresh: {},
                onRetry: {},
                onSend: {}
            )
        }
    }
}

#Preview("Chat - Light") {
    ChatScreenPreviewHost()
        .preferredColorScheme(.light)
}

#Preview("Chat - Dark") {
    ChatScreenPreviewHost()
        .preferredColorScheme(.dark)
}
