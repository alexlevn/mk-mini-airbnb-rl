import Foundation
import MiniAirbnbCore
import SwiftUI

struct HostBookingsRoute<Header: View>: View {
    @State private var viewModel: HostBookingsViewModel
    @State private var pendingAction: PendingHostBookingsAction?
    @State private var nextActionID = 0

    private let conversationRepository: any ConversationRepository
    private let focusBookingID: String?
    private let onConsumeFocusBooking: () -> Void
    private let onOpenConversation: (ConversationSummary) -> Void
    @ViewBuilder private let header: () -> Header

    init(
        hostBookingRepository: any HostBookingRepository,
        conversationRepository: any ConversationRepository,
        focusBookingID: String? = nil,
        onConsumeFocusBooking: @escaping () -> Void = {},
        onOpenConversation: @escaping (ConversationSummary) -> Void,
        @ViewBuilder header: @escaping () -> Header
    ) {
        _viewModel = State(
            initialValue: HostBookingsViewModel(repository: hostBookingRepository)
        )
        self.conversationRepository = conversationRepository
        self.focusBookingID = focusBookingID
        self.onConsumeFocusBooking = onConsumeFocusBooking
        self.onOpenConversation = onOpenConversation
        self.header = header
    }

    var body: some View {
        HostBookingsScreen(
            state: screenState,
            declineReasonInput: declineReasonBinding,
            cancelReasonInput: cancelReasonBinding,
            onSelectFilter: { filter in
                viewModel.selectedFilter = filter
            },
            onConfirmBooking: { bookingID in
                enqueue(.confirm(bookingID: bookingID))
            },
            onBeginDecline: { bookingID in
                guard pendingAction == nil else {
                    return
                }
                viewModel.beginDecline(bookingID: bookingID)
            },
            onCancelDecline: {
                guard pendingAction == nil else {
                    return
                }
                viewModel.cancelDecline()
            },
            onSubmitDecline: {
                enqueue(.submitDecline)
            },
            onBeginCancel: { bookingID in
                guard pendingAction == nil else {
                    return
                }
                viewModel.beginCancel(bookingID: bookingID)
            },
            onCancelCancellation: {
                guard pendingAction == nil else {
                    return
                }
                viewModel.cancelCancellation()
            },
            onSubmitCancel: {
                enqueue(.submitCancel)
            },
            onRefresh: {
                guard pendingAction == nil, viewModel.processingBookingID == nil else {
                    return
                }
                await viewModel.refresh()
            },
            onRetry: {
                enqueue(.retry)
            },
            header: header,
            messageAction: { bookingID in
                MessageLaunchButton(
                    title: "Message Guest",
                    conversationRepository: conversationRepository,
                    listingID: nil,
                    bookingID: bookingID,
                    onConversationOpened: onOpenConversation
                )
            }
        )
        .task {
            // Skip duplicate initial fetch when a focused booking navigation triggers refresh.
            if focusBookingID == nil {
                await viewModel.loadInitialIfNeeded()
            }
        }
        .task(id: focusBookingID) {
            guard focusBookingID != nil else {
                return
            }
            viewModel.selectedFilter = .all
            if pendingAction == nil, viewModel.processingBookingID == nil {
                await viewModel.refresh()
            }
            guard !Task.isCancelled else {
                return
            }
            onConsumeFocusBooking()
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

    private var declineReasonBinding: Binding<String> {
        Binding(
            get: { viewModel.declineReasonInput },
            set: { newValue in
                guard newValue != viewModel.declineReasonInput else {
                    return
                }
                viewModel.declineReasonInput = newValue
                // Clear stale validation or retry banner errors once the host edits the reason.
                if viewModel.declineValidationError != nil || viewModel.bannerError != nil {
                    viewModel.clearFeedback()
                }
            }
        )
    }

    private var cancelReasonBinding: Binding<String> {
        Binding(
            get: { viewModel.cancelReasonInput },
            set: { newValue in
                guard newValue != viewModel.cancelReasonInput else {
                    return
                }
                viewModel.cancelReasonInput = newValue
                // Clear stale validation or retry banner errors once the host edits the reason.
                if viewModel.cancelValidationError != nil || viewModel.bannerError != nil {
                    viewModel.clearFeedback()
                }
            }
        )
    }

    private var screenState: HostBookingsScreenState {
        let overlappingIDs = viewModel.overlappingPendingIDs
        let filterOptions = HostBookingsFilter.allCases.map { filter in
            HostBookingsFilterOption(filter: filter, count: count(for: filter))
        }

        let maxDeclineLength = HostBookingsViewModel.maxDeclineReasonLength
        let trimmedDeclineReason = viewModel.declineReasonInput.trimmingCharacters(
            in: .whitespacesAndNewlines
        )
        let declineCharacterCount = trimmedDeclineReason.count
        let isDeclineOverLimit = declineCharacterCount > maxDeclineLength
        let hasDeclineUnsupportedCharacter = trimmedDeclineReason.contains("\0")
        let declineValidationError: String?
        if hasDeclineUnsupportedCharacter {
            declineValidationError = "Decline reason contains unsupported characters."
        } else if isDeclineOverLimit {
            declineValidationError =
                "Decline reason must be \(maxDeclineLength) characters or fewer."
        } else {
            declineValidationError = viewModel.declineValidationError
        }

        let maxCancelLength = HostBookingsViewModel.maxCancelReasonLength
        let trimmedCancelReason = viewModel.cancelReasonInput.trimmingCharacters(
            in: .whitespacesAndNewlines
        )
        let cancelCharacterCount = trimmedCancelReason.count
        let isCancelOverLimit = cancelCharacterCount > maxCancelLength
        let hasCancelUnsupportedCharacter = trimmedCancelReason.contains("\0")
        let cancelValidationError: String?
        if hasCancelUnsupportedCharacter {
            cancelValidationError = "Cancellation reason contains unsupported characters."
        } else if isCancelOverLimit {
            cancelValidationError =
                "Cancellation reason must be \(maxCancelLength) characters or fewer."
        } else {
            cancelValidationError = viewModel.cancelValidationError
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
            declineReasonCharacterCount: declineCharacterCount,
            maxDeclineReasonLength: maxDeclineLength,
            isDeclineReasonOverLimit: isDeclineOverLimit,
            canSubmitDecline: !isDeclineOverLimit
                && !hasDeclineUnsupportedCharacter
                && viewModel.processingBookingID == nil,
            declineValidationError: declineValidationError,
            cancellingBookingID: viewModel.cancellingBookingID,
            cancelReasonCharacterCount: cancelCharacterCount,
            maxCancelReasonLength: maxCancelLength,
            isCancelReasonOverLimit: isCancelOverLimit,
            canSubmitCancel: !isCancelOverLimit
                && !hasCancelUnsupportedCharacter
                && viewModel.processingBookingID == nil,
            cancelValidationError: cancelValidationError,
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
        let nightlyLabel = formatUsdCents(booking.nightlyPriceSnapshotCents)
        let cleaningFeeLabel = formatUsdCents(booking.cleaningFeeSnapshotCents)
        let priceBreakdownLabel =
            "\(nightlyLabel) × \(booking.nights) \(nightUnit) + \(cleaningFeeLabel) cleaning fee"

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

        let cancelledAtLabel: String?
        if let cancelledAt = booking.cancelledAt?.trimmingCharacters(in: .whitespacesAndNewlines),
            !cancelledAt.isEmpty
        {
            let formattedCancelledAt =
                BookingDateFormatter.formatUtcTimestamp(cancelledAt) ?? cancelledAt
            cancelledAtLabel = "Cancelled \(formattedCancelledAt)"
        } else {
            cancelledAtLabel = nil
        }

        let cancelPenalty: HostBookingCancelPenaltyDisplay?
        if let penaltyType = booking.cancelPenaltyType {
            let formattedPenalty = formatUsdCents(booking.cancelPenaltyCents ?? 0)
            cancelPenalty = HostBookingCancelPenaltyDisplay(
                penaltyType: penaltyType,
                summaryLabel: "\(penaltyType.displayLabel) · \(formattedPenalty)"
            )
        } else {
            cancelPenalty = nil
        }

        let trimmedGuestNote = booking.guestNote?.trimmingCharacters(in: .whitespacesAndNewlines)
        let guestNote = (trimmedGuestNote?.isEmpty == false) ? trimmedGuestNote : nil

        let trimmedDeclineReason = booking.hostDeclineReason?.trimmingCharacters(
            in: .whitespacesAndNewlines
        )
        let hostDeclineReason =
            (trimmedDeclineReason?.isEmpty == false) ? trimmedDeclineReason : nil

        let trimmedCancelReason = booking.cancelReason?.trimmingCharacters(
            in: .whitespacesAndNewlines
        )
        let cancelReason = (trimmedCancelReason?.isEmpty == false) ? trimmedCancelReason : nil

        let isDeclineComposerOpen =
            booking.status == .pending && viewModel.decliningBookingID == booking.id
        let isCancelComposerOpen =
            booking.status == .confirmed && viewModel.cancellingBookingID == booking.id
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
            priceBreakdownLabel: priceBreakdownLabel,
            cancellationPolicyLabel:
                "\(booking.cancellationPolicySnapshot.displayLabel) cancellation",
            expiresLabel: expiresLabel,
            confirmedAtLabel: confirmedAtLabel,
            cancelledAtLabel: cancelledAtLabel,
            cancelPenalty: cancelPenalty,
            guestNote: guestNote,
            hostDeclineReason: hostDeclineReason,
            cancelReason: cancelReason,
            isDeclineComposerOpen: isDeclineComposerOpen,
            isCancelComposerOpen: isCancelComposerOpen,
            isProcessingConfirm: isProcessingThisBooking
                && booking.status == .pending
                && !isDeclineComposerOpen,
            isProcessingDecline: isProcessingThisBooking && isDeclineComposerOpen,
            isProcessingCancel: isProcessingThisBooking && isCancelComposerOpen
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
        case .submitCancel:
            await viewModel.submitCancel()
        case .retry:
            await viewModel.retryLastAction()
        }
    }
}

private struct PendingHostBookingsAction: Equatable {
    enum Kind: Equatable {
        case confirm(bookingID: String)
        case submitDecline
        case submitCancel
        case retry
    }

    let id: Int
    let kind: Kind
}
