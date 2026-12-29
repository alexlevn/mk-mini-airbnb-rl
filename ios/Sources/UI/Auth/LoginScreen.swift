import MiniAirbnbCore
import SwiftUI

struct LoginScreen: View {
    private enum Field {
        case email
        case password
    }

    let state: AuthFormState
    let onFieldChange: (String) -> Void
    let onSubmit: (String, String) -> Void
    let onRetry: () -> Void
    let onOpenRegister: () -> Void
    let onOpenForgotPassword: () -> Void
    let onOpenHealthStatus: () -> Void

    @State private var email = ""
    @State private var password = ""
    @FocusState private var focusedField: Field?

    var body: some View {
        AuthScreenContainer(
            navigationTitle: "Sign in",
            heading: "Welcome back",
            subtitle: "Sign in with your Mini-airbnb email and password."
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
                passwordField

                AuthPrimaryButton(
                    title: "Sign in",
                    loadingTitle: "Signing in...",
                    isLoading: state.isSubmitting,
                    action: submitForm
                )

                Divider()

                VStack(alignment: .leading, spacing: 4) {
                    AuthLinkButton(
                        title: "Forgot password?",
                        isDisabled: state.isSubmitting,
                        action: onOpenForgotPassword
                    )
                    AuthLinkButton(
                        title: "Need an account? Create account",
                        isDisabled: state.isSubmitting,
                        action: onOpenRegister
                    )
                    AuthLinkButton(
                        title: "Local API Status",
                        isDisabled: state.isSubmitting,
                        action: onOpenHealthStatus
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
                .submitLabel(.next)
                .focused($focusedField, equals: .email)
                .onSubmit { focusedField = .password }
                .onChange(of: email) { _, _ in
                    onFieldChange(AuthFieldKey.email)
                }
        }
    }

    private var passwordField: some View {
        AuthFieldBlock(
            label: "Password",
            errorMessage: state.fieldError(for: AuthFieldKey.password)
        ) {
            SecureField("Enter your password", text: $password)
                .textContentType(.password)
                .submitLabel(.done)
                .focused($focusedField, equals: .password)
                .onSubmit(submitForm)
                .onChange(of: password) { _, _ in
                    onFieldChange(AuthFieldKey.password)
                }
        }
    }

    private func submitForm() {
        guard !state.isSubmitting else {
            return
        }
        focusedField = nil
        onSubmit(email, password)
    }
}

#Preview("Login - Light") {
    LoginScreen(
        state: AuthFormState(
            infoMessage: "Your password has been updated. You can now sign in."
        ),
        onFieldChange: { _ in },
        onSubmit: { _, _ in },
        onRetry: {},
        onOpenRegister: {},
        onOpenForgotPassword: {},
        onOpenHealthStatus: {}
    )
    .preferredColorScheme(.light)
}

#Preview("Login Error - Dark") {
    LoginScreen(
        state: AuthFormState(
            fieldErrors: [AuthFieldKey.email: "Enter a valid email address."],
            bannerError:
                "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry.",
            isNetworkError: true
        ),
        onFieldChange: { _ in },
        onSubmit: { _, _ in },
        onRetry: {},
        onOpenRegister: {},
        onOpenForgotPassword: {},
        onOpenHealthStatus: {}
    )
    .preferredColorScheme(.dark)
}
