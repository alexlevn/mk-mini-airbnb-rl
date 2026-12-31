import Foundation
import Observation

public enum TripsFilter: String, CaseIterable, Equatable, Hashable, Sendable, Identifiable {
    case all
    case pending
    case upcoming
    case completed
    case cancelled

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .all:
            return "All"
        case .pending:
            return BookingStatusGroup.pending.displayLabel
        case .upcoming:
            return BookingStatusGroup.upcoming.displayLabel
        case .completed:
            return BookingStatusGroup.completed.displayLabel
        case .cancelled:
            return BookingStatusGroup.cancelled.displayLabel
        }
    }

    public var statusGroup: BookingStatusGroup? {
        switch self {
        case .all:
            return nil
        case .pending:
            return .pending
        case .upcoming:
            return .upcoming
        case .completed:
            return .completed
        case .cancelled:
            return .cancelled
        }
    }

    public func matches(_ status: BookingStatus) -> Bool {
        guard let statusGroup else {
            return true
        }
        return statusGroup.matches(status)
    }
}

@MainActor
@Observable
public final class TripsViewModel {
    public private(set) var trips: [GuestBookingSummary] = []
    public var selectedFilter: TripsFilter = .all
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false

    public var canRetry: Bool {
        bannerError != nil && !isLoading
    }

    public var filteredTrips: [GuestBookingSummary] {
        trips.filter { selectedFilter.matches($0.status) }
    }

    public var pendingCount: Int {
        trips.count { BookingStatusGroup.pending.matches($0.status) }
    }

    public var upcomingCount: Int {
        trips.count { BookingStatusGroup.upcoming.matches($0.status) }
    }

    public var completedCount: Int {
        trips.count { BookingStatusGroup.completed.matches($0.status) }
    }

    public var cancelledCount: Int {
        trips.count { BookingStatusGroup.cancelled.matches($0.status) }
    }

    private let repository: any BookingRepository
    private var latestRequestID = 0

    public init(repository: any BookingRepository) {
        self.repository = repository
    }

    public func resolveMediaURL(path: String?) -> URL? {
        repository.resolveMediaURL(path: path)
    }

    public func clearError() {
        bannerError = nil
        isNetworkError = false
    }

    public func loadInitialIfNeeded() async {
        guard !hasLoaded, !isLoading else {
            return
        }
        await loadTrips()
    }

    public func refresh() async {
        await loadTrips()
    }

    public func retry() async {
        guard !isLoading else {
            return
        }
        await loadTrips()
    }

    public func prependOrUpdate(from detail: GuestBookingDetail) {
        let summary = detail.summary
        if let existingIndex = trips.firstIndex(where: { $0.id == summary.id }) {
            trips[existingIndex] = summary
        } else {
            trips.insert(summary, at: 0)
        }
    }

    private func loadTrips() async {
        latestRequestID += 1
        let requestID = latestRequestID

        isLoading = true
        bannerError = nil
        isNetworkError = false

        defer {
            if latestRequestID == requestID {
                isLoading = false
            }
        }

        do {
            let fetchedTrips = try await repository.fetchGuestTrips()
            guard latestRequestID == requestID else {
                return
            }
            trips = fetchedTrips
            hasLoaded = true
            bannerError = nil
            isNetworkError = false
        } catch is CancellationError {
            return
        } catch let error as BookingError {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = error.userMessage
            isNetworkError = error.isNetworkError
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = BookingError.invalidResponse.userMessage
            isNetworkError = false
        }
    }
}

@MainActor
@Observable
public final class TripDetailViewModel {
    public static let maxCancelReasonLength = GuestCancelBookingPayload.maxCancelReasonLength

    public let bookingID: String

    public private(set) var booking: GuestBookingDetail?
    public private(set) var isLoading = false
    public private(set) var hasLoaded: Bool
    public private(set) var isNotFound = false
    public private(set) var isForbidden = false
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false

    public private(set) var isCancelFlowPresented = false
    public private(set) var isLoadingCancelPreview = false
    public private(set) var cancelPreview: CancelBookingPreview?
    public var cancelReasonInput = ""
    public private(set) var cancelValidationError: String?
    public private(set) var isSubmittingCancel = false
    public private(set) var cancelBannerError: String?
    public private(set) var cancelInfoMessage: String?
    public private(set) var isCancelNetworkError = false

    public var canRetry: Bool {
        bannerError != nil && !isNotFound && !isForbidden && !isLoading
    }

    public var canCancelBooking: Bool {
        guard let status = booking?.status else {
            return false
        }
        return status == .pending || status == .confirmed
    }

    public var canRetryCancel: Bool {
        cancelBannerError != nil
            && lastCancelRetryAction != nil
            && !isLoadingCancelPreview
            && !isSubmittingCancel
    }

    private enum CancelRetryAction: Equatable {
        case preview
        case submit(reason: String?)
    }

    private let repository: any BookingRepository
    private var latestRequestID = 0
    private var latestCancelPreviewRequestID = 0
    private var lastCancelRetryAction: CancelRetryAction?

    public init(
        bookingID: String,
        repository: any BookingRepository,
        initialBooking: GuestBookingDetail? = nil
    ) {
        self.bookingID = bookingID
        self.repository = repository
        let matchingInitialBooking = initialBooking?.id == bookingID ? initialBooking : nil
        self.booking = matchingInitialBooking
        self.hasLoaded = matchingInitialBooking != nil
    }

    public func resolveMediaURL(path: String?) -> URL? {
        repository.resolveMediaURL(path: path)
    }

    public func clearError() {
        bannerError = nil
        isNetworkError = false
    }

    public func clearCancelFeedback() {
        cancelBannerError = nil
        cancelInfoMessage = nil
        cancelValidationError = nil
        isCancelNetworkError = false
        lastCancelRetryAction = nil
    }

    public func loadIfNeeded() async {
        guard !hasLoaded, !isLoading else {
            return
        }
        await loadDetail(clearCancelFeedback: false)
    }

    public func refresh() async {
        await loadDetail(clearCancelFeedback: true)
    }

    public func retry() async {
        guard !isLoading else {
            return
        }
        await loadDetail(clearCancelFeedback: false)
    }

    @discardableResult
    public func applySubmittedReview(_ review: ReviewItem) -> GuestBookingDetail? {
        guard let current = booking, review.bookingID == bookingID else {
            return nil
        }
        let updated = Self.withSubmittedReview(review, on: current)
        booking = updated
        return updated
    }

    public func beginCancel() async {
        guard canCancelBooking, !isLoadingCancelPreview, !isSubmittingCancel else {
            return
        }
        await loadCancelPreview()
    }

    public func dismissCancel() {
        guard !isSubmittingCancel else {
            return
        }
        resetCancelComposer()
        cancelBannerError = nil
        isCancelNetworkError = false
        lastCancelRetryAction = nil
    }

    public func submitCancel() async {
        guard canCancelBooking,
            isCancelFlowPresented,
            cancelPreview != nil,
            !isLoadingCancelPreview,
            !isSubmittingCancel
        else {
            return
        }

        let trimmed = cancelReasonInput.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.contains("\0") {
            cancelValidationError = "Cancellation reason contains unsupported characters."
            cancelBannerError = nil
            isCancelNetworkError = false
            lastCancelRetryAction = nil
            return
        }
        if trimmed.count > Self.maxCancelReasonLength {
            cancelValidationError =
                "Cancellation reason must be \(Self.maxCancelReasonLength) characters or fewer."
            cancelBannerError = nil
            isCancelNetworkError = false
            lastCancelRetryAction = nil
            return
        }

        cancelValidationError = nil
        let normalizedReason = trimmed.isEmpty ? nil : trimmed
        await executeCancel(reason: normalizedReason)
    }

    public func retryCancelAction() async {
        guard !isLoadingCancelPreview,
            !isSubmittingCancel,
            let action = lastCancelRetryAction
        else {
            return
        }

        switch action {
        case .preview:
            guard canCancelBooking else {
                lastCancelRetryAction = nil
                return
            }
            await loadCancelPreview()
        case .submit(let reason):
            guard canCancelBooking, isCancelFlowPresented else {
                lastCancelRetryAction = nil
                return
            }
            await executeCancel(reason: reason)
        }
    }

    private func loadDetail(clearCancelFeedback shouldClearCancelFeedback: Bool) async {
        latestRequestID += 1
        let requestID = latestRequestID

        isLoading = true
        bannerError = nil
        isNetworkError = false
        isNotFound = false
        isForbidden = false

        defer {
            if latestRequestID == requestID {
                isLoading = false
            }
        }

        do {
            let fetched = try await repository.fetchGuestBookingDetail(id: bookingID)
            guard latestRequestID == requestID else {
                return
            }
            booking = Self.mergeSubmittedReview(fetched: fetched, existing: booking)
            hasLoaded = true
            isNotFound = false
            isForbidden = false
            bannerError = nil
            isNetworkError = false
            // Drop any cached cancel preview after refresh so UTC deadlines or status changes stay accurate.
            if !isSubmittingCancel {
                resetCancelComposer()
            }
            if shouldClearCancelFeedback {
                cancelBannerError = nil
                cancelInfoMessage = nil
                isCancelNetworkError = false
                lastCancelRetryAction = nil
            }
        } catch is CancellationError {
            return
        } catch let error as BookingError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(error)
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = BookingError.invalidResponse.userMessage
            isNetworkError = false
            isNotFound = false
            isForbidden = false
        }
    }

    private func loadCancelPreview() async {
        latestCancelPreviewRequestID += 1
        let requestID = latestCancelPreviewRequestID

        isCancelFlowPresented = true
        isLoadingCancelPreview = true
        cancelPreview = nil
        cancelValidationError = nil
        cancelBannerError = nil
        cancelInfoMessage = nil
        isCancelNetworkError = false
        lastCancelRetryAction = nil

        defer {
            if latestCancelPreviewRequestID == requestID {
                isLoadingCancelPreview = false
            }
        }

        do {
            let preview = try await repository.fetchGuestBookingCancelPreview(id: bookingID)
            guard latestCancelPreviewRequestID == requestID, isCancelFlowPresented else {
                return
            }
            cancelPreview = preview
            cancelBannerError = nil
            isCancelNetworkError = false
            lastCancelRetryAction = nil
        } catch is CancellationError {
            return
        } catch let error as BookingError {
            guard latestCancelPreviewRequestID == requestID else {
                return
            }
            await handleCancelPreviewError(error)
        } catch {
            guard latestCancelPreviewRequestID == requestID else {
                return
            }
            cancelBannerError = BookingError.invalidResponse.userMessage
            isCancelNetworkError = false
            lastCancelRetryAction = .preview
        }
    }

    private func executeCancel(reason: String?) async {
        isSubmittingCancel = true
        cancelBannerError = nil
        cancelInfoMessage = nil
        cancelValidationError = nil
        isCancelNetworkError = false
        lastCancelRetryAction = nil

        defer {
            isSubmittingCancel = false
        }

        do {
            let updated = try await repository.cancelGuestBooking(id: bookingID, reason: reason)
            // Invalidate any earlier in-flight detail refresh so stale server data cannot overwrite cancellation.
            latestRequestID += 1
            isLoading = false
            booking = updated
            hasLoaded = true
            isNotFound = false
            isForbidden = false
            bannerError = nil
            isNetworkError = false
            resetCancelComposer()
            cancelBannerError = nil
            isCancelNetworkError = false
            lastCancelRetryAction = nil
            cancelInfoMessage = Self.cancelSuccessMessage(for: updated)
        } catch is CancellationError {
            return
        } catch let error as BookingError {
            await handleCancelSubmitError(error, reason: reason)
        } catch {
            cancelBannerError = BookingError.invalidResponse.userMessage
            isCancelNetworkError = false
            lastCancelRetryAction = .submit(reason: reason)
        }
    }

    private func handleCancelPreviewError(_ error: BookingError) async {
        switch error {
        case .networkUnavailable:
            cancelBannerError = error.userMessage
            isCancelNetworkError = true
            lastCancelRetryAction = .preview
        case .conflict:
            let message = error.userMessage
            resetCancelComposer()
            cancelBannerError = message
            isCancelNetworkError = false
            lastCancelRetryAction = nil
            // Refresh detail after 409 so expired or already-updated bookings reflect server state.
            await refreshDetailAfterCancelConflict(preservingCancelError: message)
        case .unauthorized, .forbidden, .notFound:
            resetCancelComposer()
            cancelBannerError = error.userMessage
            isCancelNetworkError = false
            lastCancelRetryAction = nil
        case .serverError(let statusCode, _, _, _):
            cancelBannerError = error.userMessage
            isCancelNetworkError = false
            lastCancelRetryAction = statusCode >= 500 ? .preview : nil
        case .invalidResponse:
            cancelBannerError = error.userMessage
            isCancelNetworkError = false
            lastCancelRetryAction = .preview
        }
    }

    private func handleCancelSubmitError(_ error: BookingError, reason: String?) async {
        switch error {
        case .networkUnavailable:
            cancelBannerError = error.userMessage
            isCancelNetworkError = true
            lastCancelRetryAction = .submit(reason: reason)
        case .conflict:
            let message = error.userMessage
            resetCancelComposer()
            cancelBannerError = message
            isCancelNetworkError = false
            lastCancelRetryAction = nil
            await refreshDetailAfterCancelConflict(preservingCancelError: message)
        case .unauthorized, .forbidden, .notFound:
            resetCancelComposer()
            cancelBannerError = error.userMessage
            isCancelNetworkError = false
            lastCancelRetryAction = nil
        case .serverError(let statusCode, _, _, let fieldErrors):
            if let reasonError = fieldErrors["cancel_reason"] {
                cancelValidationError = reasonError
                cancelBannerError = nil
            } else {
                cancelBannerError = error.userMessage
            }
            isCancelNetworkError = false
            lastCancelRetryAction = statusCode >= 500 ? .submit(reason: reason) : nil
        case .invalidResponse:
            cancelBannerError = error.userMessage
            isCancelNetworkError = false
            lastCancelRetryAction = .submit(reason: reason)
        }
    }

    private func refreshDetailAfterCancelConflict(
        preservingCancelError preservedError: String
    ) async {
        latestRequestID += 1
        let requestID = latestRequestID

        // Ensure any superseded in-flight loadDetail call cannot leave isLoading stuck true.
        defer {
            if latestRequestID == requestID {
                isLoading = false
            }
        }

        do {
            let fetched = try await repository.fetchGuestBookingDetail(id: bookingID)
            guard latestRequestID == requestID else {
                return
            }
            booking = Self.mergeSubmittedReview(fetched: fetched, existing: booking)
            hasLoaded = true
            isNotFound = false
            isForbidden = false
            bannerError = nil
            isNetworkError = false
            cancelBannerError = preservedError
        } catch is CancellationError {
            return
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            cancelBannerError = preservedError
        }
    }

    private func resetCancelComposer() {
        latestCancelPreviewRequestID += 1
        isCancelFlowPresented = false
        isLoadingCancelPreview = false
        cancelPreview = nil
        cancelReasonInput = ""
        cancelValidationError = nil
    }

    private func applyError(_ error: BookingError) {
        switch error {
        case .networkUnavailable:
            bannerError = error.userMessage
            isNetworkError = true
            isNotFound = false
            isForbidden = false
        case .notFound:
            booking = nil
            bannerError = error.userMessage
            isNetworkError = false
            isNotFound = true
            isForbidden = false
        case .forbidden:
            booking = nil
            bannerError = error.userMessage
            isNetworkError = false
            isNotFound = false
            isForbidden = true
        case .unauthorized, .conflict, .serverError, .invalidResponse:
            bannerError = error.userMessage
            isNetworkError = false
            isNotFound = false
            isForbidden = false
        }
    }

    private static func cancelSuccessMessage(for booking: GuestBookingDetail) -> String {
        if let penaltyType = booking.cancelPenaltyType,
            let penaltyCents = booking.cancelPenaltyCents
        {
            return
                "Booking cancelled. \(penaltyType.displayLabel) · \(formatUsdCents(penaltyCents)) reference fee."
        }
        return "Booking cancelled. Dates have been released on the listing calendar."
    }

    // Preserve a locally submitted review if an older refresh response returns before the server write.
    private static func mergeSubmittedReview(
        fetched: GuestBookingDetail,
        existing: GuestBookingDetail?
    ) -> GuestBookingDetail {
        guard fetched.review == nil,
            let existingReview = existing?.review,
            existing?.id == fetched.id
        else {
            return fetched
        }
        return withSubmittedReview(existingReview, on: fetched)
    }

    private static func withSubmittedReview(
        _ review: ReviewItem,
        on detail: GuestBookingDetail
    ) -> GuestBookingDetail {
        GuestBookingDetail(
            id: detail.id,
            listingID: detail.listingID,
            guestID: detail.guestID,
            checkIn: detail.checkIn,
            checkOut: detail.checkOut,
            nights: detail.nights,
            guestsCount: detail.guestsCount,
            nightlyPriceSnapshotCents: detail.nightlyPriceSnapshotCents,
            cleaningFeeSnapshotCents: detail.cleaningFeeSnapshotCents,
            totalPriceCents: detail.totalPriceCents,
            cancellationPolicySnapshot: detail.cancellationPolicySnapshot,
            status: detail.status,
            expiresAt: detail.expiresAt,
            createdAt: detail.createdAt,
            listing: detail.listing,
            host: detail.host,
            guestNote: detail.guestNote,
            hostDeclineReason: detail.hostDeclineReason,
            cancelReason: detail.cancelReason,
            cancelPenaltyType: detail.cancelPenaltyType,
            cancelPenaltyCents: detail.cancelPenaltyCents,
            confirmedAt: detail.confirmedAt,
            cancelledAt: detail.cancelledAt,
            updatedAt: detail.updatedAt,
            fullAddress: detail.fullAddress,
            checkInInstructions: detail.checkInInstructions,
            hasReview: true,
            review: review
        )
    }
}
