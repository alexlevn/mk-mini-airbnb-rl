import Foundation
import MiniAirbnbCore
import SwiftUI

struct HostBookingsFilterOption: Equatable, Identifiable {
    let filter: HostBookingsFilter
    let count: Int

    var id: HostBookingsFilter { filter }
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
    let cancellationPolicyLabel: String
    let expiresLabel: String?
    let confirmedAtLabel: String?
    let guestNote: String?
    let hostDeclineReason: String?
    let isDeclineComposerOpen: Bool
    let isProcessingConfirm: Bool
    let isProcessingDecline: Bool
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
        self.bannerError = bannerError
        self.infoMessage = infoMessage
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
    }
}

struct HostBookingsScreen<Header: View>: View {
    let state: HostBookingsScreenState
    @Binding var declineReasonInput: String
    let onSelectFilter: (HostBookingsFilter) -> Void
    let onConfirmBooking: (String) -> Void
    let onBeginDecline: (String) -> Void
    let onCancelDecline: () -> Void
    let onSubmitDecline: () -> Void
    let onRefresh: () async -> Void
    let onRetry: () -> Void
    @ViewBuilder let header: () -> Header

    @FocusState private var isDeclineReasonFocused: Bool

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
        .onChange(of: state.selectedFilter) { _, _ in
            isDeclineReasonFocused = false
        }
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") {
                    isDeclineReasonFocused = false
                }
            }
        }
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
                isDeclineReasonFocused: $isDeclineReasonFocused,
                declineReasonCharacterCount: state.declineReasonCharacterCount,
                maxDeclineReasonLength: state.maxDeclineReasonLength,
                isDeclineReasonOverLimit: state.isDeclineReasonOverLimit,
                canSubmitDecline: state.canSubmitDecline,
                declineValidationError: state.declineValidationError,
                isAnyActionInFlight: state.isAnyMutationInFlight || state.isLoading,
                onConfirmBooking: { bookingID in
                    isDeclineReasonFocused = false
                    onConfirmBooking(bookingID)
                },
                onBeginDecline: onBeginDecline,
                onCancelDecline: {
                    isDeclineReasonFocused = false
                    onCancelDecline()
                },
                onSubmitDecline: {
                    isDeclineReasonFocused = false
                    onSubmitDecline()
                }
            )
        }
    }
}

extension HostBookingsScreen where Header == EmptyView {
    init(
        state: HostBookingsScreenState,
        declineReasonInput: Binding<String>,
        onSelectFilter: @escaping (HostBookingsFilter) -> Void,
        onConfirmBooking: @escaping (String) -> Void,
        onBeginDecline: @escaping (String) -> Void,
        onCancelDecline: @escaping () -> Void,
        onSubmitDecline: @escaping () -> Void,
        onRefresh: @escaping () async -> Void,
        onRetry: @escaping () -> Void
    ) {
        self.state = state
        _declineReasonInput = declineReasonInput
        self.onSelectFilter = onSelectFilter
        self.onConfirmBooking = onConfirmBooking
        self.onBeginDecline = onBeginDecline
        self.onCancelDecline = onCancelDecline
        self.onSubmitDecline = onSubmitDecline
        self.onRefresh = onRefresh
        self.onRetry = onRetry
        self.header = { EmptyView() }
    }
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

    var body: some View {
        AuthCard {
            Label {
                Text("No \(filter.displayLabel.lowercased()) bookings")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "line.3.horizontal.decrease.circle")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text("There are no bookings matching the \(filter.displayLabel) filter right now.")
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
    let isDeclineReasonFocused: FocusState<Bool>.Binding
    let declineReasonCharacterCount: Int
    let maxDeclineReasonLength: Int
    let isDeclineReasonOverLimit: Bool
    let canSubmitDecline: Bool
    let declineValidationError: String?
    let isAnyActionInFlight: Bool
    let onConfirmBooking: (String) -> Void
    let onBeginDecline: (String) -> Void
    let onCancelDecline: () -> Void
    let onSubmitDecline: () -> Void

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 14) {
            ForEach(items) { item in
                HostBookingCard(
                    item: item,
                    declineReasonInput: $declineReasonInput,
                    isDeclineReasonFocused: isDeclineReasonFocused,
                    declineReasonCharacterCount: declineReasonCharacterCount,
                    maxDeclineReasonLength: maxDeclineReasonLength,
                    isDeclineReasonOverLimit: isDeclineReasonOverLimit,
                    canSubmitDecline: canSubmitDecline,
                    declineValidationError: declineValidationError,
                    isAnyActionInFlight: isAnyActionInFlight,
                    onConfirmBooking: { onConfirmBooking(item.id) },
                    onBeginDecline: { onBeginDecline(item.id) },
                    onCancelDecline: onCancelDecline,
                    onSubmitDecline: onSubmitDecline
                )
            }
        }
    }
}

private struct HostBookingCard: View {
    let item: HostBookingCardItem
    @Binding var declineReasonInput: String
    let isDeclineReasonFocused: FocusState<Bool>.Binding
    let declineReasonCharacterCount: Int
    let maxDeclineReasonLength: Int
    let isDeclineReasonOverLimit: Bool
    let canSubmitDecline: Bool
    let declineValidationError: String?
    let isAnyActionInFlight: Bool
    let onConfirmBooking: () -> Void
    let onBeginDecline: () -> Void
    let onCancelDecline: () -> Void
    let onSubmitDecline: () -> Void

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
                cancellationPolicyLabel: item.cancellationPolicyLabel,
                expiresLabel: item.expiresLabel,
                confirmedAtLabel: item.confirmedAtLabel
            )

            if item.guestNote != nil || item.hostDeclineReason != nil {
                HostBookingNotesSection(
                    guestNote: item.guestNote,
                    hostDeclineReason: item.hostDeclineReason
                )
            }

            if item.status == .pending {
                Divider()
                pendingActionsSection
            }
        }
    }

    @ViewBuilder
    private var pendingActionsSection: some View {
        if item.isDeclineComposerOpen {
            HostBookingDeclineComposer(
                reasonInput: $declineReasonInput,
                isFocused: isDeclineReasonFocused,
                characterCount: declineReasonCharacterCount,
                maxLength: maxDeclineReasonLength,
                isOverLimit: isDeclineReasonOverLimit,
                canSubmit: canSubmitDecline,
                validationError: declineValidationError,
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
    let cancellationPolicyLabel: String
    let expiresLabel: String?
    let confirmedAtLabel: String?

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

private struct HostBookingNotesSection: View {
    let guestNote: String?
    let hostDeclineReason: String?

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
    let characterCount: Int
    let maxLength: Int
    let isOverLimit: Bool
    let canSubmit: Bool
    let validationError: String?
    let isSubmitting: Bool
    let isDisabled: Bool
    let onSubmitDecline: () -> Void
    let onCancel: () -> Void

    private var fieldBorderColor: Color {
        if validationError != nil {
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
                    lineWidth: (isFocused.wrappedValue || validationError != nil) ? 1 : 0.5
                )
            )
            .accessibilityLabel("Decline reason (optional)")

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
        .disabled(isDisabled || !canSubmit)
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

// MARK: - Previews

private let sampleHostBookingFilterOptions: [HostBookingsFilterOption] = [
    HostBookingsFilterOption(filter: .all, count: 3),
    HostBookingsFilterOption(filter: .pending, count: 2),
    HostBookingsFilterOption(filter: .upcoming, count: 1),
    HostBookingsFilterOption(filter: .completed, count: 0),
    HostBookingsFilterOption(filter: .cancelled, count: 0),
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
        cancellationPolicyLabel: "Moderate cancellation",
        expiresLabel: "Expires Apr 9, 2027, 15:30 UTC",
        confirmedAtLabel: nil,
        guestNote: "Arriving around 4 PM after a direct flight.",
        hostDeclineReason: nil,
        isDeclineComposerOpen: false,
        isProcessingConfirm: false,
        isProcessingDecline: false
    ),
    HostBookingCardItem(
        id: "bkg-pending-2",
        listingTitle: "Sunlit Courtyard Loft",
        locationSummary: "Silver Lake, Los Angeles",
        propertyTypeLabel: "Apartment",
        coverPhotoURL: nil,
        status: .pending,
        hasOverlappingPendingDates: true,
        guestName: "Noah Carter",
        guestAvatarURL: nil,
        dateRangeSummary: "Apr 11, 2027 – Apr 13, 2027",
        staySummary: "2 nights · 3 guests",
        totalPriceLabel: "$380",
        cancellationPolicyLabel: "Moderate cancellation",
        expiresLabel: "Expires Apr 9, 2027, 18:00 UTC",
        confirmedAtLabel: nil,
        guestNote: nil,
        hostDeclineReason: nil,
        isDeclineComposerOpen: false,
        isProcessingConfirm: false,
        isProcessingDecline: false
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
        cancellationPolicyLabel: "Flexible cancellation",
        expiresLabel: nil,
        confirmedAtLabel: "Confirmed May 1, 2027, 12:15 UTC",
        guestNote: "Excited for a quiet weekend in the pines.",
        hostDeclineReason: nil,
        isDeclineComposerOpen: false,
        isProcessingConfirm: false,
        isProcessingDecline: false
    ),
]

private let sampleHostBookingItemsDark: [HostBookingCardItem] = [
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
        cancellationPolicyLabel: "Moderate cancellation",
        expiresLabel: "Expires Apr 9, 2027, 15:30 UTC",
        confirmedAtLabel: nil,
        guestNote: "Arriving around 4 PM.",
        hostDeclineReason: nil,
        isDeclineComposerOpen: true,
        isProcessingConfirm: false,
        isProcessingDecline: false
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
        cancellationPolicyLabel: "Flexible cancellation",
        expiresLabel: nil,
        confirmedAtLabel: "Confirmed May 1, 2027, 12:15 UTC",
        guestNote: nil,
        hostDeclineReason: nil,
        isDeclineComposerOpen: false,
        isProcessingConfirm: false,
        isProcessingDecline: false
    ),
]

#Preview("Host Bookings - Light") {
    NavigationStack {
        HostBookingsScreen(
            state: HostBookingsScreenState(
                items: sampleHostBookingItemsLight,
                totalBookingsCount: sampleHostBookingItemsLight.count,
                selectedFilter: .all,
                filterOptions: sampleHostBookingFilterOptions
            ),
            declineReasonInput: .constant(""),
            onSelectFilter: { _ in },
            onConfirmBooking: { _ in },
            onBeginDecline: { _ in },
            onCancelDecline: {},
            onSubmitDecline: {},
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
                    HostBookingsFilterOption(filter: .all, count: 2),
                    HostBookingsFilterOption(filter: .pending, count: 1),
                    HostBookingsFilterOption(filter: .upcoming, count: 1),
                    HostBookingsFilterOption(filter: .completed, count: 0),
                    HostBookingsFilterOption(filter: .cancelled, count: 0),
                ],
                decliningBookingID: "bkg-pending-1",
                declineReasonCharacterCount: 41,
                infoMessage: nil
            ),
            declineReasonInput: .constant("Maintenance work is scheduled that week."),
            onSelectFilter: { _ in },
            onConfirmBooking: { _ in },
            onBeginDecline: { _ in },
            onCancelDecline: {},
            onSubmitDecline: {},
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.dark)
}
