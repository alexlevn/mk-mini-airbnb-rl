import MiniAirbnbCore
import SwiftUI

struct RegisterScreen: View {
    private enum Field {
        case fullName
        case email
        case password
    }

    let state: AuthFormState
    let onFieldChange: (String) -> Void
    let onSubmit: (String, String, String) -> Void
    let onRetry: () -> Void
    let onOpenLogin: () -> Void
    let onOpenHealthStatus: () -> Void

    @State private var fullName = ""
    @State private var email = ""
    @State private var password = ""
    @FocusState private var focusedField: Field?

    var body: some View {
        AuthScreenContainer(
            navigationTitle: "Create account",
            heading: "Join Mini-airbnb",
            subtitle: "Create your account to book stays and manage your trips."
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

                fullNameField
                emailField
                passwordField

                AuthPrimaryButton(
                    title: "Create account",
                    loadingTitle: "Creating account...",
                    isLoading: state.isSubmitting,
                    action: submitForm
                )

                Divider()

                VStack(alignment: .leading, spacing: 4) {
                    AuthLinkButton(
                        title: "Already have an account? Sign in",
                        isDisabled: state.isSubmitting,
                        action: onOpenLogin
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

    private var fullNameField: some View {
        AuthFieldBlock(
            label: "Full name",
            errorMessage: state.fieldError(for: AuthFieldKey.fullName)
        ) {
            TextField("Alex Morgan", text: $fullName)
                .textContentType(.name)
                .textInputAutocapitalization(.words)
                .submitLabel(.next)
                .focused($focusedField, equals: .fullName)
                .onSubmit { focusedField = .email }
                .onChange(of: fullName) { _, _ in
                    onFieldChange(AuthFieldKey.fullName)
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
            helperText: "Use at least 8 characters.",
            errorMessage: state.fieldError(for: AuthFieldKey.password)
        ) {
            AuthPasswordInput(
                placeholder: "Create a password",
                text: $password,
                contentType: .newPassword,
                submitLabel: .done,
                onSubmit: submitForm
            )
            .focused($focusedField, equals: .password)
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
        onSubmit(fullName, email, password)
    }
}

#Preview("Register - Light") {
    RegisterScreen(
        state: AuthFormState(),
        onFieldChange: { _ in },
        onSubmit: { _, _, _ in },
        onRetry: {},
        onOpenLogin: {},
        onOpenHealthStatus: {}
    )
    .preferredColorScheme(.light)
}

#Preview("Register Validation - Dark") {
    RegisterScreen(
        state: AuthFormState(
            fieldErrors: [
                AuthFieldKey.email: "An account with this email already exists.",
                AuthFieldKey.password: "Password must be at least 8 characters.",
            ]
        ),
        onFieldChange: { _ in },
        onSubmit: { _, _, _ in },
        onRetry: {},
        onOpenLogin: {},
        onOpenHealthStatus: {}
    )
    .preferredColorScheme(.dark)
}
