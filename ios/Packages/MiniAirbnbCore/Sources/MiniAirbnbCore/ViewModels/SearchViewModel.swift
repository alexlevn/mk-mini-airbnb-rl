import Foundation
import Observation

@MainActor
@Observable
public final class SearchViewModel {
    public var queryText = ""
    public var checkInInput = ""
    public var checkOutInput = ""
    public var guestsCount: Int?
    public var minPriceInput = ""
    public var maxPriceInput = ""
    public var selectedPropertyType: PropertyType?
    public var selectedAmenities: Set<ListingAmenity> = []
    public var sort: PublicListingSort = .newest

    public private(set) var listings: [PublicListingSummary] = []
    public private(set) var appliedQuery = ListingSearchQuery()
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    public private(set) var validationError: String?
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false

    public var activeFilterCount: Int { currentDraftQuery.activeFilterCount }

    public var hasActiveFilters: Bool { currentDraftQuery.hasActiveFilters }

    public var canClearFilters: Bool { hasActiveFilters || sort != .newest }

    public var canRetry: Bool { bannerError != nil && lastRetryQuery != nil && !isLoading }

    private let repository: any ExploreRepository
    private var lastRetryQuery: ListingSearchQuery?
    // Separate request and load tokens ignore out-of-order responses without clearing isLoading early.
    private var latestRequestID = 0
    private var latestLoadID = 0

    public init(repository: any ExploreRepository) {
        self.repository = repository
    }

    public func resolvePhotoURL(for listing: PublicListingSummary) -> URL? {
        repository.resolveMediaURL(path: listing.coverPhoto?.url)
    }

    public func resolvePhotoURL(path: String?) -> URL? {
        repository.resolveMediaURL(path: path)
    }

    public func clearBannerError() {
        bannerError = nil
        isNetworkError = false
    }

    public func clearValidationError() {
        validationError = nil
    }

    public func toggleAmenity(_ amenity: ListingAmenity) {
        if selectedAmenities.contains(amenity) {
            selectedAmenities.remove(amenity)
        } else {
            selectedAmenities.insert(amenity)
        }
    }

    public func loadInitialIfNeeded() async {
        guard !hasLoaded, !isLoading else {
            return
        }
        await applySearch()
    }

    public func applySearch() async {
        switch buildValidatedQuery() {
        case .failure(let message):
            // Invalidate any older in-flight search so it cannot overwrite the validation state.
            latestRequestID += 1
            latestLoadID += 1
            isLoading = false
            validationError = message
            bannerError = nil
            isNetworkError = false
            lastRetryQuery = nil
            return
        case .success(let query):
            await executeSearch(query)
        }
    }

    public func clearFilters() async {
        queryText = ""
        checkInInput = ""
        checkOutInput = ""
        guestsCount = nil
        minPriceInput = ""
        maxPriceInput = ""
        selectedPropertyType = nil
        selectedAmenities = []
        sort = .newest
        validationError = nil
        await applySearch()
    }

    public func retryLastAction() async {
        guard !isLoading else {
            return
        }

        if let query = lastRetryQuery {
            await executeSearch(query)
        } else {
            await applySearch()
        }
    }

    private var currentDraftQuery: ListingSearchQuery {
        let trimmedQuery = queryText.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedCheckIn = checkInInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedCheckOut = checkOutInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedMinPrice = minPriceInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedMaxPrice = maxPriceInput.trimmingCharacters(in: .whitespacesAndNewlines)

        let minPriceCents =
            trimmedMinPrice.isEmpty
            ? nil : (ListingValidation.parseUsdDollarsToCents(trimmedMinPrice) ?? 0)
        let maxPriceCents =
            trimmedMaxPrice.isEmpty
            ? nil : (ListingValidation.parseUsdDollarsToCents(trimmedMaxPrice) ?? 0)

        return ListingSearchQuery(
            query: trimmedQuery.isEmpty ? nil : trimmedQuery,
            checkIn: trimmedCheckIn.isEmpty ? nil : trimmedCheckIn,
            checkOut: trimmedCheckOut.isEmpty ? nil : trimmedCheckOut,
            guests: guestsCount,
            minPriceCents: minPriceCents,
            maxPriceCents: maxPriceCents,
            propertyType: selectedPropertyType,
            amenities: orderedSelectedAmenities,
            sort: sort
        )
    }

    private var orderedSelectedAmenities: [ListingAmenity] {
        ListingAmenity.allCases.filter { selectedAmenities.contains($0) }
    }

    private enum QueryValidationResult {
        case success(ListingSearchQuery)
        case failure(String)
    }

    private func buildValidatedQuery() -> QueryValidationResult {
        if queryText.contains("\0") {
            return .failure("Search query contains invalid characters.")
        }
        let trimmedQuery = queryText.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedQuery.count > StayQuoteCalculator.maxSearchQueryLength {
            return .failure(
                "Search query must be \(StayQuoteCalculator.maxSearchQueryLength) characters or fewer."
            )
        }

        let trimmedCheckIn = checkInInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedCheckOut = checkOutInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let validatedCheckIn: String?
        let validatedCheckOut: String?

        if trimmedCheckIn.isEmpty != trimmedCheckOut.isEmpty {
            return .failure("Enter both check-in and check-out dates.")
        } else if !trimmedCheckIn.isEmpty {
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
            validatedCheckIn = trimmedCheckIn
            validatedCheckOut = trimmedCheckOut
        } else {
            validatedCheckIn = nil
            validatedCheckOut = nil
        }

        if let guestsCount,
            guestsCount < StayQuoteCalculator.minGuests
                || guestsCount > StayQuoteCalculator.maxGuests
        {
            return .failure(
                "Guests must be between \(StayQuoteCalculator.minGuests) and \(StayQuoteCalculator.maxGuests)."
            )
        }

        let trimmedMinPrice = minPriceInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let minPriceCents: Int?
        if trimmedMinPrice.isEmpty {
            minPriceCents = nil
        } else if let parsed = ListingValidation.parseUsdDollarsToCents(trimmedMinPrice) {
            if parsed > ListingValidation.maxPriceCents {
                return .failure("Minimum price must be at most $1,000,000.")
            }
            minPriceCents = parsed
        } else {
            return .failure("Enter a valid minimum USD price (e.g. 80 or 80.50).")
        }

        let trimmedMaxPrice = maxPriceInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let maxPriceCents: Int?
        if trimmedMaxPrice.isEmpty {
            maxPriceCents = nil
        } else if let parsed = ListingValidation.parseUsdDollarsToCents(trimmedMaxPrice) {
            if parsed > ListingValidation.maxPriceCents {
                return .failure("Maximum price must be at most $1,000,000.")
            }
            maxPriceCents = parsed
        } else {
            return .failure("Enter a valid maximum USD price (e.g. 250 or 250.50).")
        }

        if let minPriceCents, let maxPriceCents, minPriceCents > maxPriceCents {
            return .failure("Minimum price cannot exceed maximum price.")
        }

        return .success(
            ListingSearchQuery(
                query: trimmedQuery.isEmpty ? nil : trimmedQuery,
                checkIn: validatedCheckIn,
                checkOut: validatedCheckOut,
                guests: guestsCount,
                minPriceCents: minPriceCents,
                maxPriceCents: maxPriceCents,
                propertyType: selectedPropertyType,
                amenities: orderedSelectedAmenities,
                sort: sort
            )
        )
    }

    private func executeSearch(_ query: ListingSearchQuery) async {
        latestRequestID += 1
        let requestID = latestRequestID
        latestLoadID += 1
        let loadID = latestLoadID

        isLoading = true
        validationError = nil
        bannerError = nil
        isNetworkError = false
        lastRetryQuery = query

        defer {
            if latestLoadID == loadID {
                isLoading = false
            }
        }

        do {
            let fetchedListings = try await repository.searchListings(query: query)
            guard latestRequestID == requestID else {
                return
            }
            listings = fetchedListings
            appliedQuery = query
            hasLoaded = true
            bannerError = nil
            isNetworkError = false
            lastRetryQuery = nil
        } catch is CancellationError {
            if latestRequestID == requestID {
                lastRetryQuery = nil
            }
            return
        } catch let error as ExploreError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(error)
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = ExploreError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    private func applyError(_ error: ExploreError) {
        switch error {
        case .networkUnavailable:
            bannerError = error.userMessage
            isNetworkError = true
        case .notFound:
            bannerError = error.userMessage
            isNetworkError = false
            lastRetryQuery = nil
        case .serverError(let statusCode, _, let message, _):
            bannerError = message
            isNetworkError = false
            // Do not retain non-retryable 4xx requests.
            if statusCode < 500 {
                lastRetryQuery = nil
            }
        case .invalidResponse:
            bannerError = error.userMessage
            isNetworkError = false
        }
    }
}
