import MiniAirbnbCore
import SwiftUI

struct AuthRoute: View {
    @State private var viewModel: AuthViewModel
    @State private var pendingAction: PendingAuthAction?
    @State private var nextActionID = 0
    @State private var activeSheet: AuthSheet?

    private let profileRepository: any ProfileRepository
    private let listingRepository: any ListingRepository
    private let calendarRepository: any CalendarRepository
    private let exploreRepository: any ExploreRepository
    private let bookingRepository: any BookingRepository
    private let hostBookingRepository: any HostBookingRepository
    private let conversationRepository: any ConversationRepository
    private let notificationRepository: any NotificationRepository
    private let favoriteRepository: any FavoriteRepository
    private let reviewRepository: any ReviewRepository
    private let healthRepository: any HealthRepository
    private let apiBaseURLDisplay: String

    init(
        authRepository: any AuthRepository,
        profileRepository: any ProfileRepository,
        listingRepository: any ListingRepository,
        calendarRepository: any CalendarRepository,
        exploreRepository: any ExploreRepository,
        bookingRepository: any BookingRepository,
        hostBookingRepository: any HostBookingRepository,
        conversationRepository: any ConversationRepository,
        notificationRepository: any NotificationRepository,
        favoriteRepository: any FavoriteRepository,
        reviewRepository: any ReviewRepository,
        healthRepository: any HealthRepository,
        apiBaseURLDisplay: String
    ) {
        _viewModel = State(initialValue: AuthViewModel(repository: authRepository))
        self.profileRepository = profileRepository
        self.listingRepository = listingRepository
        self.calendarRepository = calendarRepository
        self.exploreRepository = exploreRepository
        self.bookingRepository = bookingRepository
        self.hostBookingRepository = hostBookingRepository
        self.conversationRepository = conversationRepository
        self.notificationRepository = notificationRepository
        self.favoriteRepository = favoriteRepository
        self.reviewRepository = reviewRepository
        self.healthRepository = healthRepository
        self.apiBaseURLDisplay = apiBaseURLDisplay
    }

    var body: some View {
        contentView
            .task {
                await viewModel.restoreSession()
            }
            .task(id: pendingAction) {
                guard let action = pendingAction else {
                    return
                }
                await perform(action.kind)
            }
            .sheet(item: $activeSheet) { sheet in
                switch sheet {
                case .healthStatus:
                    HealthStatusSheet(
                        repository: healthRepository,
                        apiBaseURLDisplay: apiBaseURLDisplay,
                        onClose: { activeSheet = nil }
                    )
                }
            }
    }

    @ViewBuilder
    private var contentView: some View {
        let formState = AuthFormState(
            isSubmitting: viewModel.isSubmitting,
            fieldErrors: viewModel.fieldErrors,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            infoMessage: viewModel.infoMessage
        )

        switch viewModel.state {
        case .checkingSession:
            SessionCheckingView()
        case .sessionError(let message):
            SessionErrorView(
                message: message,
                isNetworkError: viewModel.isNetworkError,
                isRetrying: viewModel.isSubmitting,
                onRetry: { enqueue(.retryLastAction) },
                onOpenHealthStatus: { activeSheet = .healthStatus }
            )
        case .unauthenticated(let step):
            unauthenticatedView(step: step, formState: formState)
        case .authenticated(let user):
            MainShellView(
                user: user,
                profileRepository: profileRepository,
                listingRepository: listingRepository,
                calendarRepository: calendarRepository,
                exploreRepository: exploreRepository,
                bookingRepository: bookingRepository,
                hostBookingRepository: hostBookingRepository,
                conversationRepository: conversationRepository,
                notificationRepository: notificationRepository,
                favoriteRepository: favoriteRepository,
                reviewRepository: reviewRepository,
                isSigningOut: viewModel.isSubmitting,
                authBannerError: viewModel.bannerError,
                isAuthNetworkError: viewModel.isNetworkError,
                onUserUpdated: { updatedUser in
                    viewModel.updateAuthenticatedUser(updatedUser)
                },
                onSignOut: { enqueue(.logout) },
                onRetryAuth: { enqueue(.retryLastAction) },
                onOpenHealthStatus: { activeSheet = .healthStatus }
            )
            // Reset shell state when switching to a different account.
            .id(user.id)
        }
    }

    @ViewBuilder
    private func unauthenticatedView(step: AuthFlowStep, formState: AuthFormState) -> some View {
        switch step {
        case .login:
            LoginScreen(
                state: formState,
                onFieldChange: clearFeedbackForField,
                onSubmit: { email, password in
                    enqueue(.login(email: email, password: password))
                },
                onRetry: { enqueue(.retryLastAction) },
                onOpenRegister: { viewModel.selectStep(.register) },
                onOpenForgotPassword: { viewModel.selectStep(.forgotPassword) },
                onOpenHealthStatus: { activeSheet = .healthStatus }
            )
        case .register:
            RegisterScreen(
                state: formState,
                onFieldChange: clearFeedbackForField,
                onSubmit: { fullName, email, password in
                    enqueue(.register(fullName: fullName, email: email, password: password))
                },
                onRetry: { enqueue(.retryLastAction) },
                onOpenLogin: { viewModel.selectStep(.login) },
                onOpenHealthStatus: { activeSheet = .healthStatus }
            )
        case .forgotPassword:
            ForgotPasswordScreen(
                state: formState,
                onFieldChange: clearFeedbackForField,
                onSubmit: { email in
                    enqueue(.forgotPassword(email: email))
                },
                onRetry: { enqueue(.retryLastAction) },
                onOpenResetPassword: { viewModel.selectStep(.resetPassword) },
                onOpenLogin: { viewModel.selectStep(.login) }
            )
        case .resetPassword:
            ResetPasswordScreen(
                state: formState,
                onFieldChange: clearFeedbackForField,
                onSubmit: { token, newPassword, confirmPassword in
                    enqueue(
                        .resetPassword(
                            token: token,
                            newPassword: newPassword,
                            confirmPassword: confirmPassword
                        )
                    )
                },
                onRetry: { enqueue(.retryLastAction) },
                onOpenForgotPassword: { viewModel.selectStep(.forgotPassword) },
                onOpenLogin: { viewModel.selectStep(.login) }
            )
        }
    }

    private func clearFeedbackForField(_ field: String) {
        viewModel.clearFieldError(for: field)
        viewModel.clearBannerError()
    }

    private func enqueue(_ kind: PendingAuthAction.Kind) {
        // Avoid replacing an in-flight structured task while a request is active.
        guard !viewModel.isSubmitting else {
            return
        }
        nextActionID += 1
        pendingAction = PendingAuthAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingAuthAction.Kind) async {
        switch kind {
        case .login(let email, let password):
            await viewModel.submitLogin(email: email, password: password)
        case .register(let fullName, let email, let password):
            await viewModel.submitRegister(fullName: fullName, email: email, password: password)
        case .logout:
            await viewModel.submitLogout()
        case .forgotPassword(let email):
            await viewModel.submitForgotPassword(email: email)
        case .resetPassword(let token, let newPassword, let confirmPassword):
            await viewModel.submitResetPassword(
                token: token,
                newPassword: newPassword,
                confirmPassword: confirmPassword
            )
        case .retryLastAction:
            await viewModel.retryLastAction()
        }
    }
}

private enum AuthSheet: Identifiable {
    case healthStatus

    var id: Self { self }
}

private struct PendingAuthAction: Equatable {
    enum Kind: Equatable {
        case login(email: String, password: String)
        case register(fullName: String, email: String, password: String)
        case logout
        case forgotPassword(email: String)
        case resetPassword(token: String, newPassword: String, confirmPassword: String)
        case retryLastAction
    }

    let id: Int
    let kind: Kind
}

struct AuthFormState: Equatable {
    let isSubmitting: Bool
    let fieldErrors: [String: String]
    let bannerError: String?
    let isNetworkError: Bool
    let infoMessage: String?

    init(
        isSubmitting: Bool = false,
        fieldErrors: [String: String] = [:],
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        infoMessage: String? = nil
    ) {
        self.isSubmitting = isSubmitting
        self.fieldErrors = fieldErrors
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.infoMessage = infoMessage
    }

    func fieldError(for key: String) -> String? {
        fieldErrors[key]
    }
}

struct AuthScreenContainer<Content: View>: View {
    let navigationTitle: LocalizedStringKey
    let heading: LocalizedStringKey
    let subtitle: LocalizedStringKey
    @ViewBuilder let content: () -> Content

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    AuthHeaderCard(heading: heading, subtitle: subtitle)
                    content()
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(AppTheme.Colors.background)
            .navigationTitle(navigationTitle)
            .navigationBarTitleDisplayMode(.large)
        }
    }
}

private struct AuthHeaderCard: View {
    let heading: LocalizedStringKey
    let subtitle: LocalizedStringKey

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(heading)
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)

            Text(subtitle)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
        .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
    }
}

struct AuthCard<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
        .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
    }
}

struct AuthInfoBanner: View {
    let message: String

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "checkmark.circle.fill")
                .foregroundStyle(AppTheme.Colors.successForeground)
                .accessibilityHidden(true)

            Text(message)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.successForeground)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.successBackground, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

struct AuthErrorBanner: View {
    let message: String
    let isNetworkError: Bool
    let showRetry: Bool
    let isRetrying: Bool
    let onRetry: () -> Void

    init(
        message: String,
        isNetworkError: Bool,
        showRetry: Bool? = nil,
        isRetrying: Bool,
        onRetry: @escaping () -> Void
    ) {
        self.message = message
        self.isNetworkError = isNetworkError
        self.showRetry = showRetry ?? isNetworkError
        self.isRetrying = isRetrying
        self.onRetry = onRetry
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 10) {
                Image(
                    systemName: isNetworkError
                        ? "wifi.exclamationmark" : "exclamationmark.triangle.fill"
                )
                .foregroundStyle(AppTheme.Colors.dangerForeground)
                .accessibilityHidden(true)

                Text(message)
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.dangerForeground)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .accessibilityElement(children: .combine)

            if showRetry {
                Button(action: onRetry) {
                    Text(isRetrying ? "Retrying..." : "Retry")
                        .font(AppTheme.Fonts.buttonLabel)
                        .frame(minWidth: 100, minHeight: 44)
                        .padding(.horizontal, 12)
                }
                .buttonStyle(.bordered)
                .tint(AppTheme.Colors.dangerForeground)
                .disabled(isRetrying)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.dangerBackground, in: AppTheme.Shapes.subtlePanel)
    }
}

struct AuthFieldBlock<Field: View>: View {
    let label: LocalizedStringKey
    let helperText: LocalizedStringKey?
    let errorMessage: String?
    @ViewBuilder let field: () -> Field

    init(
        label: LocalizedStringKey,
        helperText: LocalizedStringKey? = nil,
        errorMessage: String?,
        @ViewBuilder field: @escaping () -> Field
    ) {
        self.label = label
        self.helperText = helperText
        self.errorMessage = errorMessage
        self.field = field
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.primaryText)

            field()
                .font(AppTheme.Fonts.subheadline)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .frame(minHeight: 44)
                .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
                .overlay(
                    AppTheme.Shapes.subtlePanel.stroke(
                        errorMessage == nil
                            ? AppTheme.Colors.border : AppTheme.Colors.dangerForeground,
                        lineWidth: errorMessage == nil ? 0.5 : 1
                    )
                )

            if let errorMessage {
                Label {
                    Text(errorMessage)
                        .font(AppTheme.Fonts.metricLabel)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "exclamationmark.circle.fill")
                        .accessibilityHidden(true)
                }
                .foregroundStyle(AppTheme.Colors.dangerForeground)
                .accessibilityElement(children: .combine)
            } else if let helperText {
                Text(helperText)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

struct AuthPasswordInput: View {
    let placeholder: LocalizedStringKey
    @Binding var text: String
    let contentType: UITextContentType
    let submitLabel: SubmitLabel
    let onSubmit: () -> Void

    @State private var isVisible = false

    var body: some View {
        HStack(spacing: 8) {
            Group {
                if isVisible {
                    TextField(placeholder, text: $text)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                } else {
                    SecureField(placeholder, text: $text)
                }
            }
            .textContentType(contentType)
            .submitLabel(submitLabel)
            .onSubmit(onSubmit)

            Button {
                isVisible.toggle()
            } label: {
                Image(systemName: isVisible ? "eye.slash" : "eye")
                    .font(.body)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .frame(minWidth: 32, minHeight: 32)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(isVisible ? "Hide password" : "Show password")
        }
    }
}

struct AuthPrimaryButton: View {
    let title: LocalizedStringKey
    let loadingTitle: LocalizedStringKey
    let isLoading: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if isLoading {
                    ProgressView()
                        .accessibilityHidden(true)
                }
                Text(isLoading ? loadingTitle : title)
                    .font(AppTheme.Fonts.buttonLabel)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .tint(AppTheme.Colors.accent)
        .disabled(isLoading)
    }
}

struct AuthLinkButton: View {
    let title: LocalizedStringKey
    let isDisabled: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.accent)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isDisabled)
    }
}

private struct SessionCheckingView: View {
    var body: some View {
        AuthScreenContainer(
            navigationTitle: "Mini-airbnb",
            heading: "Restoring your session",
            subtitle: "Checking saved credentials with the local Mini-airbnb API."
        ) {
            AuthCard {
                HStack(spacing: 12) {
                    ProgressView()
                        .accessibilityHidden(true)
                    Text("Checking session status...")
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
            }
        }
    }
}

private struct SessionErrorView: View {
    let message: String
    let isNetworkError: Bool
    let isRetrying: Bool
    let onRetry: () -> Void
    let onOpenHealthStatus: () -> Void

    var body: some View {
        AuthScreenContainer(
            navigationTitle: "Mini-airbnb",
            heading: "Connection unavailable",
            subtitle: "We could not verify your saved session with the local API."
        ) {
            AuthCard {
                AuthErrorBanner(
                    message: message,
                    isNetworkError: isNetworkError,
                    showRetry: true,
                    isRetrying: isRetrying,
                    onRetry: onRetry
                )

                Button(action: onOpenHealthStatus) {
                    Label {
                        Text("Local API Status")
                            .font(AppTheme.Fonts.buttonLabel)
                    } icon: {
                        Image(systemName: "network")
                            .accessibilityHidden(true)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.bordered)
                .tint(AppTheme.Colors.accent)
                .disabled(isRetrying)
            }
        }
    }
}

private struct HealthStatusSheet: View {
    let repository: any HealthRepository
    let apiBaseURLDisplay: String
    let onClose: () -> Void

    var body: some View {
        HealthRoute(
            repository: repository,
            apiBaseURLDisplay: apiBaseURLDisplay
        )
        .presentationDragIndicator(.visible)
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 0) {
                Divider()
                Button(action: onClose) {
                    Text("Done")
                        .font(AppTheme.Fonts.buttonLabel)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.borderedProminent)
                .tint(AppTheme.Colors.accent)
                .padding(16)
            }
            .background(AppTheme.Colors.cardSurface)
        }
    }
}

#Preview("Checking Session - Light") {
    SessionCheckingView()
        .preferredColorScheme(.light)
}

#Preview("Session Error - Dark") {
    SessionErrorView(
        message:
            "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry.",
        isNetworkError: true,
        isRetrying: false,
        onRetry: {},
        onOpenHealthStatus: {}
    )
    .preferredColorScheme(.dark)
}
