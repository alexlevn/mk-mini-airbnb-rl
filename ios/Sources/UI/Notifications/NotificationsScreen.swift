import Foundation
import MiniAirbnbCore
import SwiftUI

struct NotificationRowItem: Equatable, Identifiable {
    let id: String
    let type: NotificationType
    let title: String
    let body: String
    let referenceType: NotificationReferenceType
    let targetRole: NotificationTargetRole?
    let isUnread: Bool
    let createdAtLabel: String

    init(
        id: String,
        type: NotificationType,
        title: String,
        body: String,
        referenceType: NotificationReferenceType,
        targetRole: NotificationTargetRole? = nil,
        isUnread: Bool,
        createdAtLabel: String
    ) {
        self.id = id
        self.type = type
        self.title = title
        self.body = body
        self.referenceType = referenceType
        self.targetRole = targetRole
        self.isUnread = isUnread
        self.createdAtLabel = createdAtLabel
    }

    init(notification: NotificationItem) {
        id = notification.id
        type = notification.type
        title = notification.title
        body = notification.body
        referenceType = notification.referenceType
        targetRole = notification.targetRole
        isUnread = notification.isUnread
        createdAtLabel =
            BookingDateFormatter.formatUtcTimestamp(notification.createdAt)
            ?? notification.createdAt
    }
}

struct NotificationsScreenState: Equatable {
    let items: [NotificationRowItem]
    let totalCount: Int
    let unreadCount: Int
    let selectedFilter: NotificationsFilter
    let isLoading: Bool
    let hasLoaded: Bool
    let isMarkingAllRead: Bool
    let markingReadIDs: Set<String>
    let bannerError: String?
    let isNetworkError: Bool
    let canRetry: Bool

    var canMarkAllRead: Bool {
        unreadCount > 0 && !isMarkingAllRead && markingReadIDs.isEmpty
    }

    var isAnyMutationInFlight: Bool {
        isMarkingAllRead || !markingReadIDs.isEmpty
    }

    init(
        items: [NotificationRowItem],
        totalCount: Int? = nil,
        unreadCount: Int = 0,
        selectedFilter: NotificationsFilter = .all,
        isLoading: Bool = false,
        hasLoaded: Bool = true,
        isMarkingAllRead: Bool = false,
        markingReadIDs: Set<String> = [],
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false
    ) {
        self.items = items
        self.totalCount = totalCount ?? items.count
        self.unreadCount = max(0, unreadCount)
        self.selectedFilter = selectedFilter
        self.isLoading = isLoading
        self.hasLoaded = hasLoaded
        self.isMarkingAllRead = isMarkingAllRead
        self.markingReadIDs = markingReadIDs
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
    }
}

struct NotificationsScreen: View {
    let state: NotificationsScreenState
    let onSelectFilter: (NotificationsFilter) -> Void
    let onSelectNotification: (String) -> Void
    let onMarkRead: (String) -> Void
    let onMarkAllRead: () -> Void
    let onRefresh: () async -> Void
    let onRetry: () -> Void
    let onClose: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if state.hasLoaded || state.totalCount > 0 {
                    NotificationsHeaderControls(
                        selectedFilter: state.selectedFilter,
                        totalCount: state.totalCount,
                        unreadCount: state.unreadCount,
                        isMarkingAllRead: state.isMarkingAllRead,
                        canMarkAllRead: state.canMarkAllRead,
                        onSelectFilter: onSelectFilter,
                        onMarkAllRead: onMarkAllRead
                    )
                }
                feedbackSection
                notificationsContent
            }
            .padding(16)
        }
        .refreshable {
            await onRefresh()
        }
        .background(AppTheme.Colors.background)
        .navigationTitle("Notifications")
        .navigationBarTitleDisplayMode(.large)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button(action: onClose) {
                    Text("Done")
                        .font(AppTheme.Fonts.buttonLabel)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("Close notifications")
            }
        }
    }

    @ViewBuilder
    private var feedbackSection: some View {
        if let bannerError = state.bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: state.isNetworkError,
                showRetry: state.isNetworkError || state.canRetry,
                isRetrying: state.isLoading || state.isAnyMutationInFlight,
                onRetry: onRetry
            )
        }
    }

    @ViewBuilder
    private var notificationsContent: some View {
        if state.items.isEmpty, !state.hasLoaded, state.bannerError == nil {
            NotificationsLoadingCard()
        } else if !state.hasLoaded, state.items.isEmpty, state.bannerError != nil {
            EmptyView()
        } else if state.items.isEmpty {
            NotificationsEmptyCard(
                selectedFilter: state.selectedFilter,
                unreadCount: state.unreadCount
            )
        } else {
            NotificationsListSection(
                items: state.items,
                markingReadIDs: state.markingReadIDs,
                isMarkingAllRead: state.isMarkingAllRead,
                onSelectNotification: onSelectNotification,
                onMarkRead: onMarkRead
            )
        }
    }
}

// MARK: - Header Controls

private struct NotificationsHeaderControls: View {
    let selectedFilter: NotificationsFilter
    let totalCount: Int
    let unreadCount: Int
    let isMarkingAllRead: Bool
    let canMarkAllRead: Bool
    let onSelectFilter: (NotificationsFilter) -> Void
    let onMarkAllRead: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            filterRow
            summaryActionRow
        }
    }

    private var filterRow: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                filterChips
            }

            VStack(alignment: .leading, spacing: 8) {
                filterChips
            }
        }
    }

    @ViewBuilder
    private var filterChips: some View {
        ForEach(NotificationsFilter.allCases) { filter in
            NotificationsFilterChip(
                filter: filter,
                count: filter == .all ? totalCount : unreadCount,
                isSelected: filter == selectedFilter,
                onTap: { onSelectFilter(filter) }
            )
        }
    }

    private var summaryActionRow: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 12) {
                unreadSummaryLabel
                Spacer(minLength: 8)
                markAllReadButton
            }

            VStack(alignment: .leading, spacing: 10) {
                unreadSummaryLabel
                markAllReadButton
            }
        }
    }

    private var unreadSummaryLabel: some View {
        Group {
            if unreadCount > 0 {
                Text("\(unreadCount) unread")
                    .font(AppTheme.Fonts.metricValue)
                    .monospacedDigit()
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } else {
                Text("All caught up")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
        }
    }

    private var markAllReadButton: some View {
        Button(action: onMarkAllRead) {
            HStack(spacing: 6) {
                if isMarkingAllRead {
                    ProgressView()
                        .controlSize(.small)
                        .accessibilityHidden(true)
                } else {
                    Image(systemName: "checkmark.circle")
                        .accessibilityHidden(true)
                }
                Text(isMarkingAllRead ? "Marking all..." : "Mark all as read")
                    .font(AppTheme.Fonts.buttonLabel)
                    .lineLimit(1)
            }
            .frame(minHeight: 44)
            .padding(.horizontal, 12)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.accent)
        .disabled(!canMarkAllRead)
    }
}

private struct NotificationsFilterChip: View {
    let filter: NotificationsFilter
    let count: Int
    let isSelected: Bool
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            HStack(spacing: 6) {
                if isSelected {
                    Image(systemName: "checkmark.circle.fill")
                        .font(AppTheme.Fonts.badge)
                        .foregroundStyle(AppTheme.Colors.accent)
                        .accessibilityHidden(true)
                }

                Text(filter.displayLabel)
                    .font(AppTheme.Fonts.buttonLabel)
                    .foregroundStyle(
                        isSelected ? AppTheme.Colors.primaryText : AppTheme.Colors.secondaryText
                    )

                Text("\(count)")
                    .font(AppTheme.Fonts.badge)
                    .monospacedDigit()
                    .foregroundStyle(
                        isSelected ? AppTheme.Colors.accent : AppTheme.Colors.secondaryText
                    )
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.badge)
            }
            .padding(.horizontal, 12)
            .frame(minHeight: 44)
            .background(
                isSelected ? AppTheme.Colors.successBackground : AppTheme.Colors.cardSurface,
                in: AppTheme.Shapes.badge
            )
            .overlay(
                AppTheme.Shapes.badge.stroke(
                    isSelected ? AppTheme.Colors.accent : AppTheme.Colors.border,
                    lineWidth: isSelected ? 1.5 : 0.5
                )
            )
            .contentShape(AppTheme.Shapes.badge)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(filter.displayLabel), \(count)")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

// MARK: - Loading & Empty States

private struct NotificationsLoadingCard: View {
    var body: some View {
        AuthCard {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading your notifications...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct NotificationsEmptyCard: View {
    let selectedFilter: NotificationsFilter
    let unreadCount: Int

    var body: some View {
        AuthCard {
            Label {
                Text(titleText)
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: symbolName)
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text(descriptionText)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var titleText: LocalizedStringKey {
        switch selectedFilter {
        case .all:
            return "No notifications yet"
        case .unread:
            return unreadCount > 0 ? "No recent unread notifications" : "You're all caught up"
        }
    }

    private var descriptionText: LocalizedStringKey {
        switch selectedFilter {
        case .all:
            return
                "Updates about booking requests, confirmations, cancellations, and new messages will appear here."
        case .unread:
            if unreadCount > 0 {
                return
                    "Older unread notifications exist beyond the latest items. Use Mark all as read to clear them."
            }
            return
                "No unread notifications right now. Switch to All to browse earlier updates."
        }
    }

    private var symbolName: String {
        switch selectedFilter {
        case .all:
            return "bell.slash"
        case .unread:
            return unreadCount > 0 ? "bell.badge" : "checkmark.circle"
        }
    }
}

// MARK: - Notification List & Cards

private struct NotificationsListSection: View {
    let items: [NotificationRowItem]
    let markingReadIDs: Set<String>
    let isMarkingAllRead: Bool
    let onSelectNotification: (String) -> Void
    let onMarkRead: (String) -> Void

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 12) {
            ForEach(items) { item in
                NotificationItemCard(
                    item: item,
                    isMarkingRead: markingReadIDs.contains(item.id),
                    isMarkingAllRead: isMarkingAllRead,
                    onSelect: onSelectNotification,
                    onMarkRead: onMarkRead
                )
            }
        }
    }
}

private struct NotificationItemCard: View {
    let item: NotificationRowItem
    let isMarkingRead: Bool
    let isMarkingAllRead: Bool
    let onSelect: (String) -> Void
    let onMarkRead: (String) -> Void

    private var presentation: NotificationTypePresentation {
        NotificationTypePresentation(type: item.type)
    }

    private var isActionDisabled: Bool {
        isMarkingRead || isMarkingAllRead
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button(action: { onSelect(item.id) }) {
                VStack(alignment: .leading, spacing: 10) {
                    headerRow
                    contentBlock
                    footerRow
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(isActionDisabled)
            .accessibilityElement(children: .combine)
            .accessibilityHint(openAccessibilityHint)

            if item.isUnread {
                Divider()
                markReadRow
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
        .overlay(
            AppTheme.Shapes.card.stroke(
                item.isUnread ? AppTheme.Colors.accent : AppTheme.Colors.border,
                lineWidth: item.isUnread ? 1.25 : 0.5
            )
        )
    }

    private var headerRow: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 8) {
                typeBadge
                Spacer(minLength: 8)
                statusIndicator
            }

            VStack(alignment: .leading, spacing: 6) {
                typeBadge
                statusIndicator
            }
        }
    }

    private var typeBadge: some View {
        Label {
            Text(item.type.displayLabel)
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
    }

    @ViewBuilder
    private var statusIndicator: some View {
        if item.isUnread {
            Label {
                Text("Unread")
                    .font(AppTheme.Fonts.badge)
                    .lineLimit(1)
            } icon: {
                Image(systemName: "circle.fill")
                    .font(AppTheme.Fonts.badge)
                    .accessibilityHidden(true)
            }
            .foregroundStyle(AppTheme.Colors.accent)
        } else {
            Text("Read")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
    }

    private var contentBlock: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(item.title)
                .font(item.isUnread ? AppTheme.Fonts.cardTitle : AppTheme.Fonts.metricValue)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)

            Text(item.body)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var footerRow: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 8) {
                timestampLabel
                Spacer(minLength: 8)
                openActionLabel
            }

            VStack(alignment: .leading, spacing: 6) {
                timestampLabel
                openActionLabel
            }
        }
    }

    private var timestampLabel: some View {
        Label {
            Text(item.createdAtLabel)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .lineLimit(1)
        } icon: {
            Image(systemName: "clock")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .accessibilityHidden(true)
        }
    }

    private var openActionLabel: some View {
        HStack(spacing: 4) {
            Text(openActionTitle)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.accent)
                .lineLimit(1)
            Image(systemName: "chevron.right")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.accent)
                .accessibilityHidden(true)
        }
    }

    private var markReadRow: some View {
        HStack {
            Spacer(minLength: 0)
            Button(action: { onMarkRead(item.id) }) {
                HStack(spacing: 6) {
                    if isMarkingRead {
                        ProgressView()
                            .controlSize(.small)
                            .accessibilityHidden(true)
                    } else {
                        Image(systemName: "checkmark")
                            .accessibilityHidden(true)
                    }
                    Text(isMarkingRead ? "Marking..." : "Mark read")
                        .font(AppTheme.Fonts.buttonLabel)
                }
                .frame(minHeight: 44)
                .padding(.horizontal, 12)
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
            .disabled(isActionDisabled)
            .accessibilityLabel("Mark \(item.title) as read")
        }
    }

    private var openActionTitle: LocalizedStringKey {
        switch item.referenceType {
        case .booking:
            return "Open booking"
        case .conversation:
            return "Open conversation"
        case .listing:
            return "Open listing"
        }
    }

    private var openAccessibilityHint: LocalizedStringKey {
        switch item.referenceType {
        case .booking:
            return "Opens the related booking"
        case .conversation:
            return "Opens the related conversation"
        case .listing:
            return "Opens the related listing"
        }
    }
}

private struct NotificationTypePresentation {
    let symbolName: String
    let foreground: Color
    let background: Color

    init(type: NotificationType) {
        switch type {
        case .bookingRequested:
            symbolName = "calendar.badge.plus"
            foreground = AppTheme.Colors.warningForeground
            background = AppTheme.Colors.warningBackground
        case .bookingConfirmed:
            symbolName = "checkmark.seal.fill"
            foreground = AppTheme.Colors.successForeground
            background = AppTheme.Colors.successBackground
        case .bookingDeclined:
            symbolName = "xmark.circle.fill"
            foreground = AppTheme.Colors.dangerForeground
            background = AppTheme.Colors.dangerBackground
        case .bookingCancelled:
            symbolName = "calendar.badge.minus"
            foreground = AppTheme.Colors.dangerForeground
            background = AppTheme.Colors.dangerBackground
        case .bookingExpired:
            symbolName = "clock.badge.exclamationmark"
            foreground = AppTheme.Colors.warningForeground
            background = AppTheme.Colors.warningBackground
        case .bookingCompleted:
            symbolName = "flag.checkered"
            foreground = AppTheme.Colors.successForeground
            background = AppTheme.Colors.successBackground
        case .newMessage:
            symbolName = "bubble.left.and.bubble.right.fill"
            foreground = AppTheme.Colors.accent
            background = AppTheme.Colors.subtleSurface
        case .newReview:
            symbolName = "star.fill"
            foreground = AppTheme.Colors.warningForeground
            background = AppTheme.Colors.warningBackground
        }
    }
}

// MARK: - Previews

private enum NotificationsPreviewData {
    static let sampleItems: [NotificationRowItem] = [
        NotificationRowItem(
            notification: NotificationItem(
                id: "notif-1",
                userID: "user-1",
                type: .bookingRequested,
                title: "New booking request for Sunlit Cedar Loft",
                body:
                    "Jordan Lee requested May 10, 2027 – May 13, 2027 (3 nights, $420 total). Review and respond within 24 hours.",
                referenceType: .booking,
                referenceID: "booking-1",
                targetRole: .host,
                readAt: nil,
                createdAt: "2027-05-08T14:30:00.000Z"
            )
        ),
        NotificationRowItem(
            notification: NotificationItem(
                id: "notif-2",
                userID: "user-1",
                type: .newMessage,
                title: "New message from Alex Morgan",
                body: "Hi! Is early bag drop available around noon before check-in?",
                referenceType: .conversation,
                referenceID: "conv-1",
                targetRole: nil,
                readAt: nil,
                createdAt: "2027-05-08T13:10:00Z"
            )
        ),
        NotificationRowItem(
            notification: NotificationItem(
                id: "notif-3",
                userID: "user-1",
                type: .bookingConfirmed,
                title: "Booking confirmed for Harbor View Studio",
                body:
                    "Your stay for Jun 2, 2027 – Jun 5, 2027 is confirmed. Open trip details to view check-in instructions.",
                referenceType: .booking,
                referenceID: "booking-2",
                targetRole: .guest,
                readAt: "2027-05-07T10:00:00Z",
                createdAt: "2027-05-07T09:15:00Z"
            )
        ),
    ]
}

#Preview("Notifications - Light") {
    NavigationStack {
        NotificationsScreen(
            state: NotificationsScreenState(
                items: NotificationsPreviewData.sampleItems,
                totalCount: NotificationsPreviewData.sampleItems.count,
                unreadCount: 2,
                selectedFilter: .all
            ),
            onSelectFilter: { _ in },
            onSelectNotification: { _ in },
            onMarkRead: { _ in },
            onMarkAllRead: {},
            onRefresh: {},
            onRetry: {},
            onClose: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Notifications - Dark") {
    NavigationStack {
        NotificationsScreen(
            state: NotificationsScreenState(
                items: NotificationsPreviewData.sampleItems,
                totalCount: NotificationsPreviewData.sampleItems.count,
                unreadCount: 2,
                selectedFilter: .all
            ),
            onSelectFilter: { _ in },
            onSelectNotification: { _ in },
            onMarkRead: { _ in },
            onMarkAllRead: {},
            onRefresh: {},
            onRetry: {},
            onClose: {}
        )
    }
    .preferredColorScheme(.dark)
}

#Preview("Notifications - Empty Unread - Light") {
    NavigationStack {
        NotificationsScreen(
            state: NotificationsScreenState(
                items: [],
                totalCount: 3,
                unreadCount: 0,
                selectedFilter: .unread
            ),
            onSelectFilter: { _ in },
            onSelectNotification: { _ in },
            onMarkRead: { _ in },
            onMarkAllRead: {},
            onRefresh: {},
            onRetry: {},
            onClose: {}
        )
    }
    .preferredColorScheme(.light)
}
