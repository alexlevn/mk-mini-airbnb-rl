import Foundation
import MiniAirbnbCore
import SwiftUI

enum MainShellTab: Hashable {
    case explore
    case trips
    case listings
    case bookings
    case inbox
    case profile
}

struct MainShellView: View {
    let user: AuthUser
    let isSigningOut: Bool
    let authBannerError: String?
    let isAuthNetworkError: Bool
    let onSignOut: () -> Void
    let onRetryAuth: () -> Void
    let onOpenHealthStatus: () -> Void

    private let listingRepository: any ListingRepository
    private let calendarRepository: any CalendarRepository
    private let exploreRepository: any ExploreRepository
    private let bookingRepository: any BookingRepository
    private let hostBookingRepository: any HostBookingRepository
    private let conversationRepository: any ConversationRepository

    @State private var profileViewModel: ProfileViewModel
    @State private var selectedTab: MainShellTab
    @State private var explorePath: [ExploreDestination] = []
    @State private var tripsPath: [TripsDestination] = []
    @State private var listingsPath: [HostListingsDestination] = []
    @State private var inboxPath: [InboxDestination] = []
    @State private var latestCreatedBooking: GuestBookingDetail?
    @State private var latestOpenedConversation: ConversationSummary?
    @State private var pendingAction: PendingShellAction?
    @State private var nextActionID = 0

    init(
        user: AuthUser,
        profileRepository: any ProfileRepository,
        listingRepository: any ListingRepository,
        calendarRepository: any CalendarRepository,
        exploreRepository: any ExploreRepository,
        bookingRepository: any BookingRepository,
        hostBookingRepository: any HostBookingRepository,
        conversationRepository: any ConversationRepository,
        isSigningOut: Bool,
        authBannerError: String?,
        isAuthNetworkError: Bool,
        onUserUpdated: @escaping @MainActor (AuthUser) -> Void,
        onSignOut: @escaping () -> Void,
        onRetryAuth: @escaping () -> Void,
        onOpenHealthStatus: @escaping () -> Void
    ) {
        self.user = user
        self.listingRepository = listingRepository
        self.calendarRepository = calendarRepository
        self.exploreRepository = exploreRepository
        self.bookingRepository = bookingRepository
        self.hostBookingRepository = hostBookingRepository
        self.conversationRepository = conversationRepository
        self.isSigningOut = isSigningOut
        self.authBannerError = authBannerError
        self.isAuthNetworkError = isAuthNetworkError
        self.onSignOut = onSignOut
        self.onRetryAuth = onRetryAuth
        self.onOpenHealthStatus = onOpenHealthStatus
        _profileViewModel = State(
            initialValue: ProfileViewModel(
                initialUser: user,
                repository: profileRepository,
                onUserUpdated: onUserUpdated
            )
        )
        _selectedTab = State(initialValue: user.activeMode == .host ? .listings : .explore)
    }

    private var activeUser: AuthUser {
        profileViewModel.user
    }

    private var isBusy: Bool {
        profileViewModel.isSavingProfile
            || profileViewModel.isUploadingAvatar
            || profileViewModel.isSwitchingMode
            || isSigningOut
    }

    var body: some View {
        TabView(selection: $selectedTab) {
            switch activeUser.activeMode {
            case .guest:
                Tab("Explore", systemImage: "magnifyingglass", value: MainShellTab.explore) {
                    exploreTab
                }
                Tab("Trips", systemImage: "suitcase", value: MainShellTab.trips) {
                    tripsTab
                }
            case .host:
                Tab("Listings", systemImage: "house", value: MainShellTab.listings) {
                    listingsTab
                }
                Tab("Bookings", systemImage: "calendar.badge.clock", value: MainShellTab.bookings) {
                    bookingsTab
                }
            }

            Tab("Inbox", systemImage: "bubble.left.and.bubble.right", value: MainShellTab.inbox) {
                inboxTab
            }

            Tab("Profile", systemImage: "person.crop.circle", value: MainShellTab.profile) {
                profileTab
            }
        }
        .tint(AppTheme.Colors.accent)
        .task {
            await profileViewModel.refreshProfile()
        }
        .task(id: pendingAction) {
            guard let action = pendingAction else {
                return
            }
            await perform(action.kind)
        }
        .onChange(of: user) { _, updatedUser in
            profileViewModel.syncUser(updatedUser)
        }
        .onChange(of: activeUser.activeMode) { _, newMode in
            reconcileSelectedTab(for: newMode)
        }
    }

    private var exploreTab: some View {
        NavigationStack(path: $explorePath) {
            ExploreRoute(
                exploreRepository: exploreRepository,
                bookingRepository: bookingRepository,
                conversationRepository: conversationRepository,
                currentUserID: activeUser.id,
                navigationPath: $explorePath,
                onBookingCreated: { createdBooking in
                    latestCreatedBooking = createdBooking
                    explorePath = []
                    tripsPath = [
                        .tripDetail(
                            bookingID: createdBooking.id,
                            initialBooking: createdBooking,
                            justCreated: true
                        )
                    ]
                    selectedTab = .trips
                },
                onOpenConversation: openConversation,
                header: {
                    ShellFeedbackSection(
                        bannerError: profileViewModel.bannerError,
                        isNetworkError: profileViewModel.isNetworkError,
                        infoMessage: profileViewModel.infoMessage,
                        authBannerError: authBannerError,
                        isAuthNetworkError: isAuthNetworkError,
                        isRetrying: profileViewModel.isRefreshing
                            || profileViewModel.isSwitchingMode,
                        isSigningOut: isSigningOut,
                        onRetry: { enqueue(.retryProfileAction) },
                        onRetryAuth: onRetryAuth
                    )
                },
                footer: {
                    ShellApiStatusCard(
                        isDisabled: isSigningOut,
                        onOpenHealthStatus: onOpenHealthStatus
                    )
                }
            )
            .toolbar {
                modeSwitchToolbarItem
            }
        }
    }

    private var tripsTab: some View {
        NavigationStack(path: $tripsPath) {
            TripsRoute(
                bookingRepository: bookingRepository,
                conversationRepository: conversationRepository,
                navigationPath: $tripsPath,
                createdBookingEvent: latestCreatedBooking,
                onConsumeCreatedBooking: {
                    latestCreatedBooking = nil
                },
                onExploreStays: {
                    selectedTab = .explore
                },
                onOpenConversation: openConversation,
                header: {
                    ShellFeedbackSection(
                        bannerError: profileViewModel.bannerError,
                        isNetworkError: profileViewModel.isNetworkError,
                        infoMessage: profileViewModel.infoMessage,
                        authBannerError: authBannerError,
                        isAuthNetworkError: isAuthNetworkError,
                        isRetrying: profileViewModel.isRefreshing
                            || profileViewModel.isSwitchingMode,
                        isSigningOut: isSigningOut,
                        onRetry: { enqueue(.retryProfileAction) },
                        onRetryAuth: onRetryAuth
                    )
                }
            )
            .toolbar {
                modeSwitchToolbarItem
            }
        }
    }

    private var listingsTab: some View {
        NavigationStack(path: $listingsPath) {
            HostListingsRoute(
                listingRepository: listingRepository,
                calendarRepository: calendarRepository,
                navigationPath: $listingsPath,
                header: {
                    ShellFeedbackSection(
                        bannerError: profileViewModel.bannerError,
                        isNetworkError: profileViewModel.isNetworkError,
                        infoMessage: profileViewModel.infoMessage,
                        authBannerError: authBannerError,
                        isAuthNetworkError: isAuthNetworkError,
                        isRetrying: profileViewModel.isRefreshing
                            || profileViewModel.isSwitchingMode,
                        isSigningOut: isSigningOut,
                        onRetry: { enqueue(.retryProfileAction) },
                        onRetryAuth: onRetryAuth
                    )

                    ShellProfileSummaryCard(
                        user: activeUser,
                        resolvedAvatarURL: profileViewModel.resolvedAvatarURL,
                        subtitle:
                            "Keep your host profile and photo up to date for incoming guests.",
                        onOpenProfile: { selectedTab = .profile }
                    )
                },
                footer: {
                    ShellApiStatusCard(
                        isDisabled: isSigningOut,
                        onOpenHealthStatus: onOpenHealthStatus
                    )
                }
            )
            .toolbar {
                modeSwitchToolbarItem
            }
        }
    }

    private var bookingsTab: some View {
        NavigationStack {
            HostBookingsRoute(
                hostBookingRepository: hostBookingRepository,
                conversationRepository: conversationRepository,
                onOpenConversation: openConversation,
                header: {
                    ShellFeedbackSection(
                        bannerError: profileViewModel.bannerError,
                        isNetworkError: profileViewModel.isNetworkError,
                        infoMessage: profileViewModel.infoMessage,
                        authBannerError: authBannerError,
                        isAuthNetworkError: isAuthNetworkError,
                        isRetrying: profileViewModel.isRefreshing
                            || profileViewModel.isSwitchingMode,
                        isSigningOut: isSigningOut,
                        onRetry: { enqueue(.retryProfileAction) },
                        onRetryAuth: onRetryAuth
                    )
                }
            )
            .toolbar {
                modeSwitchToolbarItem
            }
        }
    }

    private var inboxTab: some View {
        NavigationStack(path: $inboxPath) {
            InboxRoute(
                conversationRepository: conversationRepository,
                currentUserID: activeUser.id,
                navigationPath: $inboxPath,
                openedConversationEvent: latestOpenedConversation,
                onConsumeOpenedConversation: {
                    latestOpenedConversation = nil
                },
                header: {
                    ShellFeedbackSection(
                        bannerError: profileViewModel.bannerError,
                        isNetworkError: profileViewModel.isNetworkError,
                        infoMessage: profileViewModel.infoMessage,
                        authBannerError: authBannerError,
                        isAuthNetworkError: isAuthNetworkError,
                        isRetrying: profileViewModel.isRefreshing
                            || profileViewModel.isSwitchingMode,
                        isSigningOut: isSigningOut,
                        onRetry: { enqueue(.retryProfileAction) },
                        onRetryAuth: onRetryAuth
                    )
                }
            )
            .toolbar {
                modeSwitchToolbarItem
            }
        }
    }

    private var profileTab: some View {
        NavigationStack {
            ProfileRoute(
                viewModel: profileViewModel,
                isSigningOut: isSigningOut,
                authBannerError: authBannerError,
                isAuthNetworkError: isAuthNetworkError,
                onSwitchMode: { targetMode in
                    enqueue(.switchMode(targetMode))
                },
                onSignOut: onSignOut,
                onRetryAuth: onRetryAuth,
                onOpenHealthStatus: onOpenHealthStatus
            )
            .toolbar {
                modeSwitchToolbarItem
            }
        }
    }

    @ToolbarContentBuilder
    private var modeSwitchToolbarItem: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            ModeSwitchToolbarButton(
                activeMode: activeUser.activeMode,
                isSwitching: profileViewModel.isSwitchingMode,
                isDisabled: isBusy,
                onSwitchMode: { targetMode in
                    enqueue(.switchMode(targetMode))
                }
            )
        }
    }

    private func reconcileSelectedTab(for mode: UserMode) {
        switch mode {
        case .guest:
            listingsPath = []
            if selectedTab == .listings || selectedTab == .bookings {
                selectedTab = .explore
            }
        case .host:
            explorePath = []
            tripsPath = []
            latestCreatedBooking = nil
            if selectedTab == .explore || selectedTab == .trips {
                selectedTab = .listings
            }
        }
        // Keep .inbox and inboxPath intact when switching between Guest and Host modes.
    }

    private func openConversation(_ conversation: ConversationSummary) {
        latestOpenedConversation = conversation
        inboxPath = [
            .chat(
                conversationID: conversation.id,
                initialConversation: conversation
            )
        ]
        selectedTab = .inbox
    }

    private func enqueue(_ kind: PendingShellAction.Kind) {
        guard !isBusy else {
            return
        }
        nextActionID += 1
        pendingAction = PendingShellAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingShellAction.Kind) async {
        switch kind {
        case .switchMode(let targetMode):
            await profileViewModel.switchMode(to: targetMode)
        case .retryProfileAction:
            await profileViewModel.retryLastAction()
        }
    }
}

private struct PendingShellAction: Equatable {
    enum Kind: Equatable {
        case switchMode(UserMode)
        case retryProfileAction
    }

    let id: Int
    let kind: Kind
}

private struct ModeSwitchToolbarButton: View {
    let activeMode: UserMode
    let isSwitching: Bool
    let isDisabled: Bool
    let onSwitchMode: (UserMode) -> Void

    private var targetMode: UserMode {
        activeMode == .guest ? .host : .guest
    }

    var body: some View {
        Button(action: { onSwitchMode(targetMode) }) {
            HStack(spacing: 6) {
                if isSwitching {
                    ProgressView()
                        .controlSize(.small)
                        .accessibilityHidden(true)
                }
                Text(buttonTitle)
                    .font(AppTheme.Fonts.buttonLabel)
                    .lineLimit(1)
            }
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .disabled(isDisabled)
        .accessibilityLabel(accessibilityLabel)
    }

    private var buttonTitle: LocalizedStringKey {
        if isSwitching {
            return "Switching..."
        }
        return targetMode == .host ? "Switch to Host" : "Switch to Guest"
    }

    private var accessibilityLabel: LocalizedStringKey {
        if isSwitching {
            return "Switching mode"
        }
        return targetMode == .host ? "Switch to Host mode" : "Switch to Guest mode"
    }
}

private struct ShellFeedbackSection: View {
    let bannerError: String?
    let isNetworkError: Bool
    let infoMessage: String?
    let authBannerError: String?
    let isAuthNetworkError: Bool
    let isRetrying: Bool
    let isSigningOut: Bool
    let onRetry: () -> Void
    let onRetryAuth: () -> Void

    var body: some View {
        if let infoMessage {
            AuthInfoBanner(message: infoMessage)
        }

        if let bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: isNetworkError,
                isRetrying: isRetrying,
                onRetry: onRetry
            )
        }

        if let authBannerError {
            AuthErrorBanner(
                message: authBannerError,
                isNetworkError: isAuthNetworkError,
                isRetrying: isSigningOut,
                onRetry: onRetryAuth
            )
        }
    }
}

private struct ShellProfileSummaryCard: View {
    let user: AuthUser
    let resolvedAvatarURL: URL?
    let subtitle: LocalizedStringKey
    let onOpenProfile: () -> Void

    var body: some View {
        AuthCard {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 12) {
                    UserAvatarView(
                        fullName: user.fullName,
                        avatarURL: resolvedAvatarURL,
                        size: 48
                    )
                    identityBlock
                    Spacer(minLength: 8)
                    UserModeBadge(mode: user.activeMode)
                }

                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .center, spacing: 12) {
                        UserAvatarView(
                            fullName: user.fullName,
                            avatarURL: resolvedAvatarURL,
                            size: 48
                        )
                        identityBlock
                    }
                    UserModeBadge(mode: user.activeMode)
                }
            }

            if let bio = user.bio, !bio.isEmpty {
                Text(bio)
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .lineLimit(2)
            } else {
                Text(subtitle)
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Button(action: onOpenProfile) {
                Label {
                    Text("Edit profile")
                        .font(AppTheme.Fonts.buttonLabel)
                } icon: {
                    Image(systemName: "person.crop.circle")
                        .accessibilityHidden(true)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
        }
    }

    private var identityBlock: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(user.fullName)
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .lineLimit(1)

            Text(user.email)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .lineLimit(1)
        }
        .accessibilityElement(children: .combine)
    }
}

private struct ShellApiStatusCard: View {
    let isDisabled: Bool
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
            .disabled(isDisabled)
        }
    }
}

private struct PreviewProfileRepository: ProfileRepository {
    let user: AuthUser

    var apiBaseURL: URL {
        URL(filePath: "/")
    }

    func resolveAvatarURL(path: String?) -> URL? {
        nil
    }

    func fetchProfile() async throws -> AuthUser {
        user
    }

    func updateProfile(
        fullName: String,
        phone: String?,
        bio: String?
    ) async throws -> AuthUser {
        user
    }

    func updateActiveMode(_ mode: UserMode) async throws -> AuthUser {
        AuthUser(
            id: user.id,
            email: user.email,
            fullName: user.fullName,
            phone: user.phone,
            avatarURL: user.avatarURL,
            bio: user.bio,
            activeMode: mode,
            role: user.role,
            createdAt: user.createdAt
        )
    }

    func uploadAvatar(_ avatar: AvatarUploadData) async throws -> AuthUser {
        user
    }
}

private struct PreviewListingRepository: ListingRepository {
    let listings: [HostListing]

    var apiBaseURL: URL {
        URL(filePath: "/")
    }

    func resolvePhotoURL(path: String?) -> URL? {
        nil
    }

    func fetchHostListings() async throws -> [HostListing] {
        listings
    }

    func fetchHostListing(id: String) async throws -> HostListing {
        if let match = listings.first(where: { $0.id == id }) {
            return match
        }
        throw ListingError.invalidResponse
    }

    func createHostListing(_ payload: CreateHostListingPayload) async throws -> HostListing {
        throw ListingError.invalidResponse
    }

    func updateHostListing(
        id: String,
        payload: UpdateHostListingPayload
    ) async throws -> HostListing {
        throw ListingError.invalidResponse
    }

    func updateHostListingStatus(
        id: String,
        status: HostMutableListingStatus
    ) async throws -> HostListing {
        throw ListingError.invalidResponse
    }

    func uploadListingPhoto(
        listingID: String,
        photo: ListingPhotoUploadData
    ) async throws -> ListingPhotoCreatedResponse {
        throw ListingError.invalidResponse
    }

    func reorderListingPhotos(
        listingID: String,
        photoIDs: [String]
    ) async throws -> HostListing {
        throw ListingError.invalidResponse
    }

    func setListingCoverPhoto(
        listingID: String,
        photoID: String
    ) async throws -> HostListing {
        throw ListingError.invalidResponse
    }

    func deleteListingPhoto(
        listingID: String,
        photoID: String
    ) async throws -> HostListing {
        throw ListingError.invalidResponse
    }

    func fetchPublicListings() async throws -> [PublicListingSummary] {
        []
    }
}

private final class PreviewCalendarRepository: CalendarRepository, Sendable {
    func fetchHostListingCalendar(
        listingID: String,
        month: String?
    ) async throws -> HostCalendarMonthResponse {
        HostCalendarMonthResponse(
            listingID: listingID,
            month: month ?? CalendarMonthMath.currentUtcMonth(),
            days: []
        )
    }

    func blockHostListingDates(
        listingID: String,
        startDate: String,
        endDate: String,
        reason: String?
    ) async throws -> BlockDatesResponse {
        BlockDatesResponse(listingID: listingID, blockedDates: [])
    }

    func unblockHostListingDates(
        listingID: String,
        startDate: String,
        endDate: String
    ) async throws -> UnblockDatesResponse {
        UnblockDatesResponse(listingID: listingID, unblockedDates: [])
    }
}

private final class PreviewExploreRepository: ExploreRepository, Sendable {
    var apiBaseURL: URL { URL(filePath: "/") }

    func resolveMediaURL(path: String?) -> URL? { nil }

    func searchListings(query: ListingSearchQuery) async throws -> [PublicListingSummary] {
        []
    }

    func fetchListingDetail(
        id: String,
        month: String?
    ) async throws -> PublicListingDetailResponse {
        throw ExploreError.notFound
    }

    func fetchListingQuote(
        listingID: String,
        checkIn: String,
        checkOut: String,
        guests: Int
    ) async throws -> ListingQuote {
        throw ExploreError.notFound
    }
}

private final class PreviewBookingRepository: BookingRepository, Sendable {
    var apiBaseURL: URL { URL(filePath: "/") }

    func resolveMediaURL(path: String?) -> URL? { nil }

    func createBookingRequest(
        _ payload: CreateBookingPayload
    ) async throws -> GuestBookingDetail {
        throw BookingError.notFound
    }

    func fetchGuestTrips() async throws -> [GuestBookingSummary] {
        []
    }

    func fetchGuestBookingDetail(id: String) async throws -> GuestBookingDetail {
        throw BookingError.notFound
    }

    func fetchGuestBookingCancelPreview(id: String) async throws -> CancelBookingPreview {
        throw BookingError.notFound
    }

    func cancelGuestBooking(id: String, reason: String?) async throws -> GuestBookingDetail {
        throw BookingError.notFound
    }
}

private final class PreviewHostBookingRepository: HostBookingRepository, Sendable {
    var apiBaseURL: URL { URL(filePath: "/") }

    func resolveMediaURL(path: String?) -> URL? { nil }

    func fetchHostBookings(status: BookingStatus?) async throws -> [HostBookingDetail] {
        []
    }

    func fetchHostBookingDetail(id: String) async throws -> HostBookingDetail {
        throw BookingError.notFound
    }

    func confirmHostBooking(id: String) async throws -> ConfirmHostBookingResponse {
        throw BookingError.notFound
    }

    func declineHostBooking(id: String, reason: String?) async throws -> HostBookingDetail {
        throw BookingError.notFound
    }

    func cancelHostBooking(id: String, reason: String) async throws -> HostBookingDetail {
        throw BookingError.notFound
    }
}

private final class PreviewConversationRepository: ConversationRepository, Sendable {
    var apiBaseURL: URL { URL(filePath: "/") }

    func resolveMediaURL(path: String?) -> URL? { nil }

    func createOrOpenConversation(
        listingID: String?,
        bookingID: String?
    ) async throws -> ConversationSummary {
        throw ConversationError.notFound("Conversation not found.")
    }

    func fetchConversations() async throws -> [ConversationSummary] {
        []
    }

    func fetchConversationDetail(id: String) async throws -> ConversationDetailResponse {
        throw ConversationError.notFound("Conversation not found.")
    }

    func sendMessage(
        conversationID: String,
        body: String
    ) async throws -> SendConversationMessageResponse {
        throw ConversationError.notFound("Conversation not found.")
    }

    func markConversationRead(
        conversationID: String
    ) async throws -> MarkConversationReadResponse {
        throw ConversationError.notFound("Conversation not found.")
    }
}

#Preview("Guest Shell - Light") {
    let previewUser = AuthUser(
        id: "usr-1",
        email: "alex@example.com",
        fullName: "Alex Morgan",
        phone: "+1 555 0100",
        avatarURL: nil,
        bio: "Weekend traveler looking for quiet mountain stays.",
        activeMode: .guest,
        role: .user,
        createdAt: "2026-12-29T12:00:00.000Z"
    )
    MainShellView(
        user: previewUser,
        profileRepository: PreviewProfileRepository(user: previewUser),
        listingRepository: PreviewListingRepository(listings: []),
        calendarRepository: PreviewCalendarRepository(),
        exploreRepository: PreviewExploreRepository(),
        bookingRepository: PreviewBookingRepository(),
        hostBookingRepository: PreviewHostBookingRepository(),
        conversationRepository: PreviewConversationRepository(),
        isSigningOut: false,
        authBannerError: nil,
        isAuthNetworkError: false,
        onUserUpdated: { _ in },
        onSignOut: {},
        onRetryAuth: {},
        onOpenHealthStatus: {}
    )
    .preferredColorScheme(.light)
}

#Preview("Host Shell - Dark") {
    let previewUser = AuthUser(
        id: "usr-2",
        email: "host@example.com",
        fullName: "Jordan Lee",
        phone: nil,
        avatarURL: nil,
        bio: nil,
        activeMode: .host,
        role: .user,
        createdAt: "2026-12-29T12:00:00.000Z"
    )
    MainShellView(
        user: previewUser,
        profileRepository: PreviewProfileRepository(user: previewUser),
        listingRepository: PreviewListingRepository(listings: []),
        calendarRepository: PreviewCalendarRepository(),
        exploreRepository: PreviewExploreRepository(),
        bookingRepository: PreviewBookingRepository(),
        hostBookingRepository: PreviewHostBookingRepository(),
        conversationRepository: PreviewConversationRepository(),
        isSigningOut: false,
        authBannerError: nil,
        isAuthNetworkError: false,
        onUserUpdated: { _ in },
        onSignOut: {},
        onRetryAuth: {},
        onOpenHealthStatus: {}
    )
    .preferredColorScheme(.dark)
}
