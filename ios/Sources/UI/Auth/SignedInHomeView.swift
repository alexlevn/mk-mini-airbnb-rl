import MiniAirbnbCore
import SwiftUI

struct SignedInHomeView: View {
    let user: AuthUser
    let isSigningOut: Bool
    let bannerError: String?
    let isNetworkError: Bool
    let onSignOut: () -> Void
    let onRetry: () -> Void
    let onOpenHealthStatus: () -> Void

    var body: some View {
        AuthScreenContainer(
            navigationTitle: "Mini-airbnb",
            heading: "Signed in",
            subtitle: "Your session is stored securely in the iOS Keychain."
        ) {
            if let bannerError {
                AuthCard {
                    AuthErrorBanner(
                        message: bannerError,
                        isNetworkError: isNetworkError,
                        isRetrying: isSigningOut,
                        onRetry: onRetry
                    )
                }
            }

            SignedInAccountCard(user: user)

            SignedInActionsCard(
                isSigningOut: isSigningOut,
                onSignOut: onSignOut,
                onOpenHealthStatus: onOpenHealthStatus
            )
        }
    }
}

private struct SignedInAccountCard: View {
    let user: AuthUser

    var body: some View {
        AuthCard {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 12) {
                    accountIdentity
                    Spacer(minLength: 8)
                    UserModeBadge(mode: user.activeMode)
                }
                VStack(alignment: .leading, spacing: 8) {
                    accountIdentity
                    UserModeBadge(mode: user.activeMode)
                }
            }
        }
    }

    private var accountIdentity: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(user.fullName)
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)

            Text(user.email)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}

private struct UserModeBadge: View {
    let mode: UserMode

    var body: some View {
        Label {
            Text(mode.displayLabel)
                .font(AppTheme.Fonts.badge)
        } icon: {
            Image(systemName: mode == .guest ? "suitcase.fill" : "house.fill")
                .accessibilityHidden(true)
        }
        .foregroundStyle(AppTheme.Colors.successForeground)
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(AppTheme.Colors.successBackground, in: AppTheme.Shapes.badge)
        .accessibilityElement(children: .combine)
    }
}

private struct SignedInActionsCard: View {
    let isSigningOut: Bool
    let onSignOut: () -> Void
    let onOpenHealthStatus: () -> Void

    var body: some View {
        AuthCard {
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
            .disabled(isSigningOut)

            Button(role: .destructive, action: onSignOut) {
                HStack(spacing: 8) {
                    if isSigningOut {
                        ProgressView()
                            .accessibilityHidden(true)
                    }
                    Text(isSigningOut ? "Signing out..." : "Sign out")
                        .font(AppTheme.Fonts.buttonLabel)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.dangerForeground)
            .disabled(isSigningOut)
        }
    }
}

#Preview("Signed In - Light") {
    SignedInHomeView(
        user: AuthUser(
            id: "usr-1",
            email: "alex@example.com",
            fullName: "Alex Morgan",
            phone: nil,
            avatarURL: nil,
            bio: nil,
            activeMode: .guest,
            role: .user,
            createdAt: "2026-12-29T12:00:00.000Z"
        ),
        isSigningOut: false,
        bannerError: nil,
        isNetworkError: false,
        onSignOut: {},
        onRetry: {},
        onOpenHealthStatus: {}
    )
    .preferredColorScheme(.light)
}

#Preview("Signed In Error - Dark") {
    SignedInHomeView(
        user: AuthUser(
            id: "usr-1",
            email: "alex@example.com",
            fullName: "Alex Morgan",
            phone: nil,
            avatarURL: nil,
            bio: nil,
            activeMode: .guest,
            role: .user,
            createdAt: "2026-12-29T12:00:00.000Z"
        ),
        isSigningOut: false,
        bannerError:
            "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry.",
        isNetworkError: true,
        onSignOut: {},
        onRetry: {},
        onOpenHealthStatus: {}
    )
    .preferredColorScheme(.dark)
}
