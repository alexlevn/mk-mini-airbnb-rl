import Foundation
import MiniAirbnbCore
import SwiftUI

struct WishlistCardItem: Equatable, Identifiable {
    let id: String
    let title: String
    let locationSummary: String
    let propertyCapacitySummary: String
    let nightlyRateLabel: String
    let ratingLabel: String
    let ratingAccessibilityLabel: String
    let hasReviews: Bool
    let savedDateLabel: String?
    let coverPhotoURL: URL?
    let isToggling: Bool

    init(
        id: String,
        title: String,
        locationSummary: String,
        propertyCapacitySummary: String,
        nightlyRateLabel: String,
        ratingLabel: String,
        ratingAccessibilityLabel: String,
        hasReviews: Bool,
        savedDateLabel: String?,
        coverPhotoURL: URL?,
        isToggling: Bool = false
    ) {
        self.id = id
        self.title = title
        self.locationSummary = locationSummary
        self.propertyCapacitySummary = propertyCapacitySummary
        self.nightlyRateLabel = nightlyRateLabel
        self.ratingLabel = ratingLabel
        self.ratingAccessibilityLabel = ratingAccessibilityLabel
        self.hasReviews = hasReviews
        self.savedDateLabel = savedDateLabel
        self.coverPhotoURL = coverPhotoURL
        self.isToggling = isToggling
    }
}

struct WishlistScreenState: Equatable {
    let items: [WishlistCardItem]
    let isLoading: Bool
    let hasLoaded: Bool
    let bannerError: String?
    let isNetworkError: Bool
    let canRetry: Bool

    var isAnyMutationInFlight: Bool {
        items.contains(where: \.isToggling)
    }

    init(
        items: [WishlistCardItem],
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

struct WishlistScreen<Header: View>: View {
    let state: WishlistScreenState
    let onSelectListing: (String) -> Void
    let onToggleFavorite: (String) -> Void
    let onExploreStays: () -> Void
    let onRefresh: () async -> Void
    let onRetry: () -> Void
    @ViewBuilder let header: () -> Header

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header()
                feedbackSection
                summarySection
                wishlistContent
            }
            .padding(16)
        }
        .refreshable {
            await onRefresh()
        }
        .background(AppTheme.Colors.background)
        .navigationTitle("Wishlist")
        .navigationBarTitleDisplayMode(.large)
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
    private var summarySection: some View {
        if state.isLoading, state.hasLoaded {
            Text("Updating wishlist...")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        } else if state.hasLoaded, !state.items.isEmpty {
            let count = state.items.count
            Text(count == 1 ? "1 saved stay" : "\(count) saved stays")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
    }

    @ViewBuilder
    private var wishlistContent: some View {
        if state.items.isEmpty, !state.hasLoaded, state.bannerError == nil {
            WishlistLoadingCard()
        } else if !state.hasLoaded, state.items.isEmpty, state.bannerError != nil {
            EmptyView()
        } else if state.items.isEmpty {
            WishlistEmptyCard(onExploreStays: onExploreStays)
        } else {
            LazyVStack(alignment: .leading, spacing: 12) {
                ForEach(state.items) { item in
                    WishlistListingCard(
                        item: item,
                        onSelect: onSelectListing,
                        onToggleFavorite: onToggleFavorite
                    )
                }
            }
        }
    }
}

extension WishlistScreen where Header == EmptyView {
    init(
        state: WishlistScreenState,
        onSelectListing: @escaping (String) -> Void,
        onToggleFavorite: @escaping (String) -> Void,
        onExploreStays: @escaping () -> Void,
        onRefresh: @escaping () async -> Void,
        onRetry: @escaping () -> Void
    ) {
        self.state = state
        self.onSelectListing = onSelectListing
        self.onToggleFavorite = onToggleFavorite
        self.onExploreStays = onExploreStays
        self.onRefresh = onRefresh
        self.onRetry = onRetry
        self.header = { EmptyView() }
    }
}

// MARK: - Loading & Empty States

private struct WishlistLoadingCard: View {
    var body: some View {
        AuthCard {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading your wishlist...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct WishlistEmptyCard: View {
    let onExploreStays: () -> Void

    var body: some View {
        AuthCard {
            Label {
                Text("No saved stays yet")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "heart")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text("Tap the heart icon on any stay to keep track of places you want to book.")
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)

            Button(action: onExploreStays) {
                Text("Explore stays")
                    .font(AppTheme.Fonts.buttonLabel)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .tint(AppTheme.Colors.accent)
        }
    }
}

// MARK: - Listing Card

private struct WishlistListingCard: View {
    let item: WishlistCardItem
    let onSelect: (String) -> Void
    let onToggleFavorite: (String) -> Void

    var body: some View {
        // Place the heart toggle as a sibling overlay so VoiceOver and taps avoid nested Buttons.
        ZStack(alignment: .topTrailing) {
            Button {
                onSelect(item.id)
            } label: {
                VStack(alignment: .leading, spacing: 12) {
                    WishlistCoverPhotoView(url: item.coverPhotoURL)
                    cardBody
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .padding(16)
                .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
                .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
                .contentShape(AppTheme.Shapes.card)
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .combine)
            .accessibilityHint("Opens stay details for \(item.title)")

            FavoriteHeartButton(
                isFavorited: true,
                isToggling: item.isToggling,
                style: .iconOnly,
                onToggle: { onToggleFavorite(item.id) }
            )
            .padding(26)
        }
    }

    private var cardBody: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 8) {
                    titleAndLocationBlock
                    Spacer(minLength: 8)
                    ratingBadge
                }

                VStack(alignment: .leading, spacing: 6) {
                    titleAndLocationBlock
                    ratingBadge
                }
            }

            Text(item.propertyCapacitySummary)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .lineLimit(2)

            priceAndSavedRow
        }
    }

    private var titleAndLocationBlock: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(item.title)
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .multilineTextAlignment(.leading)
                .lineLimit(2)

            Text(item.locationSummary)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .multilineTextAlignment(.leading)
                .lineLimit(2)
        }
    }

    private var ratingBadge: some View {
        HStack(spacing: 4) {
            Image(systemName: item.hasReviews ? "star.fill" : "sparkles")
                .font(AppTheme.Fonts.badge)
                .foregroundStyle(
                    item.hasReviews ? AppTheme.Colors.warningForeground : AppTheme.Colors.accent
                )
                .accessibilityHidden(true)

            Text(item.ratingLabel)
                .font(AppTheme.Fonts.badge)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .lineLimit(1)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.badge)
        .accessibilityLabel(item.ratingAccessibilityLabel)
    }

    private var priceAndSavedRow: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 8) {
                nightlyRateLabel
                Spacer(minLength: 8)
                savedDateAndChevron
            }

            VStack(alignment: .leading, spacing: 4) {
                nightlyRateLabel
                savedDateAndChevron
            }
        }
    }

    private var nightlyRateLabel: some View {
        Text(item.nightlyRateLabel)
            .font(AppTheme.Fonts.metricValue)
            .foregroundStyle(AppTheme.Colors.primaryText)
            .monospacedDigit()
    }

    private var savedDateAndChevron: some View {
        HStack(spacing: 6) {
            if let savedDateLabel = item.savedDateLabel {
                Text(savedDateLabel)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .lineLimit(1)
            }
            Image(systemName: "chevron.right")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .accessibilityHidden(true)
        }
    }
}

private struct WishlistCoverPhotoView: View {
    let url: URL?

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
        .frame(height: 184)
        .clipShape(AppTheme.Shapes.subtlePanel)
        .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityHidden(true)
    }

    private var placeholderContent: some View {
        VStack(spacing: 6) {
            Image(systemName: "house")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.secondaryText)
            Text("No cover photo")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
    }
}

// MARK: - Previews

private enum WishlistPreviewData {
    static let sampleItems: [WishlistCardItem] = [
        WishlistCardItem(
            id: "listing-1",
            title: "Sunlit Cedar Loft",
            locationSummary: "Capitol Hill, Seattle",
            propertyCapacitySummary: "Apartment · Up to 4 guests",
            nightlyRateLabel: "$145 / night",
            ratingLabel: "4.9 (18)",
            ratingAccessibilityLabel: "Rated 4.9 out of 5 from 18 reviews",
            hasReviews: true,
            savedDateLabel: "Saved May 10, 2027",
            coverPhotoURL: nil
        ),
        WishlistCardItem(
            id: "listing-2",
            title: "Harbor View Studio",
            locationSummary: "Ballard, Seattle",
            propertyCapacitySummary: "Entire home · Up to 2 guests",
            nightlyRateLabel: "$110 / night",
            ratingLabel: "New",
            ratingAccessibilityLabel: "New stay, no reviews yet",
            hasReviews: false,
            savedDateLabel: "Saved May 8, 2027",
            coverPhotoURL: nil,
            isToggling: true
        ),
    ]
}

#Preview("Wishlist - Light") {
    NavigationStack {
        WishlistScreen(
            state: WishlistScreenState(items: WishlistPreviewData.sampleItems),
            onSelectListing: { _ in },
            onToggleFavorite: { _ in },
            onExploreStays: {},
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Wishlist - Dark") {
    NavigationStack {
        WishlistScreen(
            state: WishlistScreenState(items: WishlistPreviewData.sampleItems),
            onSelectListing: { _ in },
            onToggleFavorite: { _ in },
            onExploreStays: {},
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.dark)
}

#Preview("Wishlist - Empty - Light") {
    NavigationStack {
        WishlistScreen(
            state: WishlistScreenState(items: []),
            onSelectListing: { _ in },
            onToggleFavorite: { _ in },
            onExploreStays: {},
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.light)
}
