import Foundation

public final class APIClient: Sendable {
    public typealias DataLoader = @Sendable (URLRequest) async throws -> (Data, URLResponse)

    public let baseURL: URL
    private let dataLoader: DataLoader

    public init(baseURL: URL, dataLoader: @escaping DataLoader) {
        self.baseURL = baseURL
        self.dataLoader = dataLoader
    }

    public convenience init(
        baseURL: URL,
        session: URLSession = APIClient.makeDefaultSession()
    ) {
        self.init(baseURL: baseURL) { request in
            try await session.data(for: request)
        }
    }

    public static func makeDefaultSession() -> URLSession {
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForRequest = 10
        configuration.timeoutIntervalForResource = 20
        // Fail fast when the local API is offline so the UI can show Retry immediately.
        configuration.waitsForConnectivity = false
        return URLSession(configuration: configuration)
    }

    public static func parseBaseURL(_ rawValue: String?, fallback: URL) -> URL {
        guard let rawValue else {
            return fallback
        }

        let trimmed = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
            !trimmed.contains("$("),
            var components = URLComponents(string: trimmed),
            let scheme = components.scheme?.lowercased(),
            scheme == "http" || scheme == "https",
            let host = components.host,
            !host.isEmpty
        else {
            return fallback
        }

        components.path = trimTrailingSlashes(components.path)
        components.query = nil
        components.fragment = nil
        return components.url ?? fallback
    }

    // Stored media paths stay relative (/uploads/...) so each platform resolves its own host.
    public func resolveMediaURL(path: String) -> URL? {
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false),
            let scheme = components.scheme?.lowercased(),
            scheme == "http" || scheme == "https",
            let host = components.host,
            !host.isEmpty
        else {
            return nil
        }

        let trimmed = path.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
            !trimmed.contains("\0"),
            !trimmed.contains("\\"),
            !trimmed.hasPrefix("//"),
            !trimmed.contains(":")
        else {
            return nil
        }

        let normalized = trimmed.hasPrefix("/") ? trimmed : "/\(trimmed)"
        let segments = normalized.split(separator: "/", omittingEmptySubsequences: true)

        guard segments.count >= 2,
            segments[0] == "uploads",
            segments.allSatisfy(Self.isSafeUploadSegment)
        else {
            return nil
        }

        let cleanedBasePath = Self.trimTrailingSlashes(components.path)
        components.path = "\(cleanedBasePath)/\(segments.joined(separator: "/"))"
        components.query = nil
        components.fragment = nil
        return components.url
    }

    public func fetchHealth() async throws -> HealthStatus {
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false),
            let scheme = components.scheme?.lowercased(),
            scheme == "http" || scheme == "https",
            let host = components.host,
            !host.isEmpty
        else {
            throw AppError.invalidResponse
        }

        let cleanedBasePath = Self.trimTrailingSlashes(components.path)
        components.path = "\(cleanedBasePath)/health"
        components.query = nil
        components.fragment = nil

        guard let endpointURL = components.url else {
            throw AppError.invalidResponse
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw AppError.networkUnavailable
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw AppError.invalidResponse
        }

        let decoder = JSONDecoder()

        if httpResponse.statusCode == 200 {
            guard let health = try? decoder.decode(HealthStatus.self, from: data),
                health.status == "ok",
                health.database == "connected",
                !health.mailer.host.isEmpty,
                (1...65_535).contains(health.mailer.port),
                !health.timestamp.isEmpty
            else {
                throw AppError.invalidResponse
            }
            return health
        }

        if let envelope = try? decoder.decode(APIErrorEnvelope.self, from: data),
            !envelope.error.code.isEmpty,
            !envelope.error.message.isEmpty
        {
            throw AppError.serverError(
                code: envelope.error.code,
                message: envelope.error.message
            )
        }

        throw AppError.invalidResponse
    }

    public func register(_ payload: RegisterPayload) async throws -> AuthSessionResponse {
        let response: AuthSessionResponse = try await sendAuthRequest(
            path: "/api/v1/auth/register",
            method: "POST",
            body: payload,
            expectedStatusCodes: [201]
        )
        guard !response.token.isEmpty else {
            throw AuthError.invalidResponse
        }
        return response
    }

    public func login(_ payload: LoginPayload) async throws -> AuthSessionResponse {
        let response: AuthSessionResponse = try await sendAuthRequest(
            path: "/api/v1/auth/login",
            method: "POST",
            body: payload,
            expectedStatusCodes: [200]
        )
        guard !response.token.isEmpty else {
            throw AuthError.invalidResponse
        }
        return response
    }

    public func logout(bearerToken: String) async throws -> OkResponse {
        let response: OkResponse = try await sendAuthRequest(
            path: "/api/v1/auth/logout",
            method: "POST",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
        guard response.ok else {
            throw AuthError.invalidResponse
        }
        return response
    }

    public func fetchMe(bearerToken: String) async throws -> AuthMeResponse {
        try await sendAuthRequest(
            path: "/api/v1/auth/me",
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func forgotPassword(_ payload: ForgotPasswordPayload) async throws -> MessageResponse {
        let response: MessageResponse = try await sendAuthRequest(
            path: "/api/v1/auth/forgot-password",
            method: "POST",
            body: payload,
            expectedStatusCodes: [200]
        )
        guard !response.message.isEmpty else {
            throw AuthError.invalidResponse
        }
        return response
    }

    public func resetPassword(_ payload: ResetPasswordPayload) async throws -> MessageResponse {
        let response: MessageResponse = try await sendAuthRequest(
            path: "/api/v1/auth/reset-password",
            method: "POST",
            body: payload,
            expectedStatusCodes: [200]
        )
        guard !response.message.isEmpty else {
            throw AuthError.invalidResponse
        }
        return response
    }

    private func sendAuthRequest<Body: Encodable, Response: Decodable>(
        path: String,
        method: String,
        body: Body,
        bearerToken: String? = nil,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        let encodedBody: Data
        do {
            encodedBody = try JSONEncoder().encode(body)
        } catch {
            throw AuthError.invalidResponse
        }

        return try await sendAuthRequest(
            path: path,
            method: method,
            bodyData: encodedBody,
            bearerToken: bearerToken,
            expectedStatusCodes: expectedStatusCodes
        )
    }

    private func sendAuthRequest<Response: Decodable>(
        path: String,
        method: String,
        bodyData: Data? = nil,
        bearerToken: String? = nil,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        guard let endpointURL = makeEndpointURL(path: path) else {
            throw AuthError.invalidResponse
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        // Native clients authenticate strictly via Bearer tokens, never URLSession cookies.
        request.httpShouldHandleCookies = false

        if let bodyData {
            request.httpBody = bodyData
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }

        if let bearerToken, !bearerToken.isEmpty {
            request.setValue("Bearer \(bearerToken)", forHTTPHeaderField: "Authorization")
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw AuthError.networkUnavailable
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw AuthError.invalidResponse
        }

        let decoder = JSONDecoder()

        if expectedStatusCodes.contains(httpResponse.statusCode) {
            guard let decoded = try? decoder.decode(Response.self, from: data) else {
                throw AuthError.invalidResponse
            }
            return decoded
        }

        if let envelope = try? decoder.decode(AuthErrorEnvelope.self, from: data),
            !envelope.error.code.isEmpty,
            !envelope.error.message.isEmpty
        {
            let fieldErrors = Self.extractFieldErrors(
                details: envelope.error.details,
                fallbackMessage: envelope.error.message
            )
            throw AuthError.serverError(
                statusCode: httpResponse.statusCode,
                code: envelope.error.code,
                message: envelope.error.message,
                fieldErrors: fieldErrors
            )
        }

        throw AuthError.invalidResponse
    }

    private func makeEndpointURL(path: String) -> URL? {
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false),
            let scheme = components.scheme?.lowercased(),
            scheme == "http" || scheme == "https",
            let host = components.host,
            !host.isEmpty
        else {
            return nil
        }

        let cleanedBasePath = Self.trimTrailingSlashes(components.path)
        let normalizedPath = path.hasPrefix("/") ? path : "/\(path)"
        components.path = "\(cleanedBasePath)\(normalizedPath)"
        components.query = nil
        components.fragment = nil
        return components.url
    }

    private static func extractFieldErrors(
        details: AuthErrorDetails?,
        fallbackMessage: String
    ) -> [String: String] {
        guard let details else {
            return [:]
        }

        var fieldErrors: [String: String] = [:]

        if let issues = details.issues {
            for issue in issues {
                let key = issue.path.trimmingCharacters(in: .whitespacesAndNewlines)
                if !key.isEmpty, fieldErrors[key] == nil, !issue.message.isEmpty {
                    fieldErrors[key] = issue.message
                }
            }
        }

        if let field = details.field {
            let key = field.trimmingCharacters(in: .whitespacesAndNewlines)
            if !key.isEmpty, fieldErrors[key] == nil {
                fieldErrors[key] = fallbackMessage
            }
        }

        return fieldErrors
    }

    private static func trimTrailingSlashes(_ path: String) -> String {
        var result = path
        while result.hasSuffix("/") {
            result.removeLast()
        }
        return result
    }

    private static func isSafeUploadSegment(_ segment: Substring) -> Bool {
        guard !segment.isEmpty, segment != ".", segment != ".." else {
            return false
        }

        return segment.unicodeScalars.allSatisfy { scalar in
            switch scalar.value {
            case 0x30...0x39, 0x41...0x5A, 0x61...0x7A, 0x2E, 0x5F, 0x2D:
                true
            default:
                false
            }
        }
    }
}
