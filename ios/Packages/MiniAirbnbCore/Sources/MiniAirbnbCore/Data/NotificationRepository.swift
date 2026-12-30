import Foundation

public protocol NotificationRepository: Sendable {
    func fetchNotifications(
        unreadOnly: Bool,
        limit: Int
    ) async throws -> NotificationsListResponse
    func fetchUnreadNotificationCount() async throws -> Int
    func markNotificationRead(id: String) async throws -> MarkNotificationReadResponse
    func markAllNotificationsRead() async throws -> MarkAllNotificationsReadResponse
}

extension NotificationRepository {
    public func fetchNotifications() async throws -> NotificationsListResponse {
        try await fetchNotifications(
            unreadOnly: false,
            limit: NotificationConstraints.defaultLimit
        )
    }

    public func fetchNotifications(unreadOnly: Bool) async throws -> NotificationsListResponse {
        try await fetchNotifications(
            unreadOnly: unreadOnly,
            limit: NotificationConstraints.defaultLimit
        )
    }

    public func fetchNotifications(limit: Int) async throws -> NotificationsListResponse {
        try await fetchNotifications(unreadOnly: false, limit: limit)
    }
}

public final class RemoteNotificationRepository: NotificationRepository, Sendable {
    private let apiClient: APIClient
    private let tokenStore: any TokenStore

    public init(apiClient: APIClient, tokenStore: any TokenStore) {
        self.apiClient = apiClient
        self.tokenStore = tokenStore
    }

    public func fetchNotifications(
        unreadOnly: Bool,
        limit: Int
    ) async throws -> NotificationsListResponse {
        let token = try requireBearerToken()
        return try await apiClient.fetchNotifications(
            token: token,
            unreadOnly: unreadOnly,
            limit: limit
        )
    }

    public func fetchUnreadNotificationCount() async throws -> Int {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchUnreadNotificationCount(token: token)
        return response.unreadCount
    }

    public func markNotificationRead(id: String) async throws -> MarkNotificationReadResponse {
        let token = try requireBearerToken()
        return try await apiClient.markNotificationRead(token: token, id: id)
    }

    public func markAllNotificationsRead() async throws -> MarkAllNotificationsReadResponse {
        let token = try requireBearerToken()
        return try await apiClient.markAllNotificationsRead(token: token)
    }

    private func requireBearerToken() throws -> String {
        guard let rawToken = tokenStore.readToken() else {
            throw NotificationError.unauthorized
        }

        let token = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            throw NotificationError.unauthorized
        }

        return token
    }
}
