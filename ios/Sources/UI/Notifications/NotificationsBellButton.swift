import MiniAirbnbCore
import SwiftUI

struct NotificationsBellButton: View {
    let unreadCount: Int
    let isDisabled: Bool
    let action: () -> Void

    init(
        unreadCount: Int,
        isDisabled: Bool = false,
        action: @escaping () -> Void
    ) {
        self.unreadCount = unreadCount
        self.isDisabled = isDisabled
        self.action = action
    }

    private var badgeText: String? {
        NotificationConstraints.formatBadgeCount(unreadCount)
    }

    private var accessibilityLabelText: LocalizedStringKey {
        if unreadCount > 0 {
            return "Notifications, \(unreadCount) unread"
        }
        return "Notifications"
    }

    var body: some View {
        Button(action: action) {
            ZStack(alignment: .topTrailing) {
                Image(systemName: badgeText == nil ? "bell" : "bell.badge")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(
                        badgeText == nil ? AppTheme.Colors.primaryText : AppTheme.Colors.accent
                    )
                    .frame(minWidth: 44, minHeight: 44)
                    .accessibilityHidden(true)

                if let badgeText {
                    Text(badgeText)
                        .font(AppTheme.Fonts.badge)
                        .monospacedDigit()
                        .foregroundStyle(.white)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                        .padding(.horizontal, 5)
                        .padding(.vertical, 2)
                        .frame(minWidth: 18, minHeight: 18)
                        .background(AppTheme.Colors.accent, in: AppTheme.Shapes.badge)
                        .accessibilityHidden(true)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isDisabled)
        .accessibilityLabel(accessibilityLabelText)
        .accessibilityHint("Opens your notifications")
    }
}

// MARK: - Previews

private struct NotificationsBellButtonPreviewGallery: View {
    var body: some View {
        NavigationStack {
            VStack(spacing: 24) {
                AuthCard {
                    Text("Unread badge states")
                        .font(AppTheme.Fonts.cardTitle)
                        .foregroundStyle(AppTheme.Colors.primaryText)

                    HStack(spacing: 24) {
                        bellColumn(label: "0 unread", count: 0)
                        bellColumn(label: "3 unread", count: 3)
                        bellColumn(label: "120 unread", count: 120)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .background(AppTheme.Colors.background)
            .navigationTitle("Bell Preview")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    NotificationsBellButton(unreadCount: 3) {}
                }
            }
        }
    }

    private func bellColumn(label: LocalizedStringKey, count: Int) -> some View {
        VStack(spacing: 8) {
            NotificationsBellButton(unreadCount: count) {}
            Text(label)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
    }
}

#Preview("Bell Button - Light") {
    NotificationsBellButtonPreviewGallery()
        .preferredColorScheme(.light)
}

#Preview("Bell Button - Dark") {
    NotificationsBellButtonPreviewGallery()
        .preferredColorScheme(.dark)
}
