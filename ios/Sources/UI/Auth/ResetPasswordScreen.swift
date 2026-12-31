import MiniAirbnbCore
import SwiftUI

struct ResetPasswordScreen: View {
    private enum Field {
        case token
        case newPassword
        case confirmPassword
    }

    let state: AuthFormState
    let onFieldChange: (String) -> Void
    let onSubmit: (String, String, String) -> Void
    let onRetry: () -> Void
    let onOpenForgotPassword: () -> Void
    let onOpenLogin: () -> Void

    @State private var resetCode = ""
    @State private var newPassword = ""
    @State private var confirmPassword = ""
    @FocusState private var focusedField: Field?

    var body: some View {
        AuthScreenContainer(
            navigationTitle: "Reset password",
            heading: "Choose a new password",
            subtitle:
                "Enter the one-time reset code from your email and confirm your new password."
        ) {
            AuthCard {
                if let bannerError = state.bannerError {
                    AuthErrorBanner(
                        message: bannerError,
                        isNetworkError: state.isNetworkError,
                        isRetrying: state.isSubmitting,
                        onRetry: onRetry
                    )
                }

                resetCodeField
                newPasswordField
                confirmPasswordField

                AuthPrimaryButton(
                    title: "Reset password",
                    loadingTitle: "Resetting password...",
                    isLoading: state.isSubmitting,
                    action: submitForm
                )

                Divider()

                VStack(alignment: .leading, spacing: 4) {
                    AuthLinkButton(
                        title: "Need a new reset code?",
                        isDisabled: state.isSubmitting,
                        action: onOpenForgotPassword
                    )
                    AuthLinkButton(
                        title: "Back to sign in",
                        isDisabled: state.isSubmitting,
                        action: onOpenLogin
                    )
                }
            }
        }
    }

    private var resetCodeField: some View {
        AuthFieldBlock(
            label: "Reset code",
            helperText: "Copy the reset code from your local inbox email.",
            errorMessage: state.fieldError(for: AuthFieldKey.token)
        ) {
            TextField("Paste reset code", text: $resetCode)
                .font(AppTheme.Fonts.monoFootnote)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.next)
                .focused($focusedField, equals: .token)
                .onSubmit { focusedField = .newPassword }
                .onChange(of: resetCode) { _, _ in
                    onFieldChange(AuthFieldKey.token)
                }
        }
    }

    private var newPasswordField: some View {
        AuthFieldBlock(
            label: "New password",
            helperText: "Use at least 8 characters.",
            errorMessage: state.fieldError(for: AuthFieldKey.newPassword)
        ) {
            AuthPasswordInput(
                placeholder: "Enter new password",
                text: $newPassword,
                contentType: .newPassword,
                submitLabel: .next,
                onSubmit: { focusedField = .confirmPassword }
            )
            .focused($focusedField, equals: .newPassword)
            .onChange(of: newPassword) { _, _ in
                onFieldChange(AuthFieldKey.newPassword)
                // Clear stale mismatch errors as soon as the primary password changes.
                onFieldChange(AuthFieldKey.confirmPassword)
            }
        }
    }

    private var confirmPasswordField: some View {
        AuthFieldBlock(
            label: "Confirm new password",
            errorMessage: state.fieldError(for: AuthFieldKey.confirmPassword)
        ) {
            AuthPasswordInput(
                placeholder: "Re-enter new password",
                text: $confirmPassword,
                contentType: .newPassword,
                submitLabel: .done,
                onSubmit: submitForm
            )
            .focused($focusedField, equals: .confirmPassword)
            .onChange(of: confirmPassword) { _, _ in
                onFieldChange(AuthFieldKey.confirmPassword)
            }
        }
    }

    private func submitForm() {
        guard !state.isSubmitting else {
            return
        }
        focusedField = nil
        onSubmit(resetCode, newPassword, confirmPassword)
    }
}

#Preview("Reset Password - Light") {
    ResetPasswordScreen(
        state: AuthFormState(),
        onFieldChange: { _ in },
        onSubmit: { _, _, _ in },
        onRetry: {},
        onOpenForgotPassword: {},
        onOpenLogin: {}
    )
    .preferredColorScheme(.light)
}

#Preview("Reset Password Error - Dark") {
    ResetPasswordScreen(
        state: AuthFormState(
            fieldErrors: [
                AuthFieldKey.confirmPassword: "Passwords do not match."
            ],
            bannerError: "This reset code has already been used."
        ),
        onFieldChange: { _ in },
        onSubmit: { _, _, _ in },
        onRetry: {},
        onOpenForgotPassword: {},
        onOpenLogin: {}
    )
    .preferredColorScheme(.dark)
}
