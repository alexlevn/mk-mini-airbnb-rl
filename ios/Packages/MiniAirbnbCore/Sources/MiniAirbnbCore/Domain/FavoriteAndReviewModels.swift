import Foundation

// MARK: - Constraints & Validation

public enum ReviewConstraints {
    public static let minRating = 1
    public static let maxRating = 5
    public static let minCommentLength = 10
    public static let maxCommentLength = 1_500
    public static let maxHostReplyLength = 1_000
}

// Count Unicode scalar values so client length guards match PostgreSQL length(text) and backend Zod schemas.
public func validateReviewInput(
    rating: Int,
    comment: String
) -> Result<CreateBookingReviewPayload, ReviewError> {
    var fieldErrors: [String: String] = [:]

    if rating < ReviewConstraints.minRating || rating > ReviewConstraints.maxRating {
        fieldErrors["rating"] =
            "Please select a rating between \(ReviewConstraints.minRating) and \(ReviewConstraints.maxRating) stars."
    }

    let trimmedComment = comment.trimmingCharacters(in: .whitespacesAndNewlines)
    if comment.unicodeScalars.contains("\0") {
        fieldErrors["comment"] = "Review comment contains invalid characters."
    } else {
        let scalarLength = trimmedComment.unicodeScalars.count
        if scalarLength < ReviewConstraints.minCommentLength {
            fieldErrors["comment"] =
                "Review comment must be at least \(ReviewConstraints.minCommentLength) characters."
        } else if scalarLength > ReviewConstraints.maxCommentLength {
            fieldErrors["comment"] =
                "Review comment must be at most \(ReviewConstraints.maxCommentLength) characters."
        }
    }

    if !fieldErrors.isEmpty {
        let message =
            fieldErrors["rating"]
            ?? fieldErrors["comment"]
            ?? "Please check your review and try again."
        return .failure(.validation(fieldErrors: fieldErrors, message: message))
    }

    return .success(CreateBookingReviewPayload(rating: rating, comment: trimmedComment))
}

// Mirror backend NUL-byte and trimmed length guards for one-time public host replies.
public func validateHostReplyInput(_ rawReply: String) -> Result<ReplyToReviewPayload, ReviewError>
{
    if rawReply.unicodeScalars.contains("\0") {
        let message = "Reply contains invalid characters."
        return .failure(.validation(fieldErrors: ["host_reply": message], message: message))
    }

    let trimmed = rawReply.trimmingCharacters(in: .whitespacesAndNewlines)
    let scalarLength = trimmed.unicodeScalars.count
    if scalarLength == 0 {
        let message = "Please enter a reply before posting."
        return .failure(.validation(fieldErrors: ["host_reply": message], message: message))
    }

    if scalarLength > ReviewConstraints.maxHostReplyLength {
        let message =
            "Reply must be at most \(ReviewConstraints.maxHostReplyLength) characters."
        return .failure(.validation(fieldErrors: ["host_reply": message], message: message))
    }

    return .success(ReplyToReviewPayload(hostReply: trimmed))
}

// MARK: - Review DTOs

// Privacy-safe guest author projection matching OpenAPI; omits email and phone.
public struct ReviewAuthor: Codable, Equatable, Hashable, Sendable, Identifiable {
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

// Post-stay guest review with optional one-time public host reply; omits private fields.
public struct ReviewItem: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let bookingID: String
    public let listingID: String
    public let guestID: String
    public let rating: Int
    public let comment: String
    public let hostReply: String?
    public let hostRepliedAt: String?
    public let createdAt: String
    public let guest: ReviewAuthor

    enum CodingKeys: String, CodingKey {
        case id
        case bookingID = "booking_id"
        case listingID = "listing_id"
        case guestID = "guest_id"
        case rating
        case comment
        case hostReply = "host_reply"
        case hostRepliedAt = "host_replied_at"
        case createdAt = "created_at"
        case guest
    }

    public var hasHostReply: Bool {
        !(hostReply?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
    }

    public init(
        id: String,
        bookingID: String,
        listingID: String,
        guestID: String,
        rating: Int,
        comment: String,
        hostReply: String? = nil,
        hostRepliedAt: String? = nil,
        createdAt: String,
        guest: ReviewAuthor
    ) {
        self.id = id
        self.bookingID = bookingID
        self.listingID = listingID
        self.guestID = guestID
        self.rating = rating
        self.comment = comment
        self.hostReply = hostReply
        self.hostRepliedAt = hostRepliedAt
        self.createdAt = createdAt
        self.guest = guest
    }
}

// Privacy-safe listing projection embedded in host reviews; omits full_address and check_in_instructions.
public struct HostReviewListingSummary: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let title: String
    public let city: String
    public let neighborhood: String
    public let coverPhotoURL: String?

    enum CodingKeys: String, CodingKey {
        case id
        case title
        case city
        case neighborhood
        case coverPhotoURL = "cover_photo_url"
    }

    public init(
        id: String,
        title: String,
        city: String,
        neighborhood: String,
        coverPhotoURL: String? = nil
    ) {
        self.id = id
        self.title = title
        self.city = city
        self.neighborhood = neighborhood
        self.coverPhotoURL = coverPhotoURL
    }
}

public struct HostReviewItem: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let bookingID: String
    public let listingID: String
    public let guestID: String
    public let rating: Int
    public let comment: String
    public let hostReply: String?
    public let hostRepliedAt: String?
    public let createdAt: String
    public let guest: ReviewAuthor
    public let listing: HostReviewListingSummary

    enum CodingKeys: String, CodingKey {
        case id
        case bookingID = "booking_id"
        case listingID = "listing_id"
        case guestID = "guest_id"
        case rating
        case comment
        case hostReply = "host_reply"
        case hostRepliedAt = "host_replied_at"
        case createdAt = "created_at"
        case guest
        case listing
    }

    public var hasHostReply: Bool {
        !(hostReply?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
    }

    public var reviewItem: ReviewItem {
        ReviewItem(
            id: id,
            bookingID: bookingID,
            listingID: listingID,
            guestID: guestID,
            rating: rating,
            comment: comment,
            hostReply: hostReply,
            hostRepliedAt: hostRepliedAt,
            createdAt: createdAt,
            guest: guest
        )
    }

    public init(
        id: String,
        bookingID: String,
        listingID: String,
        guestID: String,
        rating: Int,
        comment: String,
        hostReply: String? = nil,
        hostRepliedAt: String? = nil,
        createdAt: String,
        guest: ReviewAuthor,
        listing: HostReviewListingSummary
    ) {
        self.id = id
        self.bookingID = bookingID
        self.listingID = listingID
        self.guestID = guestID
        self.rating = rating
        self.comment = comment
        self.hostReply = hostReply
        self.hostRepliedAt = hostRepliedAt
        self.createdAt = createdAt
        self.guest = guest
        self.listing = listing
    }
}

public struct ListingRatingSummary: Codable, Equatable, Hashable, Sendable {
    public let listingID: String
    public let avgRating: Double?
    public let reviewCount: Int

    enum CodingKeys: String, CodingKey {
        case listingID = "listing_id"
        case avgRating = "avg_rating"
        case reviewCount = "review_count"
    }

    public init(listingID: String, avgRating: Double?, reviewCount: Int) {
        self.listingID = listingID
        self.avgRating = avgRating
        self.reviewCount = reviewCount
    }
}

public struct CreateBookingReviewPayload: Codable, Equatable, Hashable, Sendable {
    public let rating: Int
    public let comment: String

    public init(rating: Int, comment: String) {
        self.rating = rating
        self.comment = comment
    }
}

public struct CreateBookingReviewResponse: Codable, Equatable, Hashable, Sendable {
    public let review: ReviewItem
    public let listingRating: ListingRatingSummary

    enum CodingKeys: String, CodingKey {
        case review
        case listingRating = "listing_rating"
    }

    public init(review: ReviewItem, listingRating: ListingRatingSummary) {
        self.review = review
        self.listingRating = listingRating
    }
}

public struct ReplyToReviewPayload: Codable, Equatable, Hashable, Sendable {
    public let hostReply: String

    enum CodingKeys: String, CodingKey {
        case hostReply = "host_reply"
    }

    public init(hostReply: String) {
        self.hostReply = hostReply
    }
}

public struct ReplyToReviewResponse: Codable, Equatable, Hashable, Sendable {
    public let review: ReviewItem

    public init(review: ReviewItem) {
        self.review = review
    }
}

public struct HostReviewsResponse: Codable, Equatable, Hashable, Sendable {
    public let reviews: [HostReviewItem]

    public init(reviews: [HostReviewItem]) {
        self.reviews = reviews
    }
}

// MARK: - Favorite DTOs

public struct FavoriteItem: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let listing: PublicListingSummary
    public let favoritedAt: String

    public var id: String { listing.id }

    enum CodingKeys: String, CodingKey {
        case listing
        case favoritedAt = "favorited_at"
    }

    public init(listing: PublicListingSummary, favoritedAt: String) {
        self.listing = listing
        self.favoritedAt = favoritedAt
    }
}

public struct FavoritesListResponse: Codable, Equatable, Hashable, Sendable {
    public let favorites: [FavoriteItem]

    public init(favorites: [FavoriteItem]) {
        self.favorites = favorites
    }
}

public struct AddFavoriteResponse: Codable, Equatable, Hashable, Sendable {
    public let favorite: FavoriteItem
    public let isFavorited: Bool

    enum CodingKeys: String, CodingKey {
        case favorite
        case isFavorited = "is_favorited"
    }

    public init(favorite: FavoriteItem, isFavorited: Bool = true) {
        self.favorite = favorite
        self.isFavorited = isFavorited
    }
}

public struct RemoveFavoriteResponse: Codable, Equatable, Hashable, Sendable {
    public let listingID: String
    public let isFavorited: Bool

    enum CodingKeys: String, CodingKey {
        case listingID = "listing_id"
        case isFavorited = "is_favorited"
    }

    public init(listingID: String, isFavorited: Bool = false) {
        self.listingID = listingID
        self.isFavorited = isFavorited
    }
}

// MARK: - Errors

public enum FavoriteError: Error, Equatable, Sendable {
    public static let defaultNetworkMessage =
        "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."

    case network(String = defaultNetworkMessage)
    case unauthorized
    case forbidden(String = "")
    case notFound(String = "")
    case conflict(code: String = "CONFLICT", message: String = "")
    case validation(fieldErrors: [String: String], message: String = "")
    case unexpected(String = "")

    public var isNetworkError: Bool {
        switch self {
        case .network:
            return true
        case .unauthorized, .forbidden, .notFound, .conflict, .validation, .unexpected:
            return false
        }
    }

    public var isUnauthorized: Bool {
        switch self {
        case .unauthorized:
            return true
        case .network, .forbidden, .notFound, .conflict, .validation, .unexpected:
            return false
        }
    }

    public var isForbidden: Bool {
        switch self {
        case .forbidden:
            return true
        case .network, .unauthorized, .notFound, .conflict, .validation, .unexpected:
            return false
        }
    }

    public var isNotFound: Bool {
        switch self {
        case .notFound:
            return true
        case .network, .unauthorized, .forbidden, .conflict, .validation, .unexpected:
            return false
        }
    }

    public var isConflict: Bool {
        switch self {
        case .conflict:
            return true
        case .network, .unauthorized, .forbidden, .notFound, .validation, .unexpected:
            return false
        }
    }

    public var fieldErrors: [String: String] {
        switch self {
        case .validation(let fieldErrors, _):
            return fieldErrors
        case .network, .unauthorized, .forbidden, .notFound, .conflict, .unexpected:
            return [:]
        }
    }

    public var errorCode: String? {
        switch self {
        case .network:
            return nil
        case .unauthorized:
            return "UNAUTHORIZED"
        case .forbidden:
            return "FORBIDDEN"
        case .notFound:
            return "NOT_FOUND"
        case .conflict(let code, _):
            let trimmed = code.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? "CONFLICT" : trimmed
        case .validation:
            return "VALIDATION_ERROR"
        case .unexpected:
            return "UNEXPECTED_ERROR"
        }
    }

    public var userMessage: String {
        switch self {
        case .network(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? Self.defaultNetworkMessage : trimmed
        case .unauthorized:
            return "Please sign in to save stays to your wishlist."
        case .forbidden(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty
                ? "You do not have permission to update this wishlist item." : trimmed
        case .notFound(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? "This stay is no longer available to save." : trimmed
        case .conflict(_, let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty
                ? "Unable to update your wishlist due to a conflict. Please try again." : trimmed
        case .validation(let fieldErrors, let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                return trimmed
            }
            for key in fieldErrors.keys.sorted() {
                if let candidate = fieldErrors[key]?.trimmingCharacters(
                    in: .whitespacesAndNewlines
                ),
                    !candidate.isEmpty
                {
                    return candidate
                }
            }
            return "Please check your wishlist request and try again."
        case .unexpected(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty
                ? "The API returned an unexpected response. Tap Retry to try again." : trimmed
        }
    }
}

public enum ReviewError: Error, Equatable, Sendable {
    public static let defaultNetworkMessage =
        "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."

    case network(String = defaultNetworkMessage)
    case unauthorized
    case forbidden(String = "")
    case notFound(String = "")
    case conflict(code: String = "CONFLICT", message: String = "")
    case validation(fieldErrors: [String: String], message: String = "")
    case unexpected(String = "")

    public var isNetworkError: Bool {
        switch self {
        case .network:
            return true
        case .unauthorized, .forbidden, .notFound, .conflict, .validation, .unexpected:
            return false
        }
    }

    public var isUnauthorized: Bool {
        switch self {
        case .unauthorized:
            return true
        case .network, .forbidden, .notFound, .conflict, .validation, .unexpected:
            return false
        }
    }

    public var isForbidden: Bool {
        switch self {
        case .forbidden:
            return true
        case .network, .unauthorized, .notFound, .conflict, .validation, .unexpected:
            return false
        }
    }

    public var isNotFound: Bool {
        switch self {
        case .notFound:
            return true
        case .network, .unauthorized, .forbidden, .conflict, .validation, .unexpected:
            return false
        }
    }

    public var isConflict: Bool {
        switch self {
        case .conflict:
            return true
        case .network, .unauthorized, .forbidden, .notFound, .validation, .unexpected:
            return false
        }
    }

    public var fieldErrors: [String: String] {
        switch self {
        case .validation(let fieldErrors, _):
            return fieldErrors
        case .network, .unauthorized, .forbidden, .notFound, .conflict, .unexpected:
            return [:]
        }
    }

    public var errorCode: String? {
        switch self {
        case .network:
            return nil
        case .unauthorized:
            return "UNAUTHORIZED"
        case .forbidden:
            return "FORBIDDEN"
        case .notFound:
            return "NOT_FOUND"
        case .conflict(let code, _):
            let trimmed = code.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? "CONFLICT" : trimmed
        case .validation:
            return "VALIDATION_ERROR"
        case .unexpected:
            return "UNEXPECTED_ERROR"
        }
    }

    public var userMessage: String {
        switch self {
        case .network(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? Self.defaultNetworkMessage : trimmed
        case .unauthorized:
            return "Please sign in to submit or manage reviews."
        case .forbidden(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty
                ? "You do not have permission to perform this review action." : trimmed
        case .notFound(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? "This booking or review could not be found." : trimmed
        case .conflict(let code, let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                return trimmed
            }
            switch code {
            case "BOOKING_NOT_COMPLETED":
                return "You can leave a review after your stay is completed."
            case "REVIEW_ALREADY_EXISTS":
                return "You have already submitted a review for this stay."
            case "HOST_REPLY_ALREADY_EXISTS":
                return "A public host reply has already been posted for this review."
            default:
                return "This review action could not be completed due to a conflict."
            }
        case .validation(let fieldErrors, let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                return trimmed
            }
            for key in ["rating", "comment", "host_reply"] {
                if let candidate = fieldErrors[key]?.trimmingCharacters(
                    in: .whitespacesAndNewlines
                ),
                    !candidate.isEmpty
                {
                    return candidate
                }
            }
            for key in fieldErrors.keys.sorted() {
                if let candidate = fieldErrors[key]?.trimmingCharacters(
                    in: .whitespacesAndNewlines
                ),
                    !candidate.isEmpty
                {
                    return candidate
                }
            }
            return "Please check your review input and try again."
        case .unexpected(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty
                ? "The API returned an unexpected response. Tap Retry to try again." : trimmed
        }
    }
}
