import Foundation

public protocol HealthRepository: Sendable {
    func fetchHealth() async throws -> HealthStatus
}

public final class RemoteHealthRepository: HealthRepository, Sendable {
    private let apiClient: APIClient

    public init(apiClient: APIClient) {
        self.apiClient = apiClient
    }

    public func fetchHealth() async throws -> HealthStatus {
        try await apiClient.fetchHealth()
    }
}
