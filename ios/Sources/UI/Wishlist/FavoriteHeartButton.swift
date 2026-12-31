import SwiftUI

struct FavoriteHeartButton: View {
    enum Style: Equatable {
        case iconOnly
        case labeled
    }

    let isFavorited: Bool
    let isToggling: Bool
    let style: Style
    let isDisabled: Bool
    let onToggle: () -> Void

    init(
        isFavorited: Bool,
        isToggling: Bool = false,
        style: Style = .iconOnly,
        isDisabled: Bool = false,
        onToggle: @escaping () -> Void
    ) {
        self.isFavorited = isFavorited
        self.isToggling = isToggling
        self.style = style
        self.isDisabled = isDisabled
        self.onToggle = onToggle
    }

    private var iconForegroundColor: Color {
        isFavorited ? AppTheme.Colors.accent : AppTheme.Colors.primaryText
    }

    private var borderColor: Color {
        isFavorited ? AppTheme.Colors.accent : AppTheme.Colors.border
    }

    private var borderWidth: CGFloat {
        isFavorited ? 1.25 : 0.5
    }

    private var accessibilityLabelText: LocalizedStringKey {
        isFavorited ? "Remove from wishlist" : "Save to wishlist"
    }

    private var accessibilityValueText: LocalizedStringKey {
        if isToggling {
            return "Updating"
        }
        return isFavorited ? "Saved" : "Not saved"
    }

    var body: some View {
        Button(action: onToggle) {
            buttonLabel
                .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.badge)
                .overlay(
                    AppTheme.Shapes.badge.stroke(borderColor, lineWidth: borderWidth)
                )
                .contentShape(AppTheme.Shapes.badge)
        }
        .buttonStyle(.plain)
        .disabled(isToggling || isDisabled)
        .opacity(isDisabled && !isToggling ? 0.6 : 1)
        .accessibilityLabel(accessibilityLabelText)
        .accessibilityValue(accessibilityValueText)
        .accessibilityAddTraits(isFavorited ? .isSelected : [])
    }

    @ViewBuilder
    private var buttonLabel: some View {
        switch style {
        case .iconOnly:
            heartIconOrSpinner
                .frame(minWidth: 44, minHeight: 44)
        case .labeled:
            HStack(spacing: 6) {
                heartIconOrSpinner
                Text(isFavorited ? "Saved" : "Save")
                    .font(AppTheme.Fonts.buttonLabel)
                    .foregroundStyle(iconForegroundColor)
                    .lineLimit(1)
            }
            .padding(.horizontal, 14)
            .frame(minWidth: 44, minHeight: 44)
        }
    }

    @ViewBuilder
    private var heartIconOrSpinner: some View {
        if isToggling {
            ProgressView()
                .controlSize(.small)
                .tint(AppTheme.Colors.accent)
                .accessibilityHidden(true)
        } else {
            Image(systemName: isFavorited ? "heart.fill" : "heart")
                .font(style == .iconOnly ? AppTheme.Fonts.cardTitle : AppTheme.Fonts.buttonLabel)
                .foregroundStyle(iconForegroundColor)
                .accessibilityHidden(true)
        }
    }
}

// MARK: - Previews

#Preview("Favorite Heart Button - Light") {
    VStack(alignment: .leading, spacing: 16) {
        HStack(spacing: 12) {
            FavoriteHeartButton(isFavorited: false, style: .iconOnly, onToggle: {})
            FavoriteHeartButton(isFavorited: true, style: .iconOnly, onToggle: {})
            FavoriteHeartButton(
                isFavorited: true,
                isToggling: true,
                style: .iconOnly,
                onToggle: {}
            )
        }

        HStack(spacing: 12) {
            FavoriteHeartButton(isFavorited: false, style: .labeled, onToggle: {})
            FavoriteHeartButton(isFavorited: true, style: .labeled, onToggle: {})
            FavoriteHeartButton(
                isFavorited: false,
                isToggling: true,
                style: .labeled,
                onToggle: {}
            )
        }
    }
    .padding(20)
    .background(AppTheme.Colors.background)
    .preferredColorScheme(.light)
}

#Preview("Favorite Heart Button - Dark") {
    VStack(alignment: .leading, spacing: 16) {
        HStack(spacing: 12) {
            FavoriteHeartButton(isFavorited: false, style: .iconOnly, onToggle: {})
            FavoriteHeartButton(isFavorited: true, style: .iconOnly, onToggle: {})
            FavoriteHeartButton(
                isFavorited: true,
                isToggling: true,
                style: .iconOnly,
                onToggle: {}
            )
        }

        HStack(spacing: 12) {
            FavoriteHeartButton(isFavorited: false, style: .labeled, onToggle: {})
            FavoriteHeartButton(isFavorited: true, style: .labeled, onToggle: {})
            FavoriteHeartButton(
                isFavorited: false,
                isToggling: true,
                style: .labeled,
                onToggle: {}
            )
        }
    }
    .padding(20)
    .background(AppTheme.Colors.background)
    .preferredColorScheme(.dark)
}
