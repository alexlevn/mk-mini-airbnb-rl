import Foundation

// MARK: - Enums

public enum PropertyType: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case apartment
    case house
    case villa
    case studio
    case privateRoom = "private_room"

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .apartment:
            return "Apartment"
        case .house:
            return "House"
        case .villa:
            return "Villa"
        case .studio:
            return "Studio"
        case .privateRoom:
            return "Private room"
        }
    }
}

public enum ListingAmenity: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case wifi
    case kitchen
    case ac
    case washer
    case parking
    case pool
    case workspace
    case tv
    case petFriendly = "pet_friendly"
    case selfCheckin = "self_checkin"

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .wifi:
            return "Wi-Fi"
        case .kitchen:
            return "Kitchen"
        case .ac:
            return "Air conditioning"
        case .washer:
            return "Washer"
        case .parking:
            return "Parking"
        case .pool:
            return "Pool"
        case .workspace:
            return "Workspace"
        case .tv:
            return "TV"
        case .petFriendly:
            return "Pet-friendly"
        case .selfCheckin:
            return "Self check-in"
        }
    }
}

public enum CancellationPolicy: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case flexible
    case moderate
    case strict

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .flexible:
            return "Flexible"
        case .moderate:
            return "Moderate"
        case .strict:
            return "Strict"
        }
    }

    public var policyDescription: String {
        switch self {
        case .flexible:
            return
                "Free cancellation up to 24 hours before check-in (UTC); late cancellation is 100% of the first night."
        case .moderate:
            return
                "Free cancellation up to 5 days before check-in (UTC); late cancellation is 50% of the total stay."
        case .strict:
            return
                "Free cancellation within 48 hours of booking and at least 14 days before check-in (UTC); otherwise 100% of the total stay."
        }
    }
}

public enum ListingStatus: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case draft
    case published
    case unlisted
    case suspended

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .draft:
            return "Draft"
        case .published:
            return "Published"
        case .unlisted:
            return "Unlisted"
        case .suspended:
            return "Suspended"
        }
    }
}

public enum HostMutableListingStatus: String, Codable, CaseIterable, Equatable, Hashable,
    Sendable, Identifiable
{
    case draft
    case published
    case unlisted

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .draft:
            return "Draft"
        case .published:
            return "Published"
        case .unlisted:
            return "Unlisted"
        }
    }

    public var listingStatus: ListingStatus {
        switch self {
        case .draft:
            return .draft
        case .published:
            return .published
        case .unlisted:
            return .unlisted
        }
    }
}

public enum PhotoMoveDirection: Equatable, Sendable {
    case up
    case down
}

// MARK: - DTOs

public struct ListingPhoto: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let listingID: String
    public let url: String
    public let sortOrder: Int
    public let createdAt: String

    enum CodingKeys: String, CodingKey {
        case id
        case listingID = "listing_id"
        case url
        case sortOrder = "sort_order"
        case createdAt = "created_at"
    }

    public init(
        id: String,
        listingID: String,
        url: String,
        sortOrder: Int,
        createdAt: String
    ) {
        self.id = id
        self.listingID = listingID
        self.url = url
        self.sortOrder = sortOrder
        self.createdAt = createdAt
    }
}

public struct HostListing: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let hostID: String
    public let title: String
    public let description: String
    public let propertyType: PropertyType
    public let city: String
    public let neighborhood: String
    public let fullAddress: String
    public let checkInInstructions: String?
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

    enum CodingKeys: String, CodingKey {
        case id
        case hostID = "host_id"
        case title
        case description
        case propertyType = "property_type"
        case city
        case neighborhood
        case fullAddress = "full_address"
        case checkInInstructions = "check_in_instructions"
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
    }

    public var sortedPhotos: [ListingPhoto] {
        photos.sorted { lhs, rhs in
            if lhs.sortOrder != rhs.sortOrder {
                return lhs.sortOrder < rhs.sortOrder
            }
            return lhs.createdAt < rhs.createdAt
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
        fullAddress: String,
        checkInInstructions: String?,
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
        updatedAt: String
    ) {
        self.id = id
        self.hostID = hostID
        self.title = title
        self.description = description
        self.propertyType = propertyType
        self.city = city
        self.neighborhood = neighborhood
        self.fullAddress = fullAddress
        self.checkInInstructions = checkInInstructions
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
    }
}

// Public projection intentionally omits full_address and check_in_instructions.
public struct PublicListingSummary: Codable, Equatable, Hashable, Sendable, Identifiable {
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
        case isFavorited = "is_favorited"
    }

    public var sortedPhotos: [ListingPhoto] {
        photos.sorted { lhs, rhs in
            if lhs.sortOrder != rhs.sortOrder {
                return lhs.sortOrder < rhs.sortOrder
            }
            return lhs.createdAt < rhs.createdAt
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
        // Fallback keeps legacy payloads and older fixtures decodable.
        isFavorited = try container.decodeIfPresent(Bool.self, forKey: .isFavorited) ?? false
    }
}

// MARK: - Response Envelopes

public struct HostListingResponse: Codable, Equatable, Sendable {
    public let listing: HostListing

    public init(listing: HostListing) {
        self.listing = listing
    }
}

public struct HostListingsResponse: Codable, Equatable, Sendable {
    public let listings: [HostListing]

    public init(listings: [HostListing]) {
        self.listings = listings
    }
}

public struct ListingPhotoCreatedResponse: Codable, Equatable, Sendable {
    public let listing: HostListing
    public let photo: ListingPhoto

    public init(listing: HostListing, photo: ListingPhoto) {
        self.listing = listing
        self.photo = photo
    }
}

public struct PublicListingsResponse: Codable, Equatable, Sendable {
    public let listings: [PublicListingSummary]

    public init(listings: [PublicListingSummary]) {
        self.listings = listings
    }
}

// MARK: - Request Payloads

public struct CreateHostListingPayload: Codable, Equatable, Sendable {
    public let title: String
    public let description: String
    public let propertyType: PropertyType
    public let city: String
    public let neighborhood: String
    public let fullAddress: String
    public let checkInInstructions: String?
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

    enum CodingKeys: String, CodingKey {
        case title
        case description
        case propertyType = "property_type"
        case city
        case neighborhood
        case fullAddress = "full_address"
        case checkInInstructions = "check_in_instructions"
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
    }

    public init(
        title: String,
        description: String,
        propertyType: PropertyType,
        city: String,
        neighborhood: String,
        fullAddress: String,
        checkInInstructions: String?,
        houseRules: String?,
        maxGuests: Int,
        bedrooms: Int,
        beds: Int,
        bathrooms: Double,
        amenities: [ListingAmenity],
        nightlyPriceCents: Int,
        cleaningFeeCents: Int,
        minNights: Int,
        cancellationPolicy: CancellationPolicy
    ) {
        self.title = title
        self.description = description
        self.propertyType = propertyType
        self.city = city
        self.neighborhood = neighborhood
        self.fullAddress = fullAddress
        self.checkInInstructions = checkInInstructions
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
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(title, forKey: .title)
        try container.encode(description, forKey: .description)
        try container.encode(propertyType, forKey: .propertyType)
        try container.encode(city, forKey: .city)
        try container.encode(neighborhood, forKey: .neighborhood)
        try container.encode(fullAddress, forKey: .fullAddress)
        if let checkInInstructions {
            try container.encode(checkInInstructions, forKey: .checkInInstructions)
        } else {
            try container.encodeNil(forKey: .checkInInstructions)
        }
        if let houseRules {
            try container.encode(houseRules, forKey: .houseRules)
        } else {
            try container.encodeNil(forKey: .houseRules)
        }
        try container.encode(maxGuests, forKey: .maxGuests)
        try container.encode(bedrooms, forKey: .bedrooms)
        try container.encode(beds, forKey: .beds)
        try container.encode(bathrooms, forKey: .bathrooms)
        try container.encode(amenities, forKey: .amenities)
        try container.encode(nightlyPriceCents, forKey: .nightlyPriceCents)
        try container.encode(cleaningFeeCents, forKey: .cleaningFeeCents)
        try container.encode(minNights, forKey: .minNights)
        try container.encode(cancellationPolicy, forKey: .cancellationPolicy)
    }
}

public struct UpdateHostListingPayload: Codable, Equatable, Sendable {
    public let title: String
    public let description: String
    public let propertyType: PropertyType
    public let city: String
    public let neighborhood: String
    public let fullAddress: String
    public let checkInInstructions: String?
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

    enum CodingKeys: String, CodingKey {
        case title
        case description
        case propertyType = "property_type"
        case city
        case neighborhood
        case fullAddress = "full_address"
        case checkInInstructions = "check_in_instructions"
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
    }

    public init(
        title: String,
        description: String,
        propertyType: PropertyType,
        city: String,
        neighborhood: String,
        fullAddress: String,
        checkInInstructions: String?,
        houseRules: String?,
        maxGuests: Int,
        bedrooms: Int,
        beds: Int,
        bathrooms: Double,
        amenities: [ListingAmenity],
        nightlyPriceCents: Int,
        cleaningFeeCents: Int,
        minNights: Int,
        cancellationPolicy: CancellationPolicy
    ) {
        self.title = title
        self.description = description
        self.propertyType = propertyType
        self.city = city
        self.neighborhood = neighborhood
        self.fullAddress = fullAddress
        self.checkInInstructions = checkInInstructions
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
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(title, forKey: .title)
        try container.encode(description, forKey: .description)
        try container.encode(propertyType, forKey: .propertyType)
        try container.encode(city, forKey: .city)
        try container.encode(neighborhood, forKey: .neighborhood)
        try container.encode(fullAddress, forKey: .fullAddress)
        // Encode explicit JSON nulls so PATCH clears check_in_instructions/house_rules on the server.
        if let checkInInstructions {
            try container.encode(checkInInstructions, forKey: .checkInInstructions)
        } else {
            try container.encodeNil(forKey: .checkInInstructions)
        }
        if let houseRules {
            try container.encode(houseRules, forKey: .houseRules)
        } else {
            try container.encodeNil(forKey: .houseRules)
        }
        try container.encode(maxGuests, forKey: .maxGuests)
        try container.encode(bedrooms, forKey: .bedrooms)
        try container.encode(beds, forKey: .beds)
        try container.encode(bathrooms, forKey: .bathrooms)
        try container.encode(amenities, forKey: .amenities)
        try container.encode(nightlyPriceCents, forKey: .nightlyPriceCents)
        try container.encode(cleaningFeeCents, forKey: .cleaningFeeCents)
        try container.encode(minNights, forKey: .minNights)
        try container.encode(cancellationPolicy, forKey: .cancellationPolicy)
    }
}

public struct UpdateListingStatusPayload: Codable, Equatable, Sendable {
    public let status: HostMutableListingStatus

    public init(status: HostMutableListingStatus) {
        self.status = status
    }
}

public struct ReorderListingPhotosPayload: Codable, Equatable, Sendable {
    public let photoIDs: [String]

    enum CodingKeys: String, CodingKey {
        case photoIDs = "photo_ids"
    }

    public init(photoIDs: [String]) {
        self.photoIDs = photoIDs
    }
}

public struct ListingPhotoUploadData: Equatable, Sendable {
    public let data: Data
    public let filename: String
    public let mimeType: String

    public init(data: Data, filename: String, mimeType: String) {
        self.data = data
        self.filename = filename
        self.mimeType = mimeType
    }
}

// MARK: - Field Keys & Errors

public enum ListingFieldKey {
    public static let title = "title"
    public static let description = "description"
    public static let propertyType = "property_type"
    public static let city = "city"
    public static let neighborhood = "neighborhood"
    public static let fullAddress = "full_address"
    public static let checkInInstructions = "check_in_instructions"
    public static let houseRules = "house_rules"
    public static let maxGuests = "max_guests"
    public static let bedrooms = "bedrooms"
    public static let beds = "beds"
    public static let bathrooms = "bathrooms"
    public static let amenities = "amenities"
    public static let nightlyPriceCents = "nightly_price_cents"
    public static let cleaningFeeCents = "cleaning_fee_cents"
    public static let minNights = "min_nights"
    public static let cancellationPolicy = "cancellation_policy"
    public static let status = "status"
    public static let photos = "photos"
    public static let photo = "photo"

    public static let allFormFields: Set<String> = [
        title,
        description,
        propertyType,
        city,
        neighborhood,
        fullAddress,
        checkInInstructions,
        houseRules,
        maxGuests,
        bedrooms,
        beds,
        bathrooms,
        amenities,
        nightlyPriceCents,
        cleaningFeeCents,
        minNights,
        cancellationPolicy,
    ]
}

public enum ListingError: Error, Equatable, Sendable {
    case networkUnavailable
    case serverError(
        statusCode: Int,
        code: String,
        message: String,
        fieldErrors: [String: String],
        missingFields: [String]
    )
    case invalidResponse

    public var userMessage: String {
        switch self {
        case .networkUnavailable:
            return
                "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        case .serverError(_, _, let message, _, _):
            return message
        case .invalidResponse:
            return "The API returned an unexpected response. Tap Retry to try again."
        }
    }

    public var errorCode: String? {
        switch self {
        case .networkUnavailable:
            return nil
        case .serverError(_, let code, _, _, _):
            return code
        case .invalidResponse:
            return "INVALID_RESPONSE"
        }
    }

    public var fieldErrors: [String: String] {
        switch self {
        case .networkUnavailable, .invalidResponse:
            return [:]
        case .serverError(_, _, _, let fieldErrors, _):
            return fieldErrors
        }
    }

    public var missingFields: [String] {
        switch self {
        case .networkUnavailable, .invalidResponse:
            return []
        case .serverError(_, _, _, _, let missingFields):
            return missingFields
        }
    }

    public var statusCode: Int? {
        switch self {
        case .networkUnavailable, .invalidResponse:
            return nil
        case .serverError(let statusCode, _, _, _, _):
            return statusCode
        }
    }
}

// MARK: - Validation & Money Parsing

public enum ListingValidation {
    public static let maxListingPhotos = 15
    public static let maxPhotoBytes = 5_242_880
    public static let maxPriceCents = 100_000_000
    public static let allowedPhotoMimeTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
    ]

    // Parse USD dollar text using integer digit splitting so Double rounding never occurs.
    public static func parseUsdDollarsToCents(_ raw: String) -> Int? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return nil
        }

        let parts = trimmed.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 1 || parts.count == 2 else {
            return nil
        }

        let wholePart = parts[0]
        guard !wholePart.isEmpty, isAllASCIIDigits(wholePart) else {
            return nil
        }

        let fractionCents: Int
        if parts.count == 2 {
            let fractionPart = parts[1]
            guard fractionPart.count == 1 || fractionPart.count == 2,
                isAllASCIIDigits(fractionPart)
            else {
                return nil
            }
            let paddedFraction =
                fractionPart.count == 1 ? "\(fractionPart)0" : String(fractionPart)
            guard let parsedFraction = Int(paddedFraction) else {
                return nil
            }
            fractionCents = parsedFraction
        } else {
            fractionCents = 0
        }

        guard let wholeDollars = Int(wholePart) else {
            return nil
        }

        let (multiplied, multiplyOverflow) = wholeDollars.multipliedReportingOverflow(by: 100)
        guard !multiplyOverflow else {
            return nil
        }

        let (totalCents, addOverflow) = multiplied.addingReportingOverflow(fractionCents)
        guard !addOverflow else {
            return nil
        }

        return totalCents
    }

    public static func formatCentsForInput(_ cents: Int) -> String {
        guard cents > 0 else {
            return "0"
        }

        let wholeDollars = cents / 100
        let remainderCents = cents % 100
        if remainderCents == 0 {
            return "\(wholeDollars)"
        }

        let paddedCents = remainderCents < 10 ? "0\(remainderCents)" : "\(remainderCents)"
        return "\(wholeDollars).\(paddedCents)"
    }

    public static func normalizeOptionalText(_ rawValue: String?) -> String? {
        guard let rawValue else {
            return nil
        }
        let trimmed = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    public static func deduplicateAmenities(_ amenities: [ListingAmenity]) -> [ListingAmenity] {
        var seen: Set<ListingAmenity> = []
        var result: [ListingAmenity] = []
        for amenity in amenities {
            if seen.insert(amenity).inserted {
                result.append(amenity)
            }
        }
        return result
    }

    public static func isValidBathroomCount(_ bathrooms: Double) -> Bool {
        guard bathrooms.isFinite, bathrooms >= 0.5, bathrooms <= 50 else {
            return false
        }
        let doubled = bathrooms * 2
        return doubled.rounded() == doubled
    }

    public static func validateDraft(
        title: String,
        description: String,
        city: String,
        neighborhood: String,
        fullAddress: String,
        checkInInstructions: String?,
        houseRules: String?,
        maxGuests: Int,
        bedrooms: Int,
        beds: Int,
        bathrooms: Double,
        nightlyPriceInput: String,
        cleaningFeeInput: String,
        minNights: Int
    ) -> [String: String] {
        var errors: [String: String] = [:]

        let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedTitle.count < 5 {
            errors[ListingFieldKey.title] = "Title must be at least 5 characters."
        } else if trimmedTitle.count > 120 {
            errors[ListingFieldKey.title] = "Title must be at most 120 characters."
        } else if title.contains("\0") {
            errors[ListingFieldKey.title] = "Title contains invalid characters."
        }

        let trimmedDescription = description.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedDescription.count > 4_000 {
            errors[ListingFieldKey.description] = "Description must be at most 4000 characters."
        } else if description.contains("\0") {
            errors[ListingFieldKey.description] = "Description contains invalid characters."
        }

        let trimmedCity = city.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedCity.isEmpty {
            errors[ListingFieldKey.city] = "City is required."
        } else if trimmedCity.count > 100 {
            errors[ListingFieldKey.city] = "City must be at most 100 characters."
        } else if city.contains("\0") {
            errors[ListingFieldKey.city] = "City contains invalid characters."
        }

        let trimmedNeighborhood = neighborhood.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedNeighborhood.isEmpty {
            errors[ListingFieldKey.neighborhood] = "Neighborhood is required."
        } else if trimmedNeighborhood.count > 100 {
            errors[ListingFieldKey.neighborhood] = "Neighborhood must be at most 100 characters."
        } else if neighborhood.contains("\0") {
            errors[ListingFieldKey.neighborhood] = "Neighborhood contains invalid characters."
        }

        let trimmedAddress = fullAddress.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedAddress.count > 250 {
            errors[ListingFieldKey.fullAddress] =
                "Full street address must be at most 250 characters."
        } else if fullAddress.contains("\0") {
            errors[ListingFieldKey.fullAddress] =
                "Full street address contains invalid characters."
        }

        if let checkInInstructions {
            let trimmedCheckIn = checkInInstructions.trimmingCharacters(
                in: .whitespacesAndNewlines
            )
            if trimmedCheckIn.count > 1_000 {
                errors[ListingFieldKey.checkInInstructions] =
                    "Check-in instructions must be at most 1000 characters."
            } else if checkInInstructions.contains("\0") {
                errors[ListingFieldKey.checkInInstructions] =
                    "Check-in instructions contain invalid characters."
            }
        }

        if let houseRules {
            let trimmedRules = houseRules.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmedRules.count > 1_000 {
                errors[ListingFieldKey.houseRules] =
                    "House rules must be at most 1000 characters."
            } else if houseRules.contains("\0") {
                errors[ListingFieldKey.houseRules] = "House rules contain invalid characters."
            }
        }

        if maxGuests < 1 || maxGuests > 50 {
            errors[ListingFieldKey.maxGuests] = "Max guests must be between 1 and 50."
        }

        if bedrooms < 0 || bedrooms > 50 {
            errors[ListingFieldKey.bedrooms] = "Bedrooms must be between 0 and 50."
        }

        if beds < 1 || beds > 100 {
            errors[ListingFieldKey.beds] = "Beds must be between 1 and 100."
        }

        if !isValidBathroomCount(bathrooms) {
            errors[ListingFieldKey.bathrooms] =
                "Bathrooms must be between 0.5 and 50 in 0.5 increments."
        }

        let trimmedNightly = nightlyPriceInput.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedNightly.isEmpty {
            errors[ListingFieldKey.nightlyPriceCents] = "Nightly price is required."
        } else if let cents = parseUsdDollarsToCents(trimmedNightly) {
            if cents > maxPriceCents {
                errors[ListingFieldKey.nightlyPriceCents] =
                    "Nightly price must be at most $1,000,000."
            }
        } else {
            errors[ListingFieldKey.nightlyPriceCents] =
                "Enter a valid USD amount (e.g. 120 or 120.50)."
        }

        let trimmedCleaning = cleaningFeeInput.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedCleaning.isEmpty {
            if let cents = parseUsdDollarsToCents(trimmedCleaning) {
                if cents > maxPriceCents {
                    errors[ListingFieldKey.cleaningFeeCents] =
                        "Cleaning fee must be at most $1,000,000."
                }
            } else {
                errors[ListingFieldKey.cleaningFeeCents] =
                    "Enter a valid USD amount (e.g. 0 or 35.50)."
            }
        }

        if minNights < 1 || minNights > 365 {
            errors[ListingFieldKey.minNights] = "Minimum nights must be between 1 and 365."
        }

        return errors
    }

    public static func validatePhoto(
        _ photo: ListingPhotoUploadData,
        currentPhotoCount: Int = 0
    ) -> String? {
        if currentPhotoCount >= maxListingPhotos {
            return "Listings can have at most \(maxListingPhotos) photos."
        }
        if photo.data.isEmpty {
            return "Photo file is required."
        }
        if photo.data.count > maxPhotoBytes {
            return "Image file must be at most 5 MB."
        }

        let normalizedMimeType =
            photo.mimeType
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        if !allowedPhotoMimeTypes.contains(normalizedMimeType) {
            return "Only JPEG, PNG, and WebP images are supported."
        }

        return nil
    }

    public static func evaluatePublishRequirements(listing: HostListing) -> [String] {
        var missingFields: [String] = []

        let trimmedTitle = listing.title.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedTitle.count < 5 || trimmedTitle.count > 120 {
            missingFields.append(ListingFieldKey.title)
        }

        let trimmedDescription = listing.description.trimmingCharacters(
            in: .whitespacesAndNewlines
        )
        if trimmedDescription.isEmpty || trimmedDescription.count > 4_000 {
            missingFields.append(ListingFieldKey.description)
        }

        let trimmedCity = listing.city.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedCity.isEmpty || trimmedCity.count > 100 {
            missingFields.append(ListingFieldKey.city)
        }

        let trimmedNeighborhood = listing.neighborhood.trimmingCharacters(
            in: .whitespacesAndNewlines
        )
        if trimmedNeighborhood.isEmpty || trimmedNeighborhood.count > 100 {
            missingFields.append(ListingFieldKey.neighborhood)
        }

        let trimmedAddress = listing.fullAddress.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedAddress.isEmpty || trimmedAddress.count > 250 {
            missingFields.append(ListingFieldKey.fullAddress)
        }

        if listing.maxGuests < 1 || listing.maxGuests > 50 {
            missingFields.append(ListingFieldKey.maxGuests)
        }

        if listing.bedrooms < 0 || listing.bedrooms > 50 {
            missingFields.append(ListingFieldKey.bedrooms)
        }

        if listing.beds < 1 || listing.beds > 100 {
            missingFields.append(ListingFieldKey.beds)
        }

        if !isValidBathroomCount(listing.bathrooms) {
            missingFields.append(ListingFieldKey.bathrooms)
        }

        if listing.nightlyPriceCents <= 0 || listing.nightlyPriceCents > maxPriceCents {
            missingFields.append(ListingFieldKey.nightlyPriceCents)
        }

        if listing.cleaningFeeCents < 0 || listing.cleaningFeeCents > maxPriceCents {
            missingFields.append(ListingFieldKey.cleaningFeeCents)
        }

        if listing.minNights < 1 || listing.minNights > 365 {
            missingFields.append(ListingFieldKey.minNights)
        }

        if listing.photos.isEmpty {
            missingFields.append(ListingFieldKey.photos)
        }

        return missingFields
    }

    public static func publishFieldLabel(for field: String) -> String {
        switch field {
        case ListingFieldKey.title:
            return "Title (5–120 characters)"
        case ListingFieldKey.description:
            return "Description"
        case ListingFieldKey.propertyType:
            return "Property type"
        case ListingFieldKey.city:
            return "City"
        case ListingFieldKey.neighborhood:
            return "Neighborhood"
        case ListingFieldKey.fullAddress:
            return "Full street address"
        case ListingFieldKey.maxGuests:
            return "Max guests (at least 1)"
        case ListingFieldKey.bedrooms:
            return "Bedrooms (0 or more)"
        case ListingFieldKey.beds:
            return "Beds (at least 1)"
        case ListingFieldKey.bathrooms:
            return "Bathrooms (at least 0.5, in 0.5 increments)"
        case ListingFieldKey.nightlyPriceCents:
            return "Nightly price (greater than $0)"
        case ListingFieldKey.cleaningFeeCents:
            return "Cleaning fee ($0 or more)"
        case ListingFieldKey.minNights:
            return "Minimum nights (at least 1)"
        case ListingFieldKey.photos:
            return "At least 1 listing photo"
        default:
            return field.replacingOccurrences(of: "_", with: " ").capitalized
        }
    }

    private static func isAllASCIIDigits(_ substring: Substring) -> Bool {
        substring.unicodeScalars.allSatisfy { scalar in
            scalar.value >= 0x30 && scalar.value <= 0x39
        }
    }
}
