import Foundation
import MiniAirbnbCore
import SwiftUI

enum ExploreDestination: Hashable {
    case listingDetail(
        listingID: String,
        initialCheckIn: String?,
        initialCheckOut: String?,
        initialGuests: Int?
    )
}

struct ExploreRoute<Header: View, Footer: View>: View {
    @State private var viewModel: SearchViewModel
    @State private var pendingAction: PendingExploreAction?
    @State private var nextActionID = 0
    @State private var pendingFavoriteAction: PendingExploreFavoriteAction?
    @State private var nextFavoriteActionID = 0

    @Binding private var navigationPath: [ExploreDestination]

    private let exploreRepository: any ExploreRepository
    private let bookingRepository: any BookingRepository
    private let conversationRepository: any ConversationRepository
    private let reviewRepository: any ReviewRepository
    private let wishlistViewModel: WishlistViewModel
    private let currentUserID: String
    private let onBookingCreated: (GuestBookingDetail) -> Void
    private let onOpenConversation: (ConversationSummary) -> Void
    @ViewBuilder private let header: () -> Header
    @ViewBuilder private let footer: () -> Footer

    init(
        exploreRepository: any ExploreRepository,
        bookingRepository: any BookingRepository,
        conversationRepository: any ConversationRepository,
        reviewRepository: any ReviewRepository,
        wishlistViewModel: WishlistViewModel,
        currentUserID: String,
        navigationPath: Binding<[ExploreDestination]>,
        onBookingCreated: @escaping (GuestBookingDetail) -> Void,
        onOpenConversation: @escaping (ConversationSummary) -> Void,
        @ViewBuilder header: @escaping () -> Header,
        @ViewBuilder footer: @escaping () -> Footer
    ) {
        _viewModel = State(initialValue: SearchViewModel(repository: exploreRepository))
        _navigationPath = navigationPath
        self.exploreRepository = exploreRepository
        self.bookingRepository = bookingRepository
        self.conversationRepository = conversationRepository
        self.reviewRepository = reviewRepository
        self.wishlistViewModel = wishlistViewModel
        self.currentUserID = currentUserID
        self.onBookingCreated = onBookingCreated
        self.onOpenConversation = onOpenConversation
        self.header = header
        self.footer = footer
    }

    var body: some View {
        ExploreScreen(
            state: screenState,
            queryText: queryBinding,
            onCheckInChange: { newDate in
                viewModel.checkInInput = newDate
                viewModel.clearValidationError()
                viewModel.clearBannerError()
            },
            onCheckOutChange: { newDate in
                viewModel.checkOutInput = newDate
                viewModel.clearValidationError()
                viewModel.clearBannerError()
            },
            onClearDates: {
                viewModel.checkInInput = ""
                viewModel.checkOutInput = ""
                viewModel.clearValidationError()
                viewModel.clearBannerError()
            },
            onGuestsChange: { newGuests in
                viewModel.guestsCount = newGuests
                viewModel.clearValidationError()
                viewModel.clearBannerError()
            },
            onSortChange: { newSort in
                viewModel.sort = newSort
                viewModel.clearValidationError()
                viewModel.clearBannerError()
                enqueue(.search)
            },
            onApplyFilters: { filters in
                viewModel.minPriceInput = filters.minPriceInput
                viewModel.maxPriceInput = filters.maxPriceInput
                viewModel.selectedPropertyType = filters.selectedPropertyType
                viewModel.selectedAmenities = filters.selectedAmenities
                viewModel.clearValidationError()
                viewModel.clearBannerError()
                enqueue(.search)
            },
            onSearch: {
                enqueue(.search)
            },
            onClearFilters: {
                enqueue(.clearFilters)
            },
            onRetry: {
                enqueue(.retryLastAction)
            },
            onSelectListing: { listingID in
                let applied = viewModel.appliedQuery
                navigationPath.append(
                    .listingDetail(
                        listingID: listingID,
                        initialCheckIn: applied.checkIn,
                        initialCheckOut: applied.checkOut,
                        initialGuests: applied.guests
                    )
                )
            },
            onToggleFavorite: { listingID in
                enqueueFavorite(.toggleFavorite(listingID: listingID))
            },
            onRetryFavorite: {
                enqueueFavorite(.retryFavorite)
            },
            header: header,
            footer: footer
        )
        .task {
            let wasLoaded = viewModel.hasLoaded
            await viewModel.loadInitialIfNeeded()
            if !wasLoaded {
                syncFavoriteStatesAfterSearch()
            }
        }
        .task(id: pendingAction) {
            guard let action = pendingAction else {
                return
            }
            await perform(action.kind)
        }
        .task(id: pendingFavoriteAction) {
            guard let action = pendingFavoriteAction else {
                return
            }
            defer {
                if pendingFavoriteAction == action {
                    pendingFavoriteAction = nil
                }
            }
            await performFavorite(action.kind)
        }
        .navigationDestination(for: ExploreDestination.self) { destination in
            switch destination {
            case .listingDetail(
                let listingID,
                let initialCheckIn,
                let initialCheckOut,
                let initialGuests
            ):
                ListingDetailRoute(
                    repository: exploreRepository,
                    bookingRepository: bookingRepository,
                    conversationRepository: conversationRepository,
                    reviewRepository: reviewRepository,
                    wishlistViewModel: wishlistViewModel,
                    listingID: listingID,
                    currentUserID: currentUserID,
                    initialCheckIn: initialCheckIn,
                    initialCheckOut: initialCheckOut,
                    initialGuests: initialGuests,
                    onBookingCreated: onBookingCreated,
                    onOpenConversation: onOpenConversation
                )
            }
        }
    }

    private var queryBinding: Binding<String> {
        Binding(
            get: { viewModel.queryText },
            set: { newValue in
                guard newValue != viewModel.queryText else {
                    return
                }
                viewModel.queryText = newValue
                viewModel.clearValidationError()
                if viewModel.bannerError != nil {
                    viewModel.clearBannerError()
                }
            }
        )
    }

    private var screenState: ExploreScreenState {
        let items = viewModel.listings.map(makeCardItem)
        let draft = ExploreFilterDraft(
            checkInInput: viewModel.checkInInput,
            checkOutInput: viewModel.checkOutInput,
            checkInDisplay: formatIsoDate(viewModel.checkInInput),
            checkOutDisplay: formatIsoDate(viewModel.checkOutInput),
            guestsCount: viewModel.guestsCount,
            minPriceInput: viewModel.minPriceInput,
            maxPriceInput: viewModel.maxPriceInput,
            selectedPropertyType: viewModel.selectedPropertyType,
            selectedAmenities: viewModel.selectedAmenities,
            sort: viewModel.sort,
            sheetFilterCount: computeSheetFilterCount()
        )
        let canClearFilters =
            viewModel.canClearFilters
            || viewModel.appliedQuery.hasActiveFilters
            || viewModel.appliedQuery.sort != .newest

        return ExploreScreenState(
            items: items,
            draft: draft,
            appliedFilterCount: viewModel.appliedQuery.activeFilterCount,
            canClearFilters: canClearFilters,
            isLoading: viewModel.isLoading,
            hasLoaded: viewModel.hasLoaded,
            validationError: viewModel.validationError,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            canRetry: viewModel.canRetry,
            favoriteBannerError: wishlistViewModel.bannerError,
            isFavoriteNetworkError: wishlistViewModel.isNetworkError,
            canRetryFavorite: wishlistViewModel.canRetry,
            isFavoriteBusy: wishlistViewModel.isLoading
                || !wishlistViewModel.togglingListingIDs.isEmpty
        )
    }

    private func makeCardItem(from listing: PublicListingSummary) -> ExploreListingCardItem {
        let guestUnit = listing.maxGuests == 1 ? "guest" : "guests"
        let ratingSummary = makeRatingSummary(
            avgRating: listing.avgRating,
            reviewCount: listing.reviewCount
        )

        return ExploreListingCardItem(
            id: listing.id,
            title: listing.title,
            locationSummary: "\(listing.neighborhood), \(listing.city)",
            propertyCapacitySummary:
                "\(listing.propertyType.displayLabel) · Up to \(listing.maxGuests) \(guestUnit)",
            nightlyRateLabel: formatNightlyRate(listing.nightlyPriceCents),
            ratingLabel: ratingSummary.label,
            ratingAccessibilityLabel: ratingSummary.accessibilityLabel,
            hasReviews: ratingSummary.hasReviews,
            coverPhotoURL: viewModel.resolvePhotoURL(for: listing),
            isFavorited: wishlistViewModel.isFavorited(listingID: listing.id),
            isTogglingFavorite: wishlistViewModel.isToggling(listingID: listing.id)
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

    private func computeSheetFilterCount() -> Int {
        var count = 0
        let hasMin = !viewModel.minPriceInput
            .trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        let hasMax = !viewModel.maxPriceInput
            .trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        if hasMin || hasMax {
            count += 1
        }
        if viewModel.selectedPropertyType != nil {
            count += 1
        }
        count += viewModel.selectedAmenities.count
        return count
    }

    private func enqueue(_ kind: PendingExploreAction.Kind) {
        if kind == .retryLastAction, viewModel.isLoading {
            return
        }
        nextActionID += 1
        pendingAction = PendingExploreAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingExploreAction.Kind) async {
        switch kind {
        case .search:
            await viewModel.applySearch()
            syncFavoriteStatesAfterSearch()
        case .clearFilters:
            await viewModel.clearFilters()
            syncFavoriteStatesAfterSearch()
        case .retryLastAction:
            await viewModel.retryLastAction()
            syncFavoriteStatesAfterSearch()
        }
    }

    private func enqueueFavorite(_ kind: PendingExploreFavoriteAction.Kind) {
        guard pendingFavoriteAction == nil else {
            return
        }
        nextFavoriteActionID += 1
        pendingFavoriteAction = PendingExploreFavoriteAction(
            id: nextFavoriteActionID,
            kind: kind
        )
    }

    private func performFavorite(_ kind: PendingExploreFavoriteAction.Kind) async {
        switch kind {
        case .toggleFavorite(let listingID):
            _ = await wishlistViewModel.toggleFavorite(listingID: listingID)
        case .retryFavorite:
            await wishlistViewModel.retry()
        }
    }

    private func syncFavoriteStatesAfterSearch() {
        // Sync only fresh search results so stale payloads cannot overwrite newer wishlist toggles.
        guard !Task.isCancelled,
            viewModel.hasLoaded,
            viewModel.bannerError == nil,
            viewModel.validationError == nil
        else {
            return
        }
        wishlistViewModel.syncKnownStates(from: viewModel.listings)
        // Clear a stale boot-time wishlist preload error once connectivity recovers on Explore.
        if !wishlistViewModel.hasLoaded,
            wishlistViewModel.bannerError != nil,
            !wishlistViewModel.isLoading,
            wishlistViewModel.togglingListingIDs.isEmpty
        {
            wishlistViewModel.clearError()
        }
    }
}

private struct PendingExploreAction: Equatable {
    enum Kind: Equatable {
        case search
        case clearFilters
        case retryLastAction
    }

    let id: Int
    let kind: Kind
}

private struct PendingExploreFavoriteAction: Equatable {
    enum Kind: Equatable {
        case toggleFavorite(listingID: String)
        case retryFavorite
    }

    let id: Int
    let kind: Kind
}
