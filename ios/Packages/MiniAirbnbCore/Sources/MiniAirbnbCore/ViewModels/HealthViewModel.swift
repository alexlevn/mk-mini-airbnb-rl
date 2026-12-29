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
    // Monotonic token prevents a cancelled/slow request from overwriting a newer retry.
    private var latestRequestID = 0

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
        await performFetch()
    }

    private func performFetch() async {
        latestRequestID += 1
        let requestID = latestRequestID
        isRefreshing = true
        state = .loading

        defer {
            if latestRequestID == requestID {
                isRefreshing = false
            }
        }

        do {
            let health = try await repository.fetchHealth()
            guard latestRequestID == requestID else {
                return
            }
            state = .connected(health)
        } catch is CancellationError {
            // Cancellation happens when the view disappears or a retry supersedes an old task.
            return
        } catch let error as AppError {
            guard latestRequestID == requestID else {
                return
            }
            state = .failed(error)
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            state = .failed(.networkUnavailable)
        }
    }
}
