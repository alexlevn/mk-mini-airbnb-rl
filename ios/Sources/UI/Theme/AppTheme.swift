import SwiftUI
import UIKit

enum AppTheme {
    enum Colors {
        static let background = Color(uiColor: .systemGroupedBackground)
        static let cardSurface = Color(uiColor: .secondarySystemGroupedBackground)
        static let subtleSurface = Color(uiColor: .tertiarySystemGroupedBackground)
        static let border = Color(uiColor: .separator)
        static let primaryText = Color.primary
        static let secondaryText = Color.secondary
        static let accent = Color("AccentColor")

        static let successForeground = adaptiveColor(
            light: UIColor(red: 0.08, green: 0.45, blue: 0.24, alpha: 1),
            dark: UIColor(red: 0.46, green: 0.88, blue: 0.60, alpha: 1)
        )
        static let successBackground = adaptiveColor(
            light: UIColor(red: 0.90, green: 0.97, blue: 0.92, alpha: 1),
            dark: UIColor(red: 0.09, green: 0.24, blue: 0.15, alpha: 1)
        )

        static let warningForeground = adaptiveColor(
            light: UIColor(red: 0.56, green: 0.34, blue: 0.02, alpha: 1),
            dark: UIColor(red: 0.98, green: 0.78, blue: 0.35, alpha: 1)
        )
        static let warningBackground = adaptiveColor(
            light: UIColor(red: 0.99, green: 0.95, blue: 0.85, alpha: 1),
            dark: UIColor(red: 0.27, green: 0.19, blue: 0.06, alpha: 1)
        )

        static let dangerForeground = adaptiveColor(
            light: UIColor(red: 0.72, green: 0.11, blue: 0.15, alpha: 1),
            dark: UIColor(red: 1.0, green: 0.55, blue: 0.55, alpha: 1)
        )
        static let dangerBackground = adaptiveColor(
            light: UIColor(red: 0.99, green: 0.91, blue: 0.91, alpha: 1),
            dark: UIColor(red: 0.29, green: 0.10, blue: 0.11, alpha: 1)
        )

        private static func adaptiveColor(light: UIColor, dark: UIColor) -> Color {
            Color(
                uiColor: UIColor { traits in
                    traits.userInterfaceStyle == .dark ? dark : light
                }
            )
        }
    }

    enum Fonts {
        static let screenTitle = Font.title2.weight(.bold)
        static let cardTitle = Font.headline
        static let body = Font.body
        static let subheadline = Font.subheadline
        static let metricLabel = Font.caption.weight(.medium)
        static let metricValue = Font.subheadline.weight(.semibold)
        static let badge = Font.caption.weight(.semibold)
        static let monoFootnote = Font.footnote.monospaced()
        static let buttonLabel = Font.subheadline.weight(.semibold)
    }

    enum Shapes {
        static let card = RoundedRectangle(cornerRadius: 16, style: .continuous)
        static let subtlePanel = RoundedRectangle(cornerRadius: 12, style: .continuous)
        static let button = RoundedRectangle(cornerRadius: 12, style: .continuous)
        static let badge = Capsule()
    }
}
