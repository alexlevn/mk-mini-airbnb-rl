import Foundation
import Observation

@MainActor
@Observable
public final class ListingDetailViewModel {
    private struct QuoteRequestParameters: Equatable {
        let checkIn: String
        let checkOut: String
        let guests: Int
    }

    public let listingID: String

    public private(set) var listing: PublicListingDetail?
    public private(set) var reviews: [ReviewItem] = []
    public private(set) var currentMonth: String
    public private(set) var unavailableDates: [String] = []
    public private(set) var isLoadingDetail = false
    public private(set) var isLoadingMonth = false
    public private(set) var hasLoadedDetail = false
    public private(set) var detailError: String?
    public private(set) var isDetailNetworkError = false
    public private(set) var isNotFound = false

    public var checkInInput: String
    public var checkOutInput: String
    public var guestsCount: Int
    public private(set) var quote: ListingQuote?
    public private(set) var isLoadingQuote = false
    public private(set) var quoteValidationError: String?
    public private(set) var quoteError: String?
    public private(set) var isQuoteNetworkError = false

    public var monthTitle: String { CalendarMonthMath.monthDisplayTitle(currentMonth) }

    public var calendarGridCells: [PublicCalendarGridCell] {
        guard hasLoadedDetail else {
            return []
        }
        return StayQuoteCalculator.publicCalendarGridCells(
            month: currentMonth,
            unavailableDates: unavailableDates
        )
    }

    public var canRetryDetail: Bool {
        detailError != nil && pendingRetryMonth != nil && !isNotFound && !isLoadingDetail
            && !isLoadingMonth
    }

    public var canRetryQuote: Bool {
        quoteError != nil && lastQuoteParams != nil && !isLoadingQuote
    }

    private let repository: any ExploreRepository
    // Keep separate request tokens for detail/month loads and quote calculations.
    private var latestDetailRequestID = 0
    private var latestDetailLoadID = 0
    private var latestMonthLoadID = 0
    private var pendingRetryMonth: String?

    private var latestQuoteRequestID = 0
    private var latestQuoteLoadID = 0
    private var lastQuoteParams: QuoteRequestParameters?

    public init(
        listingID: String,
        repository: any ExploreRepository,
        initialMonth: String? = nil,
        initialCheckIn: String? = nil,
        initialCheckOut: String? = nil,
        initialGuests: Int? = nil,
        now: @escaping @Sendable () -> Date = Date.init
    ) {
        self.listingID = listingID
        self.repository = repository

        let normalizedCheckIn =
            initialCheckIn?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let normalizedCheckOut =
            initialCheckOut?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        self.checkInInput = normalizedCheckIn
        self.checkOutInput = normalizedCheckOut

        if let initialGuests {
            self.guestsCount = max(
                StayQuoteCalculator.minGuests,
                min(StayQuoteCalculator.maxGuests, initialGuests)
            )
        } else {
            self.guestsCount = StayQuoteCalculator.minGuests
        }

        if let initialMonth, CalendarMonthMath.isValidMonth(initialMonth) {
            self.currentMonth = initialMonth
        } else if let inferredMonth = StayQuoteCalculator.monthFromIsoDate(normalizedCheckIn) {
            self.currentMonth = inferredMonth
        } else {
            self.currentMonth = CalendarMonthMath.currentUtcMonth(now: now())
        }
    }

    public func resolveMediaURL(path: String?) -> URL? {
        repository.resolveMediaURL(path: path)
    }

    public func resolvePhotoURL(for photo: ListingPhoto) -> URL? {
        repository.resolveMediaURL(path: photo.url)
    }

    public func resolveHostAvatarURL() -> URL? {
        repository.resolveMediaURL(path: listing?.host.avatarURL)
    }

    public func clearDetailError() {
        detailError = nil
        isDetailNetworkError = false
    }

    public func clearQuoteError() {
        quoteError = nil
        isQuoteNetworkError = false
    }

    public func loadInitialIfNeeded() async {
        if !hasLoadedDetail, !isLoadingDetail {
            await loadDetail(month: currentMonth)
        }

        let trimmedCheckIn = checkInInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedCheckOut = checkOutInput.trimmingCharacters(in: .whitespacesAndNewlines)
        if listing != nil, !isNotFound, !trimmedCheckIn.isEmpty, !trimmedCheckOut.isEmpty,
            quote == nil
        {
            await loadQuote()
        }
    }

    public func loadDetail(month: String? = nil) async {
        let targetMonth = month ?? currentMonth
        guard CalendarMonthMath.isValidMonth(targetMonth) else {
            detailError = "Invalid calendar month format (expected YYYY-MM)."
            isDetailNetworkError = false
            isNotFound = false
            pendingRetryMonth = nil
            return
        }

        latestDetailRequestID += 1
        let requestID = latestDetailRequestID
        let isMonthSwitch = hasLoadedDetail
        let detailLoadID: Int
        let monthLoadID: Int

        if isMonthSwitch {
            latestMonthLoadID += 1
            monthLoadID = latestMonthLoadID
            detailLoadID = latestDetailLoadID
            isLoadingMonth = true
        } else {
            latestDetailLoadID += 1
            detailLoadID = latestDetailLoadID
            monthLoadID = latestMonthLoadID
            isLoadingDetail = true
        }

        detailError = nil
        isDetailNetworkError = false
        isNotFound = false
        // Track targetMonth separately so currentMonth stays synced with unavailableDates on failure.
        pendingRetryMonth = targetMonth

        defer {
            if isMonthSwitch {
                if latestMonthLoadID == monthLoadID {
                    isLoadingMonth = false
                }
            } else {
                if latestDetailLoadID == detailLoadID {
                    isLoadingDetail = false
                }
            }
        }

        do {
            let response = try await repository.fetchListingDetail(
                id: listingID,
                month: targetMonth
            )
            guard latestDetailRequestID == requestID else {
                return
            }
            listing = response.listing
            reviews = Self.mergeReviews(fetched: response.reviews, existing: reviews)
            currentMonth = response.calendar.month
            unavailableDates = response.calendar.unavailableDates
            hasLoadedDetail = true
            detailError = nil
            isDetailNetworkError = false
            isNotFound = false
            pendingRetryMonth = nil
        } catch is CancellationError {
            if latestDetailRequestID == requestID {
                pendingRetryMonth = nil
            }
            return
        } catch let error as ExploreError {
            guard latestDetailRequestID == requestID else {
                return
            }
            applyDetailError(error)
        } catch {
            guard latestDetailRequestID == requestID else {
                return
            }
            detailError = ExploreError.invalidResponse.userMessage
            isDetailNetworkError = false
            isNotFound = false
        }
    }

    public func goToPreviousMonth() async {
        guard let previousMonth = CalendarMonthMath.shiftMonth(currentMonth, by: -1) else {
            return
        }
        await loadDetail(month: previousMonth)
    }

    public func goToNextMonth() async {
        guard let nextMonth = CalendarMonthMath.shiftMonth(currentMonth, by: 1) else {
            return
        }
        await loadDetail(month: nextMonth)
    }

    public func retryDetail() async {
        guard !isLoadingDetail, !isLoadingMonth else {
            return
        }
        await loadDetail(month: pendingRetryMonth ?? currentMonth)
    }

    public func upsertReview(_ review: ReviewItem) {
        var updated = reviews.filter { $0.id != review.id }
        updated.append(review)
        reviews = Self.sortReviews(updated)
    }

    public func loadQuote() async {
        switch validateQuoteInputs() {
        case .failure(let message):
            // Invalidate any older in-flight quote so it cannot overwrite the validation state.
            latestQuoteRequestID += 1
            latestQuoteLoadID += 1
            isLoadingQuote = false
            quoteValidationError = message
            quoteError = nil
            isQuoteNetworkError = false
            quote = nil
            lastQuoteParams = nil
            return
        case .success(let params):
            await executeQuote(params)
        }
    }

    public func retryQuote() async {
        guard !isLoadingQuote else {
            return
        }

        if let params = lastQuoteParams {
            await executeQuote(params)
        } else {
            await loadQuote()
        }
    }

    private enum QuoteValidationResult {
        case success(QuoteRequestParameters)
        case failure(String)
    }

    private func validateQuoteInputs() -> QuoteValidationResult {
        let trimmedCheckIn = checkInInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedCheckOut = checkOutInput.trimmingCharacters(in: .whitespacesAndNewlines)

        if trimmedCheckIn.isEmpty || trimmedCheckOut.isEmpty {
            return .failure("Enter both check-in and check-out dates.")
        }

        guard CalendarMonthMath.isValidIsoDate(trimmedCheckIn) else {
            return .failure("Check-in date must be a valid date (YYYY-MM-DD).")
        }

        guard CalendarMonthMath.isValidIsoDate(trimmedCheckOut) else {
            return .failure("Check-out date must be a valid date (YYYY-MM-DD).")
        }

        guard
            let nights = StayQuoteCalculator.diffNights(
                checkIn: trimmedCheckIn,
                checkOut: trimmedCheckOut
            )
        else {
            return .failure("Check-out date must be after check-in date.")
        }

        if nights > StayQuoteCalculator.maxStayNights {
            return .failure(
                "Stay length cannot exceed \(StayQuoteCalculator.maxStayNights) nights."
            )
        }

        if guestsCount < StayQuoteCalculator.minGuests
            || guestsCount > StayQuoteCalculator.maxGuests
        {
            return .failure(
                "Guests must be between \(StayQuoteCalculator.minGuests) and \(StayQuoteCalculator.maxGuests)."
            )
        }

        return .success(
            QuoteRequestParameters(
                checkIn: trimmedCheckIn,
                checkOut: trimmedCheckOut,
                guests: guestsCount
            )
        )
    }

    private func executeQuote(_ params: QuoteRequestParameters) async {
        latestQuoteRequestID += 1
        let requestID = latestQuoteRequestID
        latestQuoteLoadID += 1
        let loadID = latestQuoteLoadID

        isLoadingQuote = true
        quoteValidationError = nil
        quoteError = nil
        isQuoteNetworkError = false
        lastQuoteParams = params

        defer {
            if latestQuoteLoadID == loadID {
                isLoadingQuote = false
            }
        }

        do {
            let fetchedQuote = try await repository.fetchListingQuote(
                listingID: listingID,
                checkIn: params.checkIn,
                checkOut: params.checkOut,
                guests: params.guests
            )
            guard latestQuoteRequestID == requestID else {
                return
            }
            quote = fetchedQuote
            quoteError = nil
            isQuoteNetworkError = false
            lastQuoteParams = nil
        } catch is CancellationError {
            if latestQuoteRequestID == requestID {
                lastQuoteParams = nil
            }
            return
        } catch let error as ExploreError {
            guard latestQuoteRequestID == requestID else {
                return
            }
            quote = nil
            applyQuoteError(error)
        } catch {
            guard latestQuoteRequestID == requestID else {
                return
            }
            quote = nil
            quoteError = ExploreError.invalidResponse.userMessage
            isQuoteNetworkError = false
        }
    }

    private func applyDetailError(_ error: ExploreError) {
        switch error {
        case .networkUnavailable:
            detailError = error.userMessage
            isDetailNetworkError = true
            isNotFound = false
        case .notFound:
            detailError = error.userMessage
            isDetailNetworkError = false
            isNotFound = true
            pendingRetryMonth = nil
        case .serverError(let statusCode, _, let message, _):
            detailError = message
            isDetailNetworkError = false
            isNotFound = statusCode == 404
            if statusCode < 500 {
                pendingRetryMonth = nil
            }
        case .invalidResponse:
            detailError = error.userMessage
            isDetailNetworkError = false
            isNotFound = false
        }
    }

    private func applyQuoteError(_ error: ExploreError) {
        switch error {
        case .networkUnavailable:
            quoteError = error.userMessage
            isQuoteNetworkError = true
        case .notFound:
            quoteError = error.userMessage
            isQuoteNetworkError = false
            isNotFound = true
            lastQuoteParams = nil
        case .serverError(let statusCode, _, let message, _):
            quoteError = message
            isQuoteNetworkError = false
            if statusCode == 404 {
                isNotFound = true
            }
            if statusCode < 500 {
                lastQuoteParams = nil
            }
        case .invalidResponse:
            quoteError = error.userMessage
            isQuoteNetworkError = false
        }
    }

    // Preserve a locally confirmed one-time host reply if an older month fetch completes afterward.
    private static func mergeReviews(
        fetched: [ReviewItem],
        existing: [ReviewItem]
    ) -> [ReviewItem] {
        let repliedByID = Dictionary(
            uniqueKeysWithValues: existing.filter(\.hasHostReply).map { ($0.id, $0) }
        )
        let merged = fetched.map { item -> ReviewItem in
            if !item.hasHostReply, let replied = repliedByID[item.id] {
                return replied
            }
            return item
        }
        return sortReviews(merged)
    }

    // Match backend ordering: created_at DESC, id DESC.
    private static func sortReviews(_ items: [ReviewItem]) -> [ReviewItem] {
        var uniqueByID: [String: ReviewItem] = [:]
        for item in items {
            uniqueByID[item.id] = item
        }
        return uniqueByID.values.sorted { lhs, rhs in
            let createdOrder = compareIsoTimestampsAscending(rhs.createdAt, lhs.createdAt)
            if createdOrder != .orderedSame {
                return createdOrder == .orderedAscending
            }
            return rhs.id < lhs.id
        }
    }
}
