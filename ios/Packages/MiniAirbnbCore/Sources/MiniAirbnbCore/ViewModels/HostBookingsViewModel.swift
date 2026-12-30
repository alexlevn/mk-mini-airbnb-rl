import Foundation
import Observation

public enum HostBookingsFilter: String, CaseIterable, Equatable, Hashable, Sendable, Identifiable {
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
public final class HostBookingsViewModel {
    public static let maxDeclineReasonLength = DeclineHostBookingPayload.maxDeclineReasonLength
    public static let maxCancelReasonLength = HostCancelBookingPayload.maxCancelReasonLength

    public private(set) var bookings: [HostBookingDetail] = []
    public var selectedFilter: HostBookingsFilter = .all
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    public private(set) var processingBookingID: String?
    public private(set) var decliningBookingID: String?
    public var declineReasonInput = ""
    public private(set) var declineValidationError: String?
    public private(set) var cancellingBookingID: String?
    public var cancelReasonInput = ""
    public private(set) var cancelValidationError: String?
    public private(set) var bannerError: String?
    public private(set) var infoMessage: String?
    public private(set) var isNetworkError = false

    public var canRetry: Bool {
        bannerError != nil && lastRetryAction != nil && !isLoading && processingBookingID == nil
    }

    public var filteredBookings: [HostBookingDetail] {
        bookings.filter { selectedFilter.matches($0.status) }
    }

    public var pendingCount: Int {
        bookings.count { BookingStatusGroup.pending.matches($0.status) }
    }

    public var upcomingCount: Int {
        bookings.count { BookingStatusGroup.upcoming.matches($0.status) }
    }

    public var completedCount: Int {
        bookings.count { BookingStatusGroup.completed.matches($0.status) }
    }

    public var cancelledCount: Int {
        bookings.count { BookingStatusGroup.cancelled.matches($0.status) }
    }

    public var overlappingPendingIDs: Set<String> {
        BookingOverlapDetector.overlappingPendingIDs(in: bookings)
    }

    private enum RetryAction: Equatable {
        case load
        case confirm(bookingID: String)
        case decline(bookingID: String, reason: String?)
        case cancel(bookingID: String, reason: String)
    }

    private let repository: any HostBookingRepository
    private var latestRequestID = 0
    private var lastRetryAction: RetryAction?

    public init(repository: any HostBookingRepository) {
        self.repository = repository
    }

    public func resolveMediaURL(path: String?) -> URL? {
        repository.resolveMediaURL(path: path)
    }

    public func clearFeedback() {
        bannerError = nil
        infoMessage = nil
        isNetworkError = false
        declineValidationError = nil
        cancelValidationError = nil
        lastRetryAction = nil
    }

    public func loadInitialIfNeeded() async {
        guard !hasLoaded, !isLoading else {
            return
        }
        await loadBookings(clearInfoMessage: true)
    }

    public func refresh() async {
        await loadBookings(clearInfoMessage: true)
    }

    public func beginDecline(bookingID: String) {
        guard processingBookingID == nil else {
            return
        }
        cancellingBookingID = nil
        cancelReasonInput = ""
        cancelValidationError = nil
        decliningBookingID = bookingID
        declineReasonInput = ""
        declineValidationError = nil
        bannerError = nil
        isNetworkError = false
        lastRetryAction = nil
    }

    public func cancelDecline() {
        guard processingBookingID == nil else {
            return
        }
        decliningBookingID = nil
        declineReasonInput = ""
        declineValidationError = nil
        // Clear any pending decline retry state so dismissing the composer cannot retry a cancelled decline.
        if case .decline = lastRetryAction {
            lastRetryAction = nil
            bannerError = nil
            isNetworkError = false
        }
    }

    public func beginCancel(bookingID: String) {
        guard processingBookingID == nil else {
            return
        }
        decliningBookingID = nil
        declineReasonInput = ""
        declineValidationError = nil
        cancellingBookingID = bookingID
        cancelReasonInput = ""
        cancelValidationError = nil
        bannerError = nil
        isNetworkError = false
        lastRetryAction = nil
    }

    public func cancelCancellation() {
        guard processingBookingID == nil else {
            return
        }
        cancellingBookingID = nil
        cancelReasonInput = ""
        cancelValidationError = nil
        // Clear any pending cancel retry state so dismissing the composer cannot retry a cancelled action.
        if case .cancel = lastRetryAction {
            lastRetryAction = nil
            bannerError = nil
            isNetworkError = false
        }
    }

    public func confirmBooking(id: String) async {
        // Prevent overlapping mutations while a booking decision is already in flight.
        guard processingBookingID == nil else {
            return
        }
        await executeConfirm(bookingID: id)
    }

    public func submitDecline() async {
        guard processingBookingID == nil, let bookingID = decliningBookingID else {
            return
        }

        let trimmed = declineReasonInput.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.contains("\0") {
            declineValidationError = "Decline reason contains unsupported characters."
            bannerError = nil
            isNetworkError = false
            lastRetryAction = nil
            return
        }
        if trimmed.count > Self.maxDeclineReasonLength {
            declineValidationError =
                "Decline reason must be \(Self.maxDeclineReasonLength) characters or fewer."
            bannerError = nil
            isNetworkError = false
            lastRetryAction = nil
            return
        }

        declineValidationError = nil
        let normalizedReason = trimmed.isEmpty ? nil : trimmed
        await executeDecline(bookingID: bookingID, reason: normalizedReason)
    }

    public func submitCancel() async {
        guard processingBookingID == nil, let bookingID = cancellingBookingID else {
            return
        }

        let trimmed = cancelReasonInput.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            cancelValidationError =
                "Please provide a reason for cancelling this confirmed booking."
            bannerError = nil
            isNetworkError = false
            lastRetryAction = nil
            return
        }
        if trimmed.contains("\0") {
            cancelValidationError = "Cancellation reason contains unsupported characters."
            bannerError = nil
            isNetworkError = false
            lastRetryAction = nil
            return
        }
        if trimmed.count > Self.maxCancelReasonLength {
            cancelValidationError =
                "Cancellation reason must be \(Self.maxCancelReasonLength) characters or fewer."
            bannerError = nil
            isNetworkError = false
            lastRetryAction = nil
            return
        }

        cancelValidationError = nil
        await executeCancel(bookingID: bookingID, reason: trimmed)
    }

    public func retryLastAction() async {
        guard !isLoading, processingBookingID == nil, let action = lastRetryAction else {
            return
        }

        switch action {
        case .load:
            await loadBookings(clearInfoMessage: false)
        case .confirm(let bookingID):
            await executeConfirm(bookingID: bookingID)
        case .decline(let bookingID, let reason):
            await executeDecline(bookingID: bookingID, reason: reason)
        case .cancel(let bookingID, let reason):
            await executeCancel(bookingID: bookingID, reason: reason)
        }
    }

    private func loadBookings(clearInfoMessage: Bool) async {
        latestRequestID += 1
        let requestID = latestRequestID

        isLoading = true
        bannerError = nil
        isNetworkError = false
        lastRetryAction = nil
        if clearInfoMessage {
            infoMessage = nil
        }

        defer {
            if latestRequestID == requestID {
                isLoading = false
            }
        }

        do {
            let fetched = try await repository.fetchHostBookings(status: nil)
            guard latestRequestID == requestID else {
                return
            }
            bookings = fetched
            hasLoaded = true
            bannerError = nil
            isNetworkError = false
            lastRetryAction = nil
        } catch is CancellationError {
            return
        } catch let error as BookingError {
            guard latestRequestID == requestID else {
                return
            }
            applyLoadError(error)
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = BookingError.invalidResponse.userMessage
            isNetworkError = false
            lastRetryAction = .load
        }
    }

    private func executeConfirm(bookingID: String) async {
        processingBookingID = bookingID
        bannerError = nil
        infoMessage = nil
        isNetworkError = false
        lastRetryAction = nil

        defer {
            processingBookingID = nil
        }

        do {
            let response = try await repository.confirmHostBooking(id: bookingID)
            replaceOrInsertBooking(response.booking)
            if decliningBookingID == bookingID {
                decliningBookingID = nil
                declineReasonInput = ""
                declineValidationError = nil
            }
            if cancellingBookingID == bookingID {
                cancellingBookingID = nil
                cancelReasonInput = ""
                cancelValidationError = nil
            }
            infoMessage = Self.confirmSuccessMessage(autoDeclinedCount: response.autoDeclinedCount)
            await refreshAfterMutation(preservingBannerError: nil)
        } catch is CancellationError {
            return
        } catch let error as BookingError {
            await handleMutationError(
                error,
                bookingID: bookingID,
                retryAction: .confirm(bookingID: bookingID)
            )
        } catch {
            bannerError = BookingError.invalidResponse.userMessage
            isNetworkError = false
            lastRetryAction = .confirm(bookingID: bookingID)
        }
    }

    private func executeDecline(bookingID: String, reason: String?) async {
        processingBookingID = bookingID
        bannerError = nil
        infoMessage = nil
        isNetworkError = false
        declineValidationError = nil
        lastRetryAction = nil

        defer {
            processingBookingID = nil
        }

        do {
            let updatedBooking = try await repository.declineHostBooking(
                id: bookingID,
                reason: reason
            )
            replaceOrInsertBooking(updatedBooking)
            decliningBookingID = nil
            declineReasonInput = ""
            declineValidationError = nil
            infoMessage = "Booking request declined."
            await refreshAfterMutation(preservingBannerError: nil)
        } catch is CancellationError {
            return
        } catch let error as BookingError {
            await handleMutationError(
                error,
                bookingID: bookingID,
                retryAction: .decline(bookingID: bookingID, reason: reason)
            )
        } catch {
            bannerError = BookingError.invalidResponse.userMessage
            isNetworkError = false
            lastRetryAction = .decline(bookingID: bookingID, reason: reason)
        }
    }

    private func executeCancel(bookingID: String, reason: String) async {
        processingBookingID = bookingID
        bannerError = nil
        infoMessage = nil
        isNetworkError = false
        cancelValidationError = nil
        lastRetryAction = nil

        defer {
            processingBookingID = nil
        }

        do {
            let updatedBooking = try await repository.cancelHostBooking(
                id: bookingID,
                reason: reason
            )
            replaceOrInsertBooking(updatedBooking)
            cancellingBookingID = nil
            cancelReasonInput = ""
            cancelValidationError = nil
            infoMessage = "Booking cancelled. Those dates are now open on your calendar."
            await refreshAfterMutation(preservingBannerError: nil)
        } catch is CancellationError {
            return
        } catch let error as BookingError {
            await handleMutationError(
                error,
                bookingID: bookingID,
                retryAction: .cancel(bookingID: bookingID, reason: reason)
            )
        } catch {
            bannerError = BookingError.invalidResponse.userMessage
            isNetworkError = false
            lastRetryAction = .cancel(bookingID: bookingID, reason: reason)
        }
    }

    private func applyLoadError(_ error: BookingError) {
        switch error {
        case .networkUnavailable:
            bannerError = error.userMessage
            isNetworkError = true
            lastRetryAction = .load
        case .unauthorized, .forbidden, .notFound, .conflict:
            bannerError = error.userMessage
            isNetworkError = false
            lastRetryAction = nil
        case .serverError(let statusCode, _, _, _):
            bannerError = error.userMessage
            isNetworkError = false
            lastRetryAction = statusCode >= 500 ? .load : nil
        case .invalidResponse:
            bannerError = error.userMessage
            isNetworkError = false
            lastRetryAction = .load
        }
    }

    private func handleMutationError(
        _ error: BookingError,
        bookingID: String,
        retryAction: RetryAction
    ) async {
        switch error {
        case .networkUnavailable:
            bannerError = error.userMessage
            isNetworkError = true
            lastRetryAction = retryAction
        case .conflict(_, let unavailableDates, _):
            let message = Self.conflictMessage(
                baseMessage: error.userMessage,
                unavailableDates: unavailableDates
            )
            bannerError = message
            isNetworkError = false
            lastRetryAction = nil
            if decliningBookingID == bookingID {
                decliningBookingID = nil
                declineReasonInput = ""
                declineValidationError = nil
            }
            if cancellingBookingID == bookingID {
                cancellingBookingID = nil
                cancelReasonInput = ""
                cancelValidationError = nil
            }
            // Refresh after 409 so expired/conflicting bookings immediately reflect server state.
            await refreshAfterMutation(preservingBannerError: message)
        case .unauthorized, .forbidden, .notFound:
            bannerError = error.userMessage
            isNetworkError = false
            lastRetryAction = nil
        case .serverError(let statusCode, _, _, let fieldErrors):
            if case .cancel = retryAction, let reasonError = fieldErrors["cancel_reason"] {
                cancelValidationError = reasonError
                bannerError = nil
                isNetworkError = false
                lastRetryAction = nil
            } else if case .decline = retryAction,
                let reasonError = fieldErrors["host_decline_reason"]
            {
                declineValidationError = reasonError
                bannerError = nil
                isNetworkError = false
                lastRetryAction = nil
            } else {
                bannerError = error.userMessage
                isNetworkError = false
                lastRetryAction = statusCode >= 500 ? retryAction : nil
            }
        case .invalidResponse:
            bannerError = error.userMessage
            isNetworkError = false
            lastRetryAction = retryAction
        }
    }

    private func refreshAfterMutation(preservingBannerError preservedError: String?) async {
        latestRequestID += 1
        let requestID = latestRequestID

        // Ensure any superseded in-flight loadBookings call cannot leave isLoading stuck true.
        defer {
            if latestRequestID == requestID {
                isLoading = false
            }
        }

        do {
            let fetched = try await repository.fetchHostBookings(status: nil)
            guard latestRequestID == requestID else {
                return
            }
            bookings = fetched
            hasLoaded = true
            if let preservedError {
                bannerError = preservedError
            }
        } catch is CancellationError {
            return
        } catch let error as BookingError {
            guard latestRequestID == requestID else {
                return
            }
            if let preservedError {
                bannerError = preservedError
            } else {
                applyLoadError(error)
            }
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            if let preservedError {
                bannerError = preservedError
            } else {
                bannerError = BookingError.invalidResponse.userMessage
                isNetworkError = false
                lastRetryAction = .load
            }
        }
    }

    private func replaceOrInsertBooking(_ updated: HostBookingDetail) {
        if let index = bookings.firstIndex(where: { $0.id == updated.id }) {
            bookings[index] = updated
        } else {
            bookings.insert(updated, at: 0)
        }
    }

    private static func confirmSuccessMessage(autoDeclinedCount: Int) -> String {
        if autoDeclinedCount == 1 {
            return "Booking confirmed. 1 overlapping pending request was automatically declined."
        }
        if autoDeclinedCount > 1 {
            return
                "Booking confirmed. \(autoDeclinedCount) overlapping pending requests were automatically declined."
        }
        return "Booking confirmed. The guest can now view the address and check-in instructions."
    }

    private static func conflictMessage(
        baseMessage: String,
        unavailableDates: [String]
    ) -> String {
        guard !unavailableDates.isEmpty else {
            return baseMessage
        }
        let formattedDates = unavailableDates.joined(separator: ", ")
        if baseMessage.contains(formattedDates) {
            return baseMessage
        }
        return "\(baseMessage) Unavailable dates: \(formattedDates)."
    }
}
