import Foundation

public protocol ProfileRepository: Sendable {
    var apiBaseURL: URL { get }
    func resolveAvatarURL(path: String?) -> URL?
    func fetchProfile() async throws -> AuthUser
    func updateProfile(fullName: String, phone: String?, bio: String?) async throws -> AuthUser
    func updateActiveMode(_ mode: UserMode) async throws -> AuthUser
    func uploadAvatar(_ avatar: AvatarUploadData) async throws -> AuthUser
}

public final class RemoteProfileRepository: ProfileRepository, Sendable {
    private let apiClient: APIClient
    private let tokenStore: any TokenStore

    public var apiBaseURL: URL { apiClient.baseURL }

    public init(apiClient: APIClient, tokenStore: any TokenStore) {
        self.apiClient = apiClient
        self.tokenStore = tokenStore
    }

    public func resolveAvatarURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return apiClient.resolveMediaURL(path: path)
    }

    public func fetchProfile() async throws -> AuthUser {
        let token = try requireBearerToken()
        let response = try await apiClient.fetchProfile(bearerToken: token)
        return response.user
    }

    public func updateProfile(
        fullName: String,
        phone: String?,
        bio: String?
    ) async throws -> AuthUser {
        let token = try requireBearerToken()
        let payload = UpdateProfilePayload(
            fullName: fullName.trimmingCharacters(in: .whitespacesAndNewlines),
            phone: ProfileValidation.normalizeOptionalText(phone),
            bio: ProfileValidation.normalizeOptionalText(bio)
        )
        let response = try await apiClient.updateProfile(payload, bearerToken: token)
        return response.user
    }

    public func updateActiveMode(_ mode: UserMode) async throws -> AuthUser {
        let token = try requireBearerToken()
        let payload = UpdateModePayload(activeMode: mode)
        let response = try await apiClient.updateActiveMode(payload, bearerToken: token)
        return response.user
    }

    public func uploadAvatar(_ avatar: AvatarUploadData) async throws -> AuthUser {
        let token = try requireBearerToken()
        let response = try await apiClient.uploadAvatar(avatar, bearerToken: token)
        return response.user
    }

    private func requireBearerToken() throws -> String {
        guard let rawToken = tokenStore.readToken() else {
            throw AuthError.serverError(
                statusCode: 401,
                code: "UNAUTHORIZED",
                message: "Authentication is required.",
                fieldErrors: [:]
            )
        }

        let token = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            throw AuthError.serverError(
                statusCode: 401,
                code: "UNAUTHORIZED",
                message: "Authentication is required.",
                fieldErrors: [:]
            )
        }

        return token
    }
}
