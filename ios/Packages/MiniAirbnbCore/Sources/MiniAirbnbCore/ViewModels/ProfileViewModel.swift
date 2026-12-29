import Foundation
import Observation

@MainActor
@Observable
public final class ProfileViewModel {
    private enum RetryableAction {
        case refreshProfile
        case saveProfile(fullName: String, phone: String?, bio: String?)
        case uploadAvatar(AvatarUploadData)
        case switchMode(UserMode)
    }

    private static let avatarErrorCodes: Set<String> = [
        "MISSING_FILE",
        "INVALID_FILE_TYPE",
        "FILE_TOO_LARGE",
    ]

    public private(set) var user: AuthUser
    public private(set) var isRefreshing = false
    public private(set) var isSavingProfile = false
    public private(set) var isUploadingAvatar = false
    public private(set) var isSwitchingMode = false
    public private(set) var fieldErrors: [String: String] = [:]
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false
    public private(set) var infoMessage: String?

    public var resolvedAvatarURL: URL? { repository.resolveAvatarURL(path: user.avatarURL) }

    private let repository: any ProfileRepository
    private let onUserUpdated: (@MainActor (AuthUser) -> Void)?
    private var lastAction: RetryableAction?
    // Monotonic token prevents a stale response from overwriting newer profile mutations.
    private var latestRequestID = 0
    private var latestRefreshID = 0
    private var latestMutationID = 0

    private var isMutating: Bool { isSavingProfile || isUploadingAvatar || isSwitchingMode }

    public init(
        initialUser: AuthUser,
        repository: any ProfileRepository,
        onUserUpdated: (@MainActor (AuthUser) -> Void)? = nil
    ) {
        self.user = initialUser
        self.repository = repository
        self.onUserUpdated = onUserUpdated
    }

    public func syncUser(_ updatedUser: AuthUser) {
        guard user != updatedUser else {
            return
        }
        // Invalidate any in-flight refresh so stale responses cannot revert a newer shell update.
        latestRequestID += 1
        user = updatedUser
    }

    public func clearFieldError(for field: String) {
        fieldErrors.removeValue(forKey: field)
    }

    public func clearBannerError() {
        bannerError = nil
        isNetworkError = false
    }

    public func refreshProfile() async {
        guard !isRefreshing, !isMutating else {
            return
        }

        latestRequestID += 1
        let requestID = latestRequestID
        latestRefreshID += 1
        let refreshID = latestRefreshID
        isRefreshing = true
        bannerError = nil
        isNetworkError = false
        lastAction = .refreshProfile

        defer {
            if latestRefreshID == refreshID {
                isRefreshing = false
            }
        }

        do {
            let fetchedUser = try await repository.fetchProfile()
            guard latestRequestID == requestID else {
                return
            }
            applyUpdatedUser(fetchedUser)
            bannerError = nil
            isNetworkError = false
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as AuthError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(error, allowedFields: [])
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = AuthError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    public func saveProfile(fullName: String, phone: String?, bio: String?) async {
        guard !isMutating else {
            return
        }

        clearFeedback()
        let validationErrors = ProfileValidation.validateProfile(
            fullName: fullName,
            phone: phone,
            bio: bio
        )
        if !validationErrors.isEmpty {
            // Supersede any in-flight refresh so its failure cannot wipe current form errors.
            latestRequestID += 1
            lastAction = nil
            fieldErrors = validationErrors
            return
        }

        latestRequestID += 1
        let requestID = latestRequestID
        latestMutationID += 1
        let mutationID = latestMutationID
        isSavingProfile = true
        lastAction = .saveProfile(fullName: fullName, phone: phone, bio: bio)

        defer {
            if latestMutationID == mutationID {
                isSavingProfile = false
            }
        }

        do {
            let updatedUser = try await repository.updateProfile(
                fullName: fullName,
                phone: phone,
                bio: bio
            )
            guard latestRequestID == requestID else {
                return
            }
            applyUpdatedUser(updatedUser)
            clearFeedback()
            infoMessage = "Profile updated."
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as AuthError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(
                error,
                allowedFields: [
                    ProfileFieldKey.fullName,
                    ProfileFieldKey.phone,
                    ProfileFieldKey.bio,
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

    public func uploadAvatar(_ avatar: AvatarUploadData) async {
        guard !isMutating else {
            return
        }

        clearFeedback()
        if let avatarError = ProfileValidation.validateAvatar(avatar) {
            // Supersede any in-flight refresh so its failure cannot wipe the avatar error.
            latestRequestID += 1
            lastAction = nil
            fieldErrors = [ProfileFieldKey.avatar: avatarError]
            return
        }

        latestRequestID += 1
        let requestID = latestRequestID
        latestMutationID += 1
        let mutationID = latestMutationID
        isUploadingAvatar = true
        lastAction = .uploadAvatar(avatar)

        defer {
            if latestMutationID == mutationID {
                isUploadingAvatar = false
            }
        }

        do {
            let updatedUser = try await repository.uploadAvatar(avatar)
            guard latestRequestID == requestID else {
                return
            }
            applyUpdatedUser(updatedUser)
            clearFeedback()
            infoMessage = "Avatar updated."
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as AuthError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(
                error,
                allowedFields: [ProfileFieldKey.avatar],
                mapAvatarErrorCodes: true
            )
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = AuthError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    public func switchMode(to mode: UserMode) async {
        guard !isMutating, mode != user.activeMode else {
            return
        }

        clearFeedback()
        latestRequestID += 1
        let requestID = latestRequestID
        latestMutationID += 1
        let mutationID = latestMutationID
        isSwitchingMode = true
        lastAction = .switchMode(mode)

        defer {
            if latestMutationID == mutationID {
                isSwitchingMode = false
            }
        }

        do {
            let updatedUser = try await repository.updateActiveMode(mode)
            guard latestRequestID == requestID else {
                return
            }
            applyUpdatedUser(updatedUser)
            clearFeedback()
            infoMessage = "Switched to \(updatedUser.activeMode.displayLabel) mode."
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as AuthError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(error, allowedFields: [])
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = AuthError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    public func retryLastAction() async {
        guard !isMutating, let action = lastAction else {
            return
        }

        switch action {
        case .refreshProfile:
            await refreshProfile()
        case .saveProfile(let fullName, let phone, let bio):
            await saveProfile(fullName: fullName, phone: phone, bio: bio)
        case .uploadAvatar(let avatar):
            await uploadAvatar(avatar)
        case .switchMode(let mode):
            await switchMode(to: mode)
        }
    }

    private func applyUpdatedUser(_ updatedUser: AuthUser) {
        user = updatedUser
        onUserUpdated?(updatedUser)
    }

    private func clearFeedback() {
        fieldErrors = [:]
        bannerError = nil
        isNetworkError = false
        infoMessage = nil
    }

    private func applyError(
        _ error: AuthError,
        allowedFields: Set<String>,
        mapAvatarErrorCodes: Bool = false
    ) {
        switch error {
        case .networkUnavailable:
            fieldErrors = [:]
            bannerError = error.userMessage
            isNetworkError = true
        case .serverError(let statusCode, let code, let message, let rawFieldErrors):
            isNetworkError = false
            // Do not retain payloads for non-retryable client errors.
            if statusCode < 500 {
                lastAction = nil
            }
            var visibleFieldErrors = rawFieldErrors.filter { allowedFields.contains($0.key) }
            if mapAvatarErrorCodes,
                visibleFieldErrors[ProfileFieldKey.avatar] == nil,
                Self.avatarErrorCodes.contains(code)
            {
                visibleFieldErrors[ProfileFieldKey.avatar] = message
            }
            fieldErrors = visibleFieldErrors
            bannerError = visibleFieldErrors.isEmpty ? message : nil
        case .invalidResponse:
            fieldErrors = [:]
            bannerError = error.userMessage
            isNetworkError = false
        }
    }
}
