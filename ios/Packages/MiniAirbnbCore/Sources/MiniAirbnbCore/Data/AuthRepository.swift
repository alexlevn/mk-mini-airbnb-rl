import Foundation

public protocol AuthRepository: Sendable {
    func restoreSession() async throws -> AuthUser?
    func register(fullName: String, email: String, password: String) async throws -> AuthUser
    func login(email: String, password: String) async throws -> AuthUser
    func logout() async throws
    func forgotPassword(email: String) async throws -> String
    func resetPassword(token: String, newPassword: String) async throws -> String
}

public final class RemoteAuthRepository: AuthRepository, Sendable {
    private let apiClient: APIClient
    private let tokenStore: any TokenStore

    public init(apiClient: APIClient, tokenStore: any TokenStore) {
        self.apiClient = apiClient
        self.tokenStore = tokenStore
    }

    public func restoreSession() async throws -> AuthUser? {
        guard let rawToken = tokenStore.readToken() else {
            return nil
        }

        let token = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            try? tokenStore.clearToken()
            return nil
        }

        do {
            let response = try await apiClient.fetchMe(bearerToken: token)
            return response.user
        } catch AuthError.serverError(401, _, _, _) {
            try? tokenStore.clearToken()
            return nil
        }
    }

    public func register(fullName: String, email: String, password: String) async throws -> AuthUser
    {
        let payload = RegisterPayload(
            email: email.trimmingCharacters(in: .whitespacesAndNewlines),
            password: password,
            fullName: fullName.trimmingCharacters(in: .whitespacesAndNewlines)
        )
        let response = try await apiClient.register(payload)
        try tokenStore.writeToken(response.token)
        return response.user
    }

    public func login(email: String, password: String) async throws -> AuthUser {
        let payload = LoginPayload(
            email: email.trimmingCharacters(in: .whitespacesAndNewlines),
            password: password
        )
        let response = try await apiClient.login(payload)
        try tokenStore.writeToken(response.token)
        return response.user
    }

    public func logout() async throws {
        guard let rawToken = tokenStore.readToken() else {
            return
        }

        let token = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            try? tokenStore.clearToken()
            return
        }

        do {
            _ = try await apiClient.logout(bearerToken: token)
            try tokenStore.clearToken()
        } catch AuthError.serverError(401, _, _, _) {
            // Session is already invalid on the server, so clearing locally completes sign-out.
            try? tokenStore.clearToken()
        }
    }

    public func forgotPassword(email: String) async throws -> String {
        let payload = ForgotPasswordPayload(
            email: email.trimmingCharacters(in: .whitespacesAndNewlines)
        )
        let response = try await apiClient.forgotPassword(payload)
        return response.message
    }

    public func resetPassword(token: String, newPassword: String) async throws -> String {
        let payload = ResetPasswordPayload(
            token: token.trimmingCharacters(in: .whitespacesAndNewlines),
            newPassword: newPassword
        )
        let response = try await apiClient.resetPassword(payload)
        return response.message
    }
}
