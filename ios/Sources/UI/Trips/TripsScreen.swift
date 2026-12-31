import Foundation
import MiniAirbnbCore
import SwiftUI

struct TripsFilterOption: Equatable, Identifiable {
    let filter: TripsFilter
    let count: Int

    var id: TripsFilter { filter }
}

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
    let hasReview: Bool

    init(
        id: String,
        title: String,
        locationSummary: String,
        propertyTypeLabel: String,
        coverPhotoURL: URL?,
        status: BookingStatus,
        dateRangeSummary: String,
        staySummary: String,
        expiresLabel: String?,
        totalPriceLabel: String,
        cancellationPolicyLabel: String,
        hasReview: Bool = false
    ) {
        self.id = id
        self.title = title
        self.locationSummary = locationSummary
        self.propertyTypeLabel = propertyTypeLabel
        self.coverPhotoURL = coverPhotoURL
        self.status = status
        self.dateRangeSummary = dateRangeSummary
        self.staySummary = staySummary
        self.expiresLabel = expiresLabel
        self.totalPriceLabel = totalPriceLabel
        self.cancellationPolicyLabel = cancellationPolicyLabel
        self.hasReview = hasReview
    }
}

struct TripsScreenState: Equatable {
    let items: [TripCardItem]
    let totalTripsCount: Int
    let selectedFilter: TripsFilter
    let filterOptions: [TripsFilterOption]
    let isLoading: Bool
    let hasLoaded: Bool
    let bannerError: String?
    let isNetworkError: Bool
    let canRetry: Bool

    init(
        items: [TripCardItem],
        totalTripsCount: Int? = nil,
        selectedFilter: TripsFilter = .all,
        filterOptions: [TripsFilterOption] = [],
        isLoading: Bool = false,
        hasLoaded: Bool = true,
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false
    ) {
        self.items = items
        self.totalTripsCount = totalTripsCount ?? items.count
        self.selectedFilter = selectedFilter
        self.filterOptions = filterOptions
        self.isLoading = isLoading
        self.hasLoaded = hasLoaded
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
    }
}

struct TripsScreen<Header: View>: View {
    let state: TripsScreenState
    let onSelectFilter: (TripsFilter) -> Void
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
                if state.hasLoaded || state.totalTripsCount > 0, !state.filterOptions.isEmpty {
                    TripsFilterBar(
                        options: state.filterOptions,
                        selectedFilter: state.selectedFilter,
                        onSelectFilter: onSelectFilter
                    )
                }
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
        } else if state.totalTripsCount == 0 {
            TripsEmptyCard(onExploreStays: onExploreStays)
        } else if state.items.isEmpty {
            TripsFilteredEmptyCard(
                filter: state.selectedFilter,
                onShowAll: { onSelectFilter(.all) }
            )
        } else {
            TripsListSection(items: state.items, onSelectTrip: onSelectTrip)
        }
    }
}

extension TripsScreen where Header == EmptyView {
    init(
        state: TripsScreenState,
        onSelectFilter: @escaping (TripsFilter) -> Void,
        onSelectTrip: @escaping (String) -> Void,
        onRefresh: @escaping () async -> Void,
        onRetry: @escaping () -> Void,
        onExploreStays: @escaping () -> Void
    ) {
        self.state = state
        self.onSelectFilter = onSelectFilter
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

// MARK: - Filter Bar

private struct TripsFilterBar: View {
    let options: [TripsFilterOption]
    let selectedFilter: TripsFilter
    let onSelectFilter: (TripsFilter) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(options) { option in
                    TripsFilterChip(
                        option: option,
                        isSelected: option.filter == selectedFilter,
                        onTap: { onSelectFilter(option.filter) }
                    )
                }
            }
            .padding(.vertical, 2)
        }
    }
}

private struct TripsFilterChip: View {
    let option: TripsFilterOption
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

                Text(option.filter.displayLabel)
                    .font(AppTheme.Fonts.buttonLabel)
                    .foregroundStyle(
                        isSelected ? AppTheme.Colors.primaryText : AppTheme.Colors.secondaryText
                    )

                Text("\(option.count)")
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
        .accessibilityLabel(
            "\(option.filter.displayLabel), \(option.count) \(option.count == 1 ? "trip" : "trips")"
        )
        .accessibilityValue(isSelected ? "Selected" : "Not selected")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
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

private struct TripsFilteredEmptyCard: View {
    let filter: TripsFilter
    let onShowAll: () -> Void

    var body: some View {
        AuthCard {
            Label {
                Text("No \(filter.displayLabel.lowercased()) trips")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "line.3.horizontal.decrease.circle")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text("There are no trips matching the \(filter.displayLabel) filter right now.")
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)

            Button(action: onShowAll) {
                Text("Show all trips")
                    .font(AppTheme.Fonts.buttonLabel)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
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
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 8) {
                priceSummaryBlock
                Spacer(minLength: 8)
                if item.status == .completed {
                    TripReviewStatusBadge(hasReview: item.hasReview)
                }
                chevronIcon
            }

            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .center, spacing: 8) {
                    priceSummaryBlock
                    Spacer(minLength: 8)
                    chevronIcon
                }
                if item.status == .completed {
                    TripReviewStatusBadge(hasReview: item.hasReview)
                }
            }
        }
    }

    private var priceSummaryBlock: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(item.totalPriceLabel)
                .font(AppTheme.Fonts.metricValue)
                .foregroundStyle(AppTheme.Colors.primaryText)

            Text(item.cancellationPolicyLabel)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .lineLimit(1)
        }
    }

    private var chevronIcon: some View {
        Image(systemName: "chevron.right")
            .font(AppTheme.Fonts.metricLabel)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .accessibilityHidden(true)
    }
}

private struct TripReviewStatusBadge: View {
    let hasReview: Bool

    var body: some View {
        Label {
            Text(hasReview ? "Reviewed" : "Write review")
                .font(AppTheme.Fonts.badge)
                .lineLimit(1)
        } icon: {
            Image(systemName: hasReview ? "star.fill" : "star")
                .font(AppTheme.Fonts.badge)
                .accessibilityHidden(true)
        }
        .foregroundStyle(
            hasReview ? AppTheme.Colors.successForeground : AppTheme.Colors.warningForeground
        )
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(
            hasReview ? AppTheme.Colors.successBackground : AppTheme.Colors.warningBackground,
            in: AppTheme.Shapes.badge
        )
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

private let sampleTripFilterOptions: [TripsFilterOption] = [
    TripsFilterOption(filter: .all, count: 4),
    TripsFilterOption(filter: .pending, count: 1),
    TripsFilterOption(filter: .upcoming, count: 1),
    TripsFilterOption(filter: .completed, count: 2),
    TripsFilterOption(filter: .cancelled, count: 0),
]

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
    TripCardItem(
        id: "bkg-3",
        title: "Pacific Terrace Bungalow",
        locationSummary: "Venice, Los Angeles",
        propertyTypeLabel: "House",
        coverPhotoURL: nil,
        status: .completed,
        dateRangeSummary: "Feb 12, 2027 – Feb 15, 2027",
        staySummary: "3 nights · 2 guests",
        expiresLabel: nil,
        totalPriceLabel: "$620",
        cancellationPolicyLabel: "Moderate cancellation",
        hasReview: false
    ),
    TripCardItem(
        id: "bkg-4",
        title: "Redwood Ridge Studio",
        locationSummary: "Mill Valley, California",
        propertyTypeLabel: "Studio",
        coverPhotoURL: nil,
        status: .completed,
        dateRangeSummary: "Jan 18, 2027 – Jan 20, 2027",
        staySummary: "2 nights · 2 guests",
        expiresLabel: nil,
        totalPriceLabel: "$380",
        cancellationPolicyLabel: "Flexible cancellation",
        hasReview: true
    ),
]

#Preview("Trips - Light") {
    NavigationStack {
        TripsScreen(
            state: TripsScreenState(
                items: sampleTripItems,
                totalTripsCount: sampleTripItems.count,
                selectedFilter: .all,
                filterOptions: sampleTripFilterOptions
            ),
            onSelectFilter: { _ in },
            onSelectTrip: { _ in },
            onRefresh: {},
            onRetry: {},
            onExploreStays: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Trips Filtered Empty - Dark") {
    NavigationStack {
        TripsScreen(
            state: TripsScreenState(
                items: [],
                totalTripsCount: sampleTripItems.count,
                selectedFilter: .completed,
                filterOptions: sampleTripFilterOptions
            ),
            onSelectFilter: { _ in },
            onSelectTrip: { _ in },
            onRefresh: {},
            onRetry: {},
            onExploreStays: {}
        )
    }
    .preferredColorScheme(.dark)
}

#Preview("Trips Empty - Dark") {
    NavigationStack {
        TripsScreen(
            state: TripsScreenState(items: [], totalTripsCount: 0),
            onSelectFilter: { _ in },
            onSelectTrip: { _ in },
            onRefresh: {},
            onRetry: {},
            onExploreStays: {}
        )
    }
    .preferredColorScheme(.dark)
}
