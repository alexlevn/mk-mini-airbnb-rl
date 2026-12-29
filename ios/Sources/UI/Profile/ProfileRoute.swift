import MiniAirbnbCore
import SwiftUI

struct ProfileRoute: View {
    let viewModel: ProfileViewModel
    let isSigningOut: Bool
    let authBannerError: String?
    let isAuthNetworkError: Bool
    let onSwitchMode: (UserMode) -> Void
    let onSignOut: () -> Void
    let onRetryAuth: () -> Void
    let onOpenHealthStatus: () -> Void

    @State private var pendingAction: PendingProfileAction?
    @State private var nextActionID = 0

    var body: some View {
        ProfileScreen(
            state: screenState,
            onFieldChange: clearFeedbackForField,
            onSaveProfile: { fullName, phone, bio in
                enqueue(.saveProfile(fullName: fullName, phone: phone, bio: bio))
            },
            onUploadAvatar: { avatarData in
                enqueue(.uploadAvatar(avatarData))
            },
            onSwitchMode: onSwitchMode,
            onRetry: { enqueue(.retryLastAction) },
            onRetryAuth: onRetryAuth,
            onOpenHealthStatus: onOpenHealthStatus,
            onSignOut: onSignOut
        )
        .task(id: pendingAction) {
            guard let action = pendingAction else {
                return
            }
            await perform(action.kind)
        }
    }

    private var screenState: ProfileScreenState {
        ProfileScreenState(
            user: viewModel.user,
            resolvedAvatarURL: viewModel.resolvedAvatarURL,
            isRefreshing: viewModel.isRefreshing,
            isSavingProfile: viewModel.isSavingProfile,
            isUploadingAvatar: viewModel.isUploadingAvatar,
            isSwitchingMode: viewModel.isSwitchingMode,
            isSigningOut: isSigningOut,
            fieldErrors: viewModel.fieldErrors,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            infoMessage: viewModel.infoMessage,
            authBannerError: authBannerError,
            isAuthNetworkError: isAuthNetworkError
        )
    }

    private var isMutating: Bool {
        viewModel.isSavingProfile
            || viewModel.isUploadingAvatar
            || viewModel.isSwitchingMode
            || isSigningOut
    }

    private func clearFeedbackForField(_ field: String) {
        viewModel.clearFieldError(for: field)
        viewModel.clearBannerError()
    }

    private func enqueue(_ kind: PendingProfileAction.Kind) {
        // Avoid cancelling an active profile mutation when a second tap arrives.
        guard !isMutating else {
            return
        }
        nextActionID += 1
        pendingAction = PendingProfileAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingProfileAction.Kind) async {
        switch kind {
        case .saveProfile(let fullName, let phone, let bio):
            await viewModel.saveProfile(fullName: fullName, phone: phone, bio: bio)
        case .uploadAvatar(let avatarData):
            await viewModel.uploadAvatar(avatarData)
        case .retryLastAction:
            await viewModel.retryLastAction()
        }
    }
}

private struct PendingProfileAction: Equatable {
    enum Kind: Equatable {
        case saveProfile(fullName: String, phone: String?, bio: String?)
        case uploadAvatar(AvatarUploadData)
        case retryLastAction
    }

    let id: Int
    let kind: Kind
}
