import Foundation
import MiniAirbnbCore
import SwiftUI

enum MainShellTab: Hashable {
    case explore
    case wishlist
    case trips
    case listings
    case bookings
    case hostReviews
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
    private let reviewRepository: any ReviewRepository

    @State private var profileViewModel: ProfileViewModel
    @State private var notificationsViewModel: NotificationsViewModel
    @State private var wishlistViewModel: WishlistViewModel
    @State private var selectedTab: MainShellTab
    @State private var isNotificationsPresented = false
    @State private var pendingNotificationTarget: NotificationNavigationTarget?
    @State private var pendingFocusHostBookingID: String?
    @State private var explorePath: [ExploreDestination] = []
    @State private var wishlistPath: [ExploreDestination] = []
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
        notificationRepository: any NotificationRepository,
        favoriteRepository: any FavoriteRepository,
        reviewRepository: any ReviewRepository,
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
        self.reviewRepository = reviewRepository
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
        _notificationsViewModel = State(
            initialValue: NotificationsViewModel(repository: notificationRepository)
        )
        _wishlistViewModel = State(
            initialValue: WishlistViewModel(repository: favoriteRepository)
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
                Tab("Wishlist", systemImage: "heart", value: MainShellTab.wishlist) {
                    wishlistTab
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
                Tab("Reviews", systemImage: "star.bubble", value: MainShellTab.hostReviews) {
                    hostReviewsTab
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
        .task {
            // Preload saved listing IDs at shell launch so Explore hearts render in sync immediately.
            await wishlistViewModel.loadInitialIfNeeded()
        }
        .task(id: isNotificationsPresented) {
            guard !isNotificationsPresented else {
                return
            }
            await notificationsViewModel.refreshUnreadCount()
            await notificationsViewModel.runUnreadPollingLoop()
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
        .onChange(of: profileViewModel.isSwitchingMode) { wasSwitching, isSwitching in
            guard wasSwitching, !isSwitching, let pending = pendingNotificationTarget else {
                return
            }
            if !matchesMode(pending, mode: activeUser.activeMode) {
                pendingNotificationTarget = nil
            }
        }
        .sheet(isPresented: $isNotificationsPresented) {
            NotificationsRoute(
                viewModel: notificationsViewModel,
                onNavigateToTarget: handleNotificationTarget,
                onClose: { isNotificationsPresented = false }
            )
        }
    }

    private var shellFeedbackHeader: some View {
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

    private var exploreTab: some View {
        NavigationStack(path: $explorePath) {
            ExploreRoute(
                exploreRepository: exploreRepository,
                bookingRepository: bookingRepository,
                conversationRepository: conversationRepository,
                reviewRepository: reviewRepository,
                wishlistViewModel: wishlistViewModel,
                currentUserID: activeUser.id,
                navigationPath: $explorePath,
                onBookingCreated: handleBookingCreated,
                onOpenConversation: openConversation,
                header: {
                    shellFeedbackHeader
                },
                footer: {
                    ShellApiStatusCard(
                        isDisabled: isSigningOut,
                        onOpenHealthStatus: onOpenHealthStatus
                    )
                }
            )
            .toolbar {
                notificationsToolbarItem
                modeSwitchToolbarItem
            }
        }
    }

    private var wishlistTab: some View {
        NavigationStack(path: $wishlistPath) {
            WishlistRoute(
                viewModel: wishlistViewModel,
                onSelectListing: { listingID in
                    wishlistPath.append(
                        .listingDetail(
                            listingID: listingID,
                            initialCheckIn: nil,
                            initialCheckOut: nil,
                            initialGuests: nil
                        )
                    )
                },
                onExploreStays: {
                    selectedTab = .explore
                },
                header: {
                    shellFeedbackHeader
                }
            )
            .navigationDestination(for: ExploreDestination.self) { destination in
                switch destination {
                case .listingDetail(
                    let listingID,
                    let initialCheckIn,
                    let initialCheckOut,
                    let initialGuests
                ):
                    ListingDetailRoute(
                        repository: exploreRepository,
                        bookingRepository: bookingRepository,
                        conversationRepository: conversationRepository,
                        reviewRepository: reviewRepository,
                        wishlistViewModel: wishlistViewModel,
                        listingID: listingID,
                        currentUserID: activeUser.id,
                        initialCheckIn: initialCheckIn,
                        initialCheckOut: initialCheckOut,
                        initialGuests: initialGuests,
                        onBookingCreated: handleBookingCreated,
                        onOpenConversation: openConversation
                    )
                }
            }
            .toolbar {
                notificationsToolbarItem
                modeSwitchToolbarItem
            }
        }
    }

    private var tripsTab: some View {
        NavigationStack(path: $tripsPath) {
            TripsRoute(
                bookingRepository: bookingRepository,
                conversationRepository: conversationRepository,
                reviewRepository: reviewRepository,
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
                    shellFeedbackHeader
                }
            )
            .toolbar {
                notificationsToolbarItem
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
                    shellFeedbackHeader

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
                notificationsToolbarItem
                modeSwitchToolbarItem
            }
        }
    }

    private var bookingsTab: some View {
        NavigationStack {
            HostBookingsRoute(
                hostBookingRepository: hostBookingRepository,
                conversationRepository: conversationRepository,
                focusBookingID: pendingFocusHostBookingID,
                onConsumeFocusBooking: {
                    pendingFocusHostBookingID = nil
                },
                onOpenConversation: openConversation,
                header: {
                    shellFeedbackHeader
                }
            )
            .toolbar {
                notificationsToolbarItem
                modeSwitchToolbarItem
            }
        }
    }

    private var hostReviewsTab: some View {
        NavigationStack {
            HostReviewsRoute(
                reviewRepository: reviewRepository,
                onSelectListing: { listingID in
                    handleNotificationTarget(.listing(id: listingID))
                },
                header: {
                    shellFeedbackHeader
                }
            )
            .toolbar {
                notificationsToolbarItem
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
                    shellFeedbackHeader
                }
            )
            .toolbar {
                notificationsToolbarItem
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
                notificationsToolbarItem
                modeSwitchToolbarItem
            }
        }
    }

    @ToolbarContentBuilder
    private var notificationsToolbarItem: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            NotificationsBellButton(
                unreadCount: notificationsViewModel.unreadCount,
                isDisabled: isSigningOut
            ) {
                isNotificationsPresented = true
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
            pendingFocusHostBookingID = nil
        case .host:
            explorePath = []
            wishlistPath = []
            tripsPath = []
            latestCreatedBooking = nil
        }

        // Consume a pending cross-mode notification target before falling back to the default tab.
        if let target = pendingNotificationTarget, matchesMode(target, mode: mode) {
            pendingNotificationTarget = nil
            applyNotificationTargetInCurrentMode(target)
            return
        }

        pendingNotificationTarget = nil

        switch mode {
        case .guest:
            if selectedTab == .listings || selectedTab == .bookings || selectedTab == .hostReviews {
                selectedTab = .explore
            }
        case .host:
            if selectedTab == .explore || selectedTab == .wishlist || selectedTab == .trips {
                selectedTab = .listings
            }
        }
        // Keep .inbox and inboxPath intact when switching between Guest and Host modes.
    }

    private func handleNotificationTarget(_ target: NotificationNavigationTarget) {
        isNotificationsPresented = false

        switch target {
        case .conversation:
            pendingNotificationTarget = nil
            applyNotificationTargetInCurrentMode(target)
        case .guestTrip, .listing:
            if activeUser.activeMode == .guest {
                pendingNotificationTarget = nil
                applyNotificationTargetInCurrentMode(target)
            } else if !isBusy {
                pendingNotificationTarget = target
                enqueue(.switchMode(.guest))
            }
        case .hostBooking:
            if activeUser.activeMode == .host {
                pendingNotificationTarget = nil
                applyNotificationTargetInCurrentMode(target)
            } else if !isBusy {
                pendingNotificationTarget = target
                enqueue(.switchMode(.host))
            }
        }
    }

    private func matchesMode(_ target: NotificationNavigationTarget, mode: UserMode) -> Bool {
        switch target {
        case .conversation:
            return true
        case .guestTrip, .listing:
            return mode == .guest
        case .hostBooking:
            return mode == .host
        }
    }

    private func applyNotificationTargetInCurrentMode(_ target: NotificationNavigationTarget) {
        switch target {
        case .conversation(let conversationID):
            inboxPath = [
                .chat(
                    conversationID: conversationID,
                    initialConversation: nil
                )
            ]
            selectedTab = .inbox
        case .guestTrip(let bookingID):
            tripsPath = [
                .tripDetail(
                    bookingID: bookingID,
                    initialBooking: nil,
                    justCreated: false
                )
            ]
            selectedTab = .trips
        case .hostBooking(let bookingID):
            pendingFocusHostBookingID = bookingID
            selectedTab = .bookings
        case .listing(let listingID):
            explorePath = [
                .listingDetail(
                    listingID: listingID,
                    initialCheckIn: nil,
                    initialCheckOut: nil,
                    initialGuests: nil
                )
            ]
            selectedTab = .explore
        }
    }

    private func handleBookingCreated(_ createdBooking: GuestBookingDetail) {
        latestCreatedBooking = createdBooking
        explorePath = []
        wishlistPath = []
        tripsPath = [
            .tripDetail(
                bookingID: createdBooking.id,
                initialBooking: createdBooking,
                justCreated: true
            )
        ]
        selectedTab = .trips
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

private final class PreviewNotificationRepository: NotificationRepository, Sendable {
    func fetchNotifications(
        unreadOnly: Bool,
        limit: Int
    ) async throws -> NotificationsListResponse {
        NotificationsListResponse(notifications: [], unreadCount: 0)
    }

    func fetchUnreadNotificationCount() async throws -> Int {
        0
    }

    func markNotificationRead(id: String) async throws -> MarkNotificationReadResponse {
        throw NotificationError.notFound("Notification not found.")
    }

    func markAllNotificationsRead() async throws -> MarkAllNotificationsReadResponse {
        MarkAllNotificationsReadResponse(
            markedCount: 0,
            unreadCount: 0,
            readAt: "2026-12-31T00:00:00.000Z"
        )
    }
}

private final class PreviewFavoriteRepository: FavoriteRepository, Sendable {
    func resolveMediaURL(path: String?) -> URL? { nil }

    func fetchFavorites() async throws -> [FavoriteItem] {
        []
    }

    func addFavorite(listingID: String) async throws -> AddFavoriteResponse {
        throw FavoriteError.notFound("Stay not found.")
    }

    func removeFavorite(listingID: String) async throws -> RemoveFavoriteResponse {
        RemoveFavoriteResponse(listingID: listingID, isFavorited: false)
    }
}

private final class PreviewReviewRepository: ReviewRepository, Sendable {
    func resolveMediaURL(path: String?) -> URL? { nil }

    func createBookingReview(
        bookingID: String,
        payload: CreateBookingReviewPayload
    ) async throws -> CreateBookingReviewResponse {
        throw ReviewError.notFound("Booking not found.")
    }

    func replyToReview(
        reviewID: String,
        payload: ReplyToReviewPayload
    ) async throws -> ReplyToReviewResponse {
        throw ReviewError.notFound("Review not found.")
    }

    func fetchHostReviews(listingID: String?) async throws -> [HostReviewItem] {
        []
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
        notificationRepository: PreviewNotificationRepository(),
        favoriteRepository: PreviewFavoriteRepository(),
        reviewRepository: PreviewReviewRepository(),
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
        notificationRepository: PreviewNotificationRepository(),
        favoriteRepository: PreviewFavoriteRepository(),
        reviewRepository: PreviewReviewRepository(),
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
