import Foundation

public protocol TokenStore: Sendable {
    func readToken() -> String?
    func writeToken(_ token: String) throws
    func clearToken() throws
}

// Guarded by NSLock so concurrent repository calls safely read and mutate the token.
public final class InMemoryTokenStore: TokenStore, @unchecked Sendable {
    private let lock = NSLock()
    private var token: String?

    public init(initialToken: String? = nil) {
        self.token = initialToken
    }

    public func readToken() -> String? {
        lock.withLock {
            token
        }
    }

    public func writeToken(_ token: String) throws {
        lock.withLock {
            self.token = token
        }
    }

    public func clearToken() throws {
        lock.withLock {
            self.token = nil
        }
    }
}
