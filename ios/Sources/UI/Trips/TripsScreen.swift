import Foundation
import MiniAirbnbCore
import SwiftUI

struct TripCardItem: Equatable, Identifiable {
    let id: String
    let title: String
    let locationSummary: String
    let propertyTypeLabel: String
    let coverPhotoURL: URL?
    let status: BookingStatus
    let dateRangeSummary: String
    let staySummary: String
    let expiresLabel: String?
    let totalPriceLabel: String
    let cancellationPolicyLabel: String
}

struct TripsScreenState: Equatable {
    let items: [TripCardItem]
    let isLoading: Bool
    let hasLoaded: Bool
    let bannerError: String?
    let isNetworkError: Bool
    let canRetry: Bool

    init(
        items: [TripCardItem],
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

struct TripsScreen<Header: View>: View {
    let state: TripsScreenState
    let onSelectTrip: (String) -> Void
    let onRefresh: () async -> Void
    let onRetry: () -> Void
    let onExploreStays: () -> Void
    @ViewBuilder let header: () -> Header

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header()
                feedbackSection
                tripsContent
            }
            .padding(16)
        }
        .refreshable {
            await onRefresh()
        }
        .background(AppTheme.Colors.background)
        .navigationTitle("Trips")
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
    private var tripsContent: some View {
        if state.items.isEmpty, !state.hasLoaded, state.bannerError == nil {
            TripsLoadingCard()
        } else if !state.hasLoaded, state.items.isEmpty, state.bannerError != nil {
            EmptyView()
        } else if state.items.isEmpty {
            TripsEmptyCard(onExploreStays: onExploreStays)
        } else {
            TripsListSection(items: state.items, onSelectTrip: onSelectTrip)
        }
    }
}

extension TripsScreen where Header == EmptyView {
    init(
        state: TripsScreenState,
        onSelectTrip: @escaping (String) -> Void,
        onRefresh: @escaping () async -> Void,
        onRetry: @escaping () -> Void,
        onExploreStays: @escaping () -> Void
    ) {
        self.state = state
        self.onSelectTrip = onSelectTrip
        self.onRefresh = onRefresh
        self.onRetry = onRetry
        self.onExploreStays = onExploreStays
        self.header = { EmptyView() }
    }
}

// MARK: - Status Badge

struct BookingStatusBadge: View {
    let status: BookingStatus

    var body: some View {
        let presentation = BookingStatusPresentation(status: status)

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
        .accessibilityLabel("Status: \(status.displayLabel)")
    }
}

private struct BookingStatusPresentation {
    let title: LocalizedStringKey
    let symbolName: String
    let foreground: Color
    let background: Color

    init(status: BookingStatus) {
        switch status {
        case .pending:
            title = "Pending approval"
            symbolName = "clock.badge.exclamationmark"
            foreground = AppTheme.Colors.warningForeground
            background = AppTheme.Colors.warningBackground
        case .confirmed:
            title = "Confirmed"
            symbolName = "checkmark.circle.fill"
            foreground = AppTheme.Colors.successForeground
            background = AppTheme.Colors.successBackground
        case .declined:
            title = "Declined"
            symbolName = "xmark.circle.fill"
            foreground = AppTheme.Colors.dangerForeground
            background = AppTheme.Colors.dangerBackground
        case .cancelledByGuest:
            title = "Cancelled by guest"
            symbolName = "nosign"
            foreground = AppTheme.Colors.secondaryText
            background = AppTheme.Colors.subtleSurface
        case .cancelledByHost:
            title = "Cancelled by host"
            symbolName = "nosign"
            foreground = AppTheme.Colors.dangerForeground
            background = AppTheme.Colors.dangerBackground
        case .expired:
            title = "Expired"
            symbolName = "hourglass.bottomhalf.filled"
            foreground = AppTheme.Colors.secondaryText
            background = AppTheme.Colors.subtleSurface
        case .completed:
            title = "Completed"
            symbolName = "checkmark.seal.fill"
            foreground = AppTheme.Colors.successForeground
            background = AppTheme.Colors.successBackground
        }
    }
}

// MARK: - Subviews

private struct TripsLoadingCard: View {
    var body: some View {
        AuthCard {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading your trips...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct TripsEmptyCard: View {
    let onExploreStays: () -> Void

    var body: some View {
        AuthCard {
            Label {
                Text("No trips yet")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "suitcase")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text(
                "Pending booking requests, confirmed stays, and past trips will appear here once you book a stay."
            )
            .font(AppTheme.Fonts.subheadline)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)

            Button(action: onExploreStays) {
                Label {
                    Text("Explore stays")
                        .font(AppTheme.Fonts.buttonLabel)
                } icon: {
                    Image(systemName: "magnifyingglass")
                        .accessibilityHidden(true)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .tint(AppTheme.Colors.accent)
        }
    }
}

private struct TripsListSection: View {
    let items: [TripCardItem]
    let onSelectTrip: (String) -> Void

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 12) {
            ForEach(items) { item in
                TripCard(item: item, onSelect: onSelectTrip)
            }
        }
    }
}

private struct TripCard: View {
    let item: TripCardItem
    let onSelect: (String) -> Void

    var body: some View {
        Button {
            onSelect(item.id)
        } label: {
            VStack(alignment: .leading, spacing: 12) {
                TripCoverPhotoView(url: item.coverPhotoURL)
                headerRow
                scheduleBlock
                Divider()
                footerRow
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .padding(16)
            .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
            .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
            .contentShape(AppTheme.Shapes.card)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens trip details for \(item.title)")
    }

    private var headerRow: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .top, spacing: 8) {
                titleBlock
                Spacer(minLength: 8)
                BookingStatusBadge(status: item.status)
            }

            VStack(alignment: .leading, spacing: 8) {
                BookingStatusBadge(status: item.status)
                titleBlock
            }
        }
    }

    private var titleBlock: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(item.title)
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .multilineTextAlignment(.leading)
                .lineLimit(2)

            Text("\(item.propertyTypeLabel) · \(item.locationSummary)")
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .multilineTextAlignment(.leading)
                .lineLimit(2)
        }
    }

    private var scheduleBlock: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label {
                Text(item.dateRangeSummary)
                    .font(AppTheme.Fonts.metricValue)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "calendar")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text(item.staySummary)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)

            if let expiresLabel = item.expiresLabel {
                Label {
                    Text(expiresLabel)
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.warningForeground)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "clock")
                        .foregroundStyle(AppTheme.Colors.warningForeground)
                        .accessibilityHidden(true)
                }
            }
        }
    }

    private var footerRow: some View {
        HStack(alignment: .center, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(item.totalPriceLabel)
                    .font(AppTheme.Fonts.metricValue)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Text(item.cancellationPolicyLabel)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .lineLimit(1)
            }

            Spacer(minLength: 8)

            Image(systemName: "chevron.right")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .accessibilityHidden(true)
        }
    }
}

struct TripCoverPhotoView: View {
    let url: URL?
    let height: CGFloat

    init(url: URL?, height: CGFloat = 168) {
        self.url = url
        self.height = height
    }

    var body: some View {
        ZStack {
            AppTheme.Colors.subtleSurface

            if let url {
                AsyncImage(url: url) { phase in
                    switch phase {
                    case .empty:
                        ProgressView()
                    case .success(let image):
                        image
                            .resizable()
                            .scaledToFill()
                    case .failure:
                        placeholderContent
                    @unknown default:
                        placeholderContent
                    }
                }
            } else {
                placeholderContent
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: height)
        .clipShape(AppTheme.Shapes.subtlePanel)
        .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityHidden(true)
    }

    private var placeholderContent: some View {
        VStack(spacing: 6) {
            Image(systemName: "photo")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.secondaryText)
            Text("No cover photo")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
    }
}

// MARK: - Previews

private let sampleTripItems: [TripCardItem] = [
    TripCardItem(
        id: "bkg-1",
        title: "Sunlit Courtyard Loft",
        locationSummary: "Silver Lake, Los Angeles",
        propertyTypeLabel: "Apartment",
        coverPhotoURL: nil,
        status: .pending,
        dateRangeSummary: "Apr 10, 2027 – Apr 13, 2027",
        staySummary: "3 nights · 2 guests",
        expiresLabel: "Expires Apr 9, 2027, 15:30 UTC",
        totalPriceLabel: "$510",
        cancellationPolicyLabel: "Moderate cancellation"
    ),
    TripCardItem(
        id: "bkg-2",
        title: "Cedar Creek A-Frame Cabin",
        locationSummary: "Big Bear Lake, California",
        propertyTypeLabel: "Cabin",
        coverPhotoURL: nil,
        status: .confirmed,
        dateRangeSummary: "May 18, 2027 – May 20, 2027",
        staySummary: "2 nights · 4 guests",
        expiresLabel: nil,
        totalPriceLabel: "$440",
        cancellationPolicyLabel: "Flexible cancellation"
    ),
]

#Preview("Trips - Light") {
    NavigationStack {
        TripsScreen(
            state: TripsScreenState(items: sampleTripItems),
            onSelectTrip: { _ in },
            onRefresh: {},
            onRetry: {},
            onExploreStays: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Trips - Dark") {
    NavigationStack {
        TripsScreen(
            state: TripsScreenState(items: []),
            onSelectTrip: { _ in },
            onRefresh: {},
            onRetry: {},
            onExploreStays: {}
        )
    }
    .preferredColorScheme(.dark)
}
