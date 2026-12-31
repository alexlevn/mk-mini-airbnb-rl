import Foundation
import MiniAirbnbCore
import SwiftUI

enum TripsDestination: Hashable {
    case tripDetail(
        bookingID: String,
        initialBooking: GuestBookingDetail?,
        justCreated: Bool
    )
}

struct TripsRoute<Header: View>: View {
    @State private var viewModel: TripsViewModel
    @State private var pendingAction: PendingTripsAction?
    @State private var nextActionID = 0

    @Binding private var navigationPath: [TripsDestination]

    private let bookingRepository: any BookingRepository
    private let conversationRepository: any ConversationRepository
    private let reviewRepository: any ReviewRepository
    private let createdBookingEvent: GuestBookingDetail?
    private let onConsumeCreatedBooking: () -> Void
    private let onExploreStays: () -> Void
    private let onOpenConversation: (ConversationSummary) -> Void
    @ViewBuilder private let header: () -> Header

    init(
        bookingRepository: any BookingRepository,
        conversationRepository: any ConversationRepository,
        reviewRepository: any ReviewRepository,
        navigationPath: Binding<[TripsDestination]>,
        createdBookingEvent: GuestBookingDetail?,
        onConsumeCreatedBooking: @escaping () -> Void,
        onExploreStays: @escaping () -> Void,
        onOpenConversation: @escaping (ConversationSummary) -> Void,
        @ViewBuilder header: @escaping () -> Header
    ) {
        _viewModel = State(initialValue: TripsViewModel(repository: bookingRepository))
        _navigationPath = navigationPath
        self.bookingRepository = bookingRepository
        self.conversationRepository = conversationRepository
        self.reviewRepository = reviewRepository
        self.createdBookingEvent = createdBookingEvent
        self.onConsumeCreatedBooking = onConsumeCreatedBooking
        self.onExploreStays = onExploreStays
        self.onOpenConversation = onOpenConversation
        self.header = header
    }

    var body: some View {
        TripsScreen(
            state: screenState,
            onSelectFilter: { filter in
                viewModel.selectedFilter = filter
            },
            onSelectTrip: { bookingID in
                navigationPath.append(
                    .tripDetail(
                        bookingID: bookingID,
                        initialBooking: nil,
                        justCreated: false
                    )
                )
            },
            onRefresh: {
                await viewModel.refresh()
            },
            onRetry: {
                enqueue(.retry)
            },
            onExploreStays: onExploreStays,
            header: header
        )
        .task {
            await viewModel.loadInitialIfNeeded()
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
        .onChange(of: createdBookingEvent, initial: true) { _, createdBooking in
            guard let createdBooking else {
                return
            }
            viewModel.prependOrUpdate(from: createdBooking)
            onConsumeCreatedBooking()
        }
        .navigationDestination(for: TripsDestination.self) { destination in
            switch destination {
            case .tripDetail(let bookingID, let initialBooking, let justCreated):
                TripDetailRoute(
                    bookingID: bookingID,
                    repository: bookingRepository,
                    conversationRepository: conversationRepository,
                    reviewRepository: reviewRepository,
                    initialBooking: initialBooking,
                    justCreated: justCreated,
                    onBookingUpdated: { updatedBooking in
                        viewModel.prependOrUpdate(from: updatedBooking)
                    },
                    onOpenConversation: onOpenConversation
                )
                // Force a fresh TripDetailViewModel when tripsPath swaps to another booking ID.
                .id(bookingID)
            }
        }
    }

    private var screenState: TripsScreenState {
        let filterOptions = TripsFilter.allCases.map { filter in
            TripsFilterOption(filter: filter, count: count(for: filter))
        }

        return TripsScreenState(
            items: viewModel.filteredTrips.map(makeCardItem),
            totalTripsCount: viewModel.trips.count,
            selectedFilter: viewModel.selectedFilter,
            filterOptions: filterOptions,
            isLoading: viewModel.isLoading,
            hasLoaded: viewModel.hasLoaded,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            canRetry: viewModel.canRetry
        )
    }

    private func count(for filter: TripsFilter) -> Int {
        switch filter {
        case .all:
            return viewModel.trips.count
        case .pending:
            return viewModel.pendingCount
        case .upcoming:
            return viewModel.upcomingCount
        case .completed:
            return viewModel.completedCount
        case .cancelled:
            return viewModel.cancelledCount
        }
    }

    private func makeCardItem(from trip: GuestBookingSummary) -> TripCardItem {
        let formattedCheckIn = formatIsoDate(trip.checkIn) ?? trip.checkIn
        let formattedCheckOut = formatIsoDate(trip.checkOut) ?? trip.checkOut
        let nightUnit = trip.nights == 1 ? "night" : "nights"
        let guestUnit = trip.guestsCount == 1 ? "guest" : "guests"

        let expiresLabel: String?
        if trip.status == .pending {
            let formattedExpiry =
                BookingDateFormatter.formatUtcTimestamp(trip.expiresAt) ?? trip.expiresAt
            expiresLabel = "Expires \(formattedExpiry)"
        } else {
            expiresLabel = nil
        }

        return TripCardItem(
            id: trip.id,
            title: trip.listing.title,
            locationSummary: "\(trip.listing.neighborhood), \(trip.listing.city)",
            propertyTypeLabel: trip.listing.propertyType.displayLabel,
            coverPhotoURL: viewModel.resolveMediaURL(path: trip.listing.coverPhotoURL),
            status: trip.status,
            dateRangeSummary: "\(formattedCheckIn) – \(formattedCheckOut)",
            staySummary: "\(trip.nights) \(nightUnit) · \(trip.guestsCount) \(guestUnit)",
            expiresLabel: expiresLabel,
            totalPriceLabel: formatUsdCents(trip.totalPriceCents),
            cancellationPolicyLabel: "\(trip.cancellationPolicySnapshot.displayLabel) cancellation",
            hasReview: trip.hasReview
        )
    }

    private func enqueue(_ kind: PendingTripsAction.Kind) {
        // Ignore rapid duplicate taps while a queued action or list load is already in flight.
        guard pendingAction == nil, !viewModel.isLoading else {
            return
        }
        nextActionID += 1
        pendingAction = PendingTripsAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingTripsAction.Kind) async {
        switch kind {
        case .retry:
            await viewModel.retry()
        }
    }
}

private struct PendingTripsAction: Equatable {
    enum Kind: Equatable {
        case retry
    }

    let id: Int
    let kind: Kind
}
