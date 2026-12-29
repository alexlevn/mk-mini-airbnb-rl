import Foundation

public struct MailerStatus: Codable, Equatable, Sendable {
    public let configured: Bool
    public let host: String
    public let port: Int

    public init(configured: Bool, host: String, port: Int) {
        self.configured = configured
        self.host = host
        self.port = port
    }
}

public struct HealthStatus: Codable, Equatable, Sendable {
    public let status: String
    public let database: String
    public let mailer: MailerStatus
    public let timestamp: String

    public init(
        status: String,
        database: String,
        mailer: MailerStatus,
        timestamp: String
    ) {
        self.status = status
        self.database = database
        self.mailer = mailer
        self.timestamp = timestamp
    }
}

public struct APIErrorDetail: Codable, Equatable, Sendable {
    public let code: String
    public let message: String

    public init(code: String, message: String) {
        self.code = code
        self.message = message
    }
}

public struct APIErrorEnvelope: Codable, Equatable, Sendable {
    public let error: APIErrorDetail

    public init(error: APIErrorDetail) {
        self.error = error
    }
}

public enum AppError: Error, Equatable, Sendable {
    case networkUnavailable
    case serverError(code: String, message: String)
    case invalidResponse

    public var userMessage: String {
        switch self {
        case .networkUnavailable:
            return
                "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        case .serverError(_, let message):
            return message
        case .invalidResponse:
            return "The API returned an unexpected response. Tap Retry to try again."
        }
    }

    public var errorCode: String? {
        switch self {
        case .networkUnavailable:
            return nil
        case .serverError(let code, _):
            return code
        case .invalidResponse:
            return "INVALID_RESPONSE"
        }
    }
}
