import Foundation

// MARK: - Enums

public enum PublicListingSort: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case newest
    case priceAsc = "price_asc"
    case priceDesc = "price_desc"
    case ratingDesc = "rating_desc"

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .newest:
            return "Newest"
        case .priceAsc:
            return "Price: Low to High"
        case .priceDesc:
            return "Price: High to Low"
        case .ratingDesc:
            return "Top rated"
        }
    }
}

public enum QuoteReasonCode: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case datesUnavailable = "DATES_UNAVAILABLE"
    case belowMinNights = "BELOW_MIN_NIGHTS"
    case exceedsMaxGuests = "EXCEEDS_MAX_GUESTS"

    public var id: String { rawValue }
}

// MARK: - Public Detail & Quote DTOs

// Public host projection intentionally omits email and phone.
public struct PublicListingHost: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let fullName: String
    public let avatarURL: String?

    enum CodingKeys: String, CodingKey {
        case id
        case fullName = "full_name"
        case avatarURL = "avatar_url"
    }

    public init(id: String, fullName: String, avatarURL: String? = nil) {
        self.id = id
        self.fullName = fullName
        self.avatarURL = avatarURL
    }
}

// Public detail projection includes full_address and check_in_instructions only when unlocked for the host or a guest with a confirmed/completed booking.
public struct PublicListingDetail: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let hostID: String
    public let title: String
    public let description: String
    public let propertyType: PropertyType
    public let city: String
    public let neighborhood: String
    public let houseRules: String?
    public let maxGuests: Int
    public let bedrooms: Int
    public let beds: Int
    public let bathrooms: Double
    public let amenities: [ListingAmenity]
    public let nightlyPriceCents: Int
    public let cleaningFeeCents: Int
    public let minNights: Int
    public let cancellationPolicy: CancellationPolicy
    public let status: ListingStatus
    public let avgRating: Double?
    public let reviewCount: Int
    public let photos: [ListingPhoto]
    public let createdAt: String
    public let updatedAt: String
    public let host: PublicListingHost
    public let fullAddress: String?
    public let checkInInstructions: String?
    public let isFavorited: Bool

    enum CodingKeys: String, CodingKey {
        case id
        case hostID = "host_id"
        case title
        case description
        case propertyType = "property_type"
        case city
        case neighborhood
        case houseRules = "house_rules"
        case maxGuests = "max_guests"
        case bedrooms
        case beds
        case bathrooms
        case amenities
        case nightlyPriceCents = "nightly_price_cents"
        case cleaningFeeCents = "cleaning_fee_cents"
        case minNights = "min_nights"
        case cancellationPolicy = "cancellation_policy"
        case status
        case avgRating = "avg_rating"
        case reviewCount = "review_count"
        case photos
        case createdAt = "created_at"
        case updatedAt = "updated_at"
        case host
        case fullAddress = "full_address"
        case checkInInstructions = "check_in_instructions"
        case isFavorited = "is_favorited"
    }

    public var hasUnlockedAddress: Bool {
        !(fullAddress?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
    }

    public var sortedPhotos: [ListingPhoto] {
        photos.sorted { lhs, rhs in
            if lhs.sortOrder != rhs.sortOrder {
                return lhs.sortOrder < rhs.sortOrder
            }
            if lhs.createdAt != rhs.createdAt {
                return lhs.createdAt < rhs.createdAt
            }
            return lhs.id < rhs.id
        }
    }

    public var coverPhoto: ListingPhoto? { sortedPhotos.first }

    public init(
        id: String,
        hostID: String,
        title: String,
        description: String,
        propertyType: PropertyType,
        city: String,
        neighborhood: String,
        houseRules: String?,
        maxGuests: Int,
        bedrooms: Int,
        beds: Int,
        bathrooms: Double,
        amenities: [ListingAmenity],
        nightlyPriceCents: Int,
        cleaningFeeCents: Int,
        minNights: Int,
        cancellationPolicy: CancellationPolicy,
        status: ListingStatus,
        avgRating: Double?,
        reviewCount: Int,
        photos: [ListingPhoto],
        createdAt: String,
        updatedAt: String,
        host: PublicListingHost,
        fullAddress: String? = nil,
        checkInInstructions: String? = nil,
        isFavorited: Bool = false
    ) {
        self.id = id
        self.hostID = hostID
        self.title = title
        self.description = description
        self.propertyType = propertyType
        self.city = city
        self.neighborhood = neighborhood
        self.houseRules = houseRules
        self.maxGuests = maxGuests
        self.bedrooms = bedrooms
        self.beds = beds
        self.bathrooms = bathrooms
        self.amenities = amenities
        self.nightlyPriceCents = nightlyPriceCents
        self.cleaningFeeCents = cleaningFeeCents
        self.minNights = minNights
        self.cancellationPolicy = cancellationPolicy
        self.status = status
        self.avgRating = avgRating
        self.reviewCount = reviewCount
        self.photos = photos
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.host = host
        self.fullAddress = fullAddress
        self.checkInInstructions = checkInInstructions
        self.isFavorited = isFavorited
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        hostID = try container.decode(String.self, forKey: .hostID)
        title = try container.decode(String.self, forKey: .title)
        description = try container.decode(String.self, forKey: .description)
        propertyType = try container.decode(PropertyType.self, forKey: .propertyType)
        city = try container.decode(String.self, forKey: .city)
        neighborhood = try container.decode(String.self, forKey: .neighborhood)
        houseRules = try container.decodeIfPresent(String.self, forKey: .houseRules)
        maxGuests = try container.decode(Int.self, forKey: .maxGuests)
        bedrooms = try container.decode(Int.self, forKey: .bedrooms)
        beds = try container.decode(Int.self, forKey: .beds)
        bathrooms = try container.decode(Double.self, forKey: .bathrooms)
        amenities = try container.decode([ListingAmenity].self, forKey: .amenities)
        nightlyPriceCents = try container.decode(Int.self, forKey: .nightlyPriceCents)
        cleaningFeeCents = try container.decode(Int.self, forKey: .cleaningFeeCents)
        minNights = try container.decode(Int.self, forKey: .minNights)
        cancellationPolicy = try container.decode(
            CancellationPolicy.self,
            forKey: .cancellationPolicy
        )
        status = try container.decode(ListingStatus.self, forKey: .status)
        avgRating = try container.decodeIfPresent(Double.self, forKey: .avgRating)
        reviewCount = try container.decode(Int.self, forKey: .reviewCount)
        photos = try container.decode([ListingPhoto].self, forKey: .photos)
        createdAt = try container.decode(String.self, forKey: .createdAt)
        updatedAt = try container.decode(String.self, forKey: .updatedAt)
        host = try container.decode(PublicListingHost.self, forKey: .host)
        fullAddress = try container.decodeIfPresent(String.self, forKey: .fullAddress)
        checkInInstructions = try container.decodeIfPresent(
            String.self,
            forKey: .checkInInstructions
        )
        // Fallback keeps legacy payloads and older fixtures decodable.
        isFavorited = try container.decodeIfPresent(Bool.self, forKey: .isFavorited) ?? false
    }
}

// Public calendar projection intentionally omits host block reasons.
public struct PublicListingCalendarMonth: Codable, Equatable, Hashable, Sendable {
    public let month: String
    public let unavailableDates: [String]

    enum CodingKeys: String, CodingKey {
        case month
        case unavailableDates = "unavailable_dates"
    }

    public init(month: String, unavailableDates: [String]) {
        self.month = month
        self.unavailableDates = unavailableDates
    }
}

public struct PublicListingDetailResponse: Codable, Equatable, Sendable {
    public let listing: PublicListingDetail
    public let calendar: PublicListingCalendarMonth
    public let reviews: [ReviewItem]

    enum CodingKeys: String, CodingKey {
        case listing
        case calendar
        case reviews
    }

    public init(
        listing: PublicListingDetail,
        calendar: PublicListingCalendarMonth,
        reviews: [ReviewItem] = []
    ) {
        self.listing = listing
        self.calendar = calendar
        self.reviews = reviews
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        listing = try container.decode(PublicListingDetail.self, forKey: .listing)
        calendar = try container.decode(PublicListingCalendarMonth.self, forKey: .calendar)
        // Fallback keeps legacy payloads and older fixtures decodable.
        reviews = try container.decodeIfPresent([ReviewItem].self, forKey: .reviews) ?? []
    }
}

public struct QuoteValidationReason: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let code: QuoteReasonCode
    public let message: String

    public var id: String { code.rawValue }

    public init(code: QuoteReasonCode, message: String) {
        self.code = code
        self.message = message
    }
}

public struct ListingQuote: Codable, Equatable, Hashable, Sendable {
    public let listingID: String
    public let checkIn: String
    public let checkOut: String
    public let guests: Int
    public let nights: Int
    public let nightlyPriceCents: Int
    public let subtotalCents: Int
    public let cleaningFeeCents: Int
    public let totalPriceCents: Int
    public let available: Bool
    public let unavailableDates: [String]
    public let reasons: [QuoteValidationReason]

    enum CodingKeys: String, CodingKey {
        case listingID = "listing_id"
        case checkIn = "check_in"
        case checkOut = "check_out"
        case guests
        case nights
        case nightlyPriceCents = "nightly_price_cents"
        case subtotalCents = "subtotal_cents"
        case cleaningFeeCents = "cleaning_fee_cents"
        case totalPriceCents = "total_price_cents"
        case available
        case unavailableDates = "unavailable_dates"
        case reasons
    }

    public init(
        listingID: String,
        checkIn: String,
        checkOut: String,
        guests: Int,
        nights: Int,
        nightlyPriceCents: Int,
        subtotalCents: Int,
        cleaningFeeCents: Int,
        totalPriceCents: Int,
        available: Bool,
        unavailableDates: [String],
        reasons: [QuoteValidationReason]
    ) {
        self.listingID = listingID
        self.checkIn = checkIn
        self.checkOut = checkOut
        self.guests = guests
        self.nights = nights
        self.nightlyPriceCents = nightlyPriceCents
        self.subtotalCents = subtotalCents
        self.cleaningFeeCents = cleaningFeeCents
        self.totalPriceCents = totalPriceCents
        self.available = available
        self.unavailableDates = unavailableDates
        self.reasons = reasons
    }
}

public struct ListingQuoteResponse: Codable, Equatable, Sendable {
    public let quote: ListingQuote

    public init(quote: ListingQuote) {
        self.quote = quote
    }
}

// MARK: - Search Query & Public Calendar Models

public struct ListingSearchQuery: Equatable, Hashable, Sendable {
    public let query: String?
    public let checkIn: String?
    public let checkOut: String?
    public let guests: Int?
    public let minPriceCents: Int?
    public let maxPriceCents: Int?
    public let propertyType: PropertyType?
    public let amenities: [ListingAmenity]
    public let sort: PublicListingSort

    public init(
        query: String? = nil,
        checkIn: String? = nil,
        checkOut: String? = nil,
        guests: Int? = nil,
        minPriceCents: Int? = nil,
        maxPriceCents: Int? = nil,
        propertyType: PropertyType? = nil,
        amenities: [ListingAmenity] = [],
        sort: PublicListingSort = .newest
    ) {
        self.query = query
        self.checkIn = checkIn
        self.checkOut = checkOut
        self.guests = guests
        self.minPriceCents = minPriceCents
        self.maxPriceCents = maxPriceCents
        self.propertyType = propertyType
        self.amenities = ListingValidation.deduplicateAmenities(amenities)
        self.sort = sort
    }

    public var activeFilterCount: Int {
        var count = 0

        if let query, !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            count += 1
        }

        let hasCheckIn =
            checkIn.map { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } ?? false
        let hasCheckOut =
            checkOut.map { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } ?? false
        if hasCheckIn || hasCheckOut {
            count += 1
        }

        if guests != nil {
            count += 1
        }

        if minPriceCents != nil || maxPriceCents != nil {
            count += 1
        }

        if propertyType != nil {
            count += 1
        }

        count += amenities.count
        return count
    }

    public var hasActiveFilters: Bool { activeFilterCount > 0 }
}

public struct PublicCalendarDay: Equatable, Hashable, Sendable, Identifiable {
    public let date: String
    public let isUnavailable: Bool

    public var id: String { date }

    public var displayLabel: String { isUnavailable ? "Unavailable" : "Available" }

    public init(date: String, isUnavailable: Bool) {
        self.date = date
        self.isUnavailable = isUnavailable
    }
}

public struct PublicCalendarGridCell: Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let day: PublicCalendarDay?

    public init(id: String, day: PublicCalendarDay?) {
        self.id = id
        self.day = day
    }
}

// MARK: - Pure UTC Date & Integer Cents Math

public enum StayQuoteCalculator {
    public static let maxStayNights = 365
    public static let maxSearchQueryLength = 100
    public static let minGuests = 1
    public static let maxGuests = 50

    // Compute half-open stay length [checkIn, checkOut) using pure UTC calendar days.
    public static func diffNights(checkIn: String, checkOut: String) -> Int? {
        guard
            let inclusiveDays = CalendarMonthMath.inclusiveDayCount(
                startDate: checkIn,
                endDate: checkOut
            ),
            inclusiveDays > 1
        else {
            return nil
        }

        return inclusiveDays - 1
    }

    // Compute stay totals with overflow-checked integer cents (never Double).
    public static func calculateQuote(
        nightlyPriceCents: Int,
        cleaningFeeCents: Int,
        nights: Int
    ) -> (subtotalCents: Int, totalPriceCents: Int)? {
        guard nightlyPriceCents > 0, cleaningFeeCents >= 0, nights >= 1 else {
            return nil
        }

        let (subtotalCents, multiplyOverflow) = nightlyPriceCents.multipliedReportingOverflow(
            by: nights
        )
        guard !multiplyOverflow else {
            return nil
        }

        let (totalPriceCents, addOverflow) = subtotalCents.addingReportingOverflow(
            cleaningFeeCents
        )
        guard !addOverflow else {
            return nil
        }

        return (subtotalCents: subtotalCents, totalPriceCents: totalPriceCents)
    }

    public static func publicCalendarGridCells(
        month: String,
        unavailableDates: [String]
    ) -> [PublicCalendarGridCell] {
        guard CalendarMonthMath.isValidMonth(month) else {
            return []
        }

        let unavailableSet = Set(unavailableDates)
        var days: [CalendarDay] = []
        days.reserveCapacity(31)

        for dayOfMonth in 1...31 {
            let dayText = dayOfMonth < 10 ? "0\(dayOfMonth)" : "\(dayOfMonth)"
            let isoDate = "\(month)-\(dayText)"
            guard CalendarMonthMath.isValidIsoDate(isoDate) else {
                continue
            }

            let status: CalendarDayStatus =
                unavailableSet.contains(isoDate) ? .blocked : .available
            days.append(CalendarDay(date: isoDate, status: status, reason: nil))
        }

        let hostCells = CalendarMonthMath.calendarGridCells(month: month, days: days)
        return hostCells.map { cell in
            guard let day = cell.day else {
                return PublicCalendarGridCell(id: cell.id, day: nil)
            }
            return PublicCalendarGridCell(
                id: cell.id,
                day: PublicCalendarDay(
                    date: day.date,
                    isUnavailable: day.status != .available
                )
            )
        }
    }

    public static func monthFromIsoDate(_ isoDate: String) -> String? {
        let trimmed = isoDate.trimmingCharacters(in: .whitespacesAndNewlines)
        guard CalendarMonthMath.isValidIsoDate(trimmed) else {
            return nil
        }
        return String(trimmed.prefix(7))
    }
}

// MARK: - Errors

public enum ExploreError: Error, Equatable, Sendable {
    case networkUnavailable
    case notFound
    case serverError(
        statusCode: Int,
        code: String,
        message: String,
        fieldErrors: [String: String]
    )
    case invalidResponse

    public var userMessage: String {
        switch self {
        case .networkUnavailable:
            return
                "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        case .notFound:
            return "This stay is no longer available."
        case .serverError(_, _, let message, _):
            return message
        case .invalidResponse:
            return "The API returned an unexpected response. Tap Retry to try again."
        }
    }

    public var isNetworkError: Bool {
        switch self {
        case .networkUnavailable:
            return true
        case .notFound, .serverError, .invalidResponse:
            return false
        }
    }

    public var isNotFound: Bool {
        switch self {
        case .notFound:
            return true
        case .serverError(let statusCode, _, _, _):
            return statusCode == 404
        case .networkUnavailable, .invalidResponse:
            return false
        }
    }

    public var errorCode: String? {
        switch self {
        case .networkUnavailable:
            return nil
        case .notFound:
            return "NOT_FOUND"
        case .serverError(_, let code, _, _):
            return code
        case .invalidResponse:
            return "INVALID_RESPONSE"
        }
    }

    public var statusCode: Int? {
        switch self {
        case .networkUnavailable, .invalidResponse:
            return nil
        case .notFound:
            return 404
        case .serverError(let statusCode, _, _, _):
            return statusCode
        }
    }

    public var fieldErrors: [String: String] {
        switch self {
        case .networkUnavailable, .notFound, .invalidResponse:
            return [:]
        case .serverError(_, _, _, let fieldErrors):
            return fieldErrors
        }
    }
}
