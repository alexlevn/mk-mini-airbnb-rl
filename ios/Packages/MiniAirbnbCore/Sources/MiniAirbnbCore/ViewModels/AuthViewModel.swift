import Foundation
import Observation

public enum AuthFlowStep: Equatable, Hashable, Sendable {
    case login
    case register
    case forgotPassword
    case resetPassword
}

public enum AuthSessionState: Equatable, Sendable {
    case checkingSession
    case unauthenticated(AuthFlowStep)
    case authenticated(AuthUser)
    case sessionError(String)
}

@MainActor
@Observable
public final class AuthViewModel {
    private enum RetryableAction {
        case restoreSession
        case register(fullName: String, email: String, password: String)
        case login(email: String, password: String)
        case logout
        case forgotPassword(email: String)
        case resetPassword(token: String, newPassword: String, confirmPassword: String)
    }

    public private(set) var state: AuthSessionState = .checkingSession
    public private(set) var isSubmitting = false
    public private(set) var fieldErrors: [String: String] = [:]
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false
    public private(set) var infoMessage: String?

    private let repository: any AuthRepository
    private var lastAction: RetryableAction?
    // Monotonic token prevents a cancelled/stale request from overwriting a newer retry.
    private var latestRequestID = 0

    public init(repository: any AuthRepository) {
        self.repository = repository
    }

    public func restoreSession() async {
        guard !isSubmitting else {
            return
        }

        latestRequestID += 1
        let requestID = latestRequestID
        isSubmitting = true
        state = .checkingSession
        clearFeedback()
        lastAction = .restoreSession

        defer {
            if latestRequestID == requestID {
                isSubmitting = false
            }
        }

        do {
            let user = try await repository.restoreSession()
            guard latestRequestID == requestID else {
                return
            }

            lastAction = nil
            if let user {
                state = .authenticated(user)
            } else {
                state = .unauthenticated(.login)
            }
        } catch is CancellationError {
            return
        } catch let error as AuthError {
            guard latestRequestID == requestID else {
                return
            }
            state = .sessionError(error.userMessage)
            bannerError = error.userMessage
            isNetworkError = error == .networkUnavailable
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            let message = "Unable to restore your session. Tap Retry to try again."
            state = .sessionError(message)
            bannerError = message
            isNetworkError = false
        }
    }

    public func selectStep(_ step: AuthFlowStep) {
        guard !isSubmitting else {
            return
        }

        clearFeedback()
        lastAction = nil
        state = .unauthenticated(step)
    }

    public func updateAuthenticatedUser(_ user: AuthUser) {
        guard case .authenticated(let currentUser) = state, currentUser != user else {
            return
        }
        state = .authenticated(user)
    }

    public func clearFieldError(for field: String) {
        fieldErrors.removeValue(forKey: field)
    }

    public func clearBannerError() {
        bannerError = nil
        isNetworkError = false
    }

    public func submitRegister(fullName: String, email: String, password: String) async {
        guard !isSubmitting else {
            return
        }

        clearFeedback()
        let validationErrors = AuthValidation.validateRegister(
            fullName: fullName,
            email: email,
            password: password
        )
        if !validationErrors.isEmpty {
            lastAction = nil
            fieldErrors = validationErrors
            return
        }

        latestRequestID += 1
        let requestID = latestRequestID
        isSubmitting = true
        lastAction = .register(fullName: fullName, email: email, password: password)

        defer {
            if latestRequestID == requestID {
                isSubmitting = false
            }
        }

        do {
            let user = try await repository.register(
                fullName: fullName,
                email: email,
                password: password
            )
            guard latestRequestID == requestID else {
                return
            }
            clearFeedback()
            lastAction = nil
            state = .authenticated(user)
        } catch is CancellationError {
            return
        } catch let error as AuthError {
            guard latestRequestID == requestID else {
                return
            }
            applyAuthError(
                error,
                allowedFields: [
                    AuthFieldKey.fullName,
                    AuthFieldKey.email,
                    AuthFieldKey.password,
                ]
            )
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = "Unable to save your session securely. Please try again."
            isNetworkError = false
        }
    }

    public func submitLogin(email: String, password: String) async {
        guard !isSubmitting else {
            return
        }

        clearFeedback()
        let validationErrors = AuthValidation.validateLogin(email: email, password: password)
        if !validationErrors.isEmpty {
            lastAction = nil
            fieldErrors = validationErrors
            return
        }

        latestRequestID += 1
        let requestID = latestRequestID
        isSubmitting = true
        lastAction = .login(email: email, password: password)

        defer {
            if latestRequestID == requestID {
                isSubmitting = false
            }
        }

        do {
            let user = try await repository.login(email: email, password: password)
            guard latestRequestID == requestID else {
                return
            }
            clearFeedback()
            lastAction = nil
            state = .authenticated(user)
        } catch is CancellationError {
            return
        } catch let error as AuthError {
            guard latestRequestID == requestID else {
                return
            }
            applyAuthError(
                error,
                allowedFields: [
                    AuthFieldKey.email,
                    AuthFieldKey.password,
                ]
            )
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = "Unable to save your session securely. Please try again."
            isNetworkError = false
        }
    }

    public func submitLogout() async {
        guard !isSubmitting else {
            return
        }

        clearFeedback()
        latestRequestID += 1
        let requestID = latestRequestID
        isSubmitting = true
        lastAction = .logout

        defer {
            if latestRequestID == requestID {
                isSubmitting = false
            }
        }

        do {
            try await repository.logout()
            guard latestRequestID == requestID else {
                return
            }
            clearFeedback()
            lastAction = nil
            state = .unauthenticated(.login)
        } catch is CancellationError {
            return
        } catch let error as AuthError {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = error.userMessage
            isNetworkError = error == .networkUnavailable
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = "Unable to clear your local session. Please try again."
            isNetworkError = false
        }
    }

    public func submitForgotPassword(email: String) async {
        guard !isSubmitting else {
            return
        }

        clearFeedback()
        let validationErrors = AuthValidation.validateForgotPassword(email: email)
        if !validationErrors.isEmpty {
            lastAction = nil
            fieldErrors = validationErrors
            return
        }

        latestRequestID += 1
        let requestID = latestRequestID
        isSubmitting = true
        lastAction = .forgotPassword(email: email)

        defer {
            if latestRequestID == requestID {
                isSubmitting = false
            }
        }

        do {
            let message = try await repository.forgotPassword(email: email)
            guard latestRequestID == requestID else {
                return
            }
            clearFeedback()
            infoMessage = message
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as AuthError {
            guard latestRequestID == requestID else {
                return
            }
            applyAuthError(error, allowedFields: [AuthFieldKey.email])
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = AuthError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    public func submitResetPassword(
        token: String,
        newPassword: String,
        confirmPassword: String
    ) async {
        guard !isSubmitting else {
            return
        }

        clearFeedback()
        let validationErrors = AuthValidation.validateResetPassword(
            token: token,
            newPassword: newPassword,
            confirmPassword: confirmPassword
        )
        if !validationErrors.isEmpty {
            lastAction = nil
            fieldErrors = validationErrors
            return
        }

        latestRequestID += 1
        let requestID = latestRequestID
        isSubmitting = true
        lastAction = .resetPassword(
            token: token,
            newPassword: newPassword,
            confirmPassword: confirmPassword
        )

        defer {
            if latestRequestID == requestID {
                isSubmitting = false
            }
        }

        do {
            let message = try await repository.resetPassword(
                token: token,
                newPassword: newPassword
            )
            guard latestRequestID == requestID else {
                return
            }
            clearFeedback()
            infoMessage = message
            lastAction = nil
            state = .unauthenticated(.login)
        } catch is CancellationError {
            return
        } catch let error as AuthError {
            guard latestRequestID == requestID else {
                return
            }
            applyAuthError(
                error,
                allowedFields: [
                    AuthFieldKey.token,
                    AuthFieldKey.newPassword,
                ]
            )
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = AuthError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    public func retryLastAction() async {
        guard !isSubmitting, let action = lastAction else {
            return
        }

        switch action {
        case .restoreSession:
            await restoreSession()
        case .register(let fullName, let email, let password):
            await submitRegister(fullName: fullName, email: email, password: password)
        case .login(let email, let password):
            await submitLogin(email: email, password: password)
        case .logout:
            await submitLogout()
        case .forgotPassword(let email):
            await submitForgotPassword(email: email)
        case .resetPassword(let token, let newPassword, let confirmPassword):
            await submitResetPassword(
                token: token,
                newPassword: newPassword,
                confirmPassword: confirmPassword
            )
        }
    }

    private func clearFeedback() {
        fieldErrors = [:]
        bannerError = nil
        isNetworkError = false
        infoMessage = nil
    }

    private func applyAuthError(_ error: AuthError, allowedFields: Set<String>) {
        switch error {
        case .networkUnavailable:
            fieldErrors = [:]
            bannerError = error.userMessage
            isNetworkError = true
        case .serverError(let statusCode, _, let message, let rawFieldErrors):
            isNetworkError = false
            // Do not retain credentials for non-retryable client errors.
            if statusCode < 500 {
                lastAction = nil
            }
            // Keep only field errors that the active form renders so unknown errors stay visible.
            let visibleFieldErrors = rawFieldErrors.filter { allowedFields.contains($0.key) }
            fieldErrors = visibleFieldErrors
            bannerError = visibleFieldErrors.isEmpty ? message : nil
        case .invalidResponse:
            fieldErrors = [:]
            bannerError = error.userMessage
            isNetworkError = false
        }
    }
}
