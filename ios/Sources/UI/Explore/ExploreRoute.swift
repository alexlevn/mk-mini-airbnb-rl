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

    @Binding private var navigationPath: [ExploreDestination]

    private let exploreRepository: any ExploreRepository
    @ViewBuilder private let header: () -> Header
    @ViewBuilder private let footer: () -> Footer

    init(
        exploreRepository: any ExploreRepository,
        navigationPath: Binding<[ExploreDestination]>,
        @ViewBuilder header: @escaping () -> Header,
        @ViewBuilder footer: @escaping () -> Footer
    ) {
        _viewModel = State(initialValue: SearchViewModel(repository: exploreRepository))
        _navigationPath = navigationPath
        self.exploreRepository = exploreRepository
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
            header: header,
            footer: footer
        )
        .task {
            await viewModel.loadInitialIfNeeded()
        }
        .task(id: pendingAction) {
            guard let action = pendingAction else {
                return
            }
            await perform(action.kind)
        }
        .navigationDestination(for: ExploreDestination.self) { destination in
            switch destination {
            case .listingDetail(
                let listingID,
                let initialCheckIn,
                let initialCheckOut,
                let initialGuests
            ):
                ExploreListingDetailPlaceholderView(
                    listingID: listingID,
                    title: viewModel.listings.first(where: { $0.id == listingID })?.title,
                    initialCheckIn: initialCheckIn,
                    initialCheckOut: initialCheckOut,
                    initialGuests: initialGuests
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
            canRetry: viewModel.canRetry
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
            coverPhotoURL: viewModel.resolvePhotoURL(for: listing)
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
        case .clearFilters:
            await viewModel.clearFilters()
        case .retryLastAction:
            await viewModel.retryLastAction()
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

// Lightweight placeholder replaced by ListingDetailRoute later.
private struct ExploreListingDetailPlaceholderView: View {
    let listingID: String
    let title: String?
    let initialCheckIn: String?
    let initialCheckOut: String?
    let initialGuests: Int?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                AuthCard {
                    Text(title ?? "Stay details")
                        .font(AppTheme.Fonts.cardTitle)
                        .foregroundStyle(AppTheme.Colors.primaryText)

                    Text("Selected listing ID: \(listingID)")
                        .font(AppTheme.Fonts.monoFootnote)
                        .foregroundStyle(AppTheme.Colors.secondaryText)

                    if let checkIn = initialCheckIn, let checkOut = initialCheckOut {
                        let start = formatIsoDate(checkIn) ?? checkIn
                        let end = formatIsoDate(checkOut) ?? checkOut
                        Text("Dates: \(start) – \(end)")
                            .font(AppTheme.Fonts.subheadline)
                            .foregroundStyle(AppTheme.Colors.secondaryText)
                    }

                    if let initialGuests {
                        let guestUnit = initialGuests == 1 ? "guest" : "guests"
                        Text("Guests: \(initialGuests) \(guestUnit)")
                            .font(AppTheme.Fonts.subheadline)
                            .foregroundStyle(AppTheme.Colors.secondaryText)
                    }
                }
            }
            .padding(16)
        }
        .background(AppTheme.Colors.background)
        .navigationTitle("Stay details")
        .navigationBarTitleDisplayMode(.inline)
    }
}
