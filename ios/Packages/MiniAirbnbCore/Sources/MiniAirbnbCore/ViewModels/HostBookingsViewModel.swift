import Foundation
import Observation

public enum HostBookingsFilter: String, CaseIterable, Equatable, Hashable, Sendable, Identifiable {
    case all
    case pending
    case confirmed
    case past

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .all:
            return "All"
        case .pending:
            return "Pending"
        case .confirmed:
            return "Confirmed"
        case .past:
            return "Past"
        }
    }

    public func matches(_ status: BookingStatus) -> Bool {
        switch self {
        case .all:
            return true
        case .pending:
            return status == .pending
        case .confirmed:
            return status == .confirmed
        case .past:
            switch status {
            case .declined, .expired, .cancelledByGuest, .cancelledByHost, .completed:
                return true
            case .pending, .confirmed:
                return false
            }
        }
    }
}

@MainActor
@Observable
public final class HostBookingsViewModel {
    public static let maxDeclineReasonLength = DeclineHostBookingPayload.maxDeclineReasonLength

    public private(set) var bookings: [HostBookingDetail] = []
    public var selectedFilter: HostBookingsFilter = .all
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    public private(set) var processingBookingID: String?
    public private(set) var decliningBookingID: String?
    public var declineReasonInput = ""
    public private(set) var declineValidationError: String?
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
        bookings.count { $0.status == .pending }
    }

    public var confirmedCount: Int {
        bookings.count { $0.status == .confirmed }
    }

    public var pastCount: Int {
        bookings.count { HostBookingsFilter.past.matches($0.status) }
    }

    public var overlappingPendingIDs: Set<String> {
        BookingOverlapDetector.overlappingPendingIDs(in: bookings)
    }

    private enum RetryAction: Equatable {
        case load
        case confirm(bookingID: String)
        case decline(bookingID: String, reason: String?)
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
            return
        }
        if trimmed.count > Self.maxDeclineReasonLength {
            declineValidationError =
                "Decline reason must be \(Self.maxDeclineReasonLength) characters or fewer."
            return
        }

        declineValidationError = nil
        let normalizedReason = trimmed.isEmpty ? nil : trimmed
        await executeDecline(bookingID: bookingID, reason: normalizedReason)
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
            // Refresh after 409 so expired/conflicting bookings immediately reflect server state.
            await refreshAfterMutation(preservingBannerError: message)
        case .unauthorized, .forbidden, .notFound:
            bannerError = error.userMessage
            isNetworkError = false
            lastRetryAction = nil
        case .serverError(let statusCode, _, _, _):
            bannerError = error.userMessage
            isNetworkError = false
            lastRetryAction = statusCode >= 500 ? retryAction : nil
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
