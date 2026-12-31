import Foundation
import MiniAirbnbCore
import SwiftUI

struct TripCancellationOutcomeDisplay: Equatable {
    let penaltyType: CancelPenaltyType
    let summaryLabel: String
    let detailNote: String
}

struct TripCancelPreviewDisplay: Equatable {
    let penaltyType: CancelPenaltyType
    let badgeLabel: String
    let feeSummary: String
    let feeExplanation: String
    let freeCancelDeadlineLabel: String?
    let policyTitle: String
    let policyDescription: String
    let evaluatedAtLabel: String
}

struct TripDetailCancelState: Equatable {
    let canCancelBooking: Bool
    let isFlowPresented: Bool
    let isLoadingPreview: Bool
    let preview: TripCancelPreviewDisplay?
    let reasonCharacterCount: Int
    let maxReasonLength: Int
    let isReasonOverLimit: Bool
    let canSubmit: Bool
    let validationError: String?
    let isSubmitting: Bool
    let bannerError: String?
    let infoMessage: String?
    let isNetworkError: Bool
    let canRetry: Bool

    init(
        canCancelBooking: Bool = false,
        isFlowPresented: Bool = false,
        isLoadingPreview: Bool = false,
        preview: TripCancelPreviewDisplay? = nil,
        reasonCharacterCount: Int = 0,
        maxReasonLength: Int = TripDetailViewModel.maxCancelReasonLength,
        isReasonOverLimit: Bool = false,
        canSubmit: Bool = false,
        validationError: String? = nil,
        isSubmitting: Bool = false,
        bannerError: String? = nil,
        infoMessage: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false
    ) {
        self.canCancelBooking = canCancelBooking
        self.isFlowPresented = isFlowPresented
        self.isLoadingPreview = isLoadingPreview
        self.preview = preview
        self.reasonCharacterCount = reasonCharacterCount
        self.maxReasonLength = maxReasonLength
        self.isReasonOverLimit = isReasonOverLimit
        self.canSubmit = canSubmit
        self.validationError = validationError
        self.isSubmitting = isSubmitting
        self.bannerError = bannerError
        self.infoMessage = infoMessage
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
    }
}

struct TripDetailContent: Equatable {
    let id: String
    let status: BookingStatus
    let expiresLabel: String?
    let confirmedAtLabel: String?
    let cancelledAtLabel: String?
    let requestedAtLabel: String
    let listingTitle: String
    let locationSummary: String
    let propertyTypeLabel: String
    let coverPhotoURL: URL?
    let isAddressHidden: Bool
    let unlockedFullAddress: String?
    let unlockedCheckInInstructions: String?
    let hostName: String
    let hostAvatarURL: URL?
    let checkInLabel: String
    let checkOutLabel: String
    let nightsSummary: String
    let guestsSummary: String
    let guestNote: String?
    let hostDeclineReason: String?
    let cancelReason: String?
    let cancellationOutcome: TripCancellationOutcomeDisplay?
    let nightsFormulaLabel: String
    let subtotalLabel: String
    let cleaningFeeLabel: String
    let totalPriceLabel: String
    let cancellationPolicyTitle: String
    let cancellationPolicyDescription: String

    init(
        id: String,
        status: BookingStatus,
        expiresLabel: String?,
        confirmedAtLabel: String? = nil,
        cancelledAtLabel: String? = nil,
        requestedAtLabel: String,
        listingTitle: String,
        locationSummary: String,
        propertyTypeLabel: String,
        coverPhotoURL: URL?,
        isAddressHidden: Bool,
        unlockedFullAddress: String? = nil,
        unlockedCheckInInstructions: String? = nil,
        hostName: String,
        hostAvatarURL: URL?,
        checkInLabel: String,
        checkOutLabel: String,
        nightsSummary: String,
        guestsSummary: String,
        guestNote: String?,
        hostDeclineReason: String?,
        cancelReason: String?,
        cancellationOutcome: TripCancellationOutcomeDisplay? = nil,
        nightsFormulaLabel: String,
        subtotalLabel: String,
        cleaningFeeLabel: String,
        totalPriceLabel: String,
        cancellationPolicyTitle: String,
        cancellationPolicyDescription: String
    ) {
        self.id = id
        self.status = status
        self.expiresLabel = expiresLabel
        self.confirmedAtLabel = confirmedAtLabel
        self.cancelledAtLabel = cancelledAtLabel
        self.requestedAtLabel = requestedAtLabel
        self.listingTitle = listingTitle
        self.locationSummary = locationSummary
        self.propertyTypeLabel = propertyTypeLabel
        self.coverPhotoURL = coverPhotoURL
        self.isAddressHidden = isAddressHidden
        self.unlockedFullAddress = unlockedFullAddress
        self.unlockedCheckInInstructions = unlockedCheckInInstructions
        self.hostName = hostName
        self.hostAvatarURL = hostAvatarURL
        self.checkInLabel = checkInLabel
        self.checkOutLabel = checkOutLabel
        self.nightsSummary = nightsSummary
        self.guestsSummary = guestsSummary
        self.guestNote = guestNote
        self.hostDeclineReason = hostDeclineReason
        self.cancelReason = cancelReason
        self.cancellationOutcome = cancellationOutcome
        self.nightsFormulaLabel = nightsFormulaLabel
        self.subtotalLabel = subtotalLabel
        self.cleaningFeeLabel = cleaningFeeLabel
        self.totalPriceLabel = totalPriceLabel
        self.cancellationPolicyTitle = cancellationPolicyTitle
        self.cancellationPolicyDescription = cancellationPolicyDescription
    }
}

struct TripDetailScreenState: Equatable {
    let content: TripDetailContent?
    let justCreated: Bool
    let isLoading: Bool
    let hasLoaded: Bool
    let isNotFound: Bool
    let isForbidden: Bool
    let bannerError: String?
    let isNetworkError: Bool
    let canRetry: Bool
    let cancel: TripDetailCancelState

    init(
        content: TripDetailContent?,
        justCreated: Bool = false,
        isLoading: Bool = false,
        hasLoaded: Bool = true,
        isNotFound: Bool = false,
        isForbidden: Bool = false,
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false,
        cancel: TripDetailCancelState = TripDetailCancelState()
    ) {
        self.content = content
        self.justCreated = justCreated
        self.isLoading = isLoading
        self.hasLoaded = hasLoaded
        self.isNotFound = isNotFound
        self.isForbidden = isForbidden
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
        self.cancel = cancel
    }
}

struct TripDetailScreen<HostAction: View, ReviewSection: View>: View {
    let state: TripDetailScreenState
    @Binding var cancelReasonInput: String
    let onRefresh: () async -> Void
    let onRetry: () -> Void
    let onBeginCancel: () -> Void
    let onDismissCancel: () -> Void
    let onSubmitCancel: () -> Void
    let onRetryCancel: () -> Void
    @ViewBuilder let hostAction: () -> HostAction
    @ViewBuilder let reviewSection: () -> ReviewSection

    @FocusState private var isCancelReasonFocused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                mainContent
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable {
            await onRefresh()
        }
        .background(AppTheme.Colors.background)
        .navigationTitle("Trip details")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: state.cancel.isFlowPresented) { _, isPresented in
            if !isPresented {
                isCancelReasonFocused = false
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                if isCancelReasonFocused {
                    Spacer()
                    Button("Done") {
                        isCancelReasonFocused = false
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var mainContent: some View {
        if state.isNotFound {
            TripDetailUnavailableCard(
                symbolName: "doc.text.magnifyingglass",
                heading: "Booking not found",
                message: state.bannerError ?? "This booking could not be found."
            )
        } else if state.isForbidden {
            TripDetailUnavailableCard(
                symbolName: "lock.shield",
                heading: "Access restricted",
                message: state.bannerError ?? "You do not have permission to view this booking."
            )
        } else if let content = state.content {
            loadedContent(for: content)
        } else if state.isLoading {
            TripDetailLoadingCard()
        } else if let bannerError = state.bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: state.isNetworkError,
                showRetry: state.isNetworkError || state.canRetry,
                isRetrying: state.isLoading,
                onRetry: onRetry
            )
        } else {
            TripDetailLoadingCard()
        }
    }

    @ViewBuilder
    private func loadedContent(for content: TripDetailContent) -> some View {
        if let cancelInfoMessage = state.cancel.infoMessage {
            AuthInfoBanner(message: cancelInfoMessage)
        } else if state.justCreated {
            AuthInfoBanner(
                message:
                    "Booking request sent! Your request is waiting for the host's response."
            )
        }

        if let bannerError = state.bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: state.isNetworkError,
                showRetry: state.isNetworkError || state.canRetry,
                isRetrying: state.isLoading,
                onRetry: onRetry
            )
        }

        if let cancelBannerError = state.cancel.bannerError, !state.cancel.isFlowPresented {
            AuthErrorBanner(
                message: cancelBannerError,
                isNetworkError: state.cancel.isNetworkError,
                showRetry: state.cancel.isNetworkError || state.cancel.canRetry,
                isRetrying: state.cancel.isLoadingPreview || state.cancel.isSubmitting,
                onRetry: onRetryCancel
            )
        }

        TripDetailStatusCard(
            status: content.status,
            expiresLabel: content.expiresLabel,
            confirmedAtLabel: content.confirmedAtLabel,
            cancelledAtLabel: content.cancelledAtLabel,
            requestedAtLabel: content.requestedAtLabel
        )

        if let cancellationOutcome = content.cancellationOutcome {
            TripDetailCancellationOutcomeCard(outcome: cancellationOutcome)
        }

        TripDetailStayCard(
            title: content.listingTitle,
            locationSummary: content.locationSummary,
            propertyTypeLabel: content.propertyTypeLabel,
            coverPhotoURL: content.coverPhotoURL
        )

        if !content.isAddressHidden, let unlockedFullAddress = content.unlockedFullAddress {
            TripDetailUnlockedAddressCard(
                fullAddress: unlockedFullAddress,
                checkInInstructions: content.unlockedCheckInInstructions
            )
        } else if content.isAddressHidden {
            TripDetailPrivacyCard()
        }

        reviewSection()

        TripDetailHostCard(
            hostName: content.hostName,
            hostAvatarURL: content.hostAvatarURL,
            action: hostAction
        )
        TripDetailItineraryCard(
            checkInLabel: content.checkInLabel,
            checkOutLabel: content.checkOutLabel,
            nightsSummary: content.nightsSummary,
            guestsSummary: content.guestsSummary,
            guestNote: content.guestNote,
            hostDeclineReason: content.hostDeclineReason,
            cancelReason: content.cancelReason
        )
        TripDetailPriceBreakdownCard(
            nightsFormulaLabel: content.nightsFormulaLabel,
            subtotalLabel: content.subtotalLabel,
            cleaningFeeLabel: content.cleaningFeeLabel,
            totalPriceLabel: content.totalPriceLabel
        )
        TripDetailCancellationCard(
            policyTitle: content.cancellationPolicyTitle,
            policyDescription: content.cancellationPolicyDescription
        )

        if state.cancel.canCancelBooking {
            cancelActionSection
        }
    }

    @ViewBuilder
    private var cancelActionSection: some View {
        if state.cancel.isFlowPresented {
            TripDetailCancelFlowCard(
                cancelState: state.cancel,
                cancelReasonInput: $cancelReasonInput,
                isReasonFocused: $isCancelReasonFocused,
                onDismiss: {
                    isCancelReasonFocused = false
                    onDismissCancel()
                },
                onSubmit: {
                    isCancelReasonFocused = false
                    onSubmitCancel()
                },
                onRetry: onRetryCancel
            )
        } else {
            TripDetailCancelTriggerCard(
                isDisabled: state.isLoading,
                onBeginCancel: onBeginCancel
            )
        }
    }
}

extension TripDetailScreen where HostAction == EmptyView, ReviewSection == EmptyView {
    init(
        state: TripDetailScreenState,
        cancelReasonInput: Binding<String>,
        onRefresh: @escaping () async -> Void,
        onRetry: @escaping () -> Void,
        onBeginCancel: @escaping () -> Void,
        onDismissCancel: @escaping () -> Void,
        onSubmitCancel: @escaping () -> Void,
        onRetryCancel: @escaping () -> Void
    ) {
        self.state = state
        _cancelReasonInput = cancelReasonInput
        self.onRefresh = onRefresh
        self.onRetry = onRetry
        self.onBeginCancel = onBeginCancel
        self.onDismissCancel = onDismissCancel
        self.onSubmitCancel = onSubmitCancel
        self.onRetryCancel = onRetryCancel
        self.hostAction = { EmptyView() }
        self.reviewSection = { EmptyView() }
    }
}

// MARK: - Loading & Error Cards

private struct TripDetailLoadingCard: View {
    var body: some View {
        AuthCard {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading trip details...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct TripDetailUnavailableCard: View {
    let symbolName: String
    let heading: LocalizedStringKey
    let message: String

    var body: some View {
        AuthCard {
            Label {
                Text(heading)
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: symbolName)
                    .foregroundStyle(AppTheme.Colors.warningForeground)
                    .accessibilityHidden(true)
            }

            Text(message)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: - Detail Sections

private struct TripDetailStatusCard: View {
    let status: BookingStatus
    let expiresLabel: String?
    let confirmedAtLabel: String?
    let cancelledAtLabel: String?
    let requestedAtLabel: String

    var body: some View {
        AuthCard {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 8) {
                    BookingStatusBadge(status: status)
                    Spacer(minLength: 8)
                    requestedAtText
                }

                VStack(alignment: .leading, spacing: 8) {
                    BookingStatusBadge(status: status)
                    requestedAtText
                }
            }

            if let expiresLabel {
                Label {
                    Text(expiresLabel)
                        .font(AppTheme.Fonts.metricValue)
                        .foregroundStyle(AppTheme.Colors.warningForeground)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "clock")
                        .foregroundStyle(AppTheme.Colors.warningForeground)
                        .accessibilityHidden(true)
                }
            }

            if let confirmedAtLabel {
                Label {
                    Text(confirmedAtLabel)
                        .font(AppTheme.Fonts.metricValue)
                        .foregroundStyle(AppTheme.Colors.successForeground)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "checkmark.circle")
                        .foregroundStyle(AppTheme.Colors.successForeground)
                        .accessibilityHidden(true)
                }
            }

            if let cancelledAtLabel {
                Label {
                    Text(cancelledAtLabel)
                        .font(AppTheme.Fonts.metricValue)
                        .foregroundStyle(AppTheme.Colors.dangerForeground)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "xmark.circle")
                        .foregroundStyle(AppTheme.Colors.dangerForeground)
                        .accessibilityHidden(true)
                }
            }
        }
    }

    private var requestedAtText: some View {
        Text(requestedAtLabel)
            .font(AppTheme.Fonts.metricLabel)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
    }
}

private struct TripDetailCancellationOutcomeCard: View {
    let outcome: TripCancellationOutcomeDisplay

    private var badgeForeground: Color {
        switch outcome.penaltyType {
        case .freeCancel:
            return AppTheme.Colors.successForeground
        case .lateCancel:
            return AppTheme.Colors.warningForeground
        }
    }

    private var badgeBackground: Color {
        switch outcome.penaltyType {
        case .freeCancel:
            return AppTheme.Colors.successBackground
        case .lateCancel:
            return AppTheme.Colors.warningBackground
        }
    }

    private var symbolName: String {
        switch outcome.penaltyType {
        case .freeCancel:
            return "checkmark.circle.fill"
        case .lateCancel:
            return "exclamationmark.triangle.fill"
        }
    }

    var body: some View {
        AuthCard {
            Text("Cancellation outcome")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityAddTraits(.isHeader)

            Label {
                Text(outcome.summaryLabel)
                    .font(AppTheme.Fonts.metricValue)
                    .fixedSize(horizontal: false, vertical: true)
            } icon: {
                Image(systemName: symbolName)
                    .accessibilityHidden(true)
            }
            .foregroundStyle(badgeForeground)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(badgeBackground, in: AppTheme.Shapes.subtlePanel)
            .accessibilityElement(children: .combine)

            Text(outcome.detailNote)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct TripDetailStayCard: View {
    let title: String
    let locationSummary: String
    let propertyTypeLabel: String
    let coverPhotoURL: URL?

    var body: some View {
        AuthCard {
            TripCoverPhotoView(url: coverPhotoURL, height: 196)

            VStack(alignment: .leading, spacing: 6) {
                Text(propertyTypeLabel)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.accent)

                Text(title)
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)

                Label {
                    Text(locationSummary)
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "mappin.and.ellipse")
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                        .accessibilityHidden(true)
                }
            }
        }
    }
}

private struct TripDetailPrivacyCard: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label {
                Text("Address & check-in privacy")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "lock.fill")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }
            .accessibilityAddTraits(.isHeader)

            Text(
                "Exact street address and check-in instructions are shared after the host confirms your booking."
            )
            .font(AppTheme.Fonts.subheadline)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.card)
        .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityElement(children: .combine)
    }
}

private struct TripDetailUnlockedAddressCard: View {
    let fullAddress: String
    let checkInInstructions: String?

    var body: some View {
        AuthCard {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 8) {
                    headerLabel
                    Spacer(minLength: 8)
                    unlockedBadge
                }

                VStack(alignment: .leading, spacing: 6) {
                    headerLabel
                    unlockedBadge
                }
            }

            VStack(alignment: .leading, spacing: 4) {
                Label {
                    Text("Street address")
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                } icon: {
                    Image(systemName: "mappin.and.ellipse")
                        .foregroundStyle(AppTheme.Colors.successForeground)
                        .accessibilityHidden(true)
                }

                Text(fullAddress)
                    .font(AppTheme.Fonts.metricValue)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
            }
            .accessibilityElement(children: .combine)

            Divider()

            VStack(alignment: .leading, spacing: 4) {
                Text("Check-in instructions")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)

                if let checkInInstructions {
                    Text(checkInInstructions)
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.primaryText)
                        .fixedSize(horizontal: false, vertical: true)
                        .textSelection(.enabled)
                } else {
                    Text("No special check-in instructions provided.")
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .accessibilityElement(children: .combine)
        }
    }

    private var headerLabel: some View {
        Label {
            Text("Address & check-in details")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
        } icon: {
            Image(systemName: "key.fill")
                .foregroundStyle(AppTheme.Colors.successForeground)
                .accessibilityHidden(true)
        }
        .accessibilityAddTraits(.isHeader)
    }

    private var unlockedBadge: some View {
        Text("Unlocked")
            .font(AppTheme.Fonts.badge)
            .foregroundStyle(AppTheme.Colors.successForeground)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(AppTheme.Colors.successBackground, in: AppTheme.Shapes.badge)
    }
}

private struct TripDetailHostCard<Action: View>: View {
    let hostName: String
    let hostAvatarURL: URL?
    @ViewBuilder let action: () -> Action

    var body: some View {
        AuthCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .center, spacing: 12) {
                    UserAvatarView(
                        fullName: hostName,
                        avatarURL: hostAvatarURL,
                        size: 48
                    )
                    .accessibilityHidden(true)

                    VStack(alignment: .leading, spacing: 4) {
                        Text("Hosted by")
                            .font(AppTheme.Fonts.metricLabel)
                            .foregroundStyle(AppTheme.Colors.secondaryText)

                        Text(hostName)
                            .font(AppTheme.Fonts.cardTitle)
                            .foregroundStyle(AppTheme.Colors.primaryText)
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    Spacer(minLength: 0)
                }
                .accessibilityElement(children: .combine)

                action()
            }
        }
    }
}

private struct TripDetailItineraryCard: View {
    let checkInLabel: String
    let checkOutLabel: String
    let nightsSummary: String
    let guestsSummary: String
    let guestNote: String?
    let hostDeclineReason: String?
    let cancelReason: String?

    var body: some View {
        AuthCard {
            Text("Trip schedule")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityAddTraits(.isHeader)

            TripScheduleMetricGrid(
                checkInLabel: checkInLabel,
                checkOutLabel: checkOutLabel,
                nightsSummary: nightsSummary,
                guestsSummary: guestsSummary
            )

            if let guestNote {
                Divider()
                TripNoteBlock(heading: "Message for host", bodyText: guestNote)
            }

            if let hostDeclineReason {
                Divider()
                TripNoteBlock(heading: "Host decline reason", bodyText: hostDeclineReason)
            }

            if let cancelReason {
                Divider()
                TripNoteBlock(heading: "Cancellation reason", bodyText: cancelReason)
            }
        }
    }
}

private struct TripScheduleMetricGrid: View {
    let checkInLabel: String
    let checkOutLabel: String
    let nightsSummary: String
    let guestsSummary: String

    private let columns = [
        GridItem(.flexible(minimum: 120), spacing: 12),
        GridItem(.flexible(minimum: 120), spacing: 12),
    ]

    var body: some View {
        LazyVGrid(columns: columns, alignment: .leading, spacing: 12) {
            TripMetricCell(label: "Check-in", value: checkInLabel)
            TripMetricCell(label: "Check-out", value: checkOutLabel)
            TripMetricCell(label: "Duration", value: nightsSummary)
            TripMetricCell(label: "Guests", value: guestsSummary)
        }
    }
}

private struct TripMetricCell: View {
    let label: LocalizedStringKey
    let value: String

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)

            Text(value)
                .font(AppTheme.Fonts.metricValue)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct TripNoteBlock: View {
    let heading: LocalizedStringKey
    let bodyText: String

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(heading)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)

            Text(bodyText)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}

private struct TripDetailPriceBreakdownCard: View {
    let nightsFormulaLabel: String
    let subtotalLabel: String
    let cleaningFeeLabel: String
    let totalPriceLabel: String

    var body: some View {
        AuthCard {
            VStack(alignment: .leading, spacing: 4) {
                Text("Locked-in price breakdown")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .accessibilityAddTraits(.isHeader)

                Text("Rates and fees were locked when you submitted this request.")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .fixedSize(horizontal: false, vertical: true)
            }

            VStack(alignment: .leading, spacing: 10) {
                TripPriceRow(label: nightsFormulaLabel, amount: subtotalLabel, isTotal: false)
                TripPriceRow(label: "Cleaning fee", amount: cleaningFeeLabel, isTotal: false)
                Divider()
                TripPriceRow(label: "Total (USD)", amount: totalPriceLabel, isTotal: true)
            }
        }
    }
}

private struct TripPriceRow: View {
    let label: String
    let amount: String
    let isTotal: Bool

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(label)
                .font(isTotal ? AppTheme.Fonts.cardTitle : AppTheme.Fonts.subheadline)
                .foregroundStyle(
                    isTotal ? AppTheme.Colors.primaryText : AppTheme.Colors.secondaryText
                )

            Spacer(minLength: 8)

            Text(amount)
                .font(isTotal ? AppTheme.Fonts.cardTitle : AppTheme.Fonts.metricValue)
                .foregroundStyle(AppTheme.Colors.primaryText)
        }
        .accessibilityElement(children: .combine)
    }
}

private struct TripDetailCancellationCard: View {
    let policyTitle: String
    let policyDescription: String

    var body: some View {
        AuthCard {
            Text("Locked-in cancellation policy")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityAddTraits(.isHeader)

            Text(policyTitle)
                .font(AppTheme.Fonts.metricValue)
                .foregroundStyle(AppTheme.Colors.primaryText)

            Text(policyDescription)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: - Cancellation Flow

private struct TripDetailCancelTriggerCard: View {
    let isDisabled: Bool
    let onBeginCancel: () -> Void

    var body: some View {
        AuthCard {
            Text("Need to cancel?")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityAddTraits(.isHeader)

            Text(
                "Review your cancellation outcome under the locked-in policy before confirming."
            )
            .font(AppTheme.Fonts.subheadline)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)

            Button(action: onBeginCancel) {
                Label {
                    Text("Cancel booking")
                        .font(AppTheme.Fonts.buttonLabel)
                } icon: {
                    Image(systemName: "xmark.circle")
                        .accessibilityHidden(true)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.dangerForeground)
            .disabled(isDisabled)
        }
    }
}

private struct TripDetailCancelFlowCard: View {
    let cancelState: TripDetailCancelState
    @Binding var cancelReasonInput: String
    let isReasonFocused: FocusState<Bool>.Binding
    let onDismiss: () -> Void
    let onSubmit: () -> Void
    let onRetry: () -> Void

    var body: some View {
        AuthCard {
            Text("Confirm cancellation")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityAddTraits(.isHeader)

            if cancelState.isLoadingPreview {
                TripDetailCancelPreviewLoadingRow()
            }

            if let bannerError = cancelState.bannerError {
                AuthErrorBanner(
                    message: bannerError,
                    isNetworkError: cancelState.isNetworkError,
                    showRetry: cancelState.isNetworkError || cancelState.canRetry,
                    isRetrying: cancelState.isLoadingPreview || cancelState.isSubmitting,
                    onRetry: onRetry
                )
            }

            if let preview = cancelState.preview {
                TripDetailCancelPreviewSummary(preview: preview)
                Divider()
                TripDetailCancelReasonComposer(
                    reasonInput: $cancelReasonInput,
                    isFocused: isReasonFocused,
                    characterCount: cancelState.reasonCharacterCount,
                    maxLength: cancelState.maxReasonLength,
                    isOverLimit: cancelState.isReasonOverLimit,
                    canSubmit: cancelState.canSubmit,
                    validationError: cancelState.validationError,
                    isSubmitting: cancelState.isSubmitting,
                    onSubmit: onSubmit,
                    onDismiss: onDismiss
                )
            } else {
                Button(action: onDismiss) {
                    Text("Keep booking")
                        .font(AppTheme.Fonts.buttonLabel)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.bordered)
                .tint(AppTheme.Colors.secondaryText)
                .disabled(cancelState.isSubmitting)
            }
        }
    }
}

private struct TripDetailCancelPreviewLoadingRow: View {
    var body: some View {
        HStack(spacing: 12) {
            ProgressView()
                .accessibilityHidden(true)
            Text("Checking cancellation terms...")
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct TripDetailCancelPreviewSummary: View {
    let preview: TripCancelPreviewDisplay

    private var badgeForeground: Color {
        switch preview.penaltyType {
        case .freeCancel:
            return AppTheme.Colors.successForeground
        case .lateCancel:
            return AppTheme.Colors.warningForeground
        }
    }

    private var badgeBackground: Color {
        switch preview.penaltyType {
        case .freeCancel:
            return AppTheme.Colors.successBackground
        case .lateCancel:
            return AppTheme.Colors.warningBackground
        }
    }

    private var badgeSymbolName: String {
        switch preview.penaltyType {
        case .freeCancel:
            return "checkmark.circle.fill"
        case .lateCancel:
            return "exclamationmark.triangle.fill"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 8) {
                    penaltyBadge
                    Spacer(minLength: 8)
                    feeSummaryText
                }

                VStack(alignment: .leading, spacing: 6) {
                    penaltyBadge
                    feeSummaryText
                }
            }

            Text(preview.feeExplanation)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .fixedSize(horizontal: false, vertical: true)

            if let deadlineLabel = preview.freeCancelDeadlineLabel {
                Label {
                    Text(deadlineLabel)
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "clock")
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                        .accessibilityHidden(true)
                }
            }

            VStack(alignment: .leading, spacing: 4) {
                Text("Locked-in policy: \(preview.policyTitle)")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Text(preview.policyDescription)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(10)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .accessibilityElement(children: .combine)

            Text(preview.evaluatedAtLabel)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
    }

    private var penaltyBadge: some View {
        Label {
            Text(preview.badgeLabel)
                .font(AppTheme.Fonts.badge)
                .lineLimit(1)
        } icon: {
            Image(systemName: badgeSymbolName)
                .font(AppTheme.Fonts.badge)
                .accessibilityHidden(true)
        }
        .foregroundStyle(badgeForeground)
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(badgeBackground, in: AppTheme.Shapes.badge)
        .accessibilityElement(children: .combine)
    }

    private var feeSummaryText: some View {
        Text(preview.feeSummary)
            .font(AppTheme.Fonts.cardTitle)
            .monospacedDigit()
            .foregroundStyle(AppTheme.Colors.primaryText)
    }
}

private struct TripDetailCancelReasonComposer: View {
    @Binding var reasonInput: String
    let isFocused: FocusState<Bool>.Binding
    let characterCount: Int
    let maxLength: Int
    let isOverLimit: Bool
    let canSubmit: Bool
    let validationError: String?
    let isSubmitting: Bool
    let onSubmit: () -> Void
    let onDismiss: () -> Void

    private var fieldBorderColor: Color {
        if validationError != nil {
            return AppTheme.Colors.dangerForeground
        }
        return isFocused.wrappedValue ? AppTheme.Colors.accent : AppTheme.Colors.border
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Cancellation reason (optional)")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Spacer(minLength: 8)

                Text("\(characterCount) / \(maxLength)")
                    .font(AppTheme.Fonts.metricLabel)
                    .monospacedDigit()
                    .foregroundStyle(
                        isOverLimit
                            ? AppTheme.Colors.dangerForeground
                            : AppTheme.Colors.secondaryText
                    )
                    .accessibilityLabel("\(characterCount) of \(maxLength) characters")
            }

            TextField(
                "Share an optional reason with the host",
                text: $reasonInput,
                axis: .vertical
            )
            .font(AppTheme.Fonts.subheadline)
            .lineLimit(3...5)
            .focused(isFocused)
            .disabled(isSubmitting)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 44, alignment: .topLeading)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(
                AppTheme.Shapes.subtlePanel.stroke(
                    fieldBorderColor,
                    lineWidth: (isFocused.wrappedValue || validationError != nil) ? 1 : 0.5
                )
            )
            .accessibilityLabel("Cancellation reason (optional)")

            if let validationError {
                Label {
                    Text(validationError)
                        .font(AppTheme.Fonts.metricLabel)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "exclamationmark.circle.fill")
                        .accessibilityHidden(true)
                }
                .foregroundStyle(AppTheme.Colors.dangerForeground)
                .accessibilityElement(children: .combine)
            }

            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    keepBookingButton
                    confirmCancellationButton
                }

                VStack(spacing: 10) {
                    confirmCancellationButton
                    keepBookingButton
                }
            }
        }
    }

    private var confirmCancellationButton: some View {
        Button(action: onSubmit) {
            HStack(spacing: 8) {
                if isSubmitting {
                    ProgressView()
                        .accessibilityHidden(true)
                }
                Text(isSubmitting ? "Cancelling..." : "Confirm cancellation")
                    .font(AppTheme.Fonts.buttonLabel)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .tint(AppTheme.Colors.dangerForeground)
        .disabled(isSubmitting || !canSubmit)
    }

    private var keepBookingButton: some View {
        Button(action: onDismiss) {
            Text("Keep booking")
                .font(AppTheme.Fonts.buttonLabel)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.secondaryText)
        .disabled(isSubmitting)
    }
}

// MARK: - Previews

private let sampleTripDetailContent = TripDetailContent(
    id: "bkg-preview-1",
    status: .pending,
    expiresLabel: "Expires Apr 9, 2027, 15:30 UTC",
    confirmedAtLabel: nil,
    cancelledAtLabel: nil,
    requestedAtLabel: "Requested Apr 8, 2027, 15:30 UTC",
    listingTitle: "Sunlit Courtyard Loft",
    locationSummary: "Silver Lake, Los Angeles",
    propertyTypeLabel: "Apartment",
    coverPhotoURL: nil,
    isAddressHidden: true,
    unlockedFullAddress: nil,
    unlockedCheckInInstructions: nil,
    hostName: "Jordan Rivera",
    hostAvatarURL: nil,
    checkInLabel: "Apr 10, 2027",
    checkOutLabel: "Apr 13, 2027",
    nightsSummary: "3 nights",
    guestsSummary: "2 guests",
    guestNote: "Arriving around 4 PM with two carry-on bags. Looking forward to the stay!",
    hostDeclineReason: nil,
    cancelReason: nil,
    cancellationOutcome: nil,
    nightsFormulaLabel: "$150 × 3 nights",
    subtotalLabel: "$450",
    cleaningFeeLabel: "$60",
    totalPriceLabel: "$510",
    cancellationPolicyTitle: CancellationPolicy.moderate.displayLabel,
    cancellationPolicyDescription: CancellationPolicy.moderate.policyDescription
)

private let sampleConfirmedTripDetailContent = TripDetailContent(
    id: "bkg-preview-2",
    status: .confirmed,
    expiresLabel: nil,
    confirmedAtLabel: "Confirmed Apr 8, 2027, 16:45 UTC",
    cancelledAtLabel: nil,
    requestedAtLabel: "Requested Apr 8, 2027, 15:30 UTC",
    listingTitle: "Sunlit Courtyard Loft",
    locationSummary: "Silver Lake, Los Angeles",
    propertyTypeLabel: "Apartment",
    coverPhotoURL: nil,
    isAddressHidden: false,
    unlockedFullAddress: "2418 Sunset Blvd, Apt 4B, Los Angeles, CA 90026",
    unlockedCheckInInstructions:
        "Use keypad code 4821 at the courtyard gate. The loft key is in the lockbox next to door 4B.",
    hostName: "Jordan Rivera",
    hostAvatarURL: nil,
    checkInLabel: "Apr 10, 2027",
    checkOutLabel: "Apr 13, 2027",
    nightsSummary: "3 nights",
    guestsSummary: "2 guests",
    guestNote: "Arriving around 4 PM with two carry-on bags. Looking forward to the stay!",
    hostDeclineReason: nil,
    cancelReason: nil,
    cancellationOutcome: nil,
    nightsFormulaLabel: "$150 × 3 nights",
    subtotalLabel: "$450",
    cleaningFeeLabel: "$60",
    totalPriceLabel: "$510",
    cancellationPolicyTitle: CancellationPolicy.moderate.displayLabel,
    cancellationPolicyDescription: CancellationPolicy.moderate.policyDescription
)

private let sampleCancelPreviewDisplay = TripCancelPreviewDisplay(
    penaltyType: .lateCancel,
    badgeLabel: CancelPenaltyType.lateCancel.displayLabel,
    feeSummary: "$255 of $510",
    feeExplanation:
        "Cancelling now records a $255 reference fee out of the $510 total stay under the locked-in moderate policy.",
    freeCancelDeadlineLabel: "Free cancellation until Apr 5, 2027, 00:00 UTC",
    policyTitle: CancellationPolicy.moderate.displayLabel,
    policyDescription: CancellationPolicy.moderate.policyDescription,
    evaluatedAtLabel: "Evaluated Apr 8, 2027, 18:00 UTC"
)

private let sampleCancelledTripDetailContent = TripDetailContent(
    id: "bkg-preview-3",
    status: .cancelledByGuest,
    expiresLabel: nil,
    confirmedAtLabel: "Confirmed Apr 8, 2027, 16:45 UTC",
    cancelledAtLabel: "Cancelled Apr 8, 2027, 18:05 UTC",
    requestedAtLabel: "Requested Apr 8, 2027, 15:30 UTC",
    listingTitle: "Sunlit Courtyard Loft",
    locationSummary: "Silver Lake, Los Angeles",
    propertyTypeLabel: "Apartment",
    coverPhotoURL: nil,
    isAddressHidden: true,
    unlockedFullAddress: nil,
    unlockedCheckInInstructions: nil,
    hostName: "Jordan Rivera",
    hostAvatarURL: nil,
    checkInLabel: "Apr 10, 2027",
    checkOutLabel: "Apr 13, 2027",
    nightsSummary: "3 nights",
    guestsSummary: "2 guests",
    guestNote: "Arriving around 4 PM with two carry-on bags. Looking forward to the stay!",
    hostDeclineReason: nil,
    cancelReason: "Flight was rescheduled by the airline.",
    cancellationOutcome: TripCancellationOutcomeDisplay(
        penaltyType: .lateCancel,
        summaryLabel: "Late cancellation · $255 reference fee",
        detailNote:
            "Reference cancellation fee recorded under the locked-in moderate policy."
    ),
    nightsFormulaLabel: "$150 × 3 nights",
    subtotalLabel: "$450",
    cleaningFeeLabel: "$60",
    totalPriceLabel: "$510",
    cancellationPolicyTitle: CancellationPolicy.moderate.displayLabel,
    cancellationPolicyDescription: CancellationPolicy.moderate.policyDescription
)

#Preview("Trip Detail - Light") {
    NavigationStack {
        TripDetailScreen(
            state: TripDetailScreenState(
                content: sampleTripDetailContent,
                justCreated: true,
                cancel: TripDetailCancelState(canCancelBooking: true)
            ),
            cancelReasonInput: .constant(""),
            onRefresh: {},
            onRetry: {},
            onBeginCancel: {},
            onDismissCancel: {},
            onSubmitCancel: {},
            onRetryCancel: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Trip Detail Cancel Preview - Light") {
    NavigationStack {
        TripDetailScreen(
            state: TripDetailScreenState(
                content: sampleConfirmedTripDetailContent,
                justCreated: false,
                cancel: TripDetailCancelState(
                    canCancelBooking: true,
                    isFlowPresented: true,
                    preview: sampleCancelPreviewDisplay,
                    reasonCharacterCount: 22,
                    canSubmit: true
                )
            ),
            cancelReasonInput: .constant("Travel plans changed."),
            onRefresh: {},
            onRetry: {},
            onBeginCancel: {},
            onDismissCancel: {},
            onSubmitCancel: {},
            onRetryCancel: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Trip Detail Cancelled - Dark") {
    NavigationStack {
        TripDetailScreen(
            state: TripDetailScreenState(
                content: sampleCancelledTripDetailContent,
                justCreated: false,
                cancel: TripDetailCancelState(
                    canCancelBooking: false,
                    infoMessage:
                        "Booking cancelled. Late cancellation · $255 reference fee."
                )
            ),
            cancelReasonInput: .constant(""),
            onRefresh: {},
            onRetry: {},
            onBeginCancel: {},
            onDismissCancel: {},
            onSubmitCancel: {},
            onRetryCancel: {}
        )
    }
    .preferredColorScheme(.dark)
}
