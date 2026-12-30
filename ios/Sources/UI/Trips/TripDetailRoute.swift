import Foundation
import MiniAirbnbCore
import SwiftUI

struct TripDetailRoute: View {
    @State private var viewModel: TripDetailViewModel
    @State private var pendingAction: PendingTripDetailAction?
    @State private var nextActionID = 0

    private let justCreated: Bool

    init(
        bookingID: String,
        repository: any BookingRepository,
        initialBooking: GuestBookingDetail? = nil,
        justCreated: Bool = false
    ) {
        _viewModel = State(
            initialValue: TripDetailViewModel(
                bookingID: bookingID,
                repository: repository,
                initialBooking: initialBooking
            )
        )
        self.justCreated = justCreated
    }

    var body: some View {
        TripDetailScreen(
            state: screenState,
            onRefresh: {
                await viewModel.refresh()
            },
            onRetry: {
                enqueue(.retry)
            }
        )
        .task(id: viewModel.bookingID) {
            await viewModel.loadIfNeeded()
        }
        .task(id: pendingAction) {
            guard let action = pendingAction else {
                return
            }
            await perform(action.kind)
        }
    }

    private var screenState: TripDetailScreenState {
        TripDetailScreenState(
            content: viewModel.booking.map(makeContent),
            justCreated: justCreated,
            isLoading: viewModel.isLoading,
            hasLoaded: viewModel.hasLoaded,
            isNotFound: viewModel.isNotFound,
            isForbidden: viewModel.isForbidden,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            canRetry: viewModel.canRetry
        )
    }

    private func makeContent(from booking: GuestBookingDetail) -> TripDetailContent {
        let checkInLabel = formatIsoDate(booking.checkIn) ?? booking.checkIn
        let checkOutLabel = formatIsoDate(booking.checkOut) ?? booking.checkOut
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
        if let confirmedAt = booking.confirmedAt?.trimmingCharacters(in: .whitespacesAndNewlines),
            !confirmedAt.isEmpty
        {
            let formattedConfirmedAt =
                BookingDateFormatter.formatUtcTimestamp(confirmedAt) ?? confirmedAt
            confirmedAtLabel = "Confirmed \(formattedConfirmedAt)"
        } else {
            confirmedAtLabel = nil
        }

        let createdAtLabel =
            BookingDateFormatter.formatUtcTimestamp(booking.createdAt) ?? booking.createdAt
        let trimmedNote = booking.guestNote?.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedGuestNote = (trimmedNote?.isEmpty ?? true) ? nil : trimmedNote

        let trimmedDeclineReason = booking.hostDeclineReason?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedDeclineReason =
            (trimmedDeclineReason?.isEmpty ?? true) ? nil : trimmedDeclineReason

        let trimmedCancelReason = booking.cancelReason?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedCancelReason =
            (trimmedCancelReason?.isEmpty ?? true) ? nil : trimmedCancelReason

        let isAddressHidden = booking.status != .confirmed && booking.status != .completed
        let unlockedFullAddress: String?
        let unlockedCheckInInstructions: String?
        if booking.hasUnlockedAddress {
            let trimmedAddress = booking.fullAddress?.trimmingCharacters(
                in: .whitespacesAndNewlines
            )
            unlockedFullAddress = (trimmedAddress?.isEmpty == false) ? trimmedAddress : nil

            let trimmedInstructions = booking.checkInInstructions?.trimmingCharacters(
                in: .whitespacesAndNewlines
            )
            unlockedCheckInInstructions =
                (trimmedInstructions?.isEmpty == false) ? trimmedInstructions : nil
        } else {
            unlockedFullAddress = nil
            unlockedCheckInInstructions = nil
        }

        return TripDetailContent(
            id: booking.id,
            status: booking.status,
            expiresLabel: expiresLabel,
            confirmedAtLabel: confirmedAtLabel,
            requestedAtLabel: "Requested \(createdAtLabel)",
            listingTitle: booking.listing.title,
            locationSummary: "\(booking.listing.neighborhood), \(booking.listing.city)",
            propertyTypeLabel: booking.listing.propertyType.displayLabel,
            coverPhotoURL: viewModel.resolveMediaURL(path: booking.listing.coverPhotoURL),
            isAddressHidden: isAddressHidden,
            unlockedFullAddress: unlockedFullAddress,
            unlockedCheckInInstructions: unlockedCheckInInstructions,
            hostName: booking.host.fullName,
            hostAvatarURL: viewModel.resolveMediaURL(path: booking.host.avatarURL),
            checkInLabel: checkInLabel,
            checkOutLabel: checkOutLabel,
            nightsSummary: "\(booking.nights) \(nightUnit)",
            guestsSummary: "\(booking.guestsCount) \(guestUnit)",
            guestNote: normalizedGuestNote,
            hostDeclineReason: normalizedDeclineReason,
            cancelReason: normalizedCancelReason,
            nightsFormulaLabel:
                "\(formatUsdCents(booking.nightlyPriceSnapshotCents)) × \(booking.nights) \(nightUnit)",
            subtotalLabel: formatUsdCents(booking.subtotalCents),
            cleaningFeeLabel: formatUsdCents(booking.cleaningFeeSnapshotCents),
            totalPriceLabel: formatUsdCents(booking.totalPriceCents),
            cancellationPolicyTitle: booking.cancellationPolicySnapshot.displayLabel,
            cancellationPolicyDescription: cancellationDescription(
                for: booking.cancellationPolicySnapshot
            )
        )
    }

    // Keep identical to ListingDetailRoute.cancellationDescription(for:) until both are updated.
    private func cancellationDescription(for policy: CancellationPolicy) -> String {
        switch policy {
        case .flexible:
            return "Full refund up to 24 hours before check-in."
        case .moderate:
            return "Full refund up to 5 days before check-in."
        case .strict:
            return "50% refund up to 7 days before check-in; non-refundable after."
        }
    }

    private func enqueue(_ kind: PendingTripDetailAction.Kind) {
        if kind == .retry, viewModel.isLoading {
            return
        }
        nextActionID += 1
        pendingAction = PendingTripDetailAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingTripDetailAction.Kind) async {
        switch kind {
        case .retry:
            await viewModel.retry()
        }
    }
}

private struct PendingTripDetailAction: Equatable {
    enum Kind: Equatable {
        case retry
    }

    let id: Int
    let kind: Kind
}
