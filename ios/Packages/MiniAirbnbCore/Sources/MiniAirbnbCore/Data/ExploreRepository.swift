import Foundation

public protocol ExploreRepository: Sendable {
    var apiBaseURL: URL { get }
    func resolveMediaURL(path: String?) -> URL?
    func searchListings(query: ListingSearchQuery) async throws -> [PublicListingSummary]
    func fetchListingDetail(
        id: String,
        month: String?
    ) async throws -> PublicListingDetailResponse
    func fetchListingQuote(
        listingID: String,
        checkIn: String,
        checkOut: String,
        guests: Int
    ) async throws -> ListingQuote
}

public final class RemoteExploreRepository: ExploreRepository, Sendable {
    private let apiClient: APIClient
    private let tokenStore: (any TokenStore)?

    public var apiBaseURL: URL { apiClient.baseURL }

    public init(apiClient: APIClient, tokenStore: (any TokenStore)? = nil) {
        self.apiClient = apiClient
        self.tokenStore = tokenStore
    }

    public func resolveMediaURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return apiClient.resolveMediaURL(path: path)
    }

    public func searchListings(query: ListingSearchQuery) async throws -> [PublicListingSummary] {
        let response = try await apiClient.searchPublicListings(
            query: query,
            bearerToken: tokenStore?.readToken()
        )
        return response.listings
    }

    public func fetchListingDetail(
        id: String,
        month: String?
    ) async throws -> PublicListingDetailResponse {
        try await apiClient.fetchPublicListingDetail(
            id: id,
            month: month,
            bearerToken: tokenStore?.readToken()
        )
    }

    public func fetchListingQuote(
        listingID: String,
        checkIn: String,
        checkOut: String,
        guests: Int
    ) async throws -> ListingQuote {
        let response = try await apiClient.fetchListingQuote(
            listingID: listingID,
            checkIn: checkIn,
            checkOut: checkOut,
            guests: guests
        )
        return response.quote
    }
}
