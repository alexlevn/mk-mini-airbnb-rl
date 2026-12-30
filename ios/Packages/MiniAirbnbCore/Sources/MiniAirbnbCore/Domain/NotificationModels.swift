import Foundation

// MARK: - Constraints & Formatting

public enum NotificationConstraints {
    public static let pollIntervalSeconds = 5
    public static let pollInterval: Duration = .seconds(5)
    public static let minLimit = 1
    public static let defaultLimit = 50
    public static let maxLimit = 100
    public static let maxBadgeCount = 99

    public static func formatBadgeCount(_ unreadCount: Int) -> String? {
        guard unreadCount > 0 else {
            return nil
        }

        if unreadCount > maxBadgeCount {
            return "\(maxBadgeCount)+"
        }

        return String(unreadCount)
    }
}

// MARK: - Enums

public enum NotificationType: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case bookingRequested = "booking_requested"
    case bookingConfirmed = "booking_confirmed"
    case bookingDeclined = "booking_declined"
    case bookingCancelled = "booking_cancelled"
    case bookingExpired = "booking_expired"
    case bookingCompleted = "booking_completed"
    case newMessage = "new_message"
    case newReview = "new_review"

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .bookingRequested:
            return "Booking request"
        case .bookingConfirmed:
            return "Booking confirmed"
        case .bookingDeclined:
            return "Booking declined"
        case .bookingCancelled:
            return "Booking cancelled"
        case .bookingExpired:
            return "Request expired"
        case .bookingCompleted:
            return "Stay completed"
        case .newMessage:
            return "New message"
        case .newReview:
            return "New review"
        }
    }
}

public enum NotificationReferenceType: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case booking
    case conversation
    case listing

    public var id: String { rawValue }
}

public enum NotificationTargetRole: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case guest
    case host

    public var id: String { rawValue }
}

public enum NotificationNavigationTarget: Equatable, Hashable, Sendable {
    case conversation(id: String)
    case guestTrip(bookingID: String)
    case hostBooking(bookingID: String)
    case listing(id: String)
}

// MARK: - DTOs

// Privacy-safe in-app notification matching OpenAPI; omits private fields.
public struct NotificationItem: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let userID: String
    public let type: NotificationType
    public let title: String
    public let body: String
    public let referenceType: NotificationReferenceType
    public let referenceID: String
    public let targetRole: NotificationTargetRole?
    public let readAt: String?
    public let createdAt: String

    enum CodingKeys: String, CodingKey {
        case id
        case userID = "user_id"
        case type
        case title
        case body
        case referenceType = "reference_type"
        case referenceID = "reference_id"
        case targetRole = "target_role"
        case readAt = "read_at"
        case createdAt = "created_at"
    }

    public init(
        id: String,
        userID: String,
        type: NotificationType,
        title: String,
        body: String,
        referenceType: NotificationReferenceType,
        referenceID: String,
        targetRole: NotificationTargetRole? = nil,
        readAt: String? = nil,
        createdAt: String
    ) {
        self.id = id
        self.userID = userID
        self.type = type
        self.title = title
        self.body = body
        self.referenceType = referenceType
        self.referenceID = referenceID
        self.targetRole = targetRole
        self.readAt = readAt
        self.createdAt = createdAt
    }

    public var isUnread: Bool { readAt == nil }

    public var navigationTarget: NotificationNavigationTarget {
        switch referenceType {
        case .conversation:
            return .conversation(id: referenceID)
        case .booking:
            switch targetRole {
            case .host:
                return .hostBooking(bookingID: referenceID)
            case .guest:
                return .guestTrip(bookingID: referenceID)
            case nil:
                // Fallback when a cancelled booking was removed or target_role is omitted.
                return type == .bookingRequested
                    ? .hostBooking(bookingID: referenceID)
                    : .guestTrip(bookingID: referenceID)
            }
        case .listing:
            return .listing(id: referenceID)
        }
    }
}

public struct NotificationsListResponse: Codable, Equatable, Hashable, Sendable {
    public let notifications: [NotificationItem]
    public let unreadCount: Int

    enum CodingKeys: String, CodingKey {
        case notifications
        case unreadCount = "unread_count"
    }

    public init(notifications: [NotificationItem], unreadCount: Int) {
        self.notifications = notifications
        self.unreadCount = unreadCount
    }
}

public struct UnreadNotificationCountResponse: Codable, Equatable, Hashable, Sendable {
    public let unreadCount: Int

    enum CodingKeys: String, CodingKey {
        case unreadCount = "unread_count"
    }

    public init(unreadCount: Int) {
        self.unreadCount = unreadCount
    }
}

public struct MarkNotificationReadResponse: Codable, Equatable, Hashable, Sendable {
    public let notification: NotificationItem
    public let unreadCount: Int

    enum CodingKeys: String, CodingKey {
        case notification
        case unreadCount = "unread_count"
    }

    public init(notification: NotificationItem, unreadCount: Int) {
        self.notification = notification
        self.unreadCount = unreadCount
    }
}

public struct MarkAllNotificationsReadResponse: Codable, Equatable, Hashable, Sendable {
    public let markedCount: Int
    public let unreadCount: Int
    public let readAt: String

    enum CodingKeys: String, CodingKey {
        case markedCount = "marked_count"
        case unreadCount = "unread_count"
        case readAt = "read_at"
    }

    public init(markedCount: Int, unreadCount: Int, readAt: String) {
        self.markedCount = markedCount
        self.unreadCount = unreadCount
        self.readAt = readAt
    }
}

// MARK: - Errors

public enum NotificationError: Error, Equatable, Sendable {
    public static let defaultNetworkMessage =
        "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."

    case unauthorized
    case forbidden(String)
    case notFound(String)
    case validation(String)
    case server(String)
    case network(String)
    case invalidResponse

    public var isNetworkError: Bool {
        switch self {
        case .network:
            return true
        case .unauthorized, .forbidden, .notFound, .validation, .server, .invalidResponse:
            return false
        }
    }

    public var isUnauthorized: Bool {
        switch self {
        case .unauthorized:
            return true
        case .forbidden, .notFound, .validation, .server, .network, .invalidResponse:
            return false
        }
    }

    public var isForbidden: Bool {
        switch self {
        case .forbidden:
            return true
        case .unauthorized, .notFound, .validation, .server, .network, .invalidResponse:
            return false
        }
    }

    public var isNotFound: Bool {
        switch self {
        case .notFound:
            return true
        case .unauthorized, .forbidden, .validation, .server, .network, .invalidResponse:
            return false
        }
    }

    public var userMessage: String {
        switch self {
        case .unauthorized:
            return "Please sign in to view your notifications."
        case .forbidden(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty
                ? "You do not have permission to access this notification." : trimmed
        case .notFound(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? "This notification could not be found." : trimmed
        case .validation(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty
                ? "Please check your notification request and try again." : trimmed
        case .server(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty
                ? "Unable to load notifications. Tap Retry to try again." : trimmed
        case .network(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? Self.defaultNetworkMessage : trimmed
        case .invalidResponse:
            return "The API returned an unexpected response. Tap Retry to try again."
        }
    }
}
