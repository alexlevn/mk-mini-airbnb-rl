import Foundation

public protocol FavoriteRepository: Sendable {
    func resolveMediaURL(path: String?) -> URL?
    func fetchFavorites() async throws -> [FavoriteItem]
    func addFavorite(listingID: String) async throws -> AddFavoriteResponse
    func removeFavorite(listingID: String) async throws -> RemoveFavoriteResponse
}

public final class RemoteFavoriteRepository: FavoriteRepository, Sendable {
    private let apiClient: APIClient
    private let tokenStore: any TokenStore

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

    public func fetchFavorites() async throws -> [FavoriteItem] {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchFavorites(token: token)
        return response.favorites
    }

    public func addFavorite(listingID: String) async throws -> AddFavoriteResponse {
        let token = try requireBearerToken()
        return try await apiClient.addFavorite(token: token, listingID: listingID)
    }

    public func removeFavorite(listingID: String) async throws -> RemoveFavoriteResponse {
        let token = try requireBearerToken()
        return try await apiClient.removeFavorite(token: token, listingID: listingID)
    }

    private func requireBearerToken() throws -> String {
        guard let rawToken = tokenStore.readToken() else {
            throw FavoriteError.unauthorized
        }

        let token = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            throw FavoriteError.unauthorized
        }

        return token
    }
}
