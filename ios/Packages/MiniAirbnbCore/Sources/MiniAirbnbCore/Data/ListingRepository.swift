import Foundation

public protocol ListingRepository: Sendable {
    var apiBaseURL: URL { get }
    func resolvePhotoURL(path: String?) -> URL?
    func fetchHostListings() async throws -> [HostListing]
    func fetchHostListing(id: String) async throws -> HostListing
    func createHostListing(_ payload: CreateHostListingPayload) async throws -> HostListing
    func updateHostListing(
        id: String,
        payload: UpdateHostListingPayload
    ) async throws -> HostListing
    func updateHostListingStatus(
        id: String,
        status: HostMutableListingStatus
    ) async throws -> HostListing
    func uploadListingPhoto(
        listingID: String,
        photo: ListingPhotoUploadData
    ) async throws -> ListingPhotoCreatedResponse
    func reorderListingPhotos(
        listingID: String,
        photoIDs: [String]
    ) async throws -> HostListing
    func setListingCoverPhoto(
        listingID: String,
        photoID: String
    ) async throws -> HostListing
    func deleteListingPhoto(
        listingID: String,
        photoID: String
    ) async throws -> HostListing
    func fetchPublicListings() async throws -> [PublicListingSummary]
}

public final class RemoteListingRepository: ListingRepository, Sendable {
    private let apiClient: APIClient
    private let tokenStore: any TokenStore

    public var apiBaseURL: URL { apiClient.baseURL }

    public init(apiClient: APIClient, tokenStore: any TokenStore) {
        self.apiClient = apiClient
        self.tokenStore = tokenStore
    }

    public func resolvePhotoURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return apiClient.resolveMediaURL(path: path)
    }

    public func fetchHostListings() async throws -> [HostListing] {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchHostListings(bearerToken: token)
        return response.listings
    }

    public func fetchHostListing(id: String) async throws -> HostListing {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchHostListing(id: id, bearerToken: token)
        return response.listing
    }

    public func createHostListing(_ payload: CreateHostListingPayload) async throws -> HostListing {
        let token = try requireBearerToken()
        let response = try await apiClient.createHostListing(payload, bearerToken: token)
        return response.listing
    }

    public func updateHostListing(
        id: String,
        payload: UpdateHostListingPayload
    ) async throws -> HostListing {
        let token = try requireBearerToken()
        let response = try await apiClient.updateHostListing(
            id: id,
            payload: payload,
            bearerToken: token
        )
        return response.listing
    }

    public func updateHostListingStatus(
        id: String,
        status: HostMutableListingStatus
    ) async throws -> HostListing {
        let token = try requireBearerToken()
        let response = try await apiClient.updateHostListingStatus(
            id: id,
            payload: UpdateListingStatusPayload(status: status),
            bearerToken: token
        )
        return response.listing
    }

    public func uploadListingPhoto(
        listingID: String,
        photo: ListingPhotoUploadData
    ) async throws -> ListingPhotoCreatedResponse {
        let token = try requireBearerToken()
        return try await apiClient.uploadListingPhoto(
            listingID: listingID,
            photo: photo,
            bearerToken: token
        )
    }

    public func reorderListingPhotos(
        listingID: String,
        photoIDs: [String]
    ) async throws -> HostListing {
        let token = try requireBearerToken()
        let response = try await apiClient.reorderListingPhotos(
            listingID: listingID,
            payload: ReorderListingPhotosPayload(photoIDs: photoIDs),
            bearerToken: token
        )
        return response.listing
    }

    public func setListingCoverPhoto(
        listingID: String,
        photoID: String
    ) async throws -> HostListing {
        let token = try requireBearerToken()
        let response = try await apiClient.setListingCoverPhoto(
            listingID: listingID,
            photoID: photoID,
            bearerToken: token
        )
        return response.listing
    }

    public func deleteListingPhoto(
        listingID: String,
        photoID: String
    ) async throws -> HostListing {
        let token = try requireBearerToken()
        let response = try await apiClient.deleteListingPhoto(
            listingID: listingID,
            photoID: photoID,
            bearerToken: token
        )
        return response.listing
    }

    public func fetchPublicListings() async throws -> [PublicListingSummary] {
        let response = try await apiClient.fetchPublicListings()
        return response.listings
    }

    private func requireBearerToken() throws -> String {
        guard let rawToken = tokenStore.readToken() else {
            throw ListingError.serverError(
                statusCode: 401,
                code: "UNAUTHORIZED",
                message: "Authentication is required.",
                fieldErrors: [:],
                missingFields: []
            )
        }

        let token = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            throw ListingError.serverError(
                statusCode: 401,
                code: "UNAUTHORIZED",
                message: "Authentication is required.",
                fieldErrors: [:],
                missingFields: []
            )
        }

        return token
    }
}
