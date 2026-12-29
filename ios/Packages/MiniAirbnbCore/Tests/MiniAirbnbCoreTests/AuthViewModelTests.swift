import Foundation
import MiniAirbnbCore
import Testing

private let sampleUser = AuthUser(
    id: "550e8400-e29b-41d4-a716-446655440000",
    email: "guest@example.com",
    fullName: "Alex Rivera",
    phone: nil,
    avatarURL: "/uploads/avatars/alex.jpg",
    bio: nil,
    activeMode: .guest,
    role: .user,
    createdAt: "2026-12-29T12:00:00.000Z"
)

private let sampleUserJSON = """
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "email": "guest@example.com",
      "full_name": "Alex Rivera",
      "phone": null,
      "avatar_url": "/uploads/avatars/alex.jpg",
      "bio": null,
      "active_mode": "guest",
      "role": "user",
      "created_at": "2026-12-29T12:00:00.000Z"
    }
    """

private func makeAuthHTTPResponse(url: URL, statusCode: Int) throws -> HTTPURLResponse {
    try #require(
        HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )
    )
}

private actor FakeAuthRepository: AuthRepository {
    var restoreResponses: [Result<AuthUser?, Error>] = []
    var registerResponses: [Result<AuthUser, Error>] = []
    var loginResponses: [Result<AuthUser, Error>] = []
    var logoutResponses: [Result<Void, Error>] = []
    var forgotResponses: [Result<String, Error>] = []
    var resetResponses: [Result<String, Error>] = []

    private(set) var restoreCount = 0
    private(set) var registerCount = 0
    private(set) var loginCount = 0
    private(set) var logoutCount = 0
    private(set) var forgotCount = 0
    private(set) var resetCount = 0

    func setRestoreResponses(_ responses: [Result<AuthUser?, Error>]) {
        restoreResponses = responses
    }

    func setRegisterResponses(_ responses: [Result<AuthUser, Error>]) {
        registerResponses = responses
    }

    func setLoginResponses(_ responses: [Result<AuthUser, Error>]) {
        loginResponses = responses
    }

    func setLogoutResponses(_ responses: [Result<Void, Error>]) {
        logoutResponses = responses
    }

    func setForgotResponses(_ responses: [Result<String, Error>]) {
        forgotResponses = responses
    }

    func setResetResponses(_ responses: [Result<String, Error>]) {
        resetResponses = responses
    }

    func restoreSession() async throws -> AuthUser? {
        restoreCount += 1
        guard !restoreResponses.isEmpty else {
            return nil
        }
        return try restoreResponses.removeFirst().get()
    }

    func register(fullName: String, email: String, password: String) async throws -> AuthUser {
        registerCount += 1
        guard !registerResponses.isEmpty else {
            throw AuthError.networkUnavailable
        }
        return try registerResponses.removeFirst().get()
    }

    func login(email: String, password: String) async throws -> AuthUser {
        loginCount += 1
        guard !loginResponses.isEmpty else {
            throw AuthError.networkUnavailable
        }
        return try loginResponses.removeFirst().get()
    }

    func logout() async throws {
        logoutCount += 1
        guard !logoutResponses.isEmpty else {
            return
        }
        try logoutResponses.removeFirst().get()
    }

    func forgotPassword(email: String) async throws -> String {
        forgotCount += 1
        guard !forgotResponses.isEmpty else {
            throw AuthError.networkUnavailable
        }
        return try forgotResponses.removeFirst().get()
    }

    func resetPassword(token: String, newPassword: String) async throws -> String {
        resetCount += 1
        guard !resetResponses.isEmpty else {
            throw AuthError.networkUnavailable
        }
        return try resetResponses.removeFirst().get()
    }
}

@Suite("AuthModels & APIClient Auth")
struct AuthAPIClientTests {
    @Test("decodes snake_case AuthSessionResponse matching OpenAPI contract")
    func decodesSnakeCaseAuthSession() throws {
        let json = """
            {
              "user": \(sampleUserJSON),
              "token": "session-token-123"
            }
            """
        let decoded = try JSONDecoder().decode(AuthSessionResponse.self, from: Data(json.utf8))

        #expect(decoded.user == sampleUser)
        #expect(decoded.token == "session-token-123")
        #expect(decoded.user.activeMode.displayLabel == "Guest")
        #expect(decoded.user.role == .user)
    }

    @Test("encodes snake_case keys for register and reset payloads")
    func encodesSnakeCasePayloads() throws {
        let encoder = JSONEncoder()
        let registerData = try encoder.encode(
            RegisterPayload(
                email: "host@example.com",
                password: "password123",
                fullName: "Taylor Kim"
            )
        )
        let registerObject = try #require(
            JSONSerialization.jsonObject(with: registerData) as? [String: String]
        )
        #expect(registerObject["full_name"] == "Taylor Kim")
        #expect(registerObject["email"] == "host@example.com")
        #expect(registerObject["password"] == "password123")

        let resetData = try encoder.encode(
            ResetPasswordPayload(token: "abc123", newPassword: "newpassword123")
        )
        let resetObject = try #require(
            JSONSerialization.jsonObject(with: resetData) as? [String: String]
        )
        #expect(resetObject["token"] == "abc123")
        #expect(resetObject["new_password"] == "newpassword123")
    }

    @Test("fetchMe and logout attach Authorization Bearer header and disable cookie handling")
    func sendsBearerHeaderWithoutCookies() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let mePayload = """
            { "user": \(sampleUserJSON) }
            """
        let client = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer tok-abc")
            #expect(request.httpShouldHandleCookies == false)

            if url.path == "/api/v1/auth/me" {
                #expect(request.httpMethod == "GET")
                return (Data(mePayload.utf8), try makeAuthHTTPResponse(url: url, statusCode: 200))
            }

            #expect(url.path == "/api/v1/auth/logout")
            #expect(request.httpMethod == "POST")
            return (Data("{\"ok\":true}".utf8), try makeAuthHTTPResponse(url: url, statusCode: 200))
        }

        let me = try await client.fetchMe(bearerToken: "tok-abc")
        #expect(me.user == sampleUser)

        let logout = try await client.logout(bearerToken: "tok-abc")
        #expect(logout.ok == true)
    }

    @Test("maps 409 details.field and 400 details.issues into AuthError.serverError fieldErrors")
    func mapsServerFieldErrors() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))

        let conflictPayload = """
            {
              "error": {
                "code": "EMAIL_ALREADY_EXISTS",
                "message": "An account with this email already exists.",
                "details": {
                  "field": "email"
                }
              }
            }
            """
        let conflictClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (Data(conflictPayload.utf8), try makeAuthHTTPResponse(url: url, statusCode: 409))
        }

        await #expect(
            throws: AuthError.serverError(
                statusCode: 409,
                code: "EMAIL_ALREADY_EXISTS",
                message: "An account with this email already exists.",
                fieldErrors: ["email": "An account with this email already exists."]
            )
        ) {
            _ = try await conflictClient.register(
                RegisterPayload(email: "a@b.com", password: "password123", fullName: "Alex")
            )
        }

        let validationPayload = """
            {
              "error": {
                "code": "VALIDATION_ERROR",
                "message": "Validation failed.",
                "details": {
                  "issues": [
                    { "path": "password", "message": "Password must be at least 8 characters." },
                    { "path": "email", "message": "Enter a valid email address." }
                  ]
                }
              }
            }
            """
        let validationClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(validationPayload.utf8),
                try makeAuthHTTPResponse(url: url, statusCode: 400)
            )
        }

        await #expect(
            throws: AuthError.serverError(
                statusCode: 400,
                code: "VALIDATION_ERROR",
                message: "Validation failed.",
                fieldErrors: [
                    "password": "Password must be at least 8 characters.",
                    "email": "Enter a valid email address.",
                ]
            )
        ) {
            _ = try await validationClient.register(
                RegisterPayload(email: "bad", password: "123", fullName: "Alex")
            )
        }
    }

    @Test("maps transport error to networkUnavailable and preserves CancellationError")
    func mapsTransportAndCancellation() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))

        let offlineClient = APIClient(baseURL: baseURL) { _ in
            throw URLError(.cannotConnectToHost)
        }
        await #expect(throws: AuthError.networkUnavailable) {
            _ = try await offlineClient.login(LoginPayload(email: "a@b.com", password: "secret123"))
        }

        let cancelledClient = APIClient(baseURL: baseURL) { _ in
            throw URLError(.cancelled)
        }
        await #expect(throws: CancellationError.self) {
            _ = try await cancelledClient.fetchMe(bearerToken: "tok")
        }
    }
}

@Suite("TokenStore & RemoteAuthRepository")
struct RemoteAuthRepositoryTests {
    @Test("InMemoryTokenStore reads, writes, and clears token")
    func tokenStoreLifecycle() throws {
        let store = InMemoryTokenStore()
        #expect(store.readToken() == nil)

        try store.writeToken("opaque-token-1")
        #expect(store.readToken() == "opaque-token-1")

        try store.clearToken()
        #expect(store.readToken() == nil)
    }

    @Test("register and login persist returned Bearer token")
    func registerAndLoginPersistToken() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let store = InMemoryTokenStore()
        let client = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            if url.path == "/api/v1/auth/register" {
                let body = """
                    { "user": \(sampleUserJSON), "token": "register-token" }
                    """
                return (Data(body.utf8), try makeAuthHTTPResponse(url: url, statusCode: 201))
            }
            let body = """
                { "user": \(sampleUserJSON), "token": "login-token" }
                """
            return (Data(body.utf8), try makeAuthHTTPResponse(url: url, statusCode: 200))
        }
        let repository = RemoteAuthRepository(apiClient: client, tokenStore: store)

        let registered = try await repository.register(
            fullName: " Alex Rivera ",
            email: " guest@example.com ",
            password: "password123"
        )
        #expect(registered == sampleUser)
        #expect(store.readToken() == "register-token")

        let loggedIn = try await repository.login(
            email: "guest@example.com",
            password: "password123"
        )
        #expect(loggedIn == sampleUser)
        #expect(store.readToken() == "login-token")
    }

    @Test("restoreSession clears stored token on 401 and keeps token on network error")
    func restoreSessionHandles401AndOffline() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))

        let store401 = InMemoryTokenStore(initialToken: "expired-token")
        let unauthorizedPayload = """
            {
              "error": {
                "code": "UNAUTHORIZED",
                "message": "Authentication required."
              }
            }
            """
        let client401 = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(unauthorizedPayload.utf8),
                try makeAuthHTTPResponse(url: url, statusCode: 401)
            )
        }
        let repo401 = RemoteAuthRepository(apiClient: client401, tokenStore: store401)

        let user = try await repo401.restoreSession()
        #expect(user == nil)
        #expect(store401.readToken() == nil)

        let storeOffline = InMemoryTokenStore(initialToken: "valid-token")
        let offlineClient = APIClient(baseURL: baseURL) { _ in
            throw URLError(.notConnectedToInternet)
        }
        let repoOffline = RemoteAuthRepository(apiClient: offlineClient, tokenStore: storeOffline)

        await #expect(throws: AuthError.networkUnavailable) {
            _ = try await repoOffline.restoreSession()
        }
        #expect(storeOffline.readToken() == "valid-token")
    }

    @Test("logout clears token on 200 and 401, preserves token on network error")
    func logoutClearsTokenOnSuccessOr401Only() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))

        let storeOk = InMemoryTokenStore(initialToken: "live-token")
        let clientOk = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (Data("{\"ok\":true}".utf8), try makeAuthHTTPResponse(url: url, statusCode: 200))
        }
        try await RemoteAuthRepository(apiClient: clientOk, tokenStore: storeOk).logout()
        #expect(storeOk.readToken() == nil)

        let store401 = InMemoryTokenStore(initialToken: "revoked-token")
        let client401 = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            let payload = """
                { "error": { "code": "UNAUTHORIZED", "message": "Session expired." } }
                """
            return (Data(payload.utf8), try makeAuthHTTPResponse(url: url, statusCode: 401))
        }
        try await RemoteAuthRepository(apiClient: client401, tokenStore: store401).logout()
        #expect(store401.readToken() == nil)

        let storeOffline = InMemoryTokenStore(initialToken: "still-active")
        let clientOffline = APIClient(baseURL: baseURL) { _ in
            throw URLError(.timedOut)
        }
        await #expect(throws: AuthError.networkUnavailable) {
            try await RemoteAuthRepository(apiClient: clientOffline, tokenStore: storeOffline)
                .logout()
        }
        #expect(storeOffline.readToken() == "still-active")
    }

    @Test("restoreSession clears whitespace-only token without calling API")
    func restoreSessionClearsWhitespaceToken() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let store = InMemoryTokenStore(initialToken: "   \n ")
        let client = APIClient(baseURL: baseURL) { _ in
            Issue.record("Whitespace token must not trigger a network request")
            throw AuthError.networkUnavailable
        }

        let user = try await RemoteAuthRepository(apiClient: client, tokenStore: store)
            .restoreSession()
        #expect(user == nil)
        #expect(store.readToken() == nil)
    }
}

@Suite("AuthViewModel")
struct AuthViewModelTests {
    @Test("restoreSession handles unauthenticated, authenticated, and network retry")
    @MainActor
    func restoreSessionTransitions() async {
        let repository = FakeAuthRepository()
        await repository.setRestoreResponses([
            .failure(AuthError.networkUnavailable),
            .success(sampleUser),
        ])
        let viewModel = AuthViewModel(repository: repository)

        await viewModel.restoreSession()
        #expect(viewModel.state == .sessionError(AuthError.networkUnavailable.userMessage))
        #expect(viewModel.isNetworkError == true)

        await viewModel.retryLastAction()
        #expect(viewModel.state == .authenticated(sampleUser))
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.bannerError == nil)
        #expect(await repository.restoreCount == 2)
    }

    @Test("submitRegister validates client fields, handles 409 conflict, and succeeds")
    @MainActor
    func registerFlowBranches() async {
        let repository = FakeAuthRepository()
        await repository.setRegisterResponses([
            .failure(
                AuthError.serverError(
                    statusCode: 409,
                    code: "EMAIL_ALREADY_EXISTS",
                    message: "An account with this email already exists.",
                    fieldErrors: ["email": "An account with this email already exists."]
                )
            ),
            .success(sampleUser),
        ])
        let viewModel = AuthViewModel(repository: repository)
        viewModel.selectStep(.register)

        await viewModel.submitRegister(fullName: " ", email: "not-an-email", password: "short")
        #expect(viewModel.fieldErrors[AuthFieldKey.fullName] != nil)
        #expect(viewModel.fieldErrors[AuthFieldKey.email] != nil)
        #expect(viewModel.fieldErrors[AuthFieldKey.password] != nil)
        #expect(await repository.registerCount == 0)

        await viewModel.submitRegister(
            fullName: "Alex Rivera",
            email: "guest@example.com",
            password: "password123"
        )
        #expect(
            viewModel.fieldErrors[AuthFieldKey.email]
                == "An account with this email already exists."
        )
        #expect(viewModel.bannerError == nil)

        viewModel.clearFieldError(for: AuthFieldKey.email)
        #expect(viewModel.fieldErrors[AuthFieldKey.email] == nil)

        await viewModel.submitRegister(
            fullName: "Alex Rivera",
            email: "new@example.com",
            password: "password123"
        )
        #expect(viewModel.state == .authenticated(sampleUser))
        #expect(viewModel.fieldErrors.isEmpty)
        #expect(await repository.registerCount == 2)
    }

    @Test("submitLogin surfaces 401 banner error and recovers from network failure via retry")
    @MainActor
    func loginFlowBranches() async {
        let repository = FakeAuthRepository()
        await repository.setLoginResponses([
            .failure(
                AuthError.serverError(
                    statusCode: 401,
                    code: "INVALID_CREDENTIALS",
                    message: "Invalid email or password.",
                    fieldErrors: [:]
                )
            ),
            .failure(AuthError.networkUnavailable),
            .success(sampleUser),
        ])
        let viewModel = AuthViewModel(repository: repository)
        viewModel.selectStep(.login)

        await viewModel.submitLogin(email: "guest@example.com", password: "wrongpassword")
        #expect(viewModel.bannerError == "Invalid email or password.")
        #expect(viewModel.isNetworkError == false)

        await viewModel.submitLogin(email: "guest@example.com", password: "password123")
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.bannerError == AuthError.networkUnavailable.userMessage)

        await viewModel.retryLastAction()
        #expect(viewModel.state == .authenticated(sampleUser))
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.bannerError == nil)
        #expect(await repository.loginCount == 3)
    }

    @Test("submitLogout transitions to login and retries on offline failure")
    @MainActor
    func logoutFlowBranches() async {
        let repository = FakeAuthRepository()
        await repository.setRestoreResponses([.success(sampleUser)])
        await repository.setLogoutResponses([
            .failure(AuthError.networkUnavailable),
            .success(()),
        ])
        let viewModel = AuthViewModel(repository: repository)

        await viewModel.restoreSession()
        #expect(viewModel.state == .authenticated(sampleUser))

        await viewModel.submitLogout()
        #expect(viewModel.state == .authenticated(sampleUser))
        #expect(viewModel.isNetworkError == true)

        await viewModel.retryLastAction()
        #expect(viewModel.state == .unauthenticated(.login))
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.bannerError == nil)
        #expect(await repository.logoutCount == 2)
    }

    @Test("forgotPassword and resetPassword handle validation, 400/409 errors, and success")
    @MainActor
    func passwordRecoveryFlowBranches() async {
        let repository = FakeAuthRepository()
        await repository.setForgotResponses([
            .success(
                "If an account with that email exists, password reset instructions have been sent."
            )
        ])
        await repository.setResetResponses([
            .failure(
                AuthError.serverError(
                    statusCode: 409,
                    code: "RESET_TOKEN_ALREADY_USED",
                    message: "This password reset token has already been used.",
                    fieldErrors: [:]
                )
            ),
            .failure(
                AuthError.serverError(
                    statusCode: 400,
                    code: "RESET_TOKEN_EXPIRED",
                    message: "This password reset token has expired.",
                    fieldErrors: [:]
                )
            ),
            .success("Your password has been updated. Please sign in with your new password."),
        ])
        let viewModel = AuthViewModel(repository: repository)

        viewModel.selectStep(.forgotPassword)
        await viewModel.submitForgotPassword(email: "guest@example.com")
        #expect(
            viewModel.infoMessage
                == "If an account with that email exists, password reset instructions have been sent."
        )
        #expect(viewModel.state == .unauthenticated(.forgotPassword))

        viewModel.selectStep(.resetPassword)
        #expect(viewModel.infoMessage == nil)

        await viewModel.submitResetPassword(
            token: "code-1",
            newPassword: "newpassword123",
            confirmPassword: "differentpassword"
        )
        #expect(viewModel.fieldErrors[AuthFieldKey.confirmPassword] == "Passwords do not match.")
        #expect(await repository.resetCount == 0)

        await viewModel.submitResetPassword(
            token: "used-code",
            newPassword: "newpassword123",
            confirmPassword: "newpassword123"
        )
        #expect(viewModel.bannerError == "This password reset token has already been used.")

        await viewModel.submitResetPassword(
            token: "expired-code",
            newPassword: "newpassword123",
            confirmPassword: "newpassword123"
        )
        #expect(viewModel.bannerError == "This password reset token has expired.")

        await viewModel.submitResetPassword(
            token: "fresh-code",
            newPassword: "newpassword123",
            confirmPassword: "newpassword123"
        )
        #expect(viewModel.state == .unauthenticated(.login))
        #expect(
            viewModel.infoMessage
                == "Your password has been updated. Please sign in with your new password."
        )
        #expect(viewModel.bannerError == nil)
    }

    @Test("cancellation does not surface an error banner")
    @MainActor
    func cancellationIsSilent() async {
        let repository = FakeAuthRepository()
        await repository.setLoginResponses([.failure(CancellationError())])
        let viewModel = AuthViewModel(repository: repository)
        viewModel.selectStep(.login)

        await viewModel.submitLogin(email: "guest@example.com", password: "password123")

        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.isSubmitting == false)
    }

    @Test("unmapped server field keys fall back to bannerError and 4xx clears retry state")
    @MainActor
    func unmappedFieldErrorFallsBackToBannerAndClearsRetry() async {
        let repository = FakeAuthRepository()
        await repository.setLoginResponses([
            .failure(
                AuthError.serverError(
                    statusCode: 400,
                    code: "VALIDATION_ERROR",
                    message: "Request payload failed validation.",
                    fieldErrors: ["unexpected_field": "Hidden error"]
                )
            )
        ])
        let viewModel = AuthViewModel(repository: repository)
        viewModel.selectStep(.login)

        await viewModel.submitLogin(email: "guest@example.com", password: "password123")
        #expect(viewModel.fieldErrors.isEmpty)
        #expect(viewModel.bannerError == "Request payload failed validation.")
        #expect(await repository.loginCount == 1)

        await viewModel.retryLastAction()
        #expect(await repository.loginCount == 1)
    }
}
