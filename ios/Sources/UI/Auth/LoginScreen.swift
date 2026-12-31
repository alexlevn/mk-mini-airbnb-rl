import MiniAirbnbCore
import SwiftUI

struct LoginScreen: View {
    private enum Field {
        case email
        case password
    }

    private struct DemoAccount: Identifiable {
        let label: String
        let email: String
        var id: String { email }
    }

    private static let demoPassword = "12345678"
    private static let demoAccounts: [DemoAccount] = [
        DemoAccount(label: "Host 1 · Elena", email: "host1@demo.com"),
        DemoAccount(label: "Host 2 · Liam", email: "host2@demo.com"),
        DemoAccount(label: "Guest 1 · Marcus", email: "guest1@demo.com"),
        DemoAccount(label: "Guest 2 · Sofia", email: "guest2@demo.com"),
    ]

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

                demoAutofillSection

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
            AuthPasswordInput(
                placeholder: "Enter your password",
                text: $password,
                contentType: .password,
                submitLabel: .done,
                onSubmit: submitForm
            )
            .focused($focusedField, equals: .password)
            .onChange(of: password) { _, _ in
                onFieldChange(AuthFieldKey.password)
            }
        }
    }

    private var demoAutofillSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Auto-fill demo account")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                Spacer()
                Text("pw: \(Self.demoPassword)")
                    .font(AppTheme.Fonts.monoFootnote)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }

            LazyVGrid(
                columns: [
                    GridItem(.flexible(), spacing: 8),
                    GridItem(.flexible(), spacing: 8),
                ],
                spacing: 8
            ) {
                ForEach(Self.demoAccounts) { account in
                    Button {
                        email = account.email
                        password = Self.demoPassword
                        onFieldChange(AuthFieldKey.email)
                        onFieldChange(AuthFieldKey.password)
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(account.label)
                                .font(AppTheme.Fonts.metricLabel)
                                .foregroundStyle(AppTheme.Colors.primaryText)
                                .lineLimit(1)
                            Text(account.email)
                                .font(.caption2)
                                .foregroundStyle(AppTheme.Colors.secondaryText)
                                .lineLimit(1)
                        }
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(
                            AppTheme.Colors.subtleSurface,
                            in: AppTheme.Shapes.subtlePanel
                        )
                        .overlay(
                            AppTheme.Shapes.subtlePanel.stroke(
                                AppTheme.Colors.border,
                                lineWidth: 0.5
                            )
                        )
                    }
                    .buttonStyle(.plain)
                    .disabled(state.isSubmitting)
                }
            }
        }
        .padding(.top, 4)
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
