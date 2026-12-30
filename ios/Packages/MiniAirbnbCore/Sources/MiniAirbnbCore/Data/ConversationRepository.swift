import Foundation

public protocol ConversationRepository: Sendable {
    var apiBaseURL: URL { get }
    func resolveMediaURL(path: String?) -> URL?
    func createOrOpenConversation(
        listingID: String?,
        bookingID: String?
    ) async throws -> ConversationSummary
    func fetchConversations() async throws -> [ConversationSummary]
    func fetchConversationDetail(id: String) async throws -> ConversationDetailResponse
    func sendMessage(
        conversationID: String,
        body: String
    ) async throws -> SendConversationMessageResponse
    func markConversationRead(
        conversationID: String
    ) async throws -> MarkConversationReadResponse
}

extension ConversationRepository {
    public func createOrOpenConversation(listingID: String) async throws -> ConversationSummary {
        try await createOrOpenConversation(listingID: listingID, bookingID: nil)
    }

    public func createOrOpenConversation(bookingID: String) async throws -> ConversationSummary {
        try await createOrOpenConversation(listingID: nil, bookingID: bookingID)
    }
}

public final class RemoteConversationRepository: ConversationRepository, Sendable {
    private let apiClient: APIClient
    private let tokenStore: any TokenStore

    public var apiBaseURL: URL { apiClient.baseURL }

    public init(apiClient: APIClient, tokenStore: any TokenStore) {
        self.apiClient = apiClient
        self.tokenStore = tokenStore
    }

    public func resolveMediaURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return apiClient.resolveMediaURL(path: path)
    }

    public func createOrOpenConversation(
        listingID: String?,
        bookingID: String?
    ) async throws -> ConversationSummary {
        let token = try requireBearerToken()
        let normalizedListingID = Self.normalizeIdentifier(listingID)
        let normalizedBookingID = Self.normalizeIdentifier(bookingID)
        guard normalizedListingID != nil || normalizedBookingID != nil else {
            throw ConversationError.validation(
                fieldErrors: [:],
                message: "Either listing_id or booking_id is required."
            )
        }
        let payload = CreateOrOpenConversationPayload(
            listingID: normalizedListingID,
            bookingID: normalizedBookingID
        )
        let response = try await apiClient.createOrOpenConversation(
            bearerToken: token,
            payload: payload
        )
        return response.conversation
    }

    public func fetchConversations() async throws -> [ConversationSummary] {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchConversations(bearerToken: token)
        return response.conversations
    }

    public func fetchConversationDetail(id: String) async throws -> ConversationDetailResponse {
        let token = try requireBearerToken()
        return try await apiClient.fetchConversationDetail(bearerToken: token, id: id)
    }

    public func sendMessage(
        conversationID: String,
        body: String
    ) async throws -> SendConversationMessageResponse {
        let token = try requireBearerToken()
        let payload = SendConversationMessagePayload(body: body)
        return try await apiClient.sendConversationMessage(
            bearerToken: token,
            conversationID: conversationID,
            payload: payload
        )
    }

    public func markConversationRead(
        conversationID: String
    ) async throws -> MarkConversationReadResponse {
        let token = try requireBearerToken()
        return try await apiClient.markConversationRead(
            bearerToken: token,
            conversationID: conversationID
        )
    }

    private func requireBearerToken() throws -> String {
        guard let rawToken = tokenStore.readToken() else {
            throw ConversationError.unauthorized
        }

        let token = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            throw ConversationError.unauthorized
        }

        return token
    }

    private static func normalizeIdentifier(_ rawID: String?) -> String? {
        guard let rawID else {
            return nil
        }
        let trimmed = rawID.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}
