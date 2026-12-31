import Foundation

// MARK: - Enums

public enum BookingStatus: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case pending
    case confirmed
    case declined
    case cancelledByGuest = "cancelled_by_guest"
    case cancelledByHost = "cancelled_by_host"
    case expired
    case completed

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .pending:
            return "Pending approval"
        case .confirmed:
            return "Confirmed"
        case .declined:
            return "Declined"
        case .cancelledByGuest:
            return "Cancelled by guest"
        case .cancelledByHost:
            return "Cancelled by host"
        case .expired:
            return "Expired"
        case .completed:
            return "Completed"
        }
    }
}

public enum BookingStatusGroup: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case pending
    case upcoming
    case completed
    case cancelled

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .pending:
            return "Pending"
        case .upcoming:
            return "Upcoming"
        case .completed:
            return "Completed"
        case .cancelled:
            return "Cancelled"
        }
    }

    public func matches(_ status: BookingStatus) -> Bool {
        switch self {
        case .pending:
            return status == .pending
        case .upcoming:
            return status == .confirmed
        case .completed:
            return status == .completed
        case .cancelled:
            switch status {
            case .cancelledByGuest, .cancelledByHost, .declined, .expired:
                return true
            case .pending, .confirmed, .completed:
                return false
            }
        }
    }
}

public enum CancelPenaltyType: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case freeCancel = "free_cancel"
    case lateCancel = "late_cancel"

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .freeCancel:
            return "Free cancellation"
        case .lateCancel:
            return "Late cancellation"
        }
    }
}

// MARK: - DTOs

// Public stay summary embedded in guest bookings; omits private full_address and check_in_instructions.
public struct BookingListingSummary: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let title: String
    public let propertyType: PropertyType
    public let city: String
    public let neighborhood: String
    public let coverPhotoURL: String?

    enum CodingKeys: String, CodingKey {
        case id
        case title
        case propertyType = "property_type"
        case city
        case neighborhood
        case coverPhotoURL = "cover_photo_url"
    }

    public init(
        id: String,
        title: String,
        propertyType: PropertyType,
        city: String,
        neighborhood: String,
        coverPhotoURL: String? = nil
    ) {
        self.id = id
        self.title = title
        self.propertyType = propertyType
        self.city = city
        self.neighborhood = neighborhood
        self.coverPhotoURL = coverPhotoURL
    }
}

public struct GuestBookingSummary: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let listingID: String
    public let guestID: String
    public let checkIn: String
    public let checkOut: String
    public let nights: Int
    public let guestsCount: Int
    public let nightlyPriceSnapshotCents: Int
    public let cleaningFeeSnapshotCents: Int
    public let totalPriceCents: Int
    public let cancellationPolicySnapshot: CancellationPolicy
    public let status: BookingStatus
    public let expiresAt: String
    public let createdAt: String
    public let listing: BookingListingSummary
    public let host: PublicListingHost
    public let hasReview: Bool

    enum CodingKeys: String, CodingKey {
        case id
        case listingID = "listing_id"
        case guestID = "guest_id"
        case checkIn = "check_in"
        case checkOut = "check_out"
        case nights
        case guestsCount = "guests_count"
        case nightlyPriceSnapshotCents = "nightly_price_snapshot_cents"
        case cleaningFeeSnapshotCents = "cleaning_fee_snapshot_cents"
        case totalPriceCents = "total_price_cents"
        case cancellationPolicySnapshot = "cancellation_policy_snapshot"
        case status
        case expiresAt = "expires_at"
        case createdAt = "created_at"
        case listing
        case host
        case hasReview = "has_review"
    }

    public var subtotalCents: Int {
        let (product, overflow) = nights.multipliedReportingOverflow(by: nightlyPriceSnapshotCents)
        return overflow ? totalPriceCents : product
    }

    public init(
        id: String,
        listingID: String,
        guestID: String,
        checkIn: String,
        checkOut: String,
        nights: Int,
        guestsCount: Int,
        nightlyPriceSnapshotCents: Int,
        cleaningFeeSnapshotCents: Int,
        totalPriceCents: Int,
        cancellationPolicySnapshot: CancellationPolicy,
        status: BookingStatus,
        expiresAt: String,
        createdAt: String,
        listing: BookingListingSummary,
        host: PublicListingHost,
        hasReview: Bool = false
    ) {
        self.id = id
        self.listingID = listingID
        self.guestID = guestID
        self.checkIn = checkIn
        self.checkOut = checkOut
        self.nights = nights
        self.guestsCount = guestsCount
        self.nightlyPriceSnapshotCents = nightlyPriceSnapshotCents
        self.cleaningFeeSnapshotCents = cleaningFeeSnapshotCents
        self.totalPriceCents = totalPriceCents
        self.cancellationPolicySnapshot = cancellationPolicySnapshot
        self.status = status
        self.expiresAt = expiresAt
        self.createdAt = createdAt
        self.listing = listing
        self.host = host
        self.hasReview = hasReview
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        listingID = try container.decode(String.self, forKey: .listingID)
        guestID = try container.decode(String.self, forKey: .guestID)
        checkIn = try container.decode(String.self, forKey: .checkIn)
        checkOut = try container.decode(String.self, forKey: .checkOut)
        nights = try container.decode(Int.self, forKey: .nights)
        guestsCount = try container.decode(Int.self, forKey: .guestsCount)
        nightlyPriceSnapshotCents = try container.decode(
            Int.self,
            forKey: .nightlyPriceSnapshotCents
        )
        cleaningFeeSnapshotCents = try container.decode(
            Int.self,
            forKey: .cleaningFeeSnapshotCents
        )
        totalPriceCents = try container.decode(Int.self, forKey: .totalPriceCents)
        cancellationPolicySnapshot = try container.decode(
            CancellationPolicy.self,
            forKey: .cancellationPolicySnapshot
        )
        status = try container.decode(BookingStatus.self, forKey: .status)
        expiresAt = try container.decode(String.self, forKey: .expiresAt)
        createdAt = try container.decode(String.self, forKey: .createdAt)
        listing = try container.decode(BookingListingSummary.self, forKey: .listing)
        host = try container.decode(PublicListingHost.self, forKey: .host)
        // Fallback keeps legacy payloads and older fixtures decodable.
        hasReview = try container.decodeIfPresent(Bool.self, forKey: .hasReview) ?? false
    }
}

public struct GuestBookingDetail: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let listingID: String
    public let guestID: String
    public let checkIn: String
    public let checkOut: String
    public let nights: Int
    public let guestsCount: Int
    public let nightlyPriceSnapshotCents: Int
    public let cleaningFeeSnapshotCents: Int
    public let totalPriceCents: Int
    public let cancellationPolicySnapshot: CancellationPolicy
    public let status: BookingStatus
    public let expiresAt: String
    public let createdAt: String
    public let listing: BookingListingSummary
    public let host: PublicListingHost
    public let hasReview: Bool
    public let guestNote: String?
    public let hostDeclineReason: String?
    public let cancelReason: String?
    public let cancelPenaltyType: CancelPenaltyType?
    public let cancelPenaltyCents: Int?
    public let confirmedAt: String?
    public let cancelledAt: String?
    public let updatedAt: String
    public let fullAddress: String?
    public let checkInInstructions: String?
    public let review: ReviewItem?

    enum CodingKeys: String, CodingKey {
        case id
        case listingID = "listing_id"
        case guestID = "guest_id"
        case checkIn = "check_in"
        case checkOut = "check_out"
        case nights
        case guestsCount = "guests_count"
        case nightlyPriceSnapshotCents = "nightly_price_snapshot_cents"
        case cleaningFeeSnapshotCents = "cleaning_fee_snapshot_cents"
        case totalPriceCents = "total_price_cents"
        case cancellationPolicySnapshot = "cancellation_policy_snapshot"
        case status
        case expiresAt = "expires_at"
        case createdAt = "created_at"
        case listing
        case host
        case hasReview = "has_review"
        case guestNote = "guest_note"
        case hostDeclineReason = "host_decline_reason"
        case cancelReason = "cancel_reason"
        case cancelPenaltyType = "cancel_penalty_type"
        case cancelPenaltyCents = "cancel_penalty_cents"
        case confirmedAt = "confirmed_at"
        case cancelledAt = "cancelled_at"
        case updatedAt = "updated_at"
        case fullAddress = "full_address"
        case checkInInstructions = "check_in_instructions"
        case review
    }

    public var subtotalCents: Int {
        let (product, overflow) = nights.multipliedReportingOverflow(by: nightlyPriceSnapshotCents)
        return overflow ? totalPriceCents : product
    }

    // Client-side guard matching the API so unconfirmed bookings never display private address fields.
    public var hasUnlockedAddress: Bool {
        (status == .confirmed || status == .completed)
            && !(fullAddress?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
    }

    public var summary: GuestBookingSummary {
        GuestBookingSummary(
            id: id,
            listingID: listingID,
            guestID: guestID,
            checkIn: checkIn,
            checkOut: checkOut,
            nights: nights,
            guestsCount: guestsCount,
            nightlyPriceSnapshotCents: nightlyPriceSnapshotCents,
            cleaningFeeSnapshotCents: cleaningFeeSnapshotCents,
            totalPriceCents: totalPriceCents,
            cancellationPolicySnapshot: cancellationPolicySnapshot,
            status: status,
            expiresAt: expiresAt,
            createdAt: createdAt,
            listing: listing,
            host: host,
            hasReview: hasReview || review != nil
        )
    }

    public init(
        id: String,
        listingID: String,
        guestID: String,
        checkIn: String,
        checkOut: String,
        nights: Int,
        guestsCount: Int,
        nightlyPriceSnapshotCents: Int,
        cleaningFeeSnapshotCents: Int,
        totalPriceCents: Int,
        cancellationPolicySnapshot: CancellationPolicy,
        status: BookingStatus,
        expiresAt: String,
        createdAt: String,
        listing: BookingListingSummary,
        host: PublicListingHost,
        guestNote: String? = nil,
        hostDeclineReason: String? = nil,
        cancelReason: String? = nil,
        cancelPenaltyType: CancelPenaltyType? = nil,
        cancelPenaltyCents: Int? = nil,
        confirmedAt: String? = nil,
        cancelledAt: String? = nil,
        updatedAt: String,
        fullAddress: String? = nil,
        checkInInstructions: String? = nil,
        hasReview: Bool = false,
        review: ReviewItem? = nil
    ) {
        self.id = id
        self.listingID = listingID
        self.guestID = guestID
        self.checkIn = checkIn
        self.checkOut = checkOut
        self.nights = nights
        self.guestsCount = guestsCount
        self.nightlyPriceSnapshotCents = nightlyPriceSnapshotCents
        self.cleaningFeeSnapshotCents = cleaningFeeSnapshotCents
        self.totalPriceCents = totalPriceCents
        self.cancellationPolicySnapshot = cancellationPolicySnapshot
        self.status = status
        self.expiresAt = expiresAt
        self.createdAt = createdAt
        self.listing = listing
        self.host = host
        self.hasReview = hasReview || review != nil
        self.guestNote = guestNote
        self.hostDeclineReason = hostDeclineReason
        self.cancelReason = cancelReason
        self.cancelPenaltyType = cancelPenaltyType
        self.cancelPenaltyCents = cancelPenaltyCents
        self.confirmedAt = confirmedAt
        self.cancelledAt = cancelledAt
        self.updatedAt = updatedAt
        self.fullAddress = fullAddress
        self.checkInInstructions = checkInInstructions
        self.review = review
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        listingID = try container.decode(String.self, forKey: .listingID)
        guestID = try container.decode(String.self, forKey: .guestID)
        checkIn = try container.decode(String.self, forKey: .checkIn)
        checkOut = try container.decode(String.self, forKey: .checkOut)
        nights = try container.decode(Int.self, forKey: .nights)
        guestsCount = try container.decode(Int.self, forKey: .guestsCount)
        nightlyPriceSnapshotCents = try container.decode(
            Int.self,
            forKey: .nightlyPriceSnapshotCents
        )
        cleaningFeeSnapshotCents = try container.decode(
            Int.self,
            forKey: .cleaningFeeSnapshotCents
        )
        totalPriceCents = try container.decode(Int.self, forKey: .totalPriceCents)
        cancellationPolicySnapshot = try container.decode(
            CancellationPolicy.self,
            forKey: .cancellationPolicySnapshot
        )
        status = try container.decode(BookingStatus.self, forKey: .status)
        expiresAt = try container.decode(String.self, forKey: .expiresAt)
        createdAt = try container.decode(String.self, forKey: .createdAt)
        listing = try container.decode(BookingListingSummary.self, forKey: .listing)
        host = try container.decode(PublicListingHost.self, forKey: .host)
        guestNote = try container.decodeIfPresent(String.self, forKey: .guestNote)
        hostDeclineReason = try container.decodeIfPresent(String.self, forKey: .hostDeclineReason)
        cancelReason = try container.decodeIfPresent(String.self, forKey: .cancelReason)
        cancelPenaltyType = try container.decodeIfPresent(
            CancelPenaltyType.self,
            forKey: .cancelPenaltyType
        )
        cancelPenaltyCents = try container.decodeIfPresent(Int.self, forKey: .cancelPenaltyCents)
        confirmedAt = try container.decodeIfPresent(String.self, forKey: .confirmedAt)
        cancelledAt = try container.decodeIfPresent(String.self, forKey: .cancelledAt)
        updatedAt = try container.decode(String.self, forKey: .updatedAt)
        fullAddress = try container.decodeIfPresent(String.self, forKey: .fullAddress)
        checkInInstructions = try container.decodeIfPresent(
            String.self,
            forKey: .checkInInstructions
        )
        let decodedReview = try container.decodeIfPresent(ReviewItem.self, forKey: .review)
        review = decodedReview
        // Fallback keeps legacy payloads decodable and preserves the review -> hasReview invariant.
        hasReview =
            (try container.decodeIfPresent(Bool.self, forKey: .hasReview) ?? false)
            || decodedReview != nil
    }
}

public struct HostBookingDetail: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let listingID: String
    public let guestID: String
    public let checkIn: String
    public let checkOut: String
    public let nights: Int
    public let guestsCount: Int
    public let nightlyPriceSnapshotCents: Int
    public let cleaningFeeSnapshotCents: Int
    public let totalPriceCents: Int
    public let cancellationPolicySnapshot: CancellationPolicy
    public let status: BookingStatus
    public let guestNote: String?
    public let hostDeclineReason: String?
    public let cancelReason: String?
    public let cancelPenaltyType: CancelPenaltyType?
    public let cancelPenaltyCents: Int?
    public let expiresAt: String
    public let confirmedAt: String?
    public let cancelledAt: String?
    public let createdAt: String
    public let updatedAt: String
    public let listing: BookingListingSummary
    public let guest: PublicListingHost

    enum CodingKeys: String, CodingKey {
        case id
        case listingID = "listing_id"
        case guestID = "guest_id"
        case checkIn = "check_in"
        case checkOut = "check_out"
        case nights
        case guestsCount = "guests_count"
        case nightlyPriceSnapshotCents = "nightly_price_snapshot_cents"
        case cleaningFeeSnapshotCents = "cleaning_fee_snapshot_cents"
        case totalPriceCents = "total_price_cents"
        case cancellationPolicySnapshot = "cancellation_policy_snapshot"
        case status
        case guestNote = "guest_note"
        case hostDeclineReason = "host_decline_reason"
        case cancelReason = "cancel_reason"
        case cancelPenaltyType = "cancel_penalty_type"
        case cancelPenaltyCents = "cancel_penalty_cents"
        case expiresAt = "expires_at"
        case confirmedAt = "confirmed_at"
        case cancelledAt = "cancelled_at"
        case createdAt = "created_at"
        case updatedAt = "updated_at"
        case listing
        case guest
    }

    public var subtotalCents: Int {
        let (product, overflow) = nights.multipliedReportingOverflow(by: nightlyPriceSnapshotCents)
        return overflow ? totalPriceCents : product
    }

    public init(
        id: String,
        listingID: String,
        guestID: String,
        checkIn: String,
        checkOut: String,
        nights: Int,
        guestsCount: Int,
        nightlyPriceSnapshotCents: Int,
        cleaningFeeSnapshotCents: Int,
        totalPriceCents: Int,
        cancellationPolicySnapshot: CancellationPolicy,
        status: BookingStatus,
        guestNote: String? = nil,
        hostDeclineReason: String? = nil,
        cancelReason: String? = nil,
        cancelPenaltyType: CancelPenaltyType? = nil,
        cancelPenaltyCents: Int? = nil,
        expiresAt: String,
        confirmedAt: String? = nil,
        cancelledAt: String? = nil,
        createdAt: String,
        updatedAt: String,
        listing: BookingListingSummary,
        guest: PublicListingHost
    ) {
        self.id = id
        self.listingID = listingID
        self.guestID = guestID
        self.checkIn = checkIn
        self.checkOut = checkOut
        self.nights = nights
        self.guestsCount = guestsCount
        self.nightlyPriceSnapshotCents = nightlyPriceSnapshotCents
        self.cleaningFeeSnapshotCents = cleaningFeeSnapshotCents
        self.totalPriceCents = totalPriceCents
        self.cancellationPolicySnapshot = cancellationPolicySnapshot
        self.status = status
        self.guestNote = guestNote
        self.hostDeclineReason = hostDeclineReason
        self.cancelReason = cancelReason
        self.cancelPenaltyType = cancelPenaltyType
        self.cancelPenaltyCents = cancelPenaltyCents
        self.expiresAt = expiresAt
        self.confirmedAt = confirmedAt
        self.cancelledAt = cancelledAt
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.listing = listing
        self.guest = guest
    }
}

public struct HostBookingsResponse: Codable, Equatable, Hashable, Sendable {
    public let bookings: [HostBookingDetail]

    public init(bookings: [HostBookingDetail]) {
        self.bookings = bookings
    }
}

public struct HostBookingResponse: Codable, Equatable, Hashable, Sendable {
    public let booking: HostBookingDetail

    public init(booking: HostBookingDetail) {
        self.booking = booking
    }
}

public struct ConfirmHostBookingResponse: Codable, Equatable, Hashable, Sendable {
    public let booking: HostBookingDetail
    public let autoDeclinedCount: Int

    enum CodingKeys: String, CodingKey {
        case booking
        case autoDeclinedCount = "auto_declined_count"
    }

    public init(booking: HostBookingDetail, autoDeclinedCount: Int) {
        self.booking = booking
        self.autoDeclinedCount = autoDeclinedCount
    }
}

public struct DeclineHostBookingPayload: Codable, Equatable, Hashable, Sendable {
    public static let maxDeclineReasonLength = 500

    public let hostDeclineReason: String?

    enum CodingKeys: String, CodingKey {
        case hostDeclineReason = "host_decline_reason"
    }

    public init(hostDeclineReason: String? = nil) {
        self.hostDeclineReason = hostDeclineReason
    }
}

public struct CancelBookingPreview: Codable, Equatable, Hashable, Sendable {
    public let bookingID: String
    public let status: BookingStatus
    public let cancellationPolicy: CancellationPolicy
    public let cancelPenaltyType: CancelPenaltyType
    public let cancelPenaltyCents: Int
    public let totalPriceCents: Int
    public let nightlyPriceSnapshotCents: Int
    public let freeCancelDeadline: String?
    public let evaluatedAt: String

    enum CodingKeys: String, CodingKey {
        case bookingID = "booking_id"
        case status
        case cancellationPolicy = "cancellation_policy"
        case cancelPenaltyType = "cancel_penalty_type"
        case cancelPenaltyCents = "cancel_penalty_cents"
        case totalPriceCents = "total_price_cents"
        case nightlyPriceSnapshotCents = "nightly_price_snapshot_cents"
        case freeCancelDeadline = "free_cancel_deadline"
        case evaluatedAt = "evaluated_at"
    }

    public init(
        bookingID: String,
        status: BookingStatus,
        cancellationPolicy: CancellationPolicy,
        cancelPenaltyType: CancelPenaltyType,
        cancelPenaltyCents: Int,
        totalPriceCents: Int,
        nightlyPriceSnapshotCents: Int,
        freeCancelDeadline: String? = nil,
        evaluatedAt: String
    ) {
        self.bookingID = bookingID
        self.status = status
        self.cancellationPolicy = cancellationPolicy
        self.cancelPenaltyType = cancelPenaltyType
        self.cancelPenaltyCents = cancelPenaltyCents
        self.totalPriceCents = totalPriceCents
        self.nightlyPriceSnapshotCents = nightlyPriceSnapshotCents
        self.freeCancelDeadline = freeCancelDeadline
        self.evaluatedAt = evaluatedAt
    }
}

public struct CancelBookingPreviewResponse: Codable, Equatable, Hashable, Sendable {
    public let preview: CancelBookingPreview

    public init(preview: CancelBookingPreview) {
        self.preview = preview
    }
}

public struct GuestCancelBookingPayload: Codable, Equatable, Hashable, Sendable {
    public static let maxCancelReasonLength = 500

    public let cancelReason: String?

    enum CodingKeys: String, CodingKey {
        case cancelReason = "cancel_reason"
    }

    public init(cancelReason: String? = nil) {
        self.cancelReason = cancelReason
    }
}

public struct HostCancelBookingPayload: Codable, Equatable, Hashable, Sendable {
    public static let maxCancelReasonLength = 500

    public let cancelReason: String

    enum CodingKeys: String, CodingKey {
        case cancelReason = "cancel_reason"
    }

    public init(cancelReason: String) {
        self.cancelReason = cancelReason
    }
}

public struct CreateBookingPayload: Codable, Equatable, Hashable, Sendable {
    public static let maxGuestNoteLength = 500

    public let listingID: String
    public let checkIn: String
    public let checkOut: String
    public let guestsCount: Int
    public let guestNote: String?

    enum CodingKeys: String, CodingKey {
        case listingID = "listing_id"
        case checkIn = "check_in"
        case checkOut = "check_out"
        case guestsCount = "guests_count"
        case guestNote = "guest_note"
    }

    public init(
        listingID: String,
        checkIn: String,
        checkOut: String,
        guestsCount: Int,
        guestNote: String? = nil
    ) {
        self.listingID = listingID
        self.checkIn = checkIn
        self.checkOut = checkOut
        self.guestsCount = guestsCount
        self.guestNote = guestNote
    }
}

public struct BookingRequestResponse: Codable, Equatable, Hashable, Sendable {
    public let booking: GuestBookingDetail

    public init(booking: GuestBookingDetail) {
        self.booking = booking
    }
}

public struct GuestTripsResponse: Codable, Equatable, Hashable, Sendable {
    public let trips: [GuestBookingSummary]

    public init(trips: [GuestBookingSummary]) {
        self.trips = trips
    }
}

// MARK: - Errors

public enum BookingError: Error, Equatable, Sendable {
    case networkUnavailable
    case unauthorized
    case forbidden(message: String)
    case notFound
    case conflict(
        message: String,
        unavailableDates: [String] = [],
        code: String = "BOOKING_DATES_UNAVAILABLE"
    )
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
        case .unauthorized:
            return "Please sign in to manage your bookings and trips."
        case .forbidden(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? "You do not have permission to perform this action." : trimmed
        case .notFound:
            return "This booking or stay could not be found."
        case .conflict(let message, _, let code):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                return trimmed
            }
            switch code {
            case "BOOKING_CONFLICT":
                return "These dates conflict with another confirmed booking."
            case "BOOKING_EXPIRED":
                return "This booking request has expired and can no longer be updated."
            case "BOOKING_INVALID_STATE":
                return "This booking can no longer be updated."
            default:
                return "Selected dates are no longer available."
            }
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
        case .unauthorized, .forbidden, .notFound, .conflict, .serverError, .invalidResponse:
            return false
        }
    }

    public var unavailableDates: [String] {
        switch self {
        case .conflict(_, let unavailableDates, _):
            return unavailableDates
        case .networkUnavailable, .unauthorized, .forbidden, .notFound, .serverError,
            .invalidResponse:
            return []
        }
    }

    public var isUnauthorized: Bool {
        switch self {
        case .unauthorized:
            return true
        case .networkUnavailable, .forbidden, .notFound, .conflict, .serverError, .invalidResponse:
            return false
        }
    }

    public var isForbidden: Bool {
        switch self {
        case .forbidden:
            return true
        case .networkUnavailable, .unauthorized, .notFound, .conflict, .serverError,
            .invalidResponse:
            return false
        }
    }

    public var isNotFound: Bool {
        switch self {
        case .notFound:
            return true
        case .networkUnavailable, .unauthorized, .forbidden, .conflict, .serverError,
            .invalidResponse:
            return false
        }
    }

    public var statusCode: Int? {
        switch self {
        case .networkUnavailable, .invalidResponse:
            return nil
        case .unauthorized:
            return 401
        case .forbidden:
            return 403
        case .notFound:
            return 404
        case .conflict:
            return 409
        case .serverError(let statusCode, _, _, _):
            return statusCode
        }
    }

    public var errorCode: String? {
        switch self {
        case .networkUnavailable:
            return nil
        case .unauthorized:
            return "UNAUTHORIZED"
        case .forbidden:
            return "FORBIDDEN"
        case .notFound:
            return "NOT_FOUND"
        case .conflict(_, _, let code):
            let trimmed = code.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? "BOOKING_DATES_UNAVAILABLE" : trimmed
        case .serverError(_, let code, _, _):
            return code
        case .invalidResponse:
            return "INVALID_RESPONSE"
        }
    }

    public var fieldErrors: [String: String] {
        switch self {
        case .serverError(_, _, _, let fieldErrors):
            return fieldErrors
        case .networkUnavailable, .unauthorized, .forbidden, .notFound, .conflict, .invalidResponse:
            return [:]
        }
    }
}

// MARK: - Overlap Detection

public enum BookingOverlapDetector {
    // Identify pending bookings on the same listing whose half-open [checkIn, checkOut) ranges overlap.
    public static func overlappingPendingIDs(in bookings: [HostBookingDetail]) -> Set<String> {
        var pendingByListing: [String: [HostBookingDetail]] = [:]
        for booking in bookings where booking.status == .pending {
            pendingByListing[booking.listingID, default: []].append(booking)
        }

        var overlappingIDs: Set<String> = []
        for group in pendingByListing.values where group.count > 1 {
            for firstIndex in 0..<group.count {
                let first = group[firstIndex]
                guard CalendarMonthMath.isValidIsoDate(first.checkIn),
                    CalendarMonthMath.isValidIsoDate(first.checkOut),
                    first.checkIn < first.checkOut
                else {
                    continue
                }
                for secondIndex in (firstIndex + 1)..<group.count {
                    let second = group[secondIndex]
                    guard first.id != second.id,
                        CalendarMonthMath.isValidIsoDate(second.checkIn),
                        CalendarMonthMath.isValidIsoDate(second.checkOut),
                        second.checkIn < second.checkOut
                    else {
                        continue
                    }
                    // Half-open [checkIn, checkOut) allows same-day checkout and check-in.
                    if first.checkIn < second.checkOut && second.checkIn < first.checkOut {
                        overlappingIDs.insert(first.id)
                        overlappingIDs.insert(second.id)
                    }
                }
            }
        }

        return overlappingIDs
    }
}

// MARK: - UTC Timestamp Formatter

public enum BookingDateFormatter {
    // Parse ISO 8601 UTC timestamps with or without fractional seconds and render in GMT.
    public static func formatUtcTimestamp(_ isoString: String) -> String? {
        let trimmed = isoString.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return nil
        }

        let fractionalParser = ISO8601DateFormatter()
        fractionalParser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

        let standardParser = ISO8601DateFormatter()
        standardParser.formatOptions = [.withInternetDateTime]

        guard
            let parsedDate = fractionalParser.date(from: trimmed)
                ?? standardParser.date(from: trimmed)
        else {
            return nil
        }

        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        // Use en_US_POSIX so 12-hour device clock preferences never override fixed HH:mm UTC output.
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .gmt
        formatter.dateFormat = "MMM d, yyyy, HH:mm 'UTC'"
        return formatter.string(from: parsedDate)
    }
}
