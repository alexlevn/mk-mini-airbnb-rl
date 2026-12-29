import Foundation
import MiniAirbnbCore
import Testing

private actor FakeHealthRepository: HealthRepository {
    private var responses: [Result<HealthStatus, Error>]
    private(set) var callCount = 0

    init(responses: [Result<HealthStatus, Error>]) {
        self.responses = responses
    }

    func fetchHealth() async throws -> HealthStatus {
        callCount += 1
        guard !responses.isEmpty else {
            throw AppError.networkUnavailable
        }
        let next = responses.removeFirst()
        return try next.get()
    }
}

private let sampleHealth = HealthStatus(
    status: "ok",
    database: "connected",
    mailer: MailerStatus(configured: true, host: "127.0.0.1", port: 11_414),
    timestamp: "2026-12-29T12:00:00.000Z"
)

@Suite("HealthViewModel")
struct HealthViewModelTests {
    @Test("load transitions to connected state when repository succeeds")
    @MainActor
    func loadTransitionsToConnected() async {
        let repository = FakeHealthRepository(responses: [.success(sampleHealth)])
        let viewModel = HealthViewModel(repository: repository)

        await viewModel.load()

        #expect(viewModel.state == .connected(sampleHealth))
        #expect(viewModel.isRefreshing == false)
        #expect(await repository.callCount == 1)
    }

    @Test("load transitions to failed state with clear message on network error")
    @MainActor
    func loadTransitionsToNetworkFailure() async {
        let repository = FakeHealthRepository(responses: [.failure(AppError.networkUnavailable)])
        let viewModel = HealthViewModel(repository: repository)

        await viewModel.load()

        #expect(viewModel.state == .failed(.networkUnavailable))
        #expect(AppError.networkUnavailable.userMessage.contains("Retry"))
        #expect(viewModel.isRefreshing == false)
    }

    @Test("load surfaces server error code and message from API envelope")
    @MainActor
    func loadTransitionsToServerError() async {
        let serverError = AppError.serverError(
            code: "SERVICE_UNAVAILABLE",
            message: "Database connection is unavailable."
        )
        let repository = FakeHealthRepository(responses: [.failure(serverError)])
        let viewModel = HealthViewModel(repository: repository)

        await viewModel.load()

        #expect(viewModel.state == .failed(serverError))
        #expect(serverError.errorCode == "SERVICE_UNAVAILABLE")
        #expect(serverError.userMessage == "Database connection is unavailable.")
    }

    @Test("onRetry recovers from failed state to connected state")
    @MainActor
    func retryRecoversFromFailure() async {
        let repository = FakeHealthRepository(
            responses: [
                .failure(AppError.networkUnavailable),
                .success(sampleHealth),
            ]
        )
        let viewModel = HealthViewModel(repository: repository)

        await viewModel.load()
        #expect(viewModel.state == .failed(.networkUnavailable))

        await viewModel.onRetry()
        #expect(viewModel.state == .connected(sampleHealth))
        #expect(await repository.callCount == 2)
    }

    @Test("cancellation does not present an error state")
    @MainActor
    func cancellationDoesNotFailState() async {
        let repository = FakeHealthRepository(responses: [.failure(CancellationError())])
        let viewModel = HealthViewModel(repository: repository)

        await viewModel.load()

        #expect(viewModel.state == .loading)
        #expect(viewModel.isRefreshing == false)
    }
}

@Suite("Formatters")
struct FormattersTests {
    @Test("formatUsdCents formats integer cents without floating-point drift")
    func formatsUsdCents() {
        #expect(formatUsdCents(0) == "$0")
        #expect(formatUsdCents(12_000) == "$120")
        #expect(formatUsdCents(12_550) == "$125.50")
        #expect(formatUsdCents(125_005) == "$1,250.05")
        #expect(formatUsdCents(-500) == "-$5")
    }

    @Test("formatNightlyRate appends nightly suffix")
    func formatsNightlyRate() {
        #expect(formatNightlyRate(12_000) == "$120 / night")
        #expect(formatNightlyRate(14_950) == "$149.50 / night")
    }

    @Test("formatIsoDate formats valid calendar dates in en_US UTC and rejects invalid dates")
    func formatsIsoDates() {
        #expect(formatIsoDate("2027-05-10") == "May 10, 2027")
        #expect(formatIsoDate("2027-01-05") == "Jan 5, 2027")
        #expect(formatIsoDate("2028-02-29") == "Feb 29, 2028")
        #expect(formatIsoDate("2025-02-29") == nil)
        #expect(formatIsoDate("2027-13-01") == nil)
        #expect(formatIsoDate("05/10/2027") == nil)
    }
}

@Suite("APIClient")
struct APIClientTests {
    @Test("resolveMediaURL resolves relative upload paths against configured base URL")
    func resolvesValidUploadPaths() throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313/"))
        let client = APIClient(baseURL: baseURL)

        #expect(
            client.resolveMediaURL(path: "/uploads/listings/photo-1.jpg")?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/photo-1.jpg"
        )
        #expect(
            client.resolveMediaURL(path: "uploads/avatars/host_01.png")?.absoluteString
                == "http://127.0.0.1:23313/uploads/avatars/host_01.png"
        )
    }

    @Test("resolveMediaURL rejects traversal, non-upload paths, and external URLs")
    func rejectsUnsafeMediaPaths() throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let client = APIClient(baseURL: baseURL)

        #expect(client.resolveMediaURL(path: "") == nil)
        #expect(client.resolveMediaURL(path: "/uploads/../etc/passwd") == nil)
        #expect(client.resolveMediaURL(path: "https://evil.example/uploads/a.jpg") == nil)
        #expect(client.resolveMediaURL(path: "//evil.example/uploads/a.jpg") == nil)
        #expect(client.resolveMediaURL(path: "/uploads/photo.jpg?size=large") == nil)
        #expect(client.resolveMediaURL(path: "/static/photo.jpg") == nil)
    }

    @Test("parseBaseURL falls back when config value is missing or unexpanded")
    func parsesBaseURLSafely() throws {
        let fallback = try #require(URL(string: "http://127.0.0.1:23313"))

        #expect(APIClient.parseBaseURL(nil, fallback: fallback) == fallback)
        #expect(APIClient.parseBaseURL("$(API_BASE_URL)", fallback: fallback) == fallback)
        #expect(APIClient.parseBaseURL("ftp://127.0.0.1:23313", fallback: fallback) == fallback)
        #expect(
            APIClient.parseBaseURL("http://127.0.0.1:23313/", fallback: fallback).absoluteString
                == "http://127.0.0.1:23313"
        )
    }

    @Test("HealthStatus and APIErrorEnvelope decode OpenAPI payloads including optional details")
    func decodesOpenAPIPayloads() throws {
        let healthJSON = """
            {
              "status": "ok",
              "database": "connected",
              "mailer": {
                "configured": true,
                "host": "127.0.0.1",
                "port": 11414
              },
              "timestamp": "2026-12-29T12:00:00.000Z"
            }
            """
        let decodedHealth = try JSONDecoder().decode(
            HealthStatus.self,
            from: Data(healthJSON.utf8)
        )
        #expect(decodedHealth == sampleHealth)

        let errorJSON = """
            {
              "error": {
                "code": "SERVICE_UNAVAILABLE",
                "message": "Database connection is unavailable.",
                "details": {
                  "retryable": true
                }
              }
            }
            """
        let decodedError = try JSONDecoder().decode(
            APIErrorEnvelope.self,
            from: Data(errorJSON.utf8)
        )
        #expect(decodedError.error.code == "SERVICE_UNAVAILABLE")
        #expect(decodedError.error.message == "Database connection is unavailable.")
    }
}
