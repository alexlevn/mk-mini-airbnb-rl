import MiniAirbnbCore
import SwiftUI

struct ForgotPasswordScreen: View {
    let state: AuthFormState
    let onFieldChange: (String) -> Void
    let onSubmit: (String) -> Void
    let onRetry: () -> Void
    let onOpenResetPassword: () -> Void
    let onOpenLogin: () -> Void

    @State private var email = ""
    @FocusState private var isEmailFocused: Bool

    var body: some View {
        AuthScreenContainer(
            navigationTitle: "Forgot password",
            heading: "Request a reset code",
            subtitle:
                "Enter your email address and we will send password reset instructions with a one-time code."
        ) {
            AuthCard {
                if let infoMessage = state.infoMessage {
                    AuthInfoBanner(message: infoMessage)
                }

                if let bannerError = state.bannerError {
                    AuthErrorBanner(
                        message: bannerError,
                        isNetworkError: state.isNetworkError,
                        isRetrying: state.isSubmitting,
                        onRetry: onRetry
                    )
                }

                emailField

                AuthPrimaryButton(
                    title: "Send reset instructions",
                    loadingTitle: "Sending...",
                    isLoading: state.isSubmitting,
                    action: submitForm
                )

                Divider()

                VStack(alignment: .leading, spacing: 4) {
                    AuthLinkButton(
                        title: "Have a reset code? Reset password",
                        isDisabled: state.isSubmitting,
                        action: onOpenResetPassword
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

    private var emailField: some View {
        AuthFieldBlock(
            label: "Email",
            errorMessage: state.fieldError(for: AuthFieldKey.email)
        ) {
            TextField("you@example.com", text: $email)
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.send)
                .focused($isEmailFocused)
                .onSubmit(submitForm)
                .onChange(of: email) { _, _ in
                    onFieldChange(AuthFieldKey.email)
                }
        }
    }

    private func submitForm() {
        guard !state.isSubmitting else {
            return
        }
        isEmailFocused = false
        onSubmit(email)
    }
}

#Preview("Forgot Password - Light") {
    ForgotPasswordScreen(
        state: AuthFormState(
            infoMessage:
                "If an account with that email exists, password reset instructions have been sent."
        ),
        onFieldChange: { _ in },
        onSubmit: { _ in },
        onRetry: {},
        onOpenResetPassword: {},
        onOpenLogin: {}
    )
    .preferredColorScheme(.light)
}

#Preview("Forgot Password Error - Dark") {
    ForgotPasswordScreen(
        state: AuthFormState(
            bannerError:
                "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry.",
            isNetworkError: true
        ),
        onFieldChange: { _ in },
        onSubmit: { _ in },
        onRetry: {},
        onOpenResetPassword: {},
        onOpenLogin: {}
    )
    .preferredColorScheme(.dark)
}
