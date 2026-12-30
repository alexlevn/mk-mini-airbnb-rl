import Foundation
import MiniAirbnbCore
import SwiftUI

struct HostBookingsFilterOption: Equatable, Identifiable {
    let filter: HostBookingsFilter
    let count: Int

    var id: HostBookingsFilter { filter }
}

struct HostBookingCancelPenaltyDisplay: Equatable {
    let penaltyType: CancelPenaltyType
    let summaryLabel: String
}

struct HostBookingCardItem: Equatable, Identifiable {
    let id: String
    let listingTitle: String
    let locationSummary: String
    let propertyTypeLabel: String
    let coverPhotoURL: URL?
    let status: BookingStatus
    let hasOverlappingPendingDates: Bool
    let guestName: String
    let guestAvatarURL: URL?
    let dateRangeSummary: String
    let staySummary: String
    let totalPriceLabel: String
    let priceBreakdownLabel: String
    let cancellationPolicyLabel: String
    let expiresLabel: String?
    let confirmedAtLabel: String?
    let cancelledAtLabel: String?
    let cancelPenalty: HostBookingCancelPenaltyDisplay?
    let guestNote: String?
    let hostDeclineReason: String?
    let cancelReason: String?
    let isDeclineComposerOpen: Bool
    let isCancelComposerOpen: Bool
    let isProcessingConfirm: Bool
    let isProcessingDecline: Bool
    let isProcessingCancel: Bool
}

struct HostBookingsScreenState: Equatable {
    let items: [HostBookingCardItem]
    let totalBookingsCount: Int
    let selectedFilter: HostBookingsFilter
    let filterOptions: [HostBookingsFilterOption]
    let isLoading: Bool
    let hasLoaded: Bool
    let processingBookingID: String?
    let decliningBookingID: String?
    let declineReasonCharacterCount: Int
    let maxDeclineReasonLength: Int
    let isDeclineReasonOverLimit: Bool
    let canSubmitDecline: Bool
    let declineValidationError: String?
    let cancellingBookingID: String?
    let cancelReasonCharacterCount: Int
    let maxCancelReasonLength: Int
    let isCancelReasonOverLimit: Bool
    let canSubmitCancel: Bool
    let cancelValidationError: String?
    let bannerError: String?
    let infoMessage: String?
    let isNetworkError: Bool
    let canRetry: Bool

    var isAnyMutationInFlight: Bool {
        processingBookingID != nil
    }

    init(
        items: [HostBookingCardItem],
        totalBookingsCount: Int? = nil,
        selectedFilter: HostBookingsFilter = .all,
        filterOptions: [HostBookingsFilterOption] = [],
        isLoading: Bool = false,
        hasLoaded: Bool = true,
        processingBookingID: String? = nil,
        decliningBookingID: String? = nil,
        declineReasonCharacterCount: Int = 0,
        maxDeclineReasonLength: Int = HostBookingsViewModel.maxDeclineReasonLength,
        isDeclineReasonOverLimit: Bool = false,
        canSubmitDecline: Bool = true,
        declineValidationError: String? = nil,
        cancellingBookingID: String? = nil,
        cancelReasonCharacterCount: Int = 0,
        maxCancelReasonLength: Int = HostBookingsViewModel.maxCancelReasonLength,
        isCancelReasonOverLimit: Bool = false,
        canSubmitCancel: Bool = true,
        cancelValidationError: String? = nil,
        bannerError: String? = nil,
        infoMessage: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false
    ) {
        self.items = items
        self.totalBookingsCount = totalBookingsCount ?? items.count
        self.selectedFilter = selectedFilter
        self.filterOptions = filterOptions
        self.isLoading = isLoading
        self.hasLoaded = hasLoaded
        self.processingBookingID = processingBookingID
        self.decliningBookingID = decliningBookingID
        self.declineReasonCharacterCount = declineReasonCharacterCount
        self.maxDeclineReasonLength = maxDeclineReasonLength
        self.isDeclineReasonOverLimit = isDeclineReasonOverLimit
        self.canSubmitDecline = canSubmitDecline
        self.declineValidationError = declineValidationError
        self.cancellingBookingID = cancellingBookingID
        self.cancelReasonCharacterCount = cancelReasonCharacterCount
        self.maxCancelReasonLength = maxCancelReasonLength
        self.isCancelReasonOverLimit = isCancelReasonOverLimit
        self.canSubmitCancel = canSubmitCancel
        self.cancelValidationError = cancelValidationError
        self.bannerError = bannerError
        self.infoMessage = infoMessage
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
    }
}

struct HostBookingsScreen<Header: View>: View {
    let state: HostBookingsScreenState
    @Binding var declineReasonInput: String
    @Binding var cancelReasonInput: String
    let onSelectFilter: (HostBookingsFilter) -> Void
    let onConfirmBooking: (String) -> Void
    let onBeginDecline: (String) -> Void
    let onCancelDecline: () -> Void
    let onSubmitDecline: () -> Void
    let onBeginCancel: (String) -> Void
    let onCancelCancellation: () -> Void
    let onSubmitCancel: () -> Void
    let onRefresh: () async -> Void
    let onRetry: () -> Void
    @ViewBuilder let header: () -> Header

    @FocusState private var isDeclineReasonFocused: Bool
    @FocusState private var isCancelReasonFocused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header()
                feedbackSection
                if state.hasLoaded || state.totalBookingsCount > 0, !state.filterOptions.isEmpty {
                    HostBookingsFilterBar(
                        options: state.filterOptions,
                        selectedFilter: state.selectedFilter,
                        onSelectFilter: onSelectFilter
                    )
                }
                bookingsContent
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable {
            await onRefresh()
        }
        .background(AppTheme.Colors.background)
        .navigationTitle("Bookings")
        .navigationBarTitleDisplayMode(.large)
        .onChange(of: state.decliningBookingID) { _, newBookingID in
            if newBookingID == nil {
                isDeclineReasonFocused = false
            }
        }
        .onChange(of: state.cancellingBookingID) { _, newBookingID in
            if newBookingID == nil {
                isCancelReasonFocused = false
            }
        }
        .onChange(of: state.selectedFilter) { _, _ in
            clearKeyboardFocus()
        }
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") {
                    clearKeyboardFocus()
                }
            }
        }
    }

    private func clearKeyboardFocus() {
        isDeclineReasonFocused = false
        isCancelReasonFocused = false
    }

    @ViewBuilder
    private var feedbackSection: some View {
        if let infoMessage = state.infoMessage {
            AuthInfoBanner(message: infoMessage)
        }

        if let bannerError = state.bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: state.isNetworkError,
                showRetry: state.isNetworkError || state.canRetry,
                isRetrying: state.isLoading || state.isAnyMutationInFlight,
                onRetry: onRetry
            )
        }
    }

    @ViewBuilder
    private var bookingsContent: some View {
        if state.items.isEmpty, !state.hasLoaded, state.bannerError == nil {
            HostBookingsLoadingCard()
        } else if !state.hasLoaded, state.items.isEmpty, state.bannerError != nil {
            EmptyView()
        } else if state.totalBookingsCount == 0 {
            HostBookingsEmptyCard()
        } else if state.items.isEmpty {
            HostBookingsFilteredEmptyCard(
                filter: state.selectedFilter,
                onShowAll: { onSelectFilter(.all) }
            )
        } else {
            HostBookingsListSection(
                items: state.items,
                declineReasonInput: $declineReasonInput,
                cancelReasonInput: $cancelReasonInput,
                isDeclineReasonFocused: $isDeclineReasonFocused,
                isCancelReasonFocused: $isCancelReasonFocused,
                declineComposerState: HostBookingComposerMeta(
                    characterCount: state.declineReasonCharacterCount,
                    maxLength: state.maxDeclineReasonLength,
                    isOverLimit: state.isDeclineReasonOverLimit,
                    canSubmit: state.canSubmitDecline,
                    validationError: state.declineValidationError
                ),
                cancelComposerState: HostBookingComposerMeta(
                    characterCount: state.cancelReasonCharacterCount,
                    maxLength: state.maxCancelReasonLength,
                    isOverLimit: state.isCancelReasonOverLimit,
                    canSubmit: state.canSubmitCancel,
                    validationError: state.cancelValidationError
                ),
                isAnyActionInFlight: state.isAnyMutationInFlight || state.isLoading,
                onConfirmBooking: { bookingID in
                    clearKeyboardFocus()
                    onConfirmBooking(bookingID)
                },
                onBeginDecline: { bookingID in
                    clearKeyboardFocus()
                    onBeginDecline(bookingID)
                },
                onCancelDecline: {
                    clearKeyboardFocus()
                    onCancelDecline()
                },
                onSubmitDecline: {
                    clearKeyboardFocus()
                    onSubmitDecline()
                },
                onBeginCancel: { bookingID in
                    clearKeyboardFocus()
                    onBeginCancel(bookingID)
                },
                onCancelCancellation: {
                    clearKeyboardFocus()
                    onCancelCancellation()
                },
                onSubmitCancel: {
                    clearKeyboardFocus()
                    onSubmitCancel()
                }
            )
        }
    }
}

extension HostBookingsScreen where Header == EmptyView {
    init(
        state: HostBookingsScreenState,
        declineReasonInput: Binding<String>,
        cancelReasonInput: Binding<String>,
        onSelectFilter: @escaping (HostBookingsFilter) -> Void,
        onConfirmBooking: @escaping (String) -> Void,
        onBeginDecline: @escaping (String) -> Void,
        onCancelDecline: @escaping () -> Void,
        onSubmitDecline: @escaping () -> Void,
        onBeginCancel: @escaping (String) -> Void,
        onCancelCancellation: @escaping () -> Void,
        onSubmitCancel: @escaping () -> Void,
        onRefresh: @escaping () async -> Void,
        onRetry: @escaping () -> Void
    ) {
        self.state = state
        _declineReasonInput = declineReasonInput
        _cancelReasonInput = cancelReasonInput
        self.onSelectFilter = onSelectFilter
        self.onConfirmBooking = onConfirmBooking
        self.onBeginDecline = onBeginDecline
        self.onCancelDecline = onCancelDecline
        self.onSubmitDecline = onSubmitDecline
        self.onBeginCancel = onBeginCancel
        self.onCancelCancellation = onCancelCancellation
        self.onSubmitCancel = onSubmitCancel
        self.onRefresh = onRefresh
        self.onRetry = onRetry
        self.header = { EmptyView() }
    }
}

private struct HostBookingComposerMeta: Equatable {
    let characterCount: Int
    let maxLength: Int
    let isOverLimit: Bool
    let canSubmit: Bool
    let validationError: String?
}

// MARK: - Filter Bar

private struct HostBookingsFilterBar: View {
    let options: [HostBookingsFilterOption]
    let selectedFilter: HostBookingsFilter
    let onSelectFilter: (HostBookingsFilter) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(options) { option in
                    HostBookingsFilterChip(
                        option: option,
                        isSelected: option.filter == selectedFilter,
                        onTap: { onSelectFilter(option.filter) }
                    )
                }
            }
            .padding(.vertical, 2)
        }
    }
}

private struct HostBookingsFilterChip: View {
    let option: HostBookingsFilterOption
    let isSelected: Bool
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            HStack(spacing: 6) {
                if isSelected {
                    Image(systemName: "checkmark.circle.fill")
                        .font(AppTheme.Fonts.badge)
                        .foregroundStyle(AppTheme.Colors.accent)
                        .accessibilityHidden(true)
                }

                Text(option.filter.displayLabel)
                    .font(AppTheme.Fonts.buttonLabel)
                    .foregroundStyle(
                        isSelected ? AppTheme.Colors.primaryText : AppTheme.Colors.secondaryText
                    )

                Text("\(option.count)")
                    .font(AppTheme.Fonts.badge)
                    .monospacedDigit()
                    .foregroundStyle(
                        isSelected ? AppTheme.Colors.accent : AppTheme.Colors.secondaryText
                    )
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.badge)
            }
            .padding(.horizontal, 12)
            .frame(minHeight: 44)
            .background(
                isSelected ? AppTheme.Colors.successBackground : AppTheme.Colors.cardSurface,
                in: AppTheme.Shapes.badge
            )
            .overlay(
                AppTheme.Shapes.badge.stroke(
                    isSelected ? AppTheme.Colors.accent : AppTheme.Colors.border,
                    lineWidth: isSelected ? 1.5 : 0.5
                )
            )
            .contentShape(AppTheme.Shapes.badge)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(
            "\(option.filter.displayLabel), \(option.count) \(option.count == 1 ? "booking" : "bookings")"
        )
        .accessibilityValue(isSelected ? "Selected" : "Not selected")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

// MARK: - Loading & Empty States

private struct HostBookingsLoadingCard: View {
    var body: some View {
        AuthCard {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading booking requests...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct HostBookingsEmptyCard: View {
    var body: some View {
        AuthCard {
            Label {
                Text("No booking requests yet")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "calendar.badge.clock")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text(
                "Incoming guest booking requests, confirmed reservations, and past stays for your listings will appear here."
            )
            .font(AppTheme.Fonts.subheadline)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct HostBookingsFilteredEmptyCard: View {
    let filter: HostBookingsFilter
    let onShowAll: () -> Void

    private var heading: LocalizedStringKey {
        switch filter {
        case .all:
            return "No booking requests yet"
        case .pending:
            return "No pending requests"
        case .upcoming:
            return "No upcoming stays"
        case .completed:
            return "No completed stays yet"
        case .cancelled:
            return "No cancelled or past requests"
        }
    }

    private var message: LocalizedStringKey {
        switch filter {
        case .all:
            return
                "Incoming guest booking requests, confirmed reservations, and past stays for your listings will appear here."
        case .pending:
            return
                "You are all caught up. New guest requests will appear here awaiting your confirmation or decline."
        case .upcoming:
            return
                "Confirmed stays will appear here with guest details, locked-in pricing, and dates."
        case .completed:
            return
                "Completed stays will appear here once a confirmed guest stay passes its check-out date."
        case .cancelled:
            return "Declined, expired, and cancelled bookings will appear here."
        }
    }

    var body: some View {
        AuthCard {
            Label {
                Text(heading)
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "line.3.horizontal.decrease.circle")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text(message)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)

            Button(action: onShowAll) {
                Text("Show all bookings")
                    .font(AppTheme.Fonts.buttonLabel)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
        }
    }
}

// MARK: - Booking List & Cards

private struct HostBookingsListSection: View {
    let items: [HostBookingCardItem]
    @Binding var declineReasonInput: String
    @Binding var cancelReasonInput: String
    let isDeclineReasonFocused: FocusState<Bool>.Binding
    let isCancelReasonFocused: FocusState<Bool>.Binding
    let declineComposerState: HostBookingComposerMeta
    let cancelComposerState: HostBookingComposerMeta
    let isAnyActionInFlight: Bool
    let onConfirmBooking: (String) -> Void
    let onBeginDecline: (String) -> Void
    let onCancelDecline: () -> Void
    let onSubmitDecline: () -> Void
    let onBeginCancel: (String) -> Void
    let onCancelCancellation: () -> Void
    let onSubmitCancel: () -> Void

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 14) {
            ForEach(items) { item in
                HostBookingCard(
                    item: item,
                    declineReasonInput: $declineReasonInput,
                    cancelReasonInput: $cancelReasonInput,
                    isDeclineReasonFocused: isDeclineReasonFocused,
                    isCancelReasonFocused: isCancelReasonFocused,
                    declineComposerState: declineComposerState,
                    cancelComposerState: cancelComposerState,
                    isAnyActionInFlight: isAnyActionInFlight,
                    onConfirmBooking: { onConfirmBooking(item.id) },
                    onBeginDecline: { onBeginDecline(item.id) },
                    onCancelDecline: onCancelDecline,
                    onSubmitDecline: onSubmitDecline,
                    onBeginCancel: { onBeginCancel(item.id) },
                    onCancelCancellation: onCancelCancellation,
                    onSubmitCancel: onSubmitCancel
                )
            }
        }
    }
}

private struct HostBookingCard: View {
    let item: HostBookingCardItem
    @Binding var declineReasonInput: String
    @Binding var cancelReasonInput: String
    let isDeclineReasonFocused: FocusState<Bool>.Binding
    let isCancelReasonFocused: FocusState<Bool>.Binding
    let declineComposerState: HostBookingComposerMeta
    let cancelComposerState: HostBookingComposerMeta
    let isAnyActionInFlight: Bool
    let onConfirmBooking: () -> Void
    let onBeginDecline: () -> Void
    let onCancelDecline: () -> Void
    let onSubmitDecline: () -> Void
    let onBeginCancel: () -> Void
    let onCancelCancellation: () -> Void
    let onSubmitCancel: () -> Void

    var body: some View {
        AuthCard {
            TripCoverPhotoView(url: item.coverPhotoURL, height: 168)

            HostBookingHeaderBlock(
                listingTitle: item.listingTitle,
                propertyTypeLabel: item.propertyTypeLabel,
                locationSummary: item.locationSummary,
                status: item.status,
                hasOverlappingPendingDates: item.hasOverlappingPendingDates
            )

            Divider()

            HostBookingGuestRow(
                guestName: item.guestName,
                guestAvatarURL: item.guestAvatarURL
            )

            HostBookingStayDetails(
                dateRangeSummary: item.dateRangeSummary,
                staySummary: item.staySummary,
                totalPriceLabel: item.totalPriceLabel,
                priceBreakdownLabel: item.priceBreakdownLabel,
                cancellationPolicyLabel: item.cancellationPolicyLabel,
                expiresLabel: item.expiresLabel,
                confirmedAtLabel: item.confirmedAtLabel,
                cancelledAtLabel: item.cancelledAtLabel,
                cancelPenalty: item.cancelPenalty
            )

            if item.guestNote != nil || item.hostDeclineReason != nil || item.cancelReason != nil {
                HostBookingNotesSection(
                    guestNote: item.guestNote,
                    hostDeclineReason: item.hostDeclineReason,
                    cancelReason: item.cancelReason
                )
            }

            if item.status == .pending {
                Divider()
                pendingActionsSection
            } else if item.status == .confirmed {
                Divider()
                confirmedActionsSection
            }
        }
    }

    @ViewBuilder
    private var pendingActionsSection: some View {
        if item.isDeclineComposerOpen {
            HostBookingDeclineComposer(
                reasonInput: $declineReasonInput,
                isFocused: isDeclineReasonFocused,
                meta: declineComposerState,
                isSubmitting: item.isProcessingDecline,
                isDisabled: isAnyActionInFlight,
                onSubmitDecline: onSubmitDecline,
                onCancel: onCancelDecline
            )
        } else {
            HostBookingDecisionActions(
                isConfirming: item.isProcessingConfirm,
                isDisabled: isAnyActionInFlight,
                onConfirm: onConfirmBooking,
                onDecline: onBeginDecline
            )
        }
    }

    @ViewBuilder
    private var confirmedActionsSection: some View {
        if item.isCancelComposerOpen {
            HostBookingCancelComposer(
                reasonInput: $cancelReasonInput,
                isFocused: isCancelReasonFocused,
                meta: cancelComposerState,
                isSubmitting: item.isProcessingCancel,
                isDisabled: isAnyActionInFlight,
                onSubmitCancel: onSubmitCancel,
                onKeepBooking: onCancelCancellation
            )
        } else {
            HostBookingCancelTriggerButton(
                isDisabled: isAnyActionInFlight,
                onBeginCancel: onBeginCancel
            )
        }
    }
}

private struct HostBookingHeaderBlock: View {
    let listingTitle: String
    let propertyTypeLabel: String
    let locationSummary: String
    let status: BookingStatus
    let hasOverlappingPendingDates: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 8) {
                    titleBlock
                    Spacer(minLength: 8)
                    BookingStatusBadge(status: status)
                }

                VStack(alignment: .leading, spacing: 8) {
                    BookingStatusBadge(status: status)
                    titleBlock
                }
            }

            if hasOverlappingPendingDates {
                OverlappingDatesBadge()
            }
        }
    }

    private var titleBlock: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(listingTitle)
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)

            Text("\(propertyTypeLabel) · \(locationSummary)")
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct OverlappingDatesBadge: View {
    var body: some View {
        Label {
            Text("Overlapping pending dates")
                .font(AppTheme.Fonts.badge)
                .fixedSize(horizontal: false, vertical: true)
        } icon: {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(AppTheme.Fonts.badge)
                .accessibilityHidden(true)
        }
        .foregroundStyle(AppTheme.Colors.warningForeground)
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(AppTheme.Colors.warningBackground, in: AppTheme.Shapes.badge)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(
            "Warning: Overlapping pending dates. Confirming one request will automatically decline overlapping pending requests."
        )
    }
}

private struct HostBookingGuestRow: View {
    let guestName: String
    let guestAvatarURL: URL?

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            UserAvatarView(
                fullName: guestName,
                avatarURL: guestAvatarURL,
                size: 40
            )

            VStack(alignment: .leading, spacing: 2) {
                Text("Guest")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)

                Text(guestName)
                    .font(AppTheme.Fonts.metricValue)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

private struct HostBookingStayDetails: View {
    let dateRangeSummary: String
    let staySummary: String
    let totalPriceLabel: String
    let priceBreakdownLabel: String
    let cancellationPolicyLabel: String
    let expiresLabel: String?
    let confirmedAtLabel: String?
    let cancelledAtLabel: String?
    let cancelPenalty: HostBookingCancelPenaltyDisplay?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label {
                Text(dateRangeSummary)
                    .font(AppTheme.Fonts.metricValue)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .fixedSize(horizontal: false, vertical: true)
            } icon: {
                Image(systemName: "calendar")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    stayMetadata
                    Spacer(minLength: 8)
                    totalPriceText
                }

                VStack(alignment: .leading, spacing: 4) {
                    stayMetadata
                    totalPriceText
                }
            }

            Text(priceBreakdownLabel)
                .font(AppTheme.Fonts.metricLabel)
                .monospacedDigit()
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)

            if let expiresLabel {
                Label {
                    Text(expiresLabel)
                        .font(AppTheme.Fonts.metricLabel)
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
                        .font(AppTheme.Fonts.metricLabel)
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
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.dangerForeground)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "xmark.circle")
                        .foregroundStyle(AppTheme.Colors.dangerForeground)
                        .accessibilityHidden(true)
                }
            }

            if let cancelPenalty {
                HostBookingCancelPenaltyBadge(penalty: cancelPenalty)
            }
        }
    }

    private var stayMetadata: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(staySummary)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)

            Text(cancellationPolicyLabel)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
    }

    private var totalPriceText: some View {
        Text(totalPriceLabel)
            .font(AppTheme.Fonts.cardTitle)
            .foregroundStyle(AppTheme.Colors.primaryText)
            .monospacedDigit()
    }
}

private struct HostBookingCancelPenaltyBadge: View {
    let penalty: HostBookingCancelPenaltyDisplay

    private var foreground: Color {
        switch penalty.penaltyType {
        case .freeCancel:
            return AppTheme.Colors.successForeground
        case .lateCancel:
            return AppTheme.Colors.warningForeground
        }
    }

    private var background: Color {
        switch penalty.penaltyType {
        case .freeCancel:
            return AppTheme.Colors.successBackground
        case .lateCancel:
            return AppTheme.Colors.warningBackground
        }
    }

    private var symbolName: String {
        switch penalty.penaltyType {
        case .freeCancel:
            return "checkmark.circle.fill"
        case .lateCancel:
            return "exclamationmark.triangle.fill"
        }
    }

    var body: some View {
        Label {
            Text(penalty.summaryLabel)
                .font(AppTheme.Fonts.badge)
                .monospacedDigit()
                .fixedSize(horizontal: false, vertical: true)
        } icon: {
            Image(systemName: symbolName)
                .font(AppTheme.Fonts.badge)
                .accessibilityHidden(true)
        }
        .foregroundStyle(foreground)
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(background, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct HostBookingNotesSection: View {
    let guestNote: String?
    let hostDeclineReason: String?
    let cancelReason: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let guestNote {
                HostBookingNoteBox(
                    title: "Message from guest",
                    symbolName: "text.bubble",
                    text: guestNote,
                    foreground: AppTheme.Colors.primaryText,
                    background: AppTheme.Colors.subtleSurface
                )
            }

            if let hostDeclineReason {
                HostBookingNoteBox(
                    title: "Decline reason",
                    symbolName: "info.circle",
                    text: hostDeclineReason,
                    foreground: AppTheme.Colors.dangerForeground,
                    background: AppTheme.Colors.dangerBackground
                )
            }

            if let cancelReason {
                HostBookingNoteBox(
                    title: "Cancellation reason",
                    symbolName: "info.circle",
                    text: cancelReason,
                    foreground: AppTheme.Colors.primaryText,
                    background: AppTheme.Colors.subtleSurface
                )
            }
        }
    }
}

private struct HostBookingNoteBox: View {
    let title: LocalizedStringKey
    let symbolName: String
    let text: String
    let foreground: Color
    let background: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Label {
                Text(title)
                    .font(AppTheme.Fonts.metricLabel)
            } icon: {
                Image(systemName: symbolName)
                    .font(AppTheme.Fonts.metricLabel)
                    .accessibilityHidden(true)
            }
            .foregroundStyle(foreground)

            Text(text)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(foreground)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(background, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct HostBookingDecisionActions: View {
    let isConfirming: Bool
    let isDisabled: Bool
    let onConfirm: () -> Void
    let onDecline: () -> Void

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) {
                declineButton
                confirmButton
            }

            VStack(spacing: 10) {
                confirmButton
                declineButton
            }
        }
    }

    private var confirmButton: some View {
        Button(action: onConfirm) {
            HStack(spacing: 8) {
                if isConfirming {
                    ProgressView()
                        .accessibilityHidden(true)
                }
                Text(isConfirming ? "Confirming..." : "Confirm")
                    .font(AppTheme.Fonts.buttonLabel)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .tint(AppTheme.Colors.accent)
        .disabled(isDisabled)
    }

    private var declineButton: some View {
        Button(action: onDecline) {
            Text("Decline")
                .font(AppTheme.Fonts.buttonLabel)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.dangerForeground)
        .disabled(isDisabled)
    }
}

private struct HostBookingDeclineComposer: View {
    @Binding var reasonInput: String
    let isFocused: FocusState<Bool>.Binding
    let meta: HostBookingComposerMeta
    let isSubmitting: Bool
    let isDisabled: Bool
    let onSubmitDecline: () -> Void
    let onCancel: () -> Void

    private var fieldBorderColor: Color {
        if meta.validationError != nil {
            return AppTheme.Colors.dangerForeground
        }
        return isFocused.wrappedValue ? AppTheme.Colors.accent : AppTheme.Colors.border
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Decline reason (optional)")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Spacer(minLength: 8)

                Text("\(meta.characterCount) / \(meta.maxLength)")
                    .font(AppTheme.Fonts.metricLabel)
                    .monospacedDigit()
                    .foregroundStyle(
                        meta.isOverLimit
                            ? AppTheme.Colors.dangerForeground
                            : AppTheme.Colors.secondaryText
                    )
                    .accessibilityLabel("\(meta.characterCount) of \(meta.maxLength) characters")
            }

            TextField(
                "Share an optional reason with the guest",
                text: $reasonInput,
                axis: .vertical
            )
            .font(AppTheme.Fonts.subheadline)
            .lineLimit(3...5)
            .focused(isFocused)
            .disabled(isDisabled)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 44, alignment: .topLeading)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(
                AppTheme.Shapes.subtlePanel.stroke(
                    fieldBorderColor,
                    lineWidth: (isFocused.wrappedValue || meta.validationError != nil) ? 1 : 0.5
                )
            )
            .accessibilityLabel("Decline reason (optional)")

            if let validationError = meta.validationError {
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
                    cancelButton
                    confirmDeclineButton
                }

                VStack(spacing: 10) {
                    confirmDeclineButton
                    cancelButton
                }
            }
        }
    }

    private var confirmDeclineButton: some View {
        Button(action: onSubmitDecline) {
            HStack(spacing: 8) {
                if isSubmitting {
                    ProgressView()
                        .accessibilityHidden(true)
                }
                Text(isSubmitting ? "Declining..." : "Confirm decline")
                    .font(AppTheme.Fonts.buttonLabel)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .tint(AppTheme.Colors.dangerForeground)
        .disabled(isDisabled || !meta.canSubmit)
    }

    private var cancelButton: some View {
        Button(action: onCancel) {
            Text("Cancel")
                .font(AppTheme.Fonts.buttonLabel)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.secondaryText)
        .disabled(isDisabled)
    }
}

private struct HostBookingCancelTriggerButton: View {
    let isDisabled: Bool
    let onBeginCancel: () -> Void

    var body: some View {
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

private struct HostBookingCancelComposer: View {
    @Binding var reasonInput: String
    let isFocused: FocusState<Bool>.Binding
    let meta: HostBookingComposerMeta
    let isSubmitting: Bool
    let isDisabled: Bool
    let onSubmitCancel: () -> Void
    let onKeepBooking: () -> Void

    private var fieldBorderColor: Color {
        if meta.validationError != nil {
            return AppTheme.Colors.dangerForeground
        }
        return isFocused.wrappedValue ? AppTheme.Colors.accent : AppTheme.Colors.border
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Cancel confirmed booking")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .accessibilityAddTraits(.isHeader)

                Text(
                    "Cancelling releases these dates on your calendar immediately and notifies the guest by email with your reason."
                )
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
            }

            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Cancellation reason (required)")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Spacer(minLength: 8)

                Text("\(meta.characterCount) / \(meta.maxLength)")
                    .font(AppTheme.Fonts.metricLabel)
                    .monospacedDigit()
                    .foregroundStyle(
                        meta.isOverLimit
                            ? AppTheme.Colors.dangerForeground
                            : AppTheme.Colors.secondaryText
                    )
                    .accessibilityLabel("\(meta.characterCount) of \(meta.maxLength) characters")
            }

            TextField(
                "Explain why you need to cancel this confirmed stay",
                text: $reasonInput,
                axis: .vertical
            )
            .font(AppTheme.Fonts.subheadline)
            .lineLimit(3...5)
            .focused(isFocused)
            .disabled(isDisabled)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 44, alignment: .topLeading)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(
                AppTheme.Shapes.subtlePanel.stroke(
                    fieldBorderColor,
                    lineWidth: (isFocused.wrappedValue || meta.validationError != nil) ? 1 : 0.5
                )
            )
            .accessibilityLabel("Cancellation reason (required)")

            if let validationError = meta.validationError {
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
                    confirmCancelButton
                }

                VStack(spacing: 10) {
                    confirmCancelButton
                    keepBookingButton
                }
            }
        }
    }

    private var confirmCancelButton: some View {
        Button(action: onSubmitCancel) {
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
        .disabled(isDisabled || !meta.canSubmit)
    }

    private var keepBookingButton: some View {
        Button(action: onKeepBooking) {
            Text("Keep booking")
                .font(AppTheme.Fonts.buttonLabel)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.secondaryText)
        .disabled(isDisabled)
    }
}

// MARK: - Previews

private let sampleHostBookingFilterOptionsLight: [HostBookingsFilterOption] = [
    HostBookingsFilterOption(filter: .all, count: 4),
    HostBookingsFilterOption(filter: .pending, count: 1),
    HostBookingsFilterOption(filter: .upcoming, count: 1),
    HostBookingsFilterOption(filter: .completed, count: 1),
    HostBookingsFilterOption(filter: .cancelled, count: 1),
]

private let sampleHostBookingItemsLight: [HostBookingCardItem] = [
    HostBookingCardItem(
        id: "bkg-pending-1",
        listingTitle: "Sunlit Courtyard Loft",
        locationSummary: "Silver Lake, Los Angeles",
        propertyTypeLabel: "Apartment",
        coverPhotoURL: nil,
        status: .pending,
        hasOverlappingPendingDates: true,
        guestName: "Maya Lin",
        guestAvatarURL: nil,
        dateRangeSummary: "Apr 10, 2027 – Apr 12, 2027",
        staySummary: "2 nights · 2 guests",
        totalPriceLabel: "$380",
        priceBreakdownLabel: "$170 × 2 nights + $40 cleaning fee",
        cancellationPolicyLabel: "Moderate cancellation",
        expiresLabel: "Expires Apr 9, 2027, 15:30 UTC",
        confirmedAtLabel: nil,
        cancelledAtLabel: nil,
        cancelPenalty: nil,
        guestNote: "Arriving around 4 PM after a direct flight.",
        hostDeclineReason: nil,
        cancelReason: nil,
        isDeclineComposerOpen: false,
        isCancelComposerOpen: false,
        isProcessingConfirm: false,
        isProcessingDecline: false,
        isProcessingCancel: false
    ),
    HostBookingCardItem(
        id: "bkg-confirmed-1",
        listingTitle: "Cedar Creek A-Frame Cabin",
        locationSummary: "Big Bear Lake, California",
        propertyTypeLabel: "Cabin",
        coverPhotoURL: nil,
        status: .confirmed,
        hasOverlappingPendingDates: false,
        guestName: "Alex Morgan",
        guestAvatarURL: nil,
        dateRangeSummary: "May 18, 2027 – May 20, 2027",
        staySummary: "2 nights · 4 guests",
        totalPriceLabel: "$440",
        priceBreakdownLabel: "$195 × 2 nights + $50 cleaning fee",
        cancellationPolicyLabel: "Flexible cancellation",
        expiresLabel: nil,
        confirmedAtLabel: "Confirmed May 1, 2027, 12:15 UTC",
        cancelledAtLabel: nil,
        cancelPenalty: nil,
        guestNote: "Excited for a quiet weekend in the pines.",
        hostDeclineReason: nil,
        cancelReason: nil,
        isDeclineComposerOpen: false,
        isCancelComposerOpen: false,
        isProcessingConfirm: false,
        isProcessingDecline: false,
        isProcessingCancel: false
    ),
    HostBookingCardItem(
        id: "bkg-completed-1",
        listingTitle: "Harbor View Townhouse",
        locationSummary: "Ballard, Seattle",
        propertyTypeLabel: "House",
        coverPhotoURL: nil,
        status: .completed,
        hasOverlappingPendingDates: false,
        guestName: "Priya Nair",
        guestAvatarURL: nil,
        dateRangeSummary: "Feb 12, 2027 – Feb 15, 2027",
        staySummary: "3 nights · 2 guests",
        totalPriceLabel: "$575",
        priceBreakdownLabel: "$175 × 3 nights + $50 cleaning fee",
        cancellationPolicyLabel: "Moderate cancellation",
        expiresLabel: nil,
        confirmedAtLabel: "Confirmed Feb 1, 2027, 09:00 UTC",
        cancelledAtLabel: nil,
        cancelPenalty: nil,
        guestNote: nil,
        hostDeclineReason: nil,
        cancelReason: nil,
        isDeclineComposerOpen: false,
        isCancelComposerOpen: false,
        isProcessingConfirm: false,
        isProcessingDecline: false,
        isProcessingCancel: false
    ),
    HostBookingCardItem(
        id: "bkg-cancelled-guest-1",
        listingTitle: "Sunlit Courtyard Loft",
        locationSummary: "Silver Lake, Los Angeles",
        propertyTypeLabel: "Apartment",
        coverPhotoURL: nil,
        status: .cancelledByGuest,
        hasOverlappingPendingDates: false,
        guestName: "Noah Carter",
        guestAvatarURL: nil,
        dateRangeSummary: "Mar 20, 2027 – Mar 22, 2027",
        staySummary: "2 nights · 2 guests",
        totalPriceLabel: "$350",
        priceBreakdownLabel: "$155 × 2 nights + $40 cleaning fee",
        cancellationPolicyLabel: "Moderate cancellation",
        expiresLabel: nil,
        confirmedAtLabel: "Confirmed Mar 1, 2027, 11:00 UTC",
        cancelledAtLabel: "Cancelled Mar 18, 2027, 14:20 UTC",
        cancelPenalty: HostBookingCancelPenaltyDisplay(
            penaltyType: .lateCancel,
            summaryLabel: "Late cancellation · $175"
        ),
        guestNote: nil,
        hostDeclineReason: nil,
        cancelReason: "Flight schedule changed unexpectedly.",
        isDeclineComposerOpen: false,
        isCancelComposerOpen: false,
        isProcessingConfirm: false,
        isProcessingDecline: false,
        isProcessingCancel: false
    ),
]

private let sampleHostBookingItemsDark: [HostBookingCardItem] = [
    HostBookingCardItem(
        id: "bkg-confirmed-cancel-open",
        listingTitle: "Cedar Creek A-Frame Cabin",
        locationSummary: "Big Bear Lake, California",
        propertyTypeLabel: "Cabin",
        coverPhotoURL: nil,
        status: .confirmed,
        hasOverlappingPendingDates: false,
        guestName: "Alex Morgan",
        guestAvatarURL: nil,
        dateRangeSummary: "May 18, 2027 – May 20, 2027",
        staySummary: "2 nights · 4 guests",
        totalPriceLabel: "$440",
        priceBreakdownLabel: "$195 × 2 nights + $50 cleaning fee",
        cancellationPolicyLabel: "Flexible cancellation",
        expiresLabel: nil,
        confirmedAtLabel: "Confirmed May 1, 2027, 12:15 UTC",
        cancelledAtLabel: nil,
        cancelPenalty: nil,
        guestNote: nil,
        hostDeclineReason: nil,
        cancelReason: nil,
        isDeclineComposerOpen: false,
        isCancelComposerOpen: true,
        isProcessingConfirm: false,
        isProcessingDecline: false,
        isProcessingCancel: false
    ),
    HostBookingCardItem(
        id: "bkg-completed-dark",
        listingTitle: "Harbor View Townhouse",
        locationSummary: "Ballard, Seattle",
        propertyTypeLabel: "House",
        coverPhotoURL: nil,
        status: .completed,
        hasOverlappingPendingDates: false,
        guestName: "Priya Nair",
        guestAvatarURL: nil,
        dateRangeSummary: "Feb 12, 2027 – Feb 15, 2027",
        staySummary: "3 nights · 2 guests",
        totalPriceLabel: "$575",
        priceBreakdownLabel: "$175 × 3 nights + $50 cleaning fee",
        cancellationPolicyLabel: "Moderate cancellation",
        expiresLabel: nil,
        confirmedAtLabel: "Confirmed Feb 1, 2027, 09:00 UTC",
        cancelledAtLabel: nil,
        cancelPenalty: nil,
        guestNote: nil,
        hostDeclineReason: nil,
        cancelReason: nil,
        isDeclineComposerOpen: false,
        isCancelComposerOpen: false,
        isProcessingConfirm: false,
        isProcessingDecline: false,
        isProcessingCancel: false
    ),
    HostBookingCardItem(
        id: "bkg-cancelled-host-dark",
        listingTitle: "Sunlit Courtyard Loft",
        locationSummary: "Silver Lake, Los Angeles",
        propertyTypeLabel: "Apartment",
        coverPhotoURL: nil,
        status: .cancelledByHost,
        hasOverlappingPendingDates: false,
        guestName: "Jordan Lee",
        guestAvatarURL: nil,
        dateRangeSummary: "Jun 5, 2027 – Jun 7, 2027",
        staySummary: "2 nights · 2 guests",
        totalPriceLabel: "$380",
        priceBreakdownLabel: "$170 × 2 nights + $40 cleaning fee",
        cancellationPolicyLabel: "Strict cancellation",
        expiresLabel: nil,
        confirmedAtLabel: "Confirmed May 10, 2027, 10:00 UTC",
        cancelledAtLabel: "Cancelled May 14, 2027, 16:45 UTC",
        cancelPenalty: nil,
        guestNote: nil,
        hostDeclineReason: nil,
        cancelReason: "Emergency plumbing repair requires shutting off water.",
        isDeclineComposerOpen: false,
        isCancelComposerOpen: false,
        isProcessingConfirm: false,
        isProcessingDecline: false,
        isProcessingCancel: false
    ),
]

#Preview("Host Bookings - Light") {
    NavigationStack {
        HostBookingsScreen(
            state: HostBookingsScreenState(
                items: sampleHostBookingItemsLight,
                totalBookingsCount: sampleHostBookingItemsLight.count,
                selectedFilter: .all,
                filterOptions: sampleHostBookingFilterOptionsLight
            ),
            declineReasonInput: .constant(""),
            cancelReasonInput: .constant(""),
            onSelectFilter: { _ in },
            onConfirmBooking: { _ in },
            onBeginDecline: { _ in },
            onCancelDecline: {},
            onSubmitDecline: {},
            onBeginCancel: { _ in },
            onCancelCancellation: {},
            onSubmitCancel: {},
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Host Bookings - Dark") {
    NavigationStack {
        HostBookingsScreen(
            state: HostBookingsScreenState(
                items: sampleHostBookingItemsDark,
                totalBookingsCount: sampleHostBookingItemsDark.count,
                selectedFilter: .all,
                filterOptions: [
                    HostBookingsFilterOption(filter: .all, count: 3),
                    HostBookingsFilterOption(filter: .pending, count: 0),
                    HostBookingsFilterOption(filter: .upcoming, count: 1),
                    HostBookingsFilterOption(filter: .completed, count: 1),
                    HostBookingsFilterOption(filter: .cancelled, count: 1),
                ],
                cancellingBookingID: "bkg-confirmed-cancel-open",
                cancelReasonCharacterCount: 54
            ),
            declineReasonInput: .constant(""),
            cancelReasonInput: .constant(
                "Emergency plumbing repair requires shutting off water."
            ),
            onSelectFilter: { _ in },
            onConfirmBooking: { _ in },
            onBeginDecline: { _ in },
            onCancelDecline: {},
            onSubmitDecline: {},
            onBeginCancel: { _ in },
            onCancelCancellation: {},
            onSubmitCancel: {},
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.dark)
}
