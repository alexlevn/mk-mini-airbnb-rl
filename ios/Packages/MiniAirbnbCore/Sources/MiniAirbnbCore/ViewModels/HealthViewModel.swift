import Foundation
import Observation

public enum HealthViewState: Equatable, Sendable {
    case loading
    case connected(HealthStatus)
    case failed(AppError)
}

@MainActor
@Observable
public final class HealthViewModel {
    public private(set) var state: HealthViewState = .loading
    public private(set) var isRefreshing = false

    private let repository: any HealthRepository

    public init(repository: any HealthRepository) {
        self.repository = repository
    }

    public func load() async {
        guard !isRefreshing else {
            return
        }
        await performFetch()
    }

    public func onRetry() async {
        guard !isRefreshing else {
            return
        }
        await performFetch()
    }

    private func performFetch() async {
        isRefreshing = true
        state = .loading
        defer { isRefreshing = false }

        do {
            let health = try await repository.fetchHealth()
            state = .connected(health)
        } catch is CancellationError {
            // Cancellation happens when the view disappears or a retry supersedes an old task.
            return
        } catch let error as AppError {
            state = .failed(error)
        } catch {
            state = .failed(.networkUnavailable)
        }
    }
}
