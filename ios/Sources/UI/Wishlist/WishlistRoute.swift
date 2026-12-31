import Foundation
import MiniAirbnbCore
import SwiftUI

struct WishlistRoute<Header: View>: View {
    private let viewModel: WishlistViewModel
    private let onSelectListing: (String) -> Void
    private let onExploreStays: () -> Void
    @ViewBuilder private let header: () -> Header

    @State private var pendingAction: PendingWishlistAction?
    @State private var nextActionID = 0

    init(
        viewModel: WishlistViewModel,
        onSelectListing: @escaping (String) -> Void,
        onExploreStays: @escaping () -> Void,
        @ViewBuilder header: @escaping () -> Header
    ) {
        self.viewModel = viewModel
        self.onSelectListing = onSelectListing
        self.onExploreStays = onExploreStays
        self.header = header
    }

    var body: some View {
        WishlistScreen(
            state: screenState,
            onSelectListing: onSelectListing,
            onToggleFavorite: { listingID in
                enqueue(.toggleFavorite(listingID: listingID))
            },
            onExploreStays: onExploreStays,
            onRefresh: {
                // Skip pull-to-refresh while a favorite action is queued or in flight.
                guard pendingAction == nil, viewModel.togglingListingIDs.isEmpty else {
                    return
                }
                await viewModel.refresh()
            },
            onRetry: {
                enqueue(.retry)
            },
            header: header
        )
        .task {
            if viewModel.hasLoaded {
                guard pendingAction == nil, viewModel.togglingListingIDs.isEmpty else {
                    return
                }
                await viewModel.refresh()
            } else {
                await viewModel.loadInitialIfNeeded()
            }
        }
        .task(id: pendingAction) {
            guard let action = pendingAction else {
                return
            }
            defer {
                if pendingAction == action {
                    pendingAction = nil
                }
            }
            await perform(action.kind)
        }
    }

    private var screenState: WishlistScreenState {
        WishlistScreenState(
            items: viewModel.favorites.map(makeCardItem),
            isLoading: viewModel.isLoading,
            hasLoaded: viewModel.hasLoaded,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            canRetry: viewModel.canRetry
        )
    }

    private func makeCardItem(from favorite: FavoriteItem) -> WishlistCardItem {
        let listing = favorite.listing
        let guestUnit = listing.maxGuests == 1 ? "guest" : "guests"
        let ratingSummary = makeRatingSummary(
            avgRating: listing.avgRating,
            reviewCount: listing.reviewCount
        )
        let savedDateLabel = formatFavoritedDateLabel(favorite.favoritedAt).map { "Saved \($0)" }

        return WishlistCardItem(
            id: listing.id,
            title: listing.title,
            locationSummary: "\(listing.neighborhood), \(listing.city)",
            propertyCapacitySummary:
                "\(listing.propertyType.displayLabel) · Up to \(listing.maxGuests) \(guestUnit)",
            nightlyRateLabel: formatNightlyRate(listing.nightlyPriceCents),
            ratingLabel: ratingSummary.label,
            ratingAccessibilityLabel: ratingSummary.accessibilityLabel,
            hasReviews: ratingSummary.hasReviews,
            savedDateLabel: savedDateLabel,
            coverPhotoURL: viewModel.resolveMediaURL(path: listing.coverPhoto?.url),
            isToggling: viewModel.isToggling(listingID: listing.id)
        )
    }

    private func makeRatingSummary(
        avgRating: Double?,
        reviewCount: Int
    ) -> (label: String, accessibilityLabel: String, hasReviews: Bool) {
        if let avgRating, reviewCount > 0 {
            let formatted = avgRating.formatted(
                .number
                    .locale(Locale(identifier: "en_US"))
                    .precision(.fractionLength(1))
            )
            let reviewUnit = reviewCount == 1 ? "review" : "reviews"
            return (
                label: "\(formatted) (\(reviewCount))",
                accessibilityLabel: "Rated \(formatted) out of 5 from \(reviewCount) \(reviewUnit)",
                hasReviews: true
            )
        }

        return (
            label: "New",
            accessibilityLabel: "New stay, no reviews yet",
            hasReviews: false
        )
    }

    private func formatFavoritedDateLabel(_ rawTimestamp: String) -> String? {
        let trimmed = rawTimestamp.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return nil
        }

        if let dateOnly = formatIsoDate(trimmed) {
            return dateOnly
        }

        let fractionalStyle = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
        let standardStyle = Date.ISO8601FormatStyle()
        guard
            let parsedDate = (try? fractionalStyle.parse(trimmed))
                ?? (try? standardStyle.parse(trimmed))
        else {
            return nil
        }

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return parsedDate.formatted(
            Date.FormatStyle(
                date: .abbreviated,
                time: .omitted,
                locale: Locale(identifier: "en_US"),
                calendar: calendar,
                timeZone: .gmt
            )
        )
    }

    private func enqueue(_ kind: PendingWishlistAction.Kind) {
        guard pendingAction == nil else {
            return
        }
        nextActionID += 1
        pendingAction = PendingWishlistAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingWishlistAction.Kind) async {
        switch kind {
        case .toggleFavorite(let listingID):
            _ = await viewModel.toggleFavorite(listingID: listingID)
        case .retry:
            await viewModel.retry()
        }
    }
}

extension WishlistRoute where Header == EmptyView {
    init(
        viewModel: WishlistViewModel,
        onSelectListing: @escaping (String) -> Void,
        onExploreStays: @escaping () -> Void
    ) {
        self.init(
            viewModel: viewModel,
            onSelectListing: onSelectListing,
            onExploreStays: onExploreStays,
            header: { EmptyView() }
        )
    }
}

private struct PendingWishlistAction: Equatable {
    enum Kind: Equatable {
        case toggleFavorite(listingID: String)
        case retry
    }

    let id: Int
    let kind: Kind
}
