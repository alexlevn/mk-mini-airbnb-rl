import Foundation
import MiniAirbnbCore
import Testing

private let profileSampleUser = AuthUser(
    id: "550e8400-e29b-41d4-a716-446655440000",
    email: "guest@example.com",
    fullName: "Alex Rivera",
    phone: "+1-555-0100",
    avatarURL: "/uploads/avatars/initial.png",
    bio: "Weekend traveler",
    activeMode: .guest,
    role: .user,
    createdAt: "2026-12-29T12:00:00.000Z"
)

private let profileSampleUserJSON = """
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "email": "guest@example.com",
      "full_name": "Alex Rivera",
      "phone": "+1-555-0100",
      "avatar_url": "/uploads/avatars/initial.png",
      "bio": "Weekend traveler",
      "active_mode": "guest",
      "role": "user",
      "created_at": "2026-12-29T12:00:00.000Z"
    }
    """

private let samplePNGBytes = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])

private func makeProfileHTTPResponse(url: URL, statusCode: Int) throws -> HTTPURLResponse {
    try #require(
        HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )
    )
}

private actor FakeProfileRepository: ProfileRepository {
    nonisolated let apiBaseURL: URL

    var fetchResponses: [Result<AuthUser, Error>] = []
    var updateProfileResponses: [Result<AuthUser, Error>] = []
    var updateModeResponses: [Result<AuthUser, Error>] = []
    var uploadAvatarResponses: [Result<AuthUser, Error>] = []

    private(set) var fetchCount = 0
    private(set) var updateProfileCount = 0
    private(set) var updateModeCount = 0
    private(set) var uploadAvatarCount = 0
    private(set) var lastUpdatedFields: (fullName: String, phone: String?, bio: String?)?
    private(set) var lastRequestedMode: UserMode?
    private(set) var lastUploadedAvatar: AvatarUploadData?
    private var fetchGate: CheckedContinuation<Void, Never>?
    private var suspendNextFetch = false
    private var fetchResumed = false

    init(apiBaseURL: URL) {
        self.apiBaseURL = apiBaseURL
    }

    func suspendNextFetchCall() {
        suspendNextFetch = true
        fetchResumed = false
    }

    func resumeSuspendedFetch() {
        fetchResumed = true
        fetchGate?.resume()
        fetchGate = nil
    }

    nonisolated func resolveAvatarURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return APIClient(baseURL: apiBaseURL).resolveMediaURL(path: path)
    }

    func setFetchResponses(_ responses: [Result<AuthUser, Error>]) {
        fetchResponses = responses
    }

    func setUpdateProfileResponses(_ responses: [Result<AuthUser, Error>]) {
        updateProfileResponses = responses
    }

    func setUpdateModeResponses(_ responses: [Result<AuthUser, Error>]) {
        updateModeResponses = responses
    }

    func setUploadAvatarResponses(_ responses: [Result<AuthUser, Error>]) {
        uploadAvatarResponses = responses
    }

    func fetchProfile() async throws -> AuthUser {
        fetchCount += 1
        if suspendNextFetch {
            suspendNextFetch = false
            if !fetchResumed {
                await withCheckedContinuation { continuation in
                    fetchGate = continuation
                }
            }
        }
        guard !fetchResponses.isEmpty else {
            throw AuthError.networkUnavailable
        }
        return try fetchResponses.removeFirst().get()
    }

    func updateProfile(fullName: String, phone: String?, bio: String?) async throws -> AuthUser {
        updateProfileCount += 1
        lastUpdatedFields = (fullName: fullName, phone: phone, bio: bio)
        guard !updateProfileResponses.isEmpty else {
            throw AuthError.networkUnavailable
        }
        return try updateProfileResponses.removeFirst().get()
    }

    func updateActiveMode(_ mode: UserMode) async throws -> AuthUser {
        updateModeCount += 1
        lastRequestedMode = mode
        guard !updateModeResponses.isEmpty else {
            throw AuthError.networkUnavailable
        }
        return try updateModeResponses.removeFirst().get()
    }

    func uploadAvatar(_ avatar: AvatarUploadData) async throws -> AuthUser {
        uploadAvatarCount += 1
        lastUploadedAvatar = avatar
        guard !uploadAvatarResponses.isEmpty else {
            throw AuthError.networkUnavailable
        }
        return try uploadAvatarResponses.removeFirst().get()
    }
}

private actor MinimalAuthRepository: AuthRepository {
    let initialUser: AuthUser

    init(initialUser: AuthUser) {
        self.initialUser = initialUser
    }

    func restoreSession() async throws -> AuthUser? { initialUser }

    func register(fullName: String, email: String, password: String) async throws -> AuthUser {
        initialUser
    }

    func login(email: String, password: String) async throws -> AuthUser { initialUser }

    func logout() async throws {}

    func forgotPassword(email: String) async throws -> String { "" }

    func resetPassword(token: String, newPassword: String) async throws -> String { "" }
}

@Suite("ProfileModels & APIClient Profile")
struct ProfileAPIClientTests {
    @Test("UpdateProfilePayload encodes snake_case keys and explicit JSON null when clearing")
    func encodesUpdateProfilePayloadWithExplicitNulls() throws {
        let clearedPayload = UpdateProfilePayload(
            fullName: "Alex Rivera",
            phone: nil,
            bio: nil
        )
        let encoded = try JSONEncoder().encode(clearedPayload)
        let jsonObject = try #require(
            JSONSerialization.jsonObject(with: encoded) as? [String: Any]
        )

        #expect(jsonObject["full_name"] as? String == "Alex Rivera")
        #expect(jsonObject.keys.contains("phone"))
        #expect(jsonObject.keys.contains("bio"))
        #expect(jsonObject["phone"] is NSNull)
        #expect(jsonObject["bio"] is NSNull)

        let decoded = try JSONDecoder().decode(UpdateProfilePayload.self, from: encoded)
        #expect(decoded == clearedPayload)

        let populatedPayload = UpdateProfilePayload(
            fullName: "Taylor Kim",
            phone: "+1-555-0199",
            bio: "Super host"
        )
        let populatedData = try JSONEncoder().encode(populatedPayload)
        let populatedObject = try #require(
            JSONSerialization.jsonObject(with: populatedData) as? [String: Any]
        )
        #expect(populatedObject["full_name"] as? String == "Taylor Kim")
        #expect(populatedObject["phone"] as? String == "+1-555-0199")
        #expect(populatedObject["bio"] as? String == "Super host")
    }

    @Test("UpdateModePayload encodes and decodes active_mode")
    func encodesUpdateModePayload() throws {
        let payload = UpdateModePayload(activeMode: .host)
        let encoded = try JSONEncoder().encode(payload)
        let jsonObject = try #require(
            JSONSerialization.jsonObject(with: encoded) as? [String: String]
        )

        #expect(jsonObject["active_mode"] == "host")
        let decoded = try JSONDecoder().decode(UpdateModePayload.self, from: encoded)
        #expect(decoded == payload)
    }

    @Test("APIClient profile endpoints attach Bearer header, disable cookies, and send multipart")
    func profileRequestsSendExpectedHeadersAndBodies() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let userEnvelope = """
            { "user": \(profileSampleUserJSON) }
            """

        let client = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer token-xyz")
            #expect(request.httpShouldHandleCookies == false)

            switch (request.httpMethod, url.path) {
            case ("GET", "/api/v1/profile"):
                return (
                    Data(userEnvelope.utf8),
                    try makeProfileHTTPResponse(url: url, statusCode: 200)
                )

            case ("PATCH", "/api/v1/profile"):
                let body = try #require(request.httpBody)
                let object = try #require(
                    JSONSerialization.jsonObject(with: body) as? [String: Any]
                )
                #expect(object["full_name"] as? String == "Alex Updated")
                #expect(object["phone"] is NSNull)
                #expect(object["bio"] as? String == "New bio")
                return (
                    Data(userEnvelope.utf8),
                    try makeProfileHTTPResponse(url: url, statusCode: 200)
                )

            case ("PATCH", "/api/v1/profile/mode"):
                let body = try #require(request.httpBody)
                let object = try #require(
                    JSONSerialization.jsonObject(with: body) as? [String: String]
                )
                #expect(object["active_mode"] == "host")
                return (
                    Data(userEnvelope.utf8),
                    try makeProfileHTTPResponse(url: url, statusCode: 200)
                )

            case ("POST", "/api/v1/profile/avatar"):
                let contentType = try #require(request.value(forHTTPHeaderField: "Content-Type"))
                #expect(contentType.hasPrefix("multipart/form-data; boundary="))
                let boundary = String(
                    contentType.dropFirst("multipart/form-data; boundary=".count)
                )
                #expect(!boundary.isEmpty)

                let body = try #require(request.httpBody)
                let bodyText = String(decoding: body, as: UTF8.self)
                #expect(bodyText.contains("--\(boundary)\r\n"))
                #expect(
                    bodyText.contains(
                        "Content-Disposition: form-data; name=\"avatar\"; filename=\"portrait.png\"\r\n"
                    )
                )
                #expect(bodyText.contains("Content-Type: image/png\r\n\r\n"))
                #expect(body.range(of: samplePNGBytes) != nil)
                #expect(bodyText.hasSuffix("\r\n--\(boundary)--\r\n"))

                return (
                    Data(userEnvelope.utf8),
                    try makeProfileHTTPResponse(url: url, statusCode: 200)
                )

            default:
                Issue.record("Unexpected request: \(request.httpMethod ?? "") \(url.path)")
                throw AuthError.invalidResponse
            }
        }

        let fetched = try await client.fetchProfile(bearerToken: "token-xyz")
        #expect(fetched.user == profileSampleUser)

        let updated = try await client.updateProfile(
            UpdateProfilePayload(fullName: "Alex Updated", phone: nil, bio: "New bio"),
            bearerToken: "token-xyz"
        )
        #expect(updated.user == profileSampleUser)

        let switched = try await client.updateActiveMode(
            UpdateModePayload(activeMode: .host),
            bearerToken: "token-xyz"
        )
        #expect(switched.user == profileSampleUser)

        let uploaded = try await client.uploadAvatar(
            AvatarUploadData(
                data: samplePNGBytes,
                filename: "portrait.png",
                mimeType: "image/png"
            ),
            bearerToken: "token-xyz"
        )
        #expect(uploaded.user == profileSampleUser)
    }

    @Test("resolveAvatarURL resolves relative upload paths and rejects unsafe paths")
    func resolvesSafeRelativeAvatarPathsOnly() throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let client = APIClient(baseURL: baseURL)
        let repository = RemoteProfileRepository(
            apiClient: client,
            tokenStore: InMemoryTokenStore(initialToken: "tok")
        )

        #expect(
            repository.resolveAvatarURL(
                path: "/uploads/avatars/550e8400-e29b-41d4-a716-446655440000.png"
            )?.absoluteString
                == "http://127.0.0.1:23313/uploads/avatars/550e8400-e29b-41d4-a716-446655440000.png"
        )
        #expect(repository.resolveAvatarURL(path: nil) == nil)
        #expect(repository.resolveAvatarURL(path: "") == nil)
        #expect(repository.resolveAvatarURL(path: "../etc/passwd") == nil)
        #expect(repository.resolveAvatarURL(path: "/uploads/../secrets.png") == nil)
        #expect(repository.resolveAvatarURL(path: "https://evil.example/avatar.png") == nil)
        #expect(repository.resolveAvatarURL(path: "//evil.example/avatar.png") == nil)
        #expect(repository.resolveAvatarURL(path: "/other/avatars/pic.png") == nil)
    }

    @Test("RemoteProfileRepository throws 401 UNAUTHORIZED when bearer token is missing")
    func remoteRepositoryRequiresBearerToken() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let client = APIClient(baseURL: baseURL) { _ in
            Issue.record("Missing token must not trigger a network request")
            throw AuthError.networkUnavailable
        }
        let repository = RemoteProfileRepository(
            apiClient: client,
            tokenStore: InMemoryTokenStore(initialToken: nil)
        )

        await #expect(
            throws: AuthError.serverError(
                statusCode: 401,
                code: "UNAUTHORIZED",
                message: "Authentication is required.",
                fieldErrors: [:]
            )
        ) {
            _ = try await repository.fetchProfile()
        }

        await #expect(
            throws: AuthError.serverError(
                statusCode: 401,
                code: "UNAUTHORIZED",
                message: "Authentication is required.",
                fieldErrors: [:]
            )
        ) {
            _ = try await repository.updateActiveMode(.host)
        }
    }

    @Test("RemoteProfileRepository trims fullName and normalizes empty phone/bio to nil")
    func remoteRepositoryNormalizesUpdateProfileInput() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let envelope = """
            { "user": \(profileSampleUserJSON) }
            """
        let client = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            let body = try #require(request.httpBody)
            let json = try #require(
                JSONSerialization.jsonObject(with: body) as? [String: Any]
            )
            #expect(json["full_name"] as? String == "Alex Rivera")
            #expect(json["phone"] is NSNull)
            #expect(json["bio"] is NSNull)
            return (Data(envelope.utf8), try makeProfileHTTPResponse(url: url, statusCode: 200))
        }
        let repository = RemoteProfileRepository(
            apiClient: client,
            tokenStore: InMemoryTokenStore(initialToken: "live-token")
        )

        let updated = try await repository.updateProfile(
            fullName: "  Alex Rivera  ",
            phone: "   ",
            bio: "\n "
        )
        #expect(updated == profileSampleUser)
    }
}

@Suite("ProfileViewModel & AuthViewModel Sync")
struct ProfileViewModelTests {
    @Test("saveProfile validates fields client-side, maps server 400 field errors, and succeeds")
    @MainActor
    func saveProfileValidationAndSuccess() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeProfileRepository(apiBaseURL: baseURL)
        let savedUser = AuthUser(
            id: profileSampleUser.id,
            email: profileSampleUser.email,
            fullName: "Jordan Lee",
            phone: nil,
            avatarURL: profileSampleUser.avatarURL,
            bio: "Updated bio",
            activeMode: .guest,
            role: .user,
            createdAt: profileSampleUser.createdAt
        )
        await repository.setUpdateProfileResponses([
            .failure(
                AuthError.serverError(
                    statusCode: 400,
                    code: "VALIDATION_ERROR",
                    message: "Validation failed.",
                    fieldErrors: ["phone": "Phone must be at most 30 characters."]
                )
            ),
            .success(savedUser),
        ])

        var syncedUsers: [AuthUser] = []
        let viewModel = ProfileViewModel(
            initialUser: profileSampleUser,
            repository: repository,
            onUserUpdated: { syncedUsers.append($0) }
        )

        await viewModel.saveProfile(
            fullName: "   ",
            phone: String(repeating: "9", count: 31),
            bio: String(repeating: "a", count: 501)
        )
        #expect(viewModel.fieldErrors[ProfileFieldKey.fullName] != nil)
        #expect(viewModel.fieldErrors[ProfileFieldKey.phone] != nil)
        #expect(viewModel.fieldErrors[ProfileFieldKey.bio] != nil)
        #expect(await repository.updateProfileCount == 0)

        viewModel.clearFieldError(for: ProfileFieldKey.phone)
        #expect(viewModel.fieldErrors[ProfileFieldKey.phone] == nil)

        await viewModel.saveProfile(fullName: "Jordan Lee", phone: "+1-555-0100", bio: "Hi")
        #expect(
            viewModel.fieldErrors[ProfileFieldKey.phone]
                == "Phone must be at most 30 characters."
        )
        #expect(viewModel.bannerError == nil)

        await viewModel.saveProfile(fullName: "Jordan Lee", phone: "", bio: "Updated bio")
        #expect(viewModel.user == savedUser)
        #expect(viewModel.fieldErrors.isEmpty)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.infoMessage == "Profile updated.")
        #expect(syncedUsers == [savedUser])
        #expect(await repository.updateProfileCount == 2)
    }

    @Test("uploadAvatar rejects empty/oversized/invalid MIME, handles server 400, and updates URL")
    @MainActor
    func uploadAvatarValidationAndSuccess() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeProfileRepository(apiBaseURL: baseURL)
        let uploadedUser = AuthUser(
            id: profileSampleUser.id,
            email: profileSampleUser.email,
            fullName: profileSampleUser.fullName,
            phone: profileSampleUser.phone,
            avatarURL: "/uploads/avatars/fresh-uuid.png",
            bio: profileSampleUser.bio,
            activeMode: profileSampleUser.activeMode,
            role: profileSampleUser.role,
            createdAt: profileSampleUser.createdAt
        )
        await repository.setUploadAvatarResponses([
            .failure(
                AuthError.serverError(
                    statusCode: 400,
                    code: "INVALID_FILE_TYPE",
                    message: "Only JPEG, PNG, and WebP images are supported.",
                    fieldErrors: [:]
                )
            ),
            .success(uploadedUser),
        ])

        let viewModel = ProfileViewModel(initialUser: profileSampleUser, repository: repository)

        await viewModel.uploadAvatar(
            AvatarUploadData(data: Data(), filename: "empty.png", mimeType: "image/png")
        )
        #expect(viewModel.fieldErrors[ProfileFieldKey.avatar] == "Avatar image file is required.")

        await viewModel.uploadAvatar(
            AvatarUploadData(
                data: Data(repeating: 0xFF, count: ProfileValidation.maxAvatarBytes + 1),
                filename: "huge.jpg",
                mimeType: "image/jpeg"
            )
        )
        #expect(
            viewModel.fieldErrors[ProfileFieldKey.avatar] == "Image file must be at most 5 MB."
        )

        await viewModel.uploadAvatar(
            AvatarUploadData(
                data: Data("not-an-image".utf8),
                filename: "doc.pdf",
                mimeType: "application/pdf"
            )
        )
        #expect(
            viewModel.fieldErrors[ProfileFieldKey.avatar]
                == "Only JPEG, PNG, and WebP images are supported."
        )
        #expect(await repository.uploadAvatarCount == 0)

        let forgedAvatar = AvatarUploadData(
            data: Data("not-real-png".utf8),
            filename: "forged.png",
            mimeType: "image/png"
        )
        await viewModel.uploadAvatar(forgedAvatar)
        #expect(
            viewModel.fieldErrors[ProfileFieldKey.avatar]
                == "Only JPEG, PNG, and WebP images are supported."
        )
        #expect(viewModel.bannerError == nil)

        let validAvatar = AvatarUploadData(
            data: samplePNGBytes,
            filename: "portrait.png",
            mimeType: "image/png"
        )
        await viewModel.uploadAvatar(validAvatar)
        #expect(viewModel.user == uploadedUser)
        #expect(
            viewModel.resolvedAvatarURL?.absoluteString
                == "http://127.0.0.1:23313/uploads/avatars/fresh-uuid.png"
        )
        #expect(viewModel.infoMessage == "Avatar updated.")
        #expect(viewModel.fieldErrors.isEmpty)
        #expect(await repository.uploadAvatarCount == 2)
    }

    @Test("switchMode toggles guest and host while preserving all other AuthUser fields")
    @MainActor
    func switchModePreservesProfileFields() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeProfileRepository(apiBaseURL: baseURL)
        let hostUser = AuthUser(
            id: profileSampleUser.id,
            email: profileSampleUser.email,
            fullName: profileSampleUser.fullName,
            phone: profileSampleUser.phone,
            avatarURL: profileSampleUser.avatarURL,
            bio: profileSampleUser.bio,
            activeMode: .host,
            role: profileSampleUser.role,
            createdAt: profileSampleUser.createdAt
        )
        await repository.setUpdateModeResponses([
            .success(hostUser),
            .success(profileSampleUser),
        ])

        let authViewModel = AuthViewModel(
            repository: MinimalAuthRepository(initialUser: profileSampleUser)
        )
        await authViewModel.restoreSession()
        #expect(authViewModel.state == .authenticated(profileSampleUser))

        let viewModel = ProfileViewModel(
            initialUser: profileSampleUser,
            repository: repository,
            onUserUpdated: { authViewModel.updateAuthenticatedUser($0) }
        )

        // Switching to the already-active mode is a no-op.
        await viewModel.switchMode(to: .guest)
        #expect(await repository.updateModeCount == 0)

        await viewModel.switchMode(to: .host)
        #expect(viewModel.user == hostUser)
        #expect(viewModel.user.fullName == profileSampleUser.fullName)
        #expect(viewModel.user.phone == profileSampleUser.phone)
        #expect(viewModel.user.bio == profileSampleUser.bio)
        #expect(viewModel.user.avatarURL == profileSampleUser.avatarURL)
        #expect(authViewModel.state == .authenticated(hostUser))

        await viewModel.switchMode(to: .guest)
        #expect(viewModel.user == profileSampleUser)
        #expect(authViewModel.state == .authenticated(profileSampleUser))
        #expect(await repository.updateModeCount == 2)
    }

    @Test("403 FORBIDDEN surfaces bannerError without retrying and network errors recover on retry")
    @MainActor
    func handlesForbiddenAndNetworkRetry() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeProfileRepository(apiBaseURL: baseURL)
        let hostUser = AuthUser(
            id: profileSampleUser.id,
            email: profileSampleUser.email,
            fullName: profileSampleUser.fullName,
            phone: profileSampleUser.phone,
            avatarURL: profileSampleUser.avatarURL,
            bio: profileSampleUser.bio,
            activeMode: .host,
            role: profileSampleUser.role,
            createdAt: profileSampleUser.createdAt
        )
        await repository.setUpdateProfileResponses([
            .failure(
                AuthError.serverError(
                    statusCode: 403,
                    code: "FORBIDDEN",
                    message: "You do not have permission to modify this resource.",
                    fieldErrors: [:]
                )
            )
        ])
        await repository.setUpdateModeResponses([
            .failure(AuthError.networkUnavailable),
            .success(hostUser),
        ])

        let viewModel = ProfileViewModel(initialUser: profileSampleUser, repository: repository)

        await viewModel.saveProfile(fullName: "Alex Rivera", phone: nil, bio: nil)
        #expect(viewModel.bannerError == "You do not have permission to modify this resource.")
        #expect(viewModel.isNetworkError == false)
        #expect(await repository.updateProfileCount == 1)

        // 403 is non-retryable so retryLastAction does not replay it.
        await viewModel.retryLastAction()
        #expect(await repository.updateProfileCount == 1)

        viewModel.clearBannerError()
        #expect(viewModel.bannerError == nil)

        await viewModel.switchMode(to: .host)
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.bannerError == AuthError.networkUnavailable.userMessage)
        #expect(viewModel.user.activeMode == .guest)

        await viewModel.retryLastAction()
        #expect(viewModel.user == hostUser)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.bannerError == nil)
        #expect(await repository.updateModeCount == 2)
    }

    @Test("AuthViewModel.updateAuthenticatedUser only updates when authenticated")
    @MainActor
    func authViewModelUpdatesOnlyWhenAuthenticated() async {
        let authViewModel = AuthViewModel(
            repository: MinimalAuthRepository(initialUser: profileSampleUser)
        )
        authViewModel.selectStep(.login)

        let updatedUser = AuthUser(
            id: profileSampleUser.id,
            email: profileSampleUser.email,
            fullName: "Updated Name",
            phone: nil,
            avatarURL: "/uploads/avatars/new.jpg",
            bio: nil,
            activeMode: .host,
            role: .user,
            createdAt: profileSampleUser.createdAt
        )

        authViewModel.updateAuthenticatedUser(updatedUser)
        #expect(authViewModel.state == .unauthenticated(.login))

        await authViewModel.restoreSession()
        #expect(authViewModel.state == .authenticated(profileSampleUser))

        authViewModel.updateAuthenticatedUser(updatedUser)
        #expect(authViewModel.state == .authenticated(updatedUser))
    }

    @Test("refreshProfile updates user and syncUser keeps local snapshot aligned")
    @MainActor
    func refreshAndSyncUserWorkCorrectly() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeProfileRepository(apiBaseURL: baseURL)
        let refreshedUser = AuthUser(
            id: profileSampleUser.id,
            email: profileSampleUser.email,
            fullName: "Alex Refreshed",
            phone: "+1-555-9999",
            avatarURL: "/uploads/avatars/refreshed.webp",
            bio: "Updated from server",
            activeMode: .host,
            role: .user,
            createdAt: profileSampleUser.createdAt
        )
        await repository.setFetchResponses([
            .failure(AuthError.networkUnavailable),
            .success(refreshedUser),
        ])

        let viewModel = ProfileViewModel(initialUser: profileSampleUser, repository: repository)

        await viewModel.refreshProfile()
        #expect(viewModel.isNetworkError == true)

        await viewModel.retryLastAction()
        #expect(viewModel.user == refreshedUser)
        #expect(viewModel.isNetworkError == false)
        #expect(
            viewModel.resolvedAvatarURL?.absoluteString
                == "http://127.0.0.1:23313/uploads/avatars/refreshed.webp"
        )

        viewModel.syncUser(profileSampleUser)
        #expect(viewModel.user == profileSampleUser)
    }

    @Test("stale in-flight refreshProfile cannot revert a newer syncUser or switchMode")
    @MainActor
    func staleRefreshDoesNotRevertNewerUpdates() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeProfileRepository(apiBaseURL: baseURL)
        let hostUser = AuthUser(
            id: profileSampleUser.id,
            email: profileSampleUser.email,
            fullName: profileSampleUser.fullName,
            phone: profileSampleUser.phone,
            avatarURL: profileSampleUser.avatarURL,
            bio: profileSampleUser.bio,
            activeMode: .host,
            role: profileSampleUser.role,
            createdAt: profileSampleUser.createdAt
        )
        await repository.setFetchResponses([.success(profileSampleUser)])
        await repository.suspendNextFetchCall()

        var syncedUsers: [AuthUser] = []
        let viewModel = ProfileViewModel(
            initialUser: profileSampleUser,
            repository: repository,
            onUserUpdated: { syncedUsers.append($0) }
        )

        let refreshTask = Task {
            await viewModel.refreshProfile()
        }
        while await repository.fetchCount == 0 {
            await Task.yield()
        }

        // Parent shell updates user to Host while refreshProfile is still in flight.
        viewModel.syncUser(hostUser)
        await repository.resumeSuspendedFetch()
        await refreshTask.value

        #expect(viewModel.user == hostUser)
        #expect(viewModel.isRefreshing == false)
        #expect(syncedUsers.isEmpty)
    }

    @Test("cancellation is silent and NUL bytes in phone/bio fail client validation")
    @MainActor
    func cancellationIsSilentAndNullBytesRejected() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeProfileRepository(apiBaseURL: baseURL)
        await repository.setUpdateProfileResponses([.failure(CancellationError())])

        let viewModel = ProfileViewModel(initialUser: profileSampleUser, repository: repository)

        await viewModel.saveProfile(fullName: "Alex Rivera", phone: "+1\0555", bio: "Hi\0there")
        #expect(
            viewModel.fieldErrors[ProfileFieldKey.phone] == "Phone contains invalid characters."
        )
        #expect(viewModel.fieldErrors[ProfileFieldKey.bio] == "Bio contains invalid characters.")
        #expect(await repository.updateProfileCount == 0)

        await viewModel.saveProfile(fullName: "Alex Rivera", phone: "+1-555-0100", bio: "Hello")
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.isSavingProfile == false)
    }
}
