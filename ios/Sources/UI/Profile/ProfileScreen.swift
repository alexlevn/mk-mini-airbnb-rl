import Foundation
import MiniAirbnbCore
import PhotosUI
import SwiftUI
import UIKit

struct ProfileScreenState: Equatable {
    let user: AuthUser
    let resolvedAvatarURL: URL?
    let isRefreshing: Bool
    let isSavingProfile: Bool
    let isUploadingAvatar: Bool
    let isSwitchingMode: Bool
    let isSigningOut: Bool
    let fieldErrors: [String: String]
    let bannerError: String?
    let isNetworkError: Bool
    let infoMessage: String?
    let authBannerError: String?
    let isAuthNetworkError: Bool

    init(
        user: AuthUser,
        resolvedAvatarURL: URL? = nil,
        isRefreshing: Bool = false,
        isSavingProfile: Bool = false,
        isUploadingAvatar: Bool = false,
        isSwitchingMode: Bool = false,
        isSigningOut: Bool = false,
        fieldErrors: [String: String] = [:],
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        infoMessage: String? = nil,
        authBannerError: String? = nil,
        isAuthNetworkError: Bool = false
    ) {
        self.user = user
        self.resolvedAvatarURL = resolvedAvatarURL
        self.isRefreshing = isRefreshing
        self.isSavingProfile = isSavingProfile
        self.isUploadingAvatar = isUploadingAvatar
        self.isSwitchingMode = isSwitchingMode
        self.isSigningOut = isSigningOut
        self.fieldErrors = fieldErrors
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.infoMessage = infoMessage
        self.authBannerError = authBannerError
        self.isAuthNetworkError = isAuthNetworkError
    }

    var isMutating: Bool {
        isSavingProfile || isUploadingAvatar || isSwitchingMode || isSigningOut
    }

    var isRetryingProfile: Bool {
        isRefreshing || isSavingProfile || isUploadingAvatar || isSwitchingMode
    }

    func fieldError(for key: String) -> String? {
        fieldErrors[key]
    }
}

private enum ProfileFormField {
    case fullName
    case phone
    case bio
}

struct ProfileScreen: View {

    let state: ProfileScreenState
    let onFieldChange: (String) -> Void
    let onSaveProfile: (String, String?, String?) -> Void
    let onUploadAvatar: (AvatarUploadData) -> Void
    let onSwitchMode: (UserMode) -> Void
    let onRetry: () -> Void
    let onRetryAuth: () -> Void
    let onOpenHealthStatus: () -> Void
    let onSignOut: () -> Void

    @State private var fullName: String
    @State private var phone: String
    @State private var bio: String
    @State private var lastSyncedUser: AuthUser
    @State private var selectedPhotoItem: PhotosPickerItem?
    @State private var isPreparingPhoto = false
    @State private var localAvatarError: String?
    @FocusState private var focusedField: ProfileFormField?

    init(
        state: ProfileScreenState,
        onFieldChange: @escaping (String) -> Void,
        onSaveProfile: @escaping (String, String?, String?) -> Void,
        onUploadAvatar: @escaping (AvatarUploadData) -> Void,
        onSwitchMode: @escaping (UserMode) -> Void,
        onRetry: @escaping () -> Void,
        onRetryAuth: @escaping () -> Void,
        onOpenHealthStatus: @escaping () -> Void,
        onSignOut: @escaping () -> Void
    ) {
        self.state = state
        self.onFieldChange = onFieldChange
        self.onSaveProfile = onSaveProfile
        self.onUploadAvatar = onUploadAvatar
        self.onSwitchMode = onSwitchMode
        self.onRetry = onRetry
        self.onRetryAuth = onRetryAuth
        self.onOpenHealthStatus = onOpenHealthStatus
        self.onSignOut = onSignOut
        _fullName = State(initialValue: state.user.fullName)
        _phone = State(initialValue: state.user.phone ?? "")
        _bio = State(initialValue: state.user.bio ?? "")
        _lastSyncedUser = State(initialValue: state.user)
    }

    private var hasUnsavedChanges: Bool {
        fullName != lastSyncedUser.fullName
            || phone != (lastSyncedUser.phone ?? "")
            || bio != (lastSyncedUser.bio ?? "")
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                bannersSection
                ProfileAvatarCard(
                    user: state.user,
                    resolvedAvatarURL: state.resolvedAvatarURL,
                    selectedPhotoItem: $selectedPhotoItem,
                    isUploadingAvatar: state.isUploadingAvatar,
                    isPreparingPhoto: isPreparingPhoto,
                    isDisabled: state.isMutating || isPreparingPhoto,
                    avatarError: localAvatarError ?? state.fieldError(for: ProfileFieldKey.avatar)
                )
                ProfileDetailsCard(
                    fullName: $fullName,
                    phone: $phone,
                    bio: $bio,
                    focusedField: $focusedField,
                    fullNameError: state.fieldError(for: ProfileFieldKey.fullName),
                    phoneError: state.fieldError(for: ProfileFieldKey.phone),
                    bioError: state.fieldError(for: ProfileFieldKey.bio),
                    isSavingProfile: state.isSavingProfile,
                    isDisabled: state.isMutating || isPreparingPhoto,
                    onFieldChange: onFieldChange,
                    onSubmit: submitProfile
                )
                ProfileAccountActionsCard(
                    activeMode: state.user.activeMode,
                    isSwitchingMode: state.isSwitchingMode,
                    isSigningOut: state.isSigningOut,
                    isDisabled: state.isMutating || isPreparingPhoto,
                    onSwitchMode: onSwitchMode,
                    onOpenHealthStatus: onOpenHealthStatus,
                    onSignOut: onSignOut
                )
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(AppTheme.Colors.background)
        .navigationTitle("Profile")
        .navigationBarTitleDisplayMode(.large)
        .onChange(of: state.user) { oldUser, newUser in
            syncDraftFields(from: oldUser, to: newUser)
        }
        .onChange(of: state.isSavingProfile) { wasSaving, isSaving in
            if wasSaving, !isSaving, state.infoMessage != nil, state.bannerError == nil,
                state.fieldErrors.isEmpty
            {
                applyServerProfile(state.user)
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") {
                    focusedField = nil
                }
            }
        }
        .task(id: selectedPhotoItem) {
            guard let item = selectedPhotoItem else {
                return
            }
            isPreparingPhoto = true
            localAvatarError = nil
            onFieldChange(ProfileFieldKey.avatar)
            defer {
                isPreparingPhoto = false
                // Clear selection after load finishes so the same photo can be picked again.
                if selectedPhotoItem == item {
                    selectedPhotoItem = nil
                }
            }
            await loadAndUploadSelectedPhoto(item)
        }
    }

    @ViewBuilder
    private var bannersSection: some View {
        if let infoMessage = state.infoMessage {
            AuthInfoBanner(message: infoMessage)
        }

        if let bannerError = state.bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: state.isNetworkError,
                isRetrying: state.isRetryingProfile,
                onRetry: onRetry
            )
        }

        if let authBannerError = state.authBannerError {
            AuthErrorBanner(
                message: authBannerError,
                isNetworkError: state.isAuthNetworkError,
                isRetrying: state.isSigningOut,
                onRetry: onRetryAuth
            )
        }
    }

    private func submitProfile() {
        guard !state.isMutating, !isPreparingPhoto else {
            return
        }
        focusedField = nil
        onSaveProfile(fullName, phone, bio)
    }

    private func syncDraftFields(from oldUser: AuthUser, to newUser: AuthUser) {
        if !hasUnsavedChanges {
            applyServerProfile(newUser)
        } else if oldUser.fullName == newUser.fullName,
            oldUser.phone == newUser.phone,
            oldUser.bio == newUser.bio
        {
            // Keep unsaved form edits intact while tracking non-form updates (avatar, mode).
            lastSyncedUser = newUser
        }
    }

    private func applyServerProfile(_ user: AuthUser) {
        fullName = user.fullName
        phone = user.phone ?? ""
        bio = user.bio ?? ""
        lastSyncedUser = user
    }

    private func loadAndUploadSelectedPhoto(_ item: PhotosPickerItem) async {
        do {
            guard let rawData = try await item.loadTransferable(type: Data.self) else {
                localAvatarError =
                    "Unable to read the selected photo. Please choose a JPEG, PNG, or WebP image."
                return
            }
            guard !Task.isCancelled else {
                return
            }
            switch await AvatarImagePreparer.prepare(from: rawData) {
            case .ready(let avatarData):
                guard !state.isMutating else {
                    localAvatarError =
                        "Another update is in progress. Please choose your photo again."
                    return
                }
                onUploadAvatar(avatarData)
            case .invalid(let message):
                localAvatarError = message
            }
        } catch is CancellationError {
            return
        } catch {
            localAvatarError =
                "Unable to read the selected photo. Please choose a JPEG, PNG, or WebP image."
        }
    }
}

private struct ProfileAvatarCard: View {
    let user: AuthUser
    @Binding var selectedPhotoItem: PhotosPickerItem?
    let resolvedAvatarURL: URL?
    let isUploadingAvatar: Bool
    let isPreparingPhoto: Bool
    let isDisabled: Bool
    let avatarError: String?

    init(
        user: AuthUser,
        resolvedAvatarURL: URL?,
        selectedPhotoItem: Binding<PhotosPickerItem?>,
        isUploadingAvatar: Bool,
        isPreparingPhoto: Bool,
        isDisabled: Bool,
        avatarError: String?
    ) {
        self.user = user
        self.resolvedAvatarURL = resolvedAvatarURL
        _selectedPhotoItem = selectedPhotoItem
        self.isUploadingAvatar = isUploadingAvatar
        self.isPreparingPhoto = isPreparingPhoto
        self.isDisabled = isDisabled
        self.avatarError = avatarError
    }

    var body: some View {
        AuthCard {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 16) {
                    UserAvatarView(
                        fullName: user.fullName,
                        avatarURL: resolvedAvatarURL,
                        size: 88
                    )
                    identityBlock
                }

                VStack(alignment: .leading, spacing: 12) {
                    UserAvatarView(
                        fullName: user.fullName,
                        avatarURL: resolvedAvatarURL,
                        size: 88
                    )
                    identityBlock
                }
            }

            PhotosPicker(
                selection: $selectedPhotoItem,
                matching: .images,
                photoLibrary: .shared()
            ) {
                PhotoPickerButtonLabel(
                    isPreparingPhoto: isPreparingPhoto,
                    isUploadingAvatar: isUploadingAvatar
                )
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
            .disabled(isDisabled)

            if let avatarError {
                Label {
                    Text(avatarError)
                        .font(AppTheme.Fonts.metricLabel)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "exclamationmark.circle.fill")
                        .accessibilityHidden(true)
                }
                .foregroundStyle(AppTheme.Colors.dangerForeground)
                .accessibilityElement(children: .combine)
            } else {
                Text("JPEG, PNG, or WebP up to 5 MB.")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
        }
    }

    private var identityBlock: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(user.fullName)
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .fixedSize(horizontal: false, vertical: true)

            Text(user.email)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)

            UserModeBadge(mode: user.activeMode)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

private struct PhotoPickerButtonLabel: View {
    let isPreparingPhoto: Bool
    let isUploadingAvatar: Bool

    var body: some View {
        HStack(spacing: 8) {
            if isPreparingPhoto || isUploadingAvatar {
                ProgressView()
                    .accessibilityHidden(true)
            } else {
                Image(systemName: "photo.badge.plus")
                    .accessibilityHidden(true)
            }
            Text(buttonTitle)
                .font(AppTheme.Fonts.buttonLabel)
        }
        .frame(maxWidth: .infinity, minHeight: 44)
        .contentShape(Rectangle())
    }

    private var buttonTitle: LocalizedStringKey {
        if isPreparingPhoto {
            return "Preparing photo..."
        }
        if isUploadingAvatar {
            return "Uploading photo..."
        }
        return "Change photo"
    }
}

private struct ProfileDetailsCard: View {
    @Binding var fullName: String
    @Binding var phone: String
    @Binding var bio: String
    let focusedField: FocusState<ProfileFormField?>.Binding
    let fullNameError: String?
    let phoneError: String?
    let bioError: String?
    let isSavingProfile: Bool
    let isDisabled: Bool
    let onFieldChange: (String) -> Void
    let onSubmit: () -> Void

    var body: some View {
        AuthCard {
            Text("Personal details")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)

            AuthFieldBlock(
                label: "Full name",
                errorMessage: fullNameError
            ) {
                TextField("Alex Morgan", text: $fullName)
                    .textContentType(.name)
                    .textInputAutocapitalization(.words)
                    .submitLabel(.next)
                    .focused(focusedField, equals: .fullName)
                    .onSubmit { focusedField.wrappedValue = .phone }
                    .onChange(of: fullName) { _, _ in
                        onFieldChange(ProfileFieldKey.fullName)
                    }
            }

            AuthFieldBlock(
                label: "Phone",
                helperText: "Optional. Up to 30 characters.",
                errorMessage: phoneError
            ) {
                TextField("+1 555 0100", text: $phone)
                    .textContentType(.telephoneNumber)
                    .keyboardType(.phonePad)
                    .focused(focusedField, equals: .phone)
                    .onChange(of: phone) { _, _ in
                        onFieldChange(ProfileFieldKey.phone)
                    }
            }

            AuthFieldBlock(
                label: "Bio",
                helperText: "Optional. Up to 500 characters.",
                errorMessage: bioError
            ) {
                TextField(
                    "Tell guests or hosts a little about yourself",
                    text: $bio,
                    axis: .vertical
                )
                .lineLimit(3...6)
                .focused(focusedField, equals: .bio)
                .onChange(of: bio) { _, _ in
                    onFieldChange(ProfileFieldKey.bio)
                }
            }

            AuthPrimaryButton(
                title: "Save profile",
                loadingTitle: "Saving profile...",
                isLoading: isSavingProfile,
                action: onSubmit
            )
            .disabled(isDisabled)
        }
    }
}

private struct ProfileAccountActionsCard: View {
    let activeMode: UserMode
    let isSwitchingMode: Bool
    let isSigningOut: Bool
    let isDisabled: Bool
    let onSwitchMode: (UserMode) -> Void
    let onOpenHealthStatus: () -> Void
    let onSignOut: () -> Void

    private var targetMode: UserMode {
        activeMode == .guest ? .host : .guest
    }

    var body: some View {
        AuthCard {
            VStack(alignment: .leading, spacing: 4) {
                Text("Workspace & account")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Text(
                    "Switch between Guest and Host anytime. Your profile and session stay synced."
                )
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
            }

            Button(action: { onSwitchMode(targetMode) }) {
                HStack(spacing: 8) {
                    if isSwitchingMode {
                        ProgressView()
                            .accessibilityHidden(true)
                    } else {
                        Image(
                            systemName: targetMode == .host
                                ? "house.fill" : "suitcase.fill"
                        )
                        .accessibilityHidden(true)
                    }
                    Text(switchModeTitle)
                        .font(AppTheme.Fonts.buttonLabel)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
            .disabled(isDisabled)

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
            .disabled(isDisabled)
        }
    }

    private var switchModeTitle: LocalizedStringKey {
        if isSwitchingMode {
            return "Switching mode..."
        }
        return targetMode == .host ? "Switch to Host" : "Switch to Guest"
    }
}

struct UserAvatarView: View {
    let fullName: String
    let avatarURL: URL?
    let size: CGFloat

    var body: some View {
        Group {
            if let avatarURL {
                AsyncImage(url: avatarURL) { phase in
                    switch phase {
                    case .empty:
                        ZStack {
                            initialsPlaceholder
                            ProgressView()
                                .accessibilityHidden(true)
                        }
                    case .success(let image):
                        image
                            .resizable()
                            .scaledToFill()
                    case .failure:
                        initialsPlaceholder
                    @unknown default:
                        initialsPlaceholder
                    }
                }
            } else {
                initialsPlaceholder
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(Circle().stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityLabel(Text("\(fullName) profile photo"))
    }

    private var initialsPlaceholder: some View {
        ZStack {
            Circle()
                .fill(AppTheme.Colors.subtleSurface)

            Text(avatarInitials(from: fullName))
                .font(size >= 72 ? AppTheme.Fonts.cardTitle : AppTheme.Fonts.metricValue)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityHidden(true)
        }
    }
}

struct UserModeBadge: View {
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

private enum AvatarPreparationResult: Sendable {
    case ready(AvatarUploadData)
    case invalid(String)
}

private enum AvatarImagePreparer {
    private struct DetectedFormat {
        let ext: String
        let mimeType: String
    }

    @concurrent
    nonisolated static func prepare(from rawData: Data) async -> AvatarPreparationResult {
        guard !rawData.isEmpty else {
            return .invalid(
                "Unable to read the selected photo. Please choose a JPEG, PNG, or WebP image."
            )
        }

        if let detected = detectSupportedFormat(in: rawData) {
            guard rawData.count <= ProfileValidation.maxAvatarBytes else {
                return .invalid("Image file must be at most 5 MB.")
            }
            return .ready(
                AvatarUploadData(
                    data: rawData,
                    filename: "avatar.\(detected.ext)",
                    mimeType: detected.mimeType
                )
            )
        }

        // Convert iOS-native formats like HEIC to JPEG so the API magic-byte check accepts them.
        guard let image = UIImage(data: rawData),
            let jpegData = image.jpegData(compressionQuality: 0.85),
            !jpegData.isEmpty
        else {
            return .invalid(
                "Unable to convert the selected photo. Please choose a JPEG, PNG, or WebP image."
            )
        }

        guard jpegData.count <= ProfileValidation.maxAvatarBytes else {
            return .invalid("Image file must be at most 5 MB.")
        }

        return .ready(
            AvatarUploadData(
                data: jpegData,
                filename: "avatar.jpg",
                mimeType: "image/jpeg"
            )
        )
    }

    nonisolated private static func detectSupportedFormat(in data: Data) -> DetectedFormat? {
        let header = Array(data.prefix(12))

        if header.count >= 3,
            header[0] == 0xFF,
            header[1] == 0xD8,
            header[2] == 0xFF
        {
            return DetectedFormat(ext: "jpg", mimeType: "image/jpeg")
        }

        if header.count >= 8,
            header[0] == 0x89,
            header[1] == 0x50,
            header[2] == 0x4E,
            header[3] == 0x47,
            header[4] == 0x0D,
            header[5] == 0x0A,
            header[6] == 0x1A,
            header[7] == 0x0A
        {
            return DetectedFormat(ext: "png", mimeType: "image/png")
        }

        if header.count >= 12,
            header[0] == 0x52,
            header[1] == 0x49,
            header[2] == 0x46,
            header[3] == 0x46,
            header[8] == 0x57,
            header[9] == 0x45,
            header[10] == 0x42,
            header[11] == 0x50
        {
            return DetectedFormat(ext: "webp", mimeType: "image/webp")
        }

        return nil
    }
}

private func avatarInitials(from fullName: String) -> String {
    let parts =
        fullName
        .split(whereSeparator: \.isWhitespace)
        .prefix(2)
    let initials = parts.compactMap { $0.first.map { String($0).uppercased() } }.joined()
    return initials.isEmpty ? "U" : initials
}

#Preview("Profile - Light") {
    NavigationStack {
        ProfileScreen(
            state: ProfileScreenState(
                user: AuthUser(
                    id: "usr-1",
                    email: "alex@example.com",
                    fullName: "Alex Morgan",
                    phone: "+1 555 0100",
                    avatarURL: nil,
                    bio: "Weekend traveler exploring quiet cabins and coastal stays.",
                    activeMode: .guest,
                    role: .user,
                    createdAt: "2026-12-29T12:00:00.000Z"
                ),
                infoMessage: "Profile updated."
            ),
            onFieldChange: { _ in },
            onSaveProfile: { _, _, _ in },
            onUploadAvatar: { _ in },
            onSwitchMode: { _ in },
            onRetry: {},
            onRetryAuth: {},
            onOpenHealthStatus: {},
            onSignOut: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Profile Error - Dark") {
    NavigationStack {
        ProfileScreen(
            state: ProfileScreenState(
                user: AuthUser(
                    id: "usr-2",
                    email: "host@example.com",
                    fullName: "Jordan Lee",
                    phone: nil,
                    avatarURL: nil,
                    bio: nil,
                    activeMode: .host,
                    role: .user,
                    createdAt: "2026-12-29T12:00:00.000Z"
                ),
                fieldErrors: [
                    ProfileFieldKey.fullName: "Full name is required.",
                    ProfileFieldKey.avatar: "Image file must be at most 5 MB.",
                ],
                bannerError:
                    "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry.",
                isNetworkError: true
            ),
            onFieldChange: { _ in },
            onSaveProfile: { _, _, _ in },
            onUploadAvatar: { _ in },
            onSwitchMode: { _ in },
            onRetry: {},
            onRetryAuth: {},
            onOpenHealthStatus: {},
            onSignOut: {}
        )
    }
    .preferredColorScheme(.dark)
}
