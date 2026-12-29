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
