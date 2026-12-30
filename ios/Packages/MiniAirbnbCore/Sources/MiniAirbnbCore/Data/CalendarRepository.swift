import Foundation

public protocol CalendarRepository: Sendable {
    func fetchHostListingCalendar(
        listingID: String,
        month: String?
    ) async throws -> HostCalendarMonthResponse
    func blockHostListingDates(
        listingID: String,
        startDate: String,
        endDate: String,
        reason: String?
    ) async throws -> BlockDatesResponse
    func unblockHostListingDates(
        listingID: String,
        startDate: String,
        endDate: String
    ) async throws -> UnblockDatesResponse
}

public final class RemoteCalendarRepository: CalendarRepository, Sendable {
    private let apiClient: APIClient
    private let tokenStore: any TokenStore

    public init(apiClient: APIClient, tokenStore: any TokenStore) {
        self.apiClient = apiClient
        self.tokenStore = tokenStore
    }

    public func fetchHostListingCalendar(
        listingID: String,
        month: String?
    ) async throws -> HostCalendarMonthResponse {
        let token = try requireBearerToken()
        return try await apiClient.fetchHostListingCalendar(
            listingID: listingID,
            month: month,
            bearerToken: token
        )
    }

    public func blockHostListingDates(
        listingID: String,
        startDate: String,
        endDate: String,
        reason: String?
    ) async throws -> BlockDatesResponse {
        let token = try requireBearerToken()
        let payload = BlockDatesPayload(
            startDate: startDate,
            endDate: endDate,
            reason: reason
        )
        return try await apiClient.blockHostListingDates(
            listingID: listingID,
            payload: payload,
            bearerToken: token
        )
    }

    public func unblockHostListingDates(
        listingID: String,
        startDate: String,
        endDate: String
    ) async throws -> UnblockDatesResponse {
        let token = try requireBearerToken()
        return try await apiClient.unblockHostListingDates(
            listingID: listingID,
            startDate: startDate,
            endDate: endDate,
            bearerToken: token
        )
    }

    private func requireBearerToken() throws -> String {
        guard let rawToken = tokenStore.readToken() else {
            throw CalendarError.serverError(
                statusCode: 401,
                code: "UNAUTHORIZED",
                message: "Authentication is required.",
                fieldErrors: [:],
                conflictingDates: []
            )
        }

        let token = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            throw CalendarError.serverError(
                statusCode: 401,
                code: "UNAUTHORIZED",
                message: "Authentication is required.",
                fieldErrors: [:],
                conflictingDates: []
            )
        }

        return token
    }
}
