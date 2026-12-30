import Foundation

public protocol BookingRepository: Sendable {
    var apiBaseURL: URL { get }
    func resolveMediaURL(path: String?) -> URL?
    func createBookingRequest(_ payload: CreateBookingPayload) async throws -> GuestBookingDetail
    func fetchGuestTrips() async throws -> [GuestBookingSummary]
    func fetchGuestBookingDetail(id: String) async throws -> GuestBookingDetail
    func fetchGuestBookingCancelPreview(id: String) async throws -> CancelBookingPreview
    func cancelGuestBooking(id: String, reason: String?) async throws -> GuestBookingDetail
}

extension BookingRepository {
    public func cancelGuestBooking(id: String) async throws -> GuestBookingDetail {
        try await cancelGuestBooking(id: id, reason: nil)
    }
}

public final class RemoteBookingRepository: BookingRepository, Sendable {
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

    public func createBookingRequest(
        _ payload: CreateBookingPayload
    ) async throws -> GuestBookingDetail {
        let token = try requireBearerToken()
        let response = try await apiClient.createBookingRequest(
            bearerToken: token,
            payload: payload
        )
        return response.booking
    }

    public func fetchGuestTrips() async throws -> [GuestBookingSummary] {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchGuestTrips(bearerToken: token)
        return response.trips
    }

    public func fetchGuestBookingDetail(id: String) async throws -> GuestBookingDetail {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchGuestBookingDetail(bearerToken: token, id: id)
        return response.booking
    }

    public func fetchGuestBookingCancelPreview(id: String) async throws -> CancelBookingPreview {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchGuestBookingCancelPreview(
            bearerToken: token,
            id: id
        )
        return response.preview
    }

    public func cancelGuestBooking(
        id: String,
        reason: String? = nil
    ) async throws -> GuestBookingDetail {
        let token = try requireBearerToken()
        let trimmedReason = reason?.trimmingCharacters(in: .whitespacesAndNewlines)
        let payload = trimmedReason.flatMap { value in
            value.isEmpty ? nil : GuestCancelBookingPayload(cancelReason: value)
        }
        let response = try await apiClient.cancelGuestBooking(
            bearerToken: token,
            id: id,
            payload: payload
        )
        return response.booking
    }

    private func requireBearerToken() throws -> String {
        guard let rawToken = tokenStore.readToken() else {
            throw BookingError.unauthorized
        }

        let token = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            throw BookingError.unauthorized
        }

        return token
    }
}

public protocol HostBookingRepository: Sendable {
    var apiBaseURL: URL { get }
    func resolveMediaURL(path: String?) -> URL?
    func fetchHostBookings(status: BookingStatus?) async throws -> [HostBookingDetail]
    func fetchHostBookingDetail(id: String) async throws -> HostBookingDetail
    func confirmHostBooking(id: String) async throws -> ConfirmHostBookingResponse
    func declineHostBooking(id: String, reason: String?) async throws -> HostBookingDetail
    func cancelHostBooking(id: String, reason: String) async throws -> HostBookingDetail
}

extension HostBookingRepository {
    public func fetchHostBookings() async throws -> [HostBookingDetail] {
        try await fetchHostBookings(status: nil)
    }

    public func declineHostBooking(id: String) async throws -> HostBookingDetail {
        try await declineHostBooking(id: id, reason: nil)
    }
}

public final class RemoteHostBookingRepository: HostBookingRepository, Sendable {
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

    public func fetchHostBookings(
        status: BookingStatus? = nil
    ) async throws -> [HostBookingDetail] {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchHostBookings(
            bearerToken: token,
            status: status
        )
        return response.bookings
    }

    public func fetchHostBookingDetail(id: String) async throws -> HostBookingDetail {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchHostBookingDetail(bearerToken: token, id: id)
        return response.booking
    }

    public func confirmHostBooking(id: String) async throws -> ConfirmHostBookingResponse {
        let token = try requireBearerToken()
        return try await apiClient.confirmHostBooking(bearerToken: token, id: id)
    }

    public func declineHostBooking(
        id: String,
        reason: String? = nil
    ) async throws -> HostBookingDetail {
        let token = try requireBearerToken()
        let trimmedReason = reason?.trimmingCharacters(in: .whitespacesAndNewlines)
        let payload = trimmedReason.flatMap { value in
            value.isEmpty ? nil : DeclineHostBookingPayload(hostDeclineReason: value)
        }
        let response = try await apiClient.declineHostBooking(
            bearerToken: token,
            id: id,
            payload: payload
        )
        return response.booking
    }

    public func cancelHostBooking(
        id: String,
        reason: String
    ) async throws -> HostBookingDetail {
        let token = try requireBearerToken()
        let trimmedReason = reason.trimmingCharacters(in: .whitespacesAndNewlines)
        let payload = HostCancelBookingPayload(cancelReason: trimmedReason)
        let response = try await apiClient.cancelHostBooking(
            bearerToken: token,
            id: id,
            payload: payload
        )
        return response.booking
    }

    private func requireBearerToken() throws -> String {
        guard let rawToken = tokenStore.readToken() else {
            throw BookingError.unauthorized
        }

        let token = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            throw BookingError.unauthorized
        }

        return token
    }
}
