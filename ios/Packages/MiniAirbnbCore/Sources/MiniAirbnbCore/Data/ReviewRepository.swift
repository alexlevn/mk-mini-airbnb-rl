import Foundation

public protocol ReviewRepository: Sendable {
    func resolveMediaURL(path: String?) -> URL?
    func createBookingReview(
        bookingID: String,
        payload: CreateBookingReviewPayload
    ) async throws -> CreateBookingReviewResponse
    func replyToReview(
        reviewID: String,
        payload: ReplyToReviewPayload
    ) async throws -> ReplyToReviewResponse
    func fetchHostReviews(listingID: String?) async throws -> [HostReviewItem]
}

extension ReviewRepository {
    public func fetchHostReviews() async throws -> [HostReviewItem] {
        try await fetchHostReviews(listingID: nil)
    }
}

public final class RemoteReviewRepository: ReviewRepository, Sendable {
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

    public func createBookingReview(
        bookingID: String,
        payload: CreateBookingReviewPayload
    ) async throws -> CreateBookingReviewResponse {
        let token = try requireBearerToken()
        return try await apiClient.createBookingReview(
            token: token,
            bookingID: bookingID,
            payload: payload
        )
    }

    public func replyToReview(
        reviewID: String,
        payload: ReplyToReviewPayload
    ) async throws -> ReplyToReviewResponse {
        let token = try requireBearerToken()
        return try await apiClient.replyToReview(
            token: token,
            reviewID: reviewID,
            payload: payload
        )
    }

    public func fetchHostReviews(listingID: String?) async throws -> [HostReviewItem] {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchHostReviews(
            token: token,
            listingID: listingID
        )
        return response.reviews
    }

    private func requireBearerToken() throws -> String {
        guard let rawToken = tokenStore.readToken() else {
            throw ReviewError.unauthorized
        }

        let token = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            throw ReviewError.unauthorized
        }

        return token
    }
}
