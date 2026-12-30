import Foundation

public enum UserMode: String, Codable, Equatable, Sendable {
    case guest
    case host

    public var displayLabel: String {
        switch self {
        case .guest:
            return "Guest"
        case .host:
            return "Host"
        }
    }
}

public enum UserRole: String, Codable, Equatable, Sendable {
    case user
    case admin
}

public struct AuthUser: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let email: String
    public let fullName: String
    public let phone: String?
    public let avatarURL: String?
    public let bio: String?
    public let activeMode: UserMode
    public let role: UserRole
    public let createdAt: String

    enum CodingKeys: String, CodingKey {
        case id
        case email
        case fullName = "full_name"
        case phone
        case avatarURL = "avatar_url"
        case bio
        case activeMode = "active_mode"
        case role
        case createdAt = "created_at"
    }

    public init(
        id: String,
        email: String,
        fullName: String,
        phone: String?,
        avatarURL: String?,
        bio: String?,
        activeMode: UserMode,
        role: UserRole,
        createdAt: String
    ) {
        self.id = id
        self.email = email
        self.fullName = fullName
        self.phone = phone
        self.avatarURL = avatarURL
        self.bio = bio
        self.activeMode = activeMode
        self.role = role
        self.createdAt = createdAt
    }
}

public struct RegisterPayload: Codable, Equatable, Sendable {
    public let email: String
    public let password: String
    public let fullName: String

    enum CodingKeys: String, CodingKey {
        case email
        case password
        case fullName = "full_name"
    }

    public init(email: String, password: String, fullName: String) {
        self.email = email
        self.password = password
        self.fullName = fullName
    }
}

public struct LoginPayload: Codable, Equatable, Sendable {
    public let email: String
    public let password: String

    public init(email: String, password: String) {
        self.email = email
        self.password = password
    }
}

public struct ForgotPasswordPayload: Codable, Equatable, Sendable {
    public let email: String

    public init(email: String) {
        self.email = email
    }
}

public struct ResetPasswordPayload: Codable, Equatable, Sendable {
    public let token: String
    public let newPassword: String

    enum CodingKeys: String, CodingKey {
        case token
        case newPassword = "new_password"
    }

    public init(token: String, newPassword: String) {
        self.token = token
        self.newPassword = newPassword
    }
}

public struct AuthSessionResponse: Codable, Equatable, Sendable {
    public let user: AuthUser
    public let token: String

    public init(user: AuthUser, token: String) {
        self.user = user
        self.token = token
    }
}

public struct AuthMeResponse: Codable, Equatable, Sendable {
    public let user: AuthUser

    public init(user: AuthUser) {
        self.user = user
    }
}

public struct MessageResponse: Codable, Equatable, Sendable {
    public let message: String

    public init(message: String) {
        self.message = message
    }
}

public struct OkResponse: Codable, Equatable, Sendable {
    public let ok: Bool

    public init(ok: Bool) {
        self.ok = ok
    }
}

public struct ValidationIssue: Codable, Equatable, Sendable {
    public let path: String
    public let message: String

    public init(path: String, message: String) {
        self.path = path
        self.message = message
    }
}

public struct AuthErrorDetails: Codable, Equatable, Sendable {
    public let issues: [ValidationIssue]?
    public let field: String?
    public let missingFields: [String]?
    public let conflictingDates: [String]?
    public let unavailableDates: [String]?

    enum CodingKeys: String, CodingKey {
        case issues
        case field
        case missingFields = "missing_fields"
        case conflictingDates = "conflicting_dates"
        case unavailableDates = "unavailable_dates"
    }

    public init(
        issues: [ValidationIssue]? = nil,
        field: String? = nil,
        missingFields: [String]? = nil,
        conflictingDates: [String]? = nil,
        unavailableDates: [String]? = nil
    ) {
        self.issues = issues
        self.field = field
        self.missingFields = missingFields
        self.conflictingDates = conflictingDates
        self.unavailableDates = unavailableDates
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        // Tolerate unrelated detail shapes on non-validation server errors.
        self.issues = try? container.decodeIfPresent([ValidationIssue].self, forKey: .issues)
        self.field = try? container.decodeIfPresent(String.self, forKey: .field)
        self.missingFields = try? container.decodeIfPresent(
            [String].self,
            forKey: .missingFields
        )
        self.conflictingDates = try? container.decodeIfPresent(
            [String].self,
            forKey: .conflictingDates
        )
        self.unavailableDates = try? container.decodeIfPresent(
            [String].self,
            forKey: .unavailableDates
        )
    }
}

public struct AuthErrorDetail: Codable, Equatable, Sendable {
    public let code: String
    public let message: String
    public let details: AuthErrorDetails?

    public init(code: String, message: String, details: AuthErrorDetails? = nil) {
        self.code = code
        self.message = message
        self.details = details
    }
}

public struct AuthErrorEnvelope: Codable, Equatable, Sendable {
    public let error: AuthErrorDetail

    public init(error: AuthErrorDetail) {
        self.error = error
    }
}

public enum AuthError: Error, Equatable, Sendable {
    case networkUnavailable
    case serverError(
        statusCode: Int,
        code: String,
        message: String,
        fieldErrors: [String: String]
    )
    case invalidResponse

    public var userMessage: String {
        switch self {
        case .networkUnavailable:
            return
                "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        case .serverError(_, _, let message, _):
            return message
        case .invalidResponse:
            return "The API returned an unexpected response. Tap Retry to try again."
        }
    }

    public var errorCode: String? {
        switch self {
        case .networkUnavailable:
            return nil
        case .serverError(_, let code, _, _):
            return code
        case .invalidResponse:
            return "INVALID_RESPONSE"
        }
    }

    public var fieldErrors: [String: String] {
        switch self {
        case .networkUnavailable, .invalidResponse:
            return [:]
        case .serverError(_, _, _, let fieldErrors):
            return fieldErrors
        }
    }

    public var statusCode: Int? {
        switch self {
        case .networkUnavailable, .invalidResponse:
            return nil
        case .serverError(let statusCode, _, _, _):
            return statusCode
        }
    }
}

public enum AuthFieldKey {
    public static let fullName = "full_name"
    public static let email = "email"
    public static let password = "password"
    public static let token = "token"
    public static let newPassword = "new_password"
    public static let confirmPassword = "confirm_password"
}

public enum AuthValidation {
    public static func validateRegister(
        fullName: String,
        email: String,
        password: String
    ) -> [String: String] {
        var errors: [String: String] = [:]

        if let fullNameError = validateFullName(fullName) {
            errors[AuthFieldKey.fullName] = fullNameError
        }
        if let emailError = validateEmail(email) {
            errors[AuthFieldKey.email] = emailError
        }
        if let passwordError = validateNewPassword(password) {
            errors[AuthFieldKey.password] = passwordError
        }

        return errors
    }

    public static func validateLogin(email: String, password: String) -> [String: String] {
        var errors: [String: String] = [:]

        if let emailError = validateEmail(email) {
            errors[AuthFieldKey.email] = emailError
        }
        if let passwordError = validateLoginPassword(password) {
            errors[AuthFieldKey.password] = passwordError
        }

        return errors
    }

    public static func validateForgotPassword(email: String) -> [String: String] {
        var errors: [String: String] = [:]
        if let emailError = validateEmail(email) {
            errors[AuthFieldKey.email] = emailError
        }
        return errors
    }

    public static func validateResetPassword(
        token: String,
        newPassword: String,
        confirmPassword: String
    ) -> [String: String] {
        var errors: [String: String] = [:]

        if let tokenError = validateResetToken(token) {
            errors[AuthFieldKey.token] = tokenError
        }
        if let passwordError = validateNewPassword(newPassword) {
            errors[AuthFieldKey.newPassword] = passwordError
        }
        if confirmPassword.isEmpty {
            errors[AuthFieldKey.confirmPassword] = "Please confirm your new password."
        } else if confirmPassword != newPassword {
            errors[AuthFieldKey.confirmPassword] = "Passwords do not match."
        }

        return errors
    }

    public static func validateFullName(_ rawValue: String) -> String? {
        let trimmed = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            return "Full name is required."
        }
        if trimmed.count > 100 {
            return "Full name must be at most 100 characters."
        }
        if rawValue.contains("\0") {
            return "Full name contains invalid characters."
        }
        return nil
    }

    public static func validateEmail(_ rawValue: String) -> String? {
        let trimmed = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            return "Email is required."
        }
        if trimmed.count > 254 {
            return "Email must be at most 254 characters."
        }
        if rawValue.contains("\0") {
            return "Email contains invalid characters."
        }
        if !isValidEmailFormat(trimmed) {
            return "Enter a valid email address."
        }
        return nil
    }

    public static func validateNewPassword(_ value: String) -> String? {
        if value.count < 8 {
            return "Password must be at least 8 characters."
        }
        if value.count > 128 {
            return "Password must be at most 128 characters."
        }
        if value.contains("\0") {
            return "Password contains invalid characters."
        }
        return nil
    }

    public static func validateLoginPassword(_ value: String) -> String? {
        if value.isEmpty {
            return "Password is required."
        }
        if value.count > 128 {
            return "Password must be at most 128 characters."
        }
        if value.contains("\0") {
            return "Password contains invalid characters."
        }
        return nil
    }

    public static func validateResetToken(_ rawValue: String) -> String? {
        let trimmed = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            return "Reset code is required."
        }
        if trimmed.count > 256 {
            return "Reset code must be at most 256 characters."
        }
        if rawValue.contains("\0") {
            return "Reset code contains invalid characters."
        }
        return nil
    }

    private static func isValidEmailFormat(_ email: String) -> Bool {
        guard email.rangeOfCharacter(from: .whitespacesAndNewlines) == nil else {
            return false
        }

        let parts = email.split(separator: "@", omittingEmptySubsequences: false)
        guard parts.count == 2 else {
            return false
        }

        let localPart = parts[0]
        let domainPart = parts[1]
        guard !localPart.isEmpty, !domainPart.isEmpty else {
            return false
        }

        let domainLabels = domainPart.split(separator: ".", omittingEmptySubsequences: false)
        guard domainLabels.count >= 2,
            domainLabels.allSatisfy({ !$0.isEmpty }),
            let topLevelDomain = domainLabels.last,
            topLevelDomain.count >= 2
        else {
            return false
        }

        return true
    }
}
