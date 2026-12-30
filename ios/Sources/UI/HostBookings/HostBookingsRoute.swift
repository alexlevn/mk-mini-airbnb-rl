import Foundation
import MiniAirbnbCore
import SwiftUI

struct HostBookingsRoute<Header: View>: View {
    @State private var viewModel: HostBookingsViewModel
    @State private var pendingAction: PendingHostBookingsAction?
    @State private var nextActionID = 0

    @ViewBuilder private let header: () -> Header

    init(
        hostBookingRepository: any HostBookingRepository,
        @ViewBuilder header: @escaping () -> Header
    ) {
        _viewModel = State(
            initialValue: HostBookingsViewModel(repository: hostBookingRepository)
        )
        self.header = header
    }

    var body: some View {
        HostBookingsScreen(
            state: screenState,
            declineReasonInput: Binding(
                get: { viewModel.declineReasonInput },
                set: { viewModel.declineReasonInput = $0 }
            ),
            onSelectFilter: { filter in
                viewModel.selectedFilter = filter
            },
            onConfirmBooking: { bookingID in
                enqueue(.confirm(bookingID: bookingID))
            },
            onBeginDecline: { bookingID in
                viewModel.beginDecline(bookingID: bookingID)
            },
            onCancelDecline: {
                viewModel.cancelDecline()
            },
            onSubmitDecline: {
                enqueue(.submitDecline)
            },
            onRefresh: {
                guard viewModel.processingBookingID == nil else {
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
    }

    private var screenState: HostBookingsScreenState {
        let overlappingIDs = viewModel.overlappingPendingIDs
        let filterOptions = HostBookingsFilter.allCases.map { filter in
            HostBookingsFilterOption(filter: filter, count: count(for: filter))
        }
        let maxReasonLength = HostBookingsViewModel.maxDeclineReasonLength
        let trimmedReason = viewModel.declineReasonInput.trimmingCharacters(
            in: .whitespacesAndNewlines
        )
        let reasonCharacterCount = trimmedReason.count
        let isReasonOverLimit = reasonCharacterCount > maxReasonLength
        let hasUnsupportedCharacter = trimmedReason.contains("\0")
        let declineValidationError: String?
        if hasUnsupportedCharacter {
            declineValidationError = "Decline reason contains unsupported characters."
        } else if isReasonOverLimit {
            declineValidationError =
                "Decline reason must be \(maxReasonLength) characters or fewer."
        } else {
            declineValidationError = viewModel.declineValidationError
        }

        return HostBookingsScreenState(
            items: viewModel.filteredBookings.map { booking in
                makeCardItem(from: booking, overlappingIDs: overlappingIDs)
            },
            totalBookingsCount: viewModel.bookings.count,
            selectedFilter: viewModel.selectedFilter,
            filterOptions: filterOptions,
            isLoading: viewModel.isLoading,
            hasLoaded: viewModel.hasLoaded,
            processingBookingID: viewModel.processingBookingID,
            decliningBookingID: viewModel.decliningBookingID,
            declineReasonCharacterCount: reasonCharacterCount,
            maxDeclineReasonLength: maxReasonLength,
            isDeclineReasonOverLimit: isReasonOverLimit,
            canSubmitDecline: !isReasonOverLimit
                && !hasUnsupportedCharacter
                && viewModel.processingBookingID == nil,
            declineValidationError: declineValidationError,
            bannerError: viewModel.bannerError,
            infoMessage: viewModel.infoMessage,
            isNetworkError: viewModel.isNetworkError,
            canRetry: viewModel.canRetry
        )
    }

    private func count(for filter: HostBookingsFilter) -> Int {
        switch filter {
        case .all:
            return viewModel.bookings.count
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

    private func makeCardItem(
        from booking: HostBookingDetail,
        overlappingIDs: Set<String>
    ) -> HostBookingCardItem {
        let formattedCheckIn = formatIsoDate(booking.checkIn) ?? booking.checkIn
        let formattedCheckOut = formatIsoDate(booking.checkOut) ?? booking.checkOut
        let nightUnit = booking.nights == 1 ? "night" : "nights"
        let guestUnit = booking.guestsCount == 1 ? "guest" : "guests"

        let expiresLabel: String?
        if booking.status == .pending {
            let formattedExpiry =
                BookingDateFormatter.formatUtcTimestamp(booking.expiresAt) ?? booking.expiresAt
            expiresLabel = "Expires \(formattedExpiry)"
        } else {
            expiresLabel = nil
        }

        let confirmedAtLabel: String?
        if let confirmedAt = booking.confirmedAt, !confirmedAt.isEmpty {
            let formattedConfirmedAt =
                BookingDateFormatter.formatUtcTimestamp(confirmedAt) ?? confirmedAt
            confirmedAtLabel = "Confirmed \(formattedConfirmedAt)"
        } else {
            confirmedAtLabel = nil
        }

        let trimmedGuestNote = booking.guestNote?.trimmingCharacters(in: .whitespacesAndNewlines)
        let guestNote = (trimmedGuestNote?.isEmpty == false) ? trimmedGuestNote : nil

        let trimmedDeclineReason = booking.hostDeclineReason?.trimmingCharacters(
            in: .whitespacesAndNewlines
        )
        let hostDeclineReason =
            (trimmedDeclineReason?.isEmpty == false) ? trimmedDeclineReason : nil

        let isDeclineComposerOpen = viewModel.decliningBookingID == booking.id
        let isProcessingThisBooking = viewModel.processingBookingID == booking.id

        return HostBookingCardItem(
            id: booking.id,
            listingTitle: booking.listing.title,
            locationSummary: "\(booking.listing.neighborhood), \(booking.listing.city)",
            propertyTypeLabel: booking.listing.propertyType.displayLabel,
            coverPhotoURL: viewModel.resolveMediaURL(path: booking.listing.coverPhotoURL),
            status: booking.status,
            hasOverlappingPendingDates: overlappingIDs.contains(booking.id),
            guestName: booking.guest.fullName,
            guestAvatarURL: viewModel.resolveMediaURL(path: booking.guest.avatarURL),
            dateRangeSummary: "\(formattedCheckIn) – \(formattedCheckOut)",
            staySummary: "\(booking.nights) \(nightUnit) · \(booking.guestsCount) \(guestUnit)",
            totalPriceLabel: formatUsdCents(booking.totalPriceCents),
            cancellationPolicyLabel:
                "\(booking.cancellationPolicySnapshot.displayLabel) cancellation",
            expiresLabel: expiresLabel,
            confirmedAtLabel: confirmedAtLabel,
            guestNote: guestNote,
            hostDeclineReason: hostDeclineReason,
            isDeclineComposerOpen: isDeclineComposerOpen,
            isProcessingConfirm: isProcessingThisBooking && !isDeclineComposerOpen,
            isProcessingDecline: isProcessingThisBooking && isDeclineComposerOpen
        )
    }

    private func enqueue(_ kind: PendingHostBookingsAction.Kind) {
        // Ignore rapid duplicate taps while a queued action or list load is already in flight.
        guard pendingAction == nil,
            viewModel.processingBookingID == nil,
            !viewModel.isLoading
        else {
            return
        }
        nextActionID += 1
        pendingAction = PendingHostBookingsAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingHostBookingsAction.Kind) async {
        switch kind {
        case .confirm(let bookingID):
            await viewModel.confirmBooking(id: bookingID)
        case .submitDecline:
            await viewModel.submitDecline()
        case .retry:
            await viewModel.retryLastAction()
        }
    }
}

private struct PendingHostBookingsAction: Equatable {
    enum Kind: Equatable {
        case confirm(bookingID: String)
        case submitDecline
        case retry
    }

    let id: Int
    let kind: Kind
}
