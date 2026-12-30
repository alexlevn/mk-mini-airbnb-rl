import Foundation
import MiniAirbnbCore
import SwiftUI

enum HostListingsDestination: Hashable {
    case create
    case edit(listingID: String)
    case calendar(listingID: String, listingTitle: String)
}

struct HostListingsRoute<Header: View, Footer: View>: View {
    @State private var viewModel: HostListingsViewModel
    @State private var pendingAction: PendingHostListingsAction?
    @State private var nextActionID = 0

    @Binding private var navigationPath: [HostListingsDestination]

    private let listingRepository: any ListingRepository
    private let calendarRepository: any CalendarRepository
    @ViewBuilder private let header: () -> Header
    @ViewBuilder private let footer: () -> Footer

    init(
        listingRepository: any ListingRepository,
        calendarRepository: any CalendarRepository,
        navigationPath: Binding<[HostListingsDestination]>,
        @ViewBuilder header: @escaping () -> Header,
        @ViewBuilder footer: @escaping () -> Footer
    ) {
        _viewModel = State(initialValue: HostListingsViewModel(repository: listingRepository))
        _navigationPath = navigationPath
        self.listingRepository = listingRepository
        self.calendarRepository = calendarRepository
        self.header = header
        self.footer = footer
    }

    var body: some View {
        HostListingsScreen(
            state: screenState,
            onCreateListing: {
                navigationPath.append(.create)
            },
            onSelectListing: { listingID in
                navigationPath.append(.edit(listingID: listingID))
            },
            onOpenCalendar: { item in
                navigationPath.append(.calendar(listingID: item.id, listingTitle: item.title))
            },
            onRefresh: {
                enqueue(.loadListings)
            },
            onRetry: {
                enqueue(.retryLastAction)
            },
            header: header,
            footer: footer
        )
        .task {
            if !viewModel.hasLoaded {
                await viewModel.loadListings()
            }
        }
        .task(id: pendingAction) {
            guard let action = pendingAction else {
                return
            }
            await perform(action.kind)
        }
        .navigationDestination(for: HostListingsDestination.self) { destination in
            switch destination {
            case .create:
                ListingEditorRoute(
                    repository: listingRepository,
                    initialListing: nil,
                    listingID: nil,
                    onListingSaved: { savedListing in
                        viewModel.upsertListing(savedListing)
                    }
                )
            case .edit(let listingID):
                ListingEditorRoute(
                    repository: listingRepository,
                    initialListing: viewModel.listings.first(where: { $0.id == listingID }),
                    listingID: listingID,
                    onListingSaved: { savedListing in
                        viewModel.upsertListing(savedListing)
                    }
                )
            case .calendar(let listingID, let listingTitle):
                let trimmedTitle = listingTitle.trimmingCharacters(in: .whitespacesAndNewlines)
                HostCalendarRoute(
                    repository: calendarRepository,
                    listingID: listingID,
                    listingTitle: trimmedTitle.isEmpty ? "Listing calendar" : trimmedTitle
                )
            }
        }
    }

    private var screenState: HostListingsScreenState {
        let items = viewModel.listings.map { listing in
            HostListingCardItem(
                id: listing.id,
                title: listing.title,
                locationSummary: "\(listing.neighborhood), \(listing.city)",
                propertyTypeLabel: listing.propertyType.displayLabel,
                nightlyRateLabel: formatNightlyRate(listing.nightlyPriceCents),
                photoCount: listing.photos.count,
                maxPhotos: ListingValidation.maxListingPhotos,
                status: listing.status,
                coverPhotoURL: viewModel.resolveCoverURL(for: listing),
                isUpdatingStatus: viewModel.updatingListingIDs.contains(listing.id)
            )
        }

        return HostListingsScreenState(
            items: items,
            isLoading: viewModel.isLoading,
            hasLoaded: viewModel.hasLoaded,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            missingPublishFields: viewModel.missingPublishFields,
            infoMessage: viewModel.infoMessage
        )
    }

    private func enqueue(_ kind: PendingHostListingsAction.Kind) {
        guard !viewModel.isLoading else {
            return
        }
        nextActionID += 1
        pendingAction = PendingHostListingsAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingHostListingsAction.Kind) async {
        switch kind {
        case .loadListings:
            await viewModel.loadListings()
        case .retryLastAction:
            await viewModel.retryLastAction()
        }
    }
}

private struct PendingHostListingsAction: Equatable {
    enum Kind: Equatable {
        case loadListings
        case retryLastAction
    }

    let id: Int
    let kind: Kind
}
