import Foundation

// MARK: - Constraints & Validation

public enum ConversationConstraints {
    public static let maxMessageBodyLength = 2_000
    public static let pollIntervalSeconds = 5
    public static let pollInterval: Duration = .seconds(5)
}

// Mirror backend NUL-byte and length guards so client validation matches server schemas.
public func validateMessageBody(_ raw: String) -> Result<String, ConversationError> {
    if raw.unicodeScalars.contains("\0") {
        let message = "Message body contains invalid characters."
        return .failure(.validation(fieldErrors: ["body": message], message: message))
    }

    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty {
        let message = "Message body cannot be empty."
        return .failure(.validation(fieldErrors: ["body": message], message: message))
    }

    if trimmed.count > ConversationConstraints.maxMessageBodyLength {
        let message =
            "Message body must be at most \(ConversationConstraints.maxMessageBodyLength) characters."
        return .failure(.validation(fieldErrors: ["body": message], message: message))
    }

    return .success(trimmed)
}

// MARK: - Enums

public enum ConversationRole: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case guest
    case host

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .guest:
            return "As Guest"
        case .host:
            return "As Host"
        }
    }
}

// MARK: - DTOs

// Public counterpart profile for conversations; omits private email and phone.
public struct ConversationParticipant: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let fullName: String
    public let avatarURL: String?

    enum CodingKeys: String, CodingKey {
        case id
        case fullName = "full_name"
        case avatarURL = "avatar_url"
    }

    public init(
        id: String,
        fullName: String,
        avatarURL: String? = nil
    ) {
        self.id = id
        self.fullName = fullName
        self.avatarURL = avatarURL
    }
}

public struct ConversationBookingSummary: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let checkIn: String
    public let checkOut: String
    public let status: BookingStatus

    enum CodingKeys: String, CodingKey {
        case id
        case checkIn = "check_in"
        case checkOut = "check_out"
        case status
    }

    public init(
        id: String,
        checkIn: String,
        checkOut: String,
        status: BookingStatus
    ) {
        self.id = id
        self.checkIn = checkIn
        self.checkOut = checkOut
        self.status = status
    }
}

public struct ConversationLastMessage: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let senderID: String
    public let body: String
    public let createdAt: String

    enum CodingKeys: String, CodingKey {
        case id
        case senderID = "sender_id"
        case body
        case createdAt = "created_at"
    }

    public init(
        id: String,
        senderID: String,
        body: String,
        createdAt: String
    ) {
        self.id = id
        self.senderID = senderID
        self.body = body
        self.createdAt = createdAt
    }
}

// Privacy-safe conversation summary; omits full_address, check_in_instructions, email, and phone.
public struct ConversationSummary: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let listingID: String
    public let bookingID: String?
    public let guestID: String
    public let hostID: String
    public let viewerRole: ConversationRole
    public let listing: BookingListingSummary
    public let booking: ConversationBookingSummary?
    public let counterpart: ConversationParticipant
    public let lastMessage: ConversationLastMessage?
    public let unreadCount: Int
    public let lastMessageAt: String?
    public let createdAt: String

    enum CodingKeys: String, CodingKey {
        case id
        case listingID = "listing_id"
        case bookingID = "booking_id"
        case guestID = "guest_id"
        case hostID = "host_id"
        case viewerRole = "viewer_role"
        case listing
        case booking
        case counterpart
        case lastMessage = "last_message"
        case unreadCount = "unread_count"
        case lastMessageAt = "last_message_at"
        case createdAt = "created_at"
    }

    public init(
        id: String,
        listingID: String,
        bookingID: String? = nil,
        guestID: String,
        hostID: String,
        viewerRole: ConversationRole,
        listing: BookingListingSummary,
        booking: ConversationBookingSummary? = nil,
        counterpart: ConversationParticipant,
        lastMessage: ConversationLastMessage? = nil,
        unreadCount: Int = 0,
        lastMessageAt: String? = nil,
        createdAt: String
    ) {
        self.id = id
        self.listingID = listingID
        self.bookingID = bookingID
        self.guestID = guestID
        self.hostID = hostID
        self.viewerRole = viewerRole
        self.listing = listing
        self.booking = booking
        self.counterpart = counterpart
        self.lastMessage = lastMessage
        self.unreadCount = unreadCount
        self.lastMessageAt = lastMessageAt
        self.createdAt = createdAt
    }
}

public struct ConversationMessage: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let conversationID: String
    public let senderID: String
    public let body: String
    public let readAt: String?
    public let createdAt: String

    enum CodingKeys: String, CodingKey {
        case id
        case conversationID = "conversation_id"
        case senderID = "sender_id"
        case body
        case readAt = "read_at"
        case createdAt = "created_at"
    }

    public init(
        id: String,
        conversationID: String,
        senderID: String,
        body: String,
        readAt: String? = nil,
        createdAt: String
    ) {
        self.id = id
        self.conversationID = conversationID
        self.senderID = senderID
        self.body = body
        self.readAt = readAt
        self.createdAt = createdAt
    }
}

// MARK: - Requests & Responses

public struct CreateOrOpenConversationPayload: Codable, Equatable, Hashable, Sendable {
    public let listingID: String?
    public let bookingID: String?

    enum CodingKeys: String, CodingKey {
        case listingID = "listing_id"
        case bookingID = "booking_id"
    }

    public init(listingID: String? = nil, bookingID: String? = nil) {
        self.listingID = listingID
        self.bookingID = bookingID
    }
}

public struct SendConversationMessagePayload: Codable, Equatable, Hashable, Sendable {
    public let body: String

    public init(body: String) {
        self.body = body
    }
}

public struct ConversationResponse: Codable, Equatable, Hashable, Sendable {
    public let conversation: ConversationSummary

    public init(conversation: ConversationSummary) {
        self.conversation = conversation
    }
}

public struct ConversationsListResponse: Codable, Equatable, Hashable, Sendable {
    public let conversations: [ConversationSummary]

    public init(conversations: [ConversationSummary]) {
        self.conversations = conversations
    }
}

public struct ConversationDetailResponse: Codable, Equatable, Hashable, Sendable {
    public let conversation: ConversationSummary
    public let messages: [ConversationMessage]

    public init(conversation: ConversationSummary, messages: [ConversationMessage]) {
        self.conversation = conversation
        self.messages = messages
    }
}

public struct SendConversationMessageResponse: Codable, Equatable, Hashable, Sendable {
    public let message: ConversationMessage
    public let conversation: ConversationSummary

    public init(message: ConversationMessage, conversation: ConversationSummary) {
        self.message = message
        self.conversation = conversation
    }
}

public struct MarkConversationReadResponse: Codable, Equatable, Hashable, Sendable {
    public let conversationID: String
    public let markedCount: Int
    public let readAt: String

    enum CodingKeys: String, CodingKey {
        case conversationID = "conversation_id"
        case markedCount = "marked_count"
        case readAt = "read_at"
    }

    public init(conversationID: String, markedCount: Int, readAt: String) {
        self.conversationID = conversationID
        self.markedCount = markedCount
        self.readAt = readAt
    }
}

// MARK: - Errors

public enum ConversationError: Error, Equatable, Sendable {
    public static let defaultNetworkMessage =
        "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."

    case unauthorized
    case forbidden(String)
    case notFound(String)
    case validation(fieldErrors: [String: String], message: String)
    case api(code: String, message: String)
    case network(String)
    case invalidResponse

    public var displayMessage: String {
        switch self {
        case .unauthorized:
            return "Please sign in to access your messages."
        case .forbidden(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty
                ? "You do not have permission to access this conversation." : trimmed
        case .notFound(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? "This conversation could not be found." : trimmed
        case .validation(let fieldErrors, let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                return trimmed
            }
            if let bodyError = fieldErrors["body"]?.trimmingCharacters(in: .whitespacesAndNewlines),
                !bodyError.isEmpty
            {
                return bodyError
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
            return "Please check your input and try again."
        case .api(_, let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty
                ? "Unable to complete your request. Tap Retry to try again." : trimmed
        case .network(let message):
            let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? Self.defaultNetworkMessage : trimmed
        case .invalidResponse:
            return "The API returned an unexpected response. Tap Retry to try again."
        }
    }

    public var isNetworkError: Bool {
        switch self {
        case .network:
            return true
        case .unauthorized, .forbidden, .notFound, .validation, .api, .invalidResponse:
            return false
        }
    }

    public var isUnauthorized: Bool {
        switch self {
        case .unauthorized:
            return true
        case .forbidden, .notFound, .validation, .api, .network, .invalidResponse:
            return false
        }
    }

    public var isForbidden: Bool {
        switch self {
        case .forbidden:
            return true
        case .unauthorized, .notFound, .validation, .api, .network, .invalidResponse:
            return false
        }
    }

    public var isNotFound: Bool {
        switch self {
        case .notFound:
            return true
        case .unauthorized, .forbidden, .validation, .api, .network, .invalidResponse:
            return false
        }
    }

    public var fieldErrors: [String: String] {
        switch self {
        case .validation(let fieldErrors, _):
            return fieldErrors
        case .unauthorized, .forbidden, .notFound, .api, .network, .invalidResponse:
            return [:]
        }
    }
}
