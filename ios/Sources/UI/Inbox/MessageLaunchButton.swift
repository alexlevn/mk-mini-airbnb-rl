import Foundation
import MiniAirbnbCore
import SwiftUI

struct MessageLaunchButton: View {
    enum Style {
        case bordered
        case prominent
    }

    let title: String
    let conversationRepository: any ConversationRepository
    let listingID: String?
    let bookingID: String?
    let style: Style
    let onConversationOpened: (ConversationSummary) -> Void

    @State private var pendingRequest: PendingLaunchRequest?
    @State private var nextRequestID = 0
    @State private var bannerError: String?
    @State private var isNetworkError = false
    @State private var canRetry = false

    init(
        title: String,
        conversationRepository: any ConversationRepository,
        listingID: String? = nil,
        bookingID: String? = nil,
        style: Style = .bordered,
        onConversationOpened: @escaping (ConversationSummary) -> Void
    ) {
        self.title = title
        self.conversationRepository = conversationRepository
        self.listingID = listingID
        self.bookingID = bookingID
        self.style = style
        self.onConversationOpened = onConversationOpened
    }

    private var isLoading: Bool {
        pendingRequest != nil
    }

    private var hasTargetIdentifier: Bool {
        Self.hasNonEmptyIdentifier(listingID) || Self.hasNonEmptyIdentifier(bookingID)
    }

    private var targetKey: String {
        "\(listingID ?? "")|\(bookingID ?? "")"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            actionButton

            if let bannerError {
                AuthErrorBanner(
                    message: bannerError,
                    isNetworkError: isNetworkError,
                    showRetry: isNetworkError || canRetry,
                    isRetrying: isLoading,
                    onRetry: triggerOpenConversation
                )
            }
        }
        .task(id: pendingRequest) {
            guard let request = pendingRequest else {
                return
            }
            defer {
                if pendingRequest == request {
                    pendingRequest = nil
                }
            }
            await openConversation(request: request)
        }
        .onChange(of: targetKey) { _, _ in
            pendingRequest = nil
            bannerError = nil
            isNetworkError = false
            canRetry = false
        }
    }

    @ViewBuilder
    private var actionButton: some View {
        switch style {
        case .bordered:
            Button(action: triggerOpenConversation) {
                buttonLabel
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
            .disabled(isLoading || !hasTargetIdentifier)
            .accessibilityLabel(isLoading ? "Opening conversation" : title)
        case .prominent:
            Button(action: triggerOpenConversation) {
                buttonLabel
            }
            .buttonStyle(.borderedProminent)
            .tint(AppTheme.Colors.accent)
            .disabled(isLoading || !hasTargetIdentifier)
            .accessibilityLabel(isLoading ? "Opening conversation" : title)
        }
    }

    private var buttonLabel: some View {
        HStack(spacing: 8) {
            if isLoading {
                ProgressView()
                    .controlSize(.small)
                    .accessibilityHidden(true)
            } else {
                Image(systemName: "bubble.left.and.bubble.right")
                    .accessibilityHidden(true)
            }

            Text(isLoading ? "Opening conversation..." : title)
                .font(AppTheme.Fonts.buttonLabel)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, minHeight: 44)
        .contentShape(Rectangle())
    }

    private func triggerOpenConversation() {
        // Prevent duplicate create/open requests while one is already running.
        guard pendingRequest == nil, hasTargetIdentifier else {
            return
        }
        nextRequestID += 1
        pendingRequest = PendingLaunchRequest(
            id: nextRequestID,
            listingID: listingID,
            bookingID: bookingID
        )
    }

    private func openConversation(request: PendingLaunchRequest) async {
        bannerError = nil
        isNetworkError = false
        canRetry = false

        do {
            let conversation = try await conversationRepository.createOrOpenConversation(
                listingID: request.listingID,
                bookingID: request.bookingID
            )
            guard !Task.isCancelled,
                request.listingID == listingID,
                request.bookingID == bookingID
            else {
                return
            }
            bannerError = nil
            isNetworkError = false
            canRetry = false
            onConversationOpened(conversation)
        } catch is CancellationError {
            return
        } catch let error as ConversationError {
            guard !Task.isCancelled,
                request.listingID == listingID,
                request.bookingID == bookingID
            else {
                return
            }
            bannerError = error.displayMessage
            isNetworkError = error.isNetworkError
            canRetry = Self.isRetryable(error)
        } catch {
            guard !Task.isCancelled,
                request.listingID == listingID,
                request.bookingID == bookingID
            else {
                return
            }
            bannerError = ConversationError.invalidResponse.displayMessage
            isNetworkError = false
            canRetry = true
        }
    }

    private static func isRetryable(_ error: ConversationError) -> Bool {
        switch error {
        case .network, .api, .invalidResponse:
            return true
        case .unauthorized, .forbidden, .notFound, .validation:
            return false
        }
    }

    private static func hasNonEmptyIdentifier(_ identifier: String?) -> Bool {
        guard let identifier else {
            return false
        }
        return !identifier.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

private struct PendingLaunchRequest: Equatable {
    let id: Int
    let listingID: String?
    let bookingID: String?
}

// MARK: - Previews

private final class PreviewConversationRepository: ConversationRepository, Sendable {
    var apiBaseURL: URL { URL(filePath: "/") }

    func resolveMediaURL(path: String?) -> URL? { nil }

    func createOrOpenConversation(
        listingID: String?,
        bookingID: String?
    ) async throws -> ConversationSummary {
        ConversationSummary(
            id: "conv-preview-1",
            listingID: listingID ?? "listing-1",
            bookingID: bookingID,
            guestID: "usr-guest",
            hostID: "usr-host",
            viewerRole: .guest,
            listing: BookingListingSummary(
                id: listingID ?? "listing-1",
                title: "Sunlit Cedar Loft",
                propertyType: .apartment,
                city: "Portland",
                neighborhood: "Pearl District",
                coverPhotoURL: nil
            ),
            booking: nil,
            counterpart: ConversationParticipant(
                id: "usr-host",
                fullName: "Jordan Lee",
                avatarURL: nil
            ),
            lastMessage: nil,
            unreadCount: 0,
            lastMessageAt: nil,
            createdAt: "2027-05-01T10:00:00.000Z"
        )
    }

    func fetchConversations() async throws -> [ConversationSummary] { [] }

    func fetchConversationDetail(id: String) async throws -> ConversationDetailResponse {
        throw ConversationError.notFound("Preview only.")
    }

    func sendMessage(
        conversationID: String,
        body: String
    ) async throws -> SendConversationMessageResponse {
        throw ConversationError.notFound("Preview only.")
    }

    func markConversationRead(
        conversationID: String
    ) async throws -> MarkConversationReadResponse {
        throw ConversationError.notFound("Preview only.")
    }
}

#Preview("MessageLaunchButton - Light") {
    VStack(spacing: 16) {
        MessageLaunchButton(
            title: "Message Host",
            conversationRepository: PreviewConversationRepository(),
            listingID: "listing-1",
            onConversationOpened: { _ in }
        )
        MessageLaunchButton(
            title: "Message Guest",
            conversationRepository: PreviewConversationRepository(),
            bookingID: "booking-1",
            style: .prominent,
            onConversationOpened: { _ in }
        )
    }
    .padding(16)
    .background(AppTheme.Colors.background)
    .preferredColorScheme(.light)
}

#Preview("MessageLaunchButton - Dark") {
    VStack(spacing: 16) {
        MessageLaunchButton(
            title: "Message Host",
            conversationRepository: PreviewConversationRepository(),
            listingID: "listing-1",
            onConversationOpened: { _ in }
        )
        MessageLaunchButton(
            title: "Message Guest",
            conversationRepository: PreviewConversationRepository(),
            bookingID: "booking-1",
            style: .prominent,
            onConversationOpened: { _ in }
        )
    }
    .padding(16)
    .background(AppTheme.Colors.background)
    .preferredColorScheme(.dark)
}
