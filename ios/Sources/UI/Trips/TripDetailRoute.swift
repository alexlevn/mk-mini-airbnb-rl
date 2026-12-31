import Foundation
import MiniAirbnbCore
import SwiftUI

struct TripDetailRoute: View {
    @State private var viewModel: TripDetailViewModel
    @State private var reviewViewModel: BookingReviewViewModel
    @State private var pendingAction: PendingTripDetailAction?
    @State private var nextActionID = 0
    @State private var pendingReviewAction: PendingTripReviewAction?
    @State private var nextReviewActionID = 0
    @State private var justSubmittedReview = false

    private let conversationRepository: any ConversationRepository
    private let justCreated: Bool
    private let onBookingUpdated: (GuestBookingDetail) -> Void
    private let onOpenConversation: (ConversationSummary) -> Void

    init(
        bookingID: String,
        repository: any BookingRepository,
        conversationRepository: any ConversationRepository,
        reviewRepository: any ReviewRepository,
        initialBooking: GuestBookingDetail? = nil,
        justCreated: Bool = false,
        onBookingUpdated: @escaping (GuestBookingDetail) -> Void = { _ in },
        onOpenConversation: @escaping (ConversationSummary) -> Void
    ) {
        _viewModel = State(
            initialValue: TripDetailViewModel(
                bookingID: bookingID,
                repository: repository,
                initialBooking: initialBooking
            )
        )
        _reviewViewModel = State(
            initialValue: BookingReviewViewModel(
                bookingID: bookingID,
                initialReview: initialBooking?.id == bookingID ? initialBooking?.review : nil,
                repository: reviewRepository
            )
        )
        self.conversationRepository = conversationRepository
        self.justCreated = justCreated
        self.onBookingUpdated = onBookingUpdated
        self.onOpenConversation = onOpenConversation
    }

    var body: some View {
        TripDetailScreen(
            state: screenState,
            cancelReasonInput: cancelReasonBinding,
            onRefresh: {
                guard !viewModel.isSubmittingCancel, !reviewViewModel.isSubmitting else {
                    return
                }
                justSubmittedReview = false
                await viewModel.refresh()
            },
            onRetry: {
                enqueue(.retry)
            },
            onBeginCancel: {
                enqueue(.beginCancel)
            },
            onDismissCancel: {
                dismissCancel()
            },
            onSubmitCancel: {
                enqueue(.submitCancel)
            },
            onRetryCancel: {
                enqueue(.retryCancel)
            },
            hostAction: {
                if let booking = viewModel.booking {
                    MessageLaunchButton(
                        title: "Message Host",
                        conversationRepository: conversationRepository,
                        listingID: nil,
                        bookingID: booking.id,
                        onConversationOpened: onOpenConversation
                    )
                }
            },
            reviewSection: {
                if let booking = viewModel.booking, booking.status == .completed {
                    BookingReviewSection(
                        state: reviewSectionState,
                        commentDraft: reviewCommentBinding,
                        onSelectRating: { rating in
                            reviewViewModel.selectRating(rating)
                        },
                        onSubmitReview: {
                            enqueueReview(.submit)
                        },
                        onRetry: {
                            enqueueReview(.retry)
                        }
                    )
                }
            }
        )
        .task(id: viewModel.bookingID) {
            await viewModel.loadIfNeeded()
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
        .task(id: pendingReviewAction) {
            guard let action = pendingReviewAction else {
                return
            }
            defer {
                if pendingReviewAction == action {
                    pendingReviewAction = nil
                }
            }
            await performReview(action.kind)
        }
        .onChange(of: viewModel.booking) { _, updatedBooking in
            guard let updatedBooking else {
                return
            }
            reviewViewModel.syncSubmittedReview(updatedBooking.review)
            onBookingUpdated(updatedBooking)
        }
    }

    private var reviewCommentBinding: Binding<String> {
        Binding(
            get: { reviewViewModel.commentDraft },
            set: { newValue in
                guard newValue != reviewViewModel.commentDraft else {
                    return
                }
                reviewViewModel.updateCommentDraft(newValue)
            }
        )
    }

    private var reviewSectionState: BookingReviewSectionState {
        let effectiveReview = reviewViewModel.submittedReview ?? viewModel.booking?.review
        let trimmedLength = reviewViewModel.trimmedCommentLength
        let maxLength = ReviewConstraints.maxCommentLength
        let commentError: String?
        if reviewViewModel.commentDraft.unicodeScalars.contains("\0") {
            commentError = "Review comment contains invalid characters."
        } else if trimmedLength > maxLength {
            commentError = "Review comment must be at most \(maxLength) characters."
        } else {
            commentError = reviewViewModel.commentError
        }

        return BookingReviewSectionState(
            submittedReview: effectiveReview.map(SubmittedBookingReviewDisplay.init(review:)),
            selectedRating: reviewViewModel.selectedRating,
            trimmedCommentLength: trimmedLength,
            ratingError: reviewViewModel.ratingError,
            commentError: commentError,
            bannerError: reviewViewModel.bannerError,
            isNetworkError: reviewViewModel.isNetworkError,
            canRetry: reviewViewModel.canRetry,
            isSubmitting: reviewViewModel.isSubmitting,
            justSubmitted: justSubmittedReview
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
                if viewModel.cancelValidationError != nil || viewModel.cancelBannerError != nil {
                    viewModel.clearCancelFeedback()
                }
            }
        )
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
            canRetry: viewModel.canRetry,
            cancel: makeCancelState()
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

        let cancellationOutcome = makeCancellationOutcome(for: booking)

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
            cancelledAtLabel: cancelledAtLabel,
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
            cancellationOutcome: cancellationOutcome,
            nightsFormulaLabel:
                "\(formatUsdCents(booking.nightlyPriceSnapshotCents)) × \(booking.nights) \(nightUnit)",
            subtotalLabel: formatUsdCents(booking.subtotalCents),
            cleaningFeeLabel: formatUsdCents(booking.cleaningFeeSnapshotCents),
            totalPriceLabel: formatUsdCents(booking.totalPriceCents),
            cancellationPolicyTitle: booking.cancellationPolicySnapshot.displayLabel,
            cancellationPolicyDescription: booking.cancellationPolicySnapshot.policyDescription
        )
    }

    private func makeCancellationOutcome(
        for booking: GuestBookingDetail
    ) -> TripCancellationOutcomeDisplay? {
        guard let penaltyType = booking.cancelPenaltyType else {
            return nil
        }
        let penaltyCents = booking.cancelPenaltyCents ?? 0
        let formattedPenalty = formatUsdCents(penaltyCents)

        switch penaltyType {
        case .freeCancel:
            return TripCancellationOutcomeDisplay(
                penaltyType: penaltyType,
                summaryLabel: "Free cancellation · \(formattedPenalty)",
                detailNote:
                    "Cancelled within the free cancellation window. No reference cancellation fee applies."
            )
        case .lateCancel:
            return TripCancellationOutcomeDisplay(
                penaltyType: penaltyType,
                summaryLabel: "Late cancellation · \(formattedPenalty) reference fee",
                detailNote:
                    "Reference cancellation fee recorded under the locked-in \(booking.cancellationPolicySnapshot.displayLabel.lowercased()) policy."
            )
        }
    }

    private func makeCancelState() -> TripDetailCancelState {
        let maxReasonLength = TripDetailViewModel.maxCancelReasonLength
        let trimmedReason = viewModel.cancelReasonInput.trimmingCharacters(
            in: .whitespacesAndNewlines
        )
        let reasonCharacterCount = trimmedReason.count
        let isReasonOverLimit = reasonCharacterCount > maxReasonLength
        let hasUnsupportedCharacter = trimmedReason.contains("\0")
        let validationError: String?
        if hasUnsupportedCharacter {
            validationError = "Cancellation reason contains unsupported characters."
        } else if isReasonOverLimit {
            validationError =
                "Cancellation reason must be \(maxReasonLength) characters or fewer."
        } else {
            validationError = viewModel.cancelValidationError
        }

        let canSubmit =
            viewModel.canCancelBooking
            && viewModel.isCancelFlowPresented
            && viewModel.cancelPreview != nil
            && !viewModel.isLoadingCancelPreview
            && !viewModel.isSubmittingCancel
            && !isReasonOverLimit
            && !hasUnsupportedCharacter

        return TripDetailCancelState(
            canCancelBooking: viewModel.canCancelBooking,
            isFlowPresented: viewModel.isCancelFlowPresented,
            isLoadingPreview: viewModel.isLoadingCancelPreview,
            preview: viewModel.cancelPreview.map(makeCancelPreviewDisplay),
            reasonCharacterCount: reasonCharacterCount,
            maxReasonLength: maxReasonLength,
            isReasonOverLimit: isReasonOverLimit,
            canSubmit: canSubmit,
            validationError: validationError,
            isSubmitting: viewModel.isSubmittingCancel,
            bannerError: viewModel.cancelBannerError,
            infoMessage: viewModel.cancelInfoMessage,
            isNetworkError: viewModel.isCancelNetworkError,
            canRetry: viewModel.canRetryCancel
        )
    }

    private func makeCancelPreviewDisplay(
        from preview: CancelBookingPreview
    ) -> TripCancelPreviewDisplay {
        let formattedPenalty = formatUsdCents(preview.cancelPenaltyCents)
        let formattedTotal = formatUsdCents(preview.totalPriceCents)
        let policyName = preview.cancellationPolicy.displayLabel.lowercased()

        let feeSummary: String
        switch preview.cancelPenaltyType {
        case .freeCancel:
            feeSummary = formattedPenalty
        case .lateCancel:
            feeSummary = "\(formattedPenalty) of \(formattedTotal)"
        }

        let feeExplanation: String
        if preview.status == .pending {
            feeExplanation =
                "Pending requests can always be cancelled free of charge before the host confirms."
        } else {
            switch preview.cancelPenaltyType {
            case .freeCancel:
                feeExplanation =
                    "You are within the free cancellation window under the locked-in \(policyName) policy."
            case .lateCancel:
                feeExplanation =
                    "Cancelling now records a \(formattedPenalty) reference fee out of the \(formattedTotal) total stay under the locked-in \(policyName) policy."
            }
        }

        let freeCancelDeadlineLabel: String?
        if let deadline = preview.freeCancelDeadline?.trimmingCharacters(
            in: .whitespacesAndNewlines
        ), !deadline.isEmpty {
            let formattedDeadline =
                BookingDateFormatter.formatUtcTimestamp(deadline) ?? deadline
            freeCancelDeadlineLabel = "Free cancellation until \(formattedDeadline)"
        } else {
            freeCancelDeadlineLabel = nil
        }

        let formattedEvaluatedAt =
            BookingDateFormatter.formatUtcTimestamp(preview.evaluatedAt) ?? preview.evaluatedAt

        return TripCancelPreviewDisplay(
            penaltyType: preview.cancelPenaltyType,
            badgeLabel: preview.cancelPenaltyType.displayLabel,
            feeSummary: feeSummary,
            feeExplanation: feeExplanation,
            freeCancelDeadlineLabel: freeCancelDeadlineLabel,
            policyTitle: preview.cancellationPolicy.displayLabel,
            policyDescription: preview.cancellationPolicy.policyDescription,
            evaluatedAtLabel: "Evaluated \(formattedEvaluatedAt)"
        )
    }

    private func dismissCancel() {
        guard !viewModel.isSubmittingCancel else {
            return
        }
        if let kind = pendingAction?.kind, kind == .beginCancel || kind == .retryCancel {
            pendingAction = nil
        }
        viewModel.dismissCancel()
    }

    private func enqueue(_ kind: PendingTripDetailAction.Kind) {
        // Ignore rapid duplicate taps while another queued action is already in flight.
        guard pendingAction == nil else {
            return
        }
        switch kind {
        case .retry:
            guard !viewModel.isLoading, !viewModel.isSubmittingCancel else {
                return
            }
        case .beginCancel:
            guard viewModel.canCancelBooking,
                !viewModel.isLoadingCancelPreview,
                !viewModel.isSubmittingCancel
            else {
                return
            }
        case .submitCancel:
            guard !viewModel.isLoadingCancelPreview, !viewModel.isSubmittingCancel else {
                return
            }
        case .retryCancel:
            guard !viewModel.isLoadingCancelPreview, !viewModel.isSubmittingCancel else {
                return
            }
        }

        nextActionID += 1
        pendingAction = PendingTripDetailAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingTripDetailAction.Kind) async {
        switch kind {
        case .retry:
            await viewModel.retry()
        case .beginCancel:
            await viewModel.beginCancel()
        case .submitCancel:
            await viewModel.submitCancel()
        case .retryCancel:
            await viewModel.retryCancelAction()
        }
    }

    private func enqueueReview(_ kind: PendingTripReviewAction.Kind) {
        // Ignore rapid duplicate taps while a review submission is already in flight.
        guard pendingReviewAction == nil,
            !reviewViewModel.isSubmitting,
            reviewViewModel.submittedReview == nil,
            viewModel.booking?.review == nil
        else {
            return
        }
        nextReviewActionID += 1
        pendingReviewAction = PendingTripReviewAction(id: nextReviewActionID, kind: kind)
    }

    private func performReview(_ kind: PendingTripReviewAction.Kind) async {
        let succeeded: Bool
        switch kind {
        case .submit:
            succeeded = await reviewViewModel.submitReview()
        case .retry:
            succeeded = await reviewViewModel.retry()
        }

        if succeeded, let submittedReview = reviewViewModel.submittedReview {
            justSubmittedReview = true
            if let updatedDetail = viewModel.applySubmittedReview(submittedReview) {
                onBookingUpdated(updatedDetail)
            }
        } else if reviewViewModel.isReviewAlreadyExistsConflict
            || reviewViewModel.lastErrorCode == "BOOKING_NOT_COMPLETED"
        {
            // Re-sync booking detail so an existing review or updated booking status appears immediately.
            await viewModel.refresh()
        }
    }
}

private struct PendingTripDetailAction: Equatable {
    enum Kind: Equatable {
        case retry
        case beginCancel
        case submitCancel
        case retryCancel
    }

    let id: Int
    let kind: Kind
}

private struct PendingTripReviewAction: Equatable {
    enum Kind: Equatable {
        case submit
        case retry
    }

    let id: Int
    let kind: Kind
}
