import Foundation
import Observation

@MainActor
@Observable
public final class HostCalendarViewModel {
    private enum RetryableAction {
        case loadMonth(String)
        case blockDates(startDate: String, endDate: String, reason: String?)
        case unblockDates(startDate: String, endDate: String)
    }

    public let listingID: String
    public let listingTitle: String

    public private(set) var currentMonth: String
    public private(set) var days: [CalendarDay] = []
    public private(set) var selectedStartDate: String?
    public private(set) var selectedEndDate: String?
    public var reasonInput = ""
    public private(set) var isLoading = false
    public private(set) var isMutating = false
    public private(set) var hasLoaded = false
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false
    public private(set) var conflictingDates: [String] = []
    public private(set) var infoMessage: String?

    public var monthTitle: String { CalendarMonthMath.monthDisplayTitle(currentMonth) }

    public var gridCells: [CalendarGridCell] {
        CalendarMonthMath.calendarGridCells(month: currentMonth, days: days)
    }

    public var hasSelection: Bool { selectedStartDate != nil && selectedEndDate != nil }

    public var selectedDayCount: Int {
        guard let selectedStartDate, let selectedEndDate else {
            return 0
        }
        return CalendarMonthMath.inclusiveDayCount(
            startDate: selectedStartDate,
            endDate: selectedEndDate
        ) ?? 0
    }

    public var canMutateSelection: Bool { hasSelection && !isLoading && !isMutating }

    public var canRetry: Bool { lastAction != nil && !isLoading && !isMutating }

    private let repository: any CalendarRepository
    private var lastAction: RetryableAction?
    // Separate request and load tokens so mutations cannot leave isLoading stuck true.
    private var latestLoadRequestID = 0
    private var latestLoadID = 0

    public init(
        listingID: String,
        listingTitle: String,
        repository: any CalendarRepository,
        initialMonth: String? = nil,
        now: @escaping @Sendable () -> Date = Date.init
    ) {
        self.listingID = listingID
        self.listingTitle = listingTitle
        self.repository = repository
        if let initialMonth, CalendarMonthMath.isValidMonth(initialMonth) {
            self.currentMonth = initialMonth
        } else {
            self.currentMonth = CalendarMonthMath.currentUtcMonth(now: now())
        }
    }

    public func clearBannerError() {
        bannerError = nil
        isNetworkError = false
        conflictingDates = []
    }

    public func clearInfoMessage() {
        infoMessage = nil
    }

    public func clearSelection() {
        selectedStartDate = nil
        selectedEndDate = nil
        conflictingDates = []
    }

    public func selectDate(_ isoDate: String) {
        guard CalendarMonthMath.isValidIsoDate(isoDate) else {
            return
        }

        bannerError = nil
        isNetworkError = false
        conflictingDates = []
        infoMessage = nil

        guard let start = selectedStartDate, let end = selectedEndDate else {
            selectedStartDate = isoDate
            selectedEndDate = isoDate
            return
        }

        if start == end {
            if isoDate < start {
                selectedStartDate = isoDate
                selectedEndDate = start
            } else {
                selectedStartDate = start
                selectedEndDate = isoDate
            }
        } else {
            selectedStartDate = isoDate
            selectedEndDate = isoDate
        }
    }

    public func isDateSelected(_ isoDate: String) -> Bool {
        guard let start = selectedStartDate, let end = selectedEndDate else {
            return false
        }
        return isoDate >= start && isoDate <= end
    }

    public func loadMonth(_ month: String? = nil) async {
        let targetMonth = month ?? currentMonth
        guard CalendarMonthMath.isValidMonth(targetMonth) else {
            bannerError = "Invalid calendar month format (expected YYYY-MM)."
            isNetworkError = false
            conflictingDates = []
            lastAction = nil
            return
        }

        latestLoadRequestID += 1
        let requestID = latestLoadRequestID
        latestLoadID += 1
        let loadID = latestLoadID
        isLoading = true
        bannerError = nil
        isNetworkError = false
        conflictingDates = []
        lastAction = .loadMonth(targetMonth)

        defer {
            if latestLoadID == loadID {
                isLoading = false
            }
        }

        do {
            let response = try await repository.fetchHostListingCalendar(
                listingID: listingID,
                month: targetMonth
            )
            guard latestLoadRequestID == requestID else {
                return
            }
            currentMonth = response.month
            days = response.days
            hasLoaded = true
            bannerError = nil
            isNetworkError = false
            conflictingDates = []
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as CalendarError {
            guard latestLoadRequestID == requestID else {
                return
            }
            applyError(error)
        } catch {
            guard latestLoadRequestID == requestID else {
                return
            }
            bannerError = CalendarError.invalidResponse.userMessage
            isNetworkError = false
            conflictingDates = []
        }
    }

    public func goToPreviousMonth() async {
        guard !isMutating,
            let previousMonth = CalendarMonthMath.shiftMonth(currentMonth, by: -1)
        else {
            return
        }

        infoMessage = nil
        await loadMonth(previousMonth)
    }

    public func goToNextMonth() async {
        guard !isMutating,
            let nextMonth = CalendarMonthMath.shiftMonth(currentMonth, by: 1)
        else {
            return
        }

        infoMessage = nil
        await loadMonth(nextMonth)
    }

    public func blockSelectedDates() async {
        guard !isLoading, !isMutating else {
            return
        }

        guard let startDate = selectedStartDate, let endDate = selectedEndDate else {
            bannerError = "Select at least one date first."
            isNetworkError = false
            conflictingDates = []
            lastAction = nil
            return
        }

        if let validationError = CalendarMonthMath.validateRange(
            startDate: startDate,
            endDate: endDate,
            reason: reasonInput
        ) {
            bannerError = validationError
            isNetworkError = false
            conflictingDates = []
            lastAction = nil
            return
        }

        let normalizedReason = CalendarMonthMath.normalizeReason(reasonInput)
        await performBlock(startDate: startDate, endDate: endDate, reason: normalizedReason)
    }

    public func unblockSelectedDates() async {
        guard !isLoading, !isMutating else {
            return
        }

        guard let startDate = selectedStartDate, let endDate = selectedEndDate else {
            bannerError = "Select at least one date first."
            isNetworkError = false
            conflictingDates = []
            lastAction = nil
            return
        }

        if let validationError = CalendarMonthMath.validateRange(
            startDate: startDate,
            endDate: endDate,
            reason: nil
        ) {
            bannerError = validationError
            isNetworkError = false
            conflictingDates = []
            lastAction = nil
            return
        }

        await performUnblock(startDate: startDate, endDate: endDate)
    }

    public func retryLastAction() async {
        guard !isLoading, !isMutating, let action = lastAction else {
            return
        }

        switch action {
        case .loadMonth(let month):
            await loadMonth(month)
        case .blockDates(let startDate, let endDate, let reason):
            await performBlock(startDate: startDate, endDate: endDate, reason: reason)
        case .unblockDates(let startDate, let endDate):
            await performUnblock(startDate: startDate, endDate: endDate)
        }
    }

    private func performBlock(startDate: String, endDate: String, reason: String?) async {
        latestLoadRequestID += 1
        isMutating = true
        bannerError = nil
        isNetworkError = false
        conflictingDates = []
        infoMessage = nil
        lastAction = .blockDates(startDate: startDate, endDate: endDate, reason: reason)

        defer {
            isMutating = false
        }

        let response: BlockDatesResponse
        do {
            response = try await repository.blockHostListingDates(
                listingID: listingID,
                startDate: startDate,
                endDate: endDate,
                reason: reason
            )
        } catch is CancellationError {
            return
        } catch let error as CalendarError {
            applyError(error)
            return
        } catch {
            bannerError = CalendarError.invalidResponse.userMessage
            isNetworkError = false
            conflictingDates = []
            return
        }

        let blockedCount = response.blockedDates.count
        await refreshAfterMutation(
            successMessage: Self.blockedMessage(count: blockedCount),
            clearReason: true
        )
    }

    private func performUnblock(startDate: String, endDate: String) async {
        latestLoadRequestID += 1
        isMutating = true
        bannerError = nil
        isNetworkError = false
        conflictingDates = []
        infoMessage = nil
        lastAction = .unblockDates(startDate: startDate, endDate: endDate)

        defer {
            isMutating = false
        }

        let response: UnblockDatesResponse
        do {
            response = try await repository.unblockHostListingDates(
                listingID: listingID,
                startDate: startDate,
                endDate: endDate
            )
        } catch is CancellationError {
            return
        } catch let error as CalendarError {
            applyError(error)
            return
        } catch {
            bannerError = CalendarError.invalidResponse.userMessage
            isNetworkError = false
            conflictingDates = []
            return
        }

        let unblockedCount = response.unblockedDates.count
        await refreshAfterMutation(
            successMessage: Self.unblockedMessage(count: unblockedCount),
            clearReason: false
        )
    }

    private func refreshAfterMutation(successMessage: String, clearReason: Bool) async {
        let monthToRefresh = currentMonth
        latestLoadRequestID += 1
        let refreshRequestID = latestLoadRequestID

        do {
            let refreshed = try await repository.fetchHostListingCalendar(
                listingID: listingID,
                month: monthToRefresh
            )
            guard latestLoadRequestID == refreshRequestID else {
                return
            }
            currentMonth = refreshed.month
            days = refreshed.days
            hasLoaded = true
            selectedStartDate = nil
            selectedEndDate = nil
            if clearReason {
                reasonInput = ""
            }
            bannerError = nil
            isNetworkError = false
            conflictingDates = []
            infoMessage = successMessage
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as CalendarError {
            // Mutation succeeded on the server; Retry should reload the month rather than re-submit.
            selectedStartDate = nil
            selectedEndDate = nil
            if clearReason {
                reasonInput = ""
            }
            lastAction = .loadMonth(monthToRefresh)
            applyError(error)
        } catch {
            selectedStartDate = nil
            selectedEndDate = nil
            if clearReason {
                reasonInput = ""
            }
            lastAction = .loadMonth(monthToRefresh)
            bannerError = CalendarError.invalidResponse.userMessage
            isNetworkError = false
            conflictingDates = []
        }
    }

    private func applyError(_ error: CalendarError) {
        switch error {
        case .networkUnavailable:
            bannerError = error.userMessage
            isNetworkError = true
            conflictingDates = []
        case .serverError(let statusCode, _, let message, _, let conflictingDates):
            bannerError = message
            isNetworkError = false
            self.conflictingDates = conflictingDates
            // Do not retain non-retryable 4xx requests.
            if statusCode < 500 {
                lastAction = nil
            }
        case .invalidResponse:
            bannerError = error.userMessage
            isNetworkError = false
            conflictingDates = []
        }
    }

    private static func blockedMessage(count: Int) -> String {
        if count == 1 {
            return "Blocked 1 date."
        }
        return "Blocked \(count) dates."
    }

    private static func unblockedMessage(count: Int) -> String {
        if count == 0 {
            return "Selected dates are already available."
        }
        if count == 1 {
            return "Unblocked 1 date."
        }
        return "Unblocked \(count) dates."
    }
}
