import MiniAirbnbCore
import SwiftUI

struct HealthScreen: View {
    let state: HealthViewState
    let apiEndpoint: String
    let onRetry: () -> Void

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    HealthOverviewHeader()
                    HealthConnectionCard(
                        state: state,
                        apiEndpoint: apiEndpoint,
                        onRetry: onRetry
                    )
                }
                .padding(16)
            }
            .background(AppTheme.Colors.background)
            .navigationTitle("Mini-airbnb")
            .navigationBarTitleDisplayMode(.large)
        }
    }
}

private struct HealthOverviewHeader: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Local iOS workspace")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)

            Text(
                "Checks connectivity with the local Mini-airbnb API, PostgreSQL database, and Mailpit SMTP service."
            )
            .font(AppTheme.Fonts.subheadline)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
        .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
    }
}

private struct HealthConnectionCard: View {
    let state: HealthViewState
    let apiEndpoint: String
    let onRetry: () -> Void

    private var isLoading: Bool {
        if case .loading = state {
            return true
        }
        return false
    }

    private var actionTitle: LocalizedStringKey {
        switch state {
        case .loading:
            return "Checking..."
        case .connected:
            return "Refresh status"
        case .failed:
            return "Retry"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HealthCardHeader(state: state, apiEndpoint: apiEndpoint)
            HealthStateBody(state: state)
            Divider()
            HStack {
                Spacer()
                Button(action: onRetry) {
                    Text(actionTitle)
                        .font(AppTheme.Fonts.buttonLabel)
                        .frame(minWidth: 120, minHeight: 44)
                        .padding(.horizontal, 16)
                }
                .buttonStyle(.borderedProminent)
                .tint(AppTheme.Colors.accent)
                .disabled(isLoading)
            }
        }
        .padding(16)
        .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
        .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
    }
}

private struct HealthCardHeader: View {
    let state: HealthViewState
    let apiEndpoint: String

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .top, spacing: 12) {
                endpointSummary
                Spacer(minLength: 8)
                HealthStatusBadge(state: state)
            }
            VStack(alignment: .leading, spacing: 8) {
                endpointSummary
                HealthStatusBadge(state: state)
            }
        }
    }

    private var endpointSummary: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Local API Connection")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)

            Text(apiEndpoint)
                .font(AppTheme.Fonts.monoFootnote)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct HealthStatusBadge: View {
    let state: HealthViewState

    var body: some View {
        let presentation = BadgePresentation(state: state)

        Label {
            Text(presentation.title)
                .font(AppTheme.Fonts.badge)
        } icon: {
            Image(systemName: presentation.symbolName)
                .accessibilityHidden(true)
        }
        .foregroundStyle(presentation.foreground)
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(presentation.background, in: AppTheme.Shapes.badge)
        .accessibilityElement(children: .combine)
    }
}

private struct BadgePresentation {
    let title: LocalizedStringKey
    let symbolName: String
    let foreground: Color
    let background: Color

    init(state: HealthViewState) {
        switch state {
        case .loading:
            title = "Checking"
            symbolName = "clock.arrow.circlepath"
            foreground = AppTheme.Colors.warningForeground
            background = AppTheme.Colors.warningBackground
        case .connected:
            title = "Connected"
            symbolName = "checkmark.circle.fill"
            foreground = AppTheme.Colors.successForeground
            background = AppTheme.Colors.successBackground
        case .failed:
            title = "Disconnected"
            symbolName = "exclamationmark.triangle.fill"
            foreground = AppTheme.Colors.dangerForeground
            background = AppTheme.Colors.dangerBackground
        }
    }
}

private struct HealthStateBody: View {
    let state: HealthViewState

    var body: some View {
        switch state {
        case .loading:
            HealthLoadingSection()
        case .connected(let health):
            HealthConnectedSection(health: health)
        case .failed(let error):
            HealthFailedSection(error: error)
        }
    }
}

private struct HealthLoadingSection: View {
    var body: some View {
        HStack(spacing: 12) {
            ProgressView()
                .accessibilityHidden(true)
            Text("Checking API, PostgreSQL, and Mailpit health status...")
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct HealthConnectedSection: View {
    let health: HealthStatus

    private var mailerSummary: String {
        if health.mailer.configured {
            return "\(health.mailer.host):\(health.mailer.port)"
        }
        return "Not configured"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HealthMetricRow(label: "API Status", value: health.status.uppercased())
            HealthMetricRow(label: "PostgreSQL", value: health.database.capitalized)
            HealthMetricRow(label: "Mailpit SMTP", value: mailerSummary)
            Text("Checked at \(health.timestamp)")
                .font(AppTheme.Fonts.monoFootnote)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct HealthMetricRow: View {
    let label: LocalizedStringKey
    let value: String

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
            Text(value)
                .font(AppTheme.Fonts.metricValue)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct HealthFailedSection: View {
    let error: AppError

    private var heading: LocalizedStringKey {
        switch error {
        case .networkUnavailable:
            return "Local API unavailable"
        case .serverError:
            return "API health check failed"
        case .invalidResponse:
            return "Unexpected API response"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label {
                Text(heading)
                    .font(AppTheme.Fonts.metricValue)
            } icon: {
                Image(systemName: "wifi.exclamationmark")
                    .accessibilityHidden(true)
            }
            .foregroundStyle(AppTheme.Colors.dangerForeground)

            Text(error.userMessage)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.dangerForeground)
                .fixedSize(horizontal: false, vertical: true)

            if let errorCode = error.errorCode {
                Text("Code: \(errorCode)")
                    .font(AppTheme.Fonts.monoFootnote)
                    .foregroundStyle(AppTheme.Colors.dangerForeground)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.dangerBackground, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

#Preview("Connected - Light") {
    HealthScreen(
        state: .connected(
            HealthStatus(
                status: "ok",
                database: "connected",
                mailer: MailerStatus(configured: true, host: "127.0.0.1", port: 11_414),
                timestamp: "2026-12-29T12:00:00.000Z"
            )
        ),
        apiEndpoint: "http://127.0.0.1:23313/health",
        onRetry: {}
    )
    .preferredColorScheme(.light)
}

#Preview("Offline Error - Dark") {
    HealthScreen(
        state: .failed(.networkUnavailable),
        apiEndpoint: "http://127.0.0.1:23313/health",
        onRetry: {}
    )
    .preferredColorScheme(.dark)
}
