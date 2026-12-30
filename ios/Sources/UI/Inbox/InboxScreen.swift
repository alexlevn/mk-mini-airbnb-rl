import Foundation
import MiniAirbnbCore
import SwiftUI

struct InboxConversationRowItem: Equatable, Identifiable {
    let id: String
    let counterpartName: String
    let counterpartAvatarURL: URL?
    let viewerRole: ConversationRole
    let listingTitle: String
    let listingLocationSummary: String
    let bookingStatus: BookingStatus?
    let bookingDateRangeSummary: String?
    let lastMessagePreview: String?
    let activityTimestampLabel: String
    let unreadCount: Int
}

struct InboxScreenState: Equatable {
    let items: [InboxConversationRowItem]
    let isLoading: Bool
    let hasLoaded: Bool
    let bannerError: String?
    let isNetworkError: Bool
    let canRetry: Bool

    init(
        items: [InboxConversationRowItem],
        isLoading: Bool = false,
        hasLoaded: Bool = true,
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false
    ) {
        self.items = items
        self.isLoading = isLoading
        self.hasLoaded = hasLoaded
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
    }
}

struct InboxScreen<Header: View>: View {
    let state: InboxScreenState
    let onSelectConversation: (String) -> Void
    let onRefresh: () async -> Void
    let onRetry: () -> Void
    @ViewBuilder let header: () -> Header

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header()
                feedbackSection
                inboxContent
            }
            .padding(16)
        }
        .refreshable {
            await onRefresh()
        }
        .background(AppTheme.Colors.background)
        .navigationTitle("Inbox")
        .navigationBarTitleDisplayMode(.large)
    }

    @ViewBuilder
    private var feedbackSection: some View {
        if let bannerError = state.bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: state.isNetworkError,
                showRetry: state.isNetworkError || state.canRetry,
                isRetrying: state.isLoading,
                onRetry: onRetry
            )
        }
    }

    @ViewBuilder
    private var inboxContent: some View {
        if state.items.isEmpty, !state.hasLoaded, state.bannerError == nil {
            InboxLoadingCard()
        } else if !state.hasLoaded, state.items.isEmpty, state.bannerError != nil {
            EmptyView()
        } else if state.items.isEmpty {
            InboxEmptyCard()
        } else {
            InboxConversationListSection(
                items: state.items,
                onSelectConversation: onSelectConversation
            )
        }
    }
}

extension InboxScreen where Header == EmptyView {
    init(
        state: InboxScreenState,
        onSelectConversation: @escaping (String) -> Void,
        onRefresh: @escaping () async -> Void,
        onRetry: @escaping () -> Void
    ) {
        self.state = state
        self.onSelectConversation = onSelectConversation
        self.onRefresh = onRefresh
        self.onRetry = onRetry
        self.header = { EmptyView() }
    }
}

// MARK: - Shared Badges

struct ConversationRoleBadge: View {
    let role: ConversationRole

    var body: some View {
        let presentation = ConversationRolePresentation(role: role)

        Label {
            Text(presentation.title)
                .font(AppTheme.Fonts.badge)
                .lineLimit(1)
        } icon: {
            Image(systemName: presentation.symbolName)
                .font(AppTheme.Fonts.badge)
                .accessibilityHidden(true)
        }
        .foregroundStyle(presentation.foreground)
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(presentation.background, in: AppTheme.Shapes.badge)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Role: \(role.displayLabel)")
    }
}

private struct ConversationRolePresentation {
    let title: LocalizedStringKey
    let symbolName: String
    let foreground: Color
    let background: Color

    init(role: ConversationRole) {
        switch role {
        case .guest:
            title = "As Guest"
            symbolName = "suitcase.fill"
            foreground = AppTheme.Colors.successForeground
            background = AppTheme.Colors.successBackground
        case .host:
            title = "As Host"
            symbolName = "house.fill"
            foreground = AppTheme.Colors.warningForeground
            background = AppTheme.Colors.warningBackground
        }
    }
}

private struct UnreadCountBadge: View {
    let count: Int

    var body: some View {
        Label {
            Text("\(count) unread")
                .font(AppTheme.Fonts.badge)
                .monospacedDigit()
                .lineLimit(1)
        } icon: {
            Image(systemName: "envelope.badge.fill")
                .font(AppTheme.Fonts.badge)
                .accessibilityHidden(true)
        }
        .foregroundStyle(AppTheme.Colors.dangerForeground)
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(AppTheme.Colors.dangerBackground, in: AppTheme.Shapes.badge)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(count) unread \(count == 1 ? "message" : "messages")")
    }
}

// MARK: - Subviews

private struct InboxLoadingCard: View {
    var body: some View {
        AuthCard {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading your conversations...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct InboxEmptyCard: View {
    var body: some View {
        AuthCard {
            Label {
                Text("No conversations yet")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "bubble.left.and.bubble.right")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text(
                "Messages with hosts and guests stay here across both Guest and Host modes. Start a conversation from a listing or booking."
            )
            .font(AppTheme.Fonts.subheadline)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct InboxConversationListSection: View {
    let items: [InboxConversationRowItem]
    let onSelectConversation: (String) -> Void

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 12) {
            ForEach(items) { item in
                InboxConversationCard(
                    item: item,
                    onSelect: onSelectConversation
                )
            }
        }
    }
}

private struct InboxConversationCard: View {
    let item: InboxConversationRowItem
    let onSelect: (String) -> Void

    var body: some View {
        Button {
            onSelect(item.id)
        } label: {
            VStack(alignment: .leading, spacing: 12) {
                headerRow
                listingSummaryBlock
                bookingRow
                messagePreviewBlock
                Divider()
                footerRow
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .padding(16)
            .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
            .overlay(
                AppTheme.Shapes.card.stroke(
                    item.unreadCount > 0 ? AppTheme.Colors.accent : AppTheme.Colors.border,
                    lineWidth: item.unreadCount > 0 ? 1.25 : 0.5
                )
            )
            .contentShape(AppTheme.Shapes.card)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityHint(
            "Opens conversation with \(item.counterpartName) for \(item.listingTitle)"
        )
    }

    private var headerRow: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 12) {
                counterpartIdentity
                Spacer(minLength: 8)
                badgeCluster
            }

            VStack(alignment: .leading, spacing: 10) {
                counterpartIdentity
                badgeCluster
            }
        }
    }

    private var counterpartIdentity: some View {
        HStack(alignment: .center, spacing: 12) {
            UserAvatarView(
                fullName: item.counterpartName,
                avatarURL: item.counterpartAvatarURL,
                size: 44
            )

            VStack(alignment: .leading, spacing: 2) {
                Text(item.counterpartName)
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .multilineTextAlignment(.leading)
                    .lineLimit(2)

                Text(item.listingTitle)
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .multilineTextAlignment(.leading)
                    .lineLimit(1)
            }
        }
    }

    private var badgeCluster: some View {
        HStack(spacing: 6) {
            ConversationRoleBadge(role: item.viewerRole)
            if item.unreadCount > 0 {
                UnreadCountBadge(count: item.unreadCount)
            }
        }
    }

    private var listingSummaryBlock: some View {
        Label {
            Text(item.listingLocationSummary)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .lineLimit(1)
        } icon: {
            Image(systemName: "mappin.and.ellipse")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.accent)
                .accessibilityHidden(true)
        }
    }

    @ViewBuilder
    private var bookingRow: some View {
        if let bookingStatus = item.bookingStatus,
            let dateRangeSummary = item.bookingDateRangeSummary
        {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 8) {
                    BookingStatusBadge(status: bookingStatus)
                    Text(dateRangeSummary)
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.primaryText)
                        .lineLimit(1)
                }

                VStack(alignment: .leading, spacing: 6) {
                    BookingStatusBadge(status: bookingStatus)
                    Text(dateRangeSummary)
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.primaryText)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private var messagePreviewBlock: some View {
        Group {
            if let lastMessagePreview = item.lastMessagePreview {
                Text(lastMessagePreview)
                    .font(
                        item.unreadCount > 0
                            ? AppTheme.Fonts.metricValue
                            : AppTheme.Fonts.subheadline
                    )
                    .foregroundStyle(
                        item.unreadCount > 0
                            ? AppTheme.Colors.primaryText
                            : AppTheme.Colors.secondaryText
                    )
                    .multilineTextAlignment(.leading)
                    .lineLimit(2)
            } else {
                Text("No messages yet. Tap to start the conversation.")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .multilineTextAlignment(.leading)
                    .lineLimit(2)
            }
        }
    }

    private var footerRow: some View {
        HStack(alignment: .center, spacing: 8) {
            Label {
                Text(item.activityTimestampLabel)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .lineLimit(1)
            } icon: {
                Image(systemName: "clock")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .accessibilityHidden(true)
            }

            Spacer(minLength: 8)

            Image(systemName: "chevron.right")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .accessibilityHidden(true)
        }
    }
}

// MARK: - Previews

private enum InboxPreviewData {
    static let sampleItems: [InboxConversationRowItem] = [
        InboxConversationRowItem(
            id: "conv-1",
            counterpartName: "Jordan Lee",
            counterpartAvatarURL: nil,
            viewerRole: .guest,
            listingTitle: "Sunlit Cedar Loft",
            listingLocationSummary: "Pearl District, Portland",
            bookingStatus: .confirmed,
            bookingDateRangeSummary: "May 10, 2027 – May 13, 2027",
            lastMessagePreview: "Looking forward to hosting you next week! Let me know your ETA.",
            activityTimestampLabel: "May 8, 2027, 14:30 UTC",
            unreadCount: 2
        ),
        InboxConversationRowItem(
            id: "conv-2",
            counterpartName: "Alex Morgan",
            counterpartAvatarURL: nil,
            viewerRole: .host,
            listingTitle: "Harbor View Studio",
            listingLocationSummary: "Ballard, Seattle",
            bookingStatus: .pending,
            bookingDateRangeSummary: "Jun 2, 2027 – Jun 5, 2027",
            lastMessagePreview:
                "You: Thanks for reaching out! Early bag drop is available after noon.",
            activityTimestampLabel: "May 7, 2027, 09:15 UTC",
            unreadCount: 0
        ),
    ]
}

#Preview("Inbox - Light") {
    NavigationStack {
        InboxScreen(
            state: InboxScreenState(items: InboxPreviewData.sampleItems),
            onSelectConversation: { _ in },
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Inbox - Dark") {
    NavigationStack {
        InboxScreen(
            state: InboxScreenState(items: InboxPreviewData.sampleItems),
            onSelectConversation: { _ in },
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.dark)
}
