import Foundation
import MiniAirbnbCore
import SwiftUI

struct ListingDetailPhotoItem: Equatable, Identifiable {
    let id: String
    let url: URL?
    let counterLabel: String
    let accessibilityLabel: String
}

struct ListingDetailSpecItem: Equatable, Identifiable {
    let id: String
    let symbolName: String
    let label: String
}

struct ListingDetailAmenityItem: Equatable, Identifiable {
    let id: String
    let label: String
    let symbolName: String
}

struct ListingDetailContent: Equatable {
    let id: String
    let title: String
    let locationSummary: String
    let propertyTypeLabel: String
    let nightlyRateLabel: String
    let cleaningFeeSummary: String
    let ratingLabel: String
    let ratingAccessibilityLabel: String
    let hasReviews: Bool
    let photos: [ListingDetailPhotoItem]
    let hostName: String
    let hostInitials: String
    let hostAvatarURL: URL?
    let specs: [ListingDetailSpecItem]
    let description: String
    let amenities: [ListingDetailAmenityItem]
    let houseRules: String?
    let cancellationPolicyTitle: String
    let cancellationPolicyDescription: String
    let unlockedFullAddress: String?
    let unlockedCheckInInstructions: String?

    init(
        id: String,
        title: String,
        locationSummary: String,
        propertyTypeLabel: String,
        nightlyRateLabel: String,
        cleaningFeeSummary: String,
        ratingLabel: String,
        ratingAccessibilityLabel: String,
        hasReviews: Bool,
        photos: [ListingDetailPhotoItem],
        hostName: String,
        hostInitials: String,
        hostAvatarURL: URL?,
        specs: [ListingDetailSpecItem],
        description: String,
        amenities: [ListingDetailAmenityItem],
        houseRules: String?,
        cancellationPolicyTitle: String,
        cancellationPolicyDescription: String,
        unlockedFullAddress: String? = nil,
        unlockedCheckInInstructions: String? = nil
    ) {
        self.id = id
        self.title = title
        self.locationSummary = locationSummary
        self.propertyTypeLabel = propertyTypeLabel
        self.nightlyRateLabel = nightlyRateLabel
        self.cleaningFeeSummary = cleaningFeeSummary
        self.ratingLabel = ratingLabel
        self.ratingAccessibilityLabel = ratingAccessibilityLabel
        self.hasReviews = hasReviews
        self.photos = photos
        self.hostName = hostName
        self.hostInitials = hostInitials
        self.hostAvatarURL = hostAvatarURL
        self.specs = specs
        self.description = description
        self.amenities = amenities
        self.houseRules = houseRules
        self.cancellationPolicyTitle = cancellationPolicyTitle
        self.cancellationPolicyDescription = cancellationPolicyDescription
        self.unlockedFullAddress = unlockedFullAddress
        self.unlockedCheckInInstructions = unlockedCheckInInstructions
    }
}

struct PublicCalendarCellItem: Equatable, Identifiable {
    let id: String
    let dayNumber: Int?
    let isUnavailable: Bool
    let accessibilityLabel: String
}

struct ListingQuoteDisplay: Equatable {
    let dateRangeSummary: String
    let guestsSummary: String
    let nightsFormulaLabel: String
    let subtotalLabel: String
    let cleaningFeeLabel: String
    let totalLabel: String
    let available: Bool
    let reasons: [QuoteValidationReason]
    let unavailableDateLabels: [String]
    let isOutOfDate: Bool

    init(
        dateRangeSummary: String,
        guestsSummary: String,
        nightsFormulaLabel: String,
        subtotalLabel: String,
        cleaningFeeLabel: String,
        totalLabel: String,
        available: Bool,
        reasons: [QuoteValidationReason],
        unavailableDateLabels: [String] = [],
        isOutOfDate: Bool = false
    ) {
        self.dateRangeSummary = dateRangeSummary
        self.guestsSummary = guestsSummary
        self.nightsFormulaLabel = nightsFormulaLabel
        self.subtotalLabel = subtotalLabel
        self.cleaningFeeLabel = cleaningFeeLabel
        self.totalLabel = totalLabel
        self.available = available
        self.reasons = reasons
        self.unavailableDateLabels = unavailableDateLabels
        self.isOutOfDate = isOutOfDate
    }
}

struct ListingBookingRequestState: Equatable {
    let isOwnListing: Bool
    let noteCharacterCount: Int
    let maxNoteLength: Int
    let isNoteOverLimit: Bool
    let isSubmitting: Bool
    let canSubmit: Bool
    let validationError: String?
    let submitError: String?
    let isNetworkError: Bool
    let canRetry: Bool
    let unavailableDateLabels: [String]

    init(
        isOwnListing: Bool = false,
        noteCharacterCount: Int = 0,
        maxNoteLength: Int = BookingRequestViewModel.maxGuestNoteLength,
        isNoteOverLimit: Bool = false,
        isSubmitting: Bool = false,
        canSubmit: Bool = false,
        validationError: String? = nil,
        submitError: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false,
        unavailableDateLabels: [String] = []
    ) {
        self.isOwnListing = isOwnListing
        self.noteCharacterCount = noteCharacterCount
        self.maxNoteLength = maxNoteLength
        self.isNoteOverLimit = isNoteOverLimit
        self.isSubmitting = isSubmitting
        self.canSubmit = canSubmit
        self.validationError = validationError
        self.submitError = submitError
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
        self.unavailableDateLabels = unavailableDateLabels
    }
}

struct ListingDetailScreenState: Equatable {
    let content: ListingDetailContent?
    let monthTitle: String
    let canGoToPreviousMonth: Bool
    let canGoToNextMonth: Bool
    let calendarCells: [PublicCalendarCellItem]
    let isLoadingDetail: Bool
    let isLoadingMonth: Bool
    let hasLoadedDetail: Bool
    let detailError: String?
    let isDetailNetworkError: Bool
    let isNotFound: Bool
    let canRetryDetail: Bool
    let checkInDisplay: String?
    let checkOutDisplay: String?
    let guestsCount: Int
    let quote: ListingQuoteDisplay?
    let isLoadingQuote: Bool
    let quoteValidationError: String?
    let quoteError: String?
    let isQuoteNetworkError: Bool
    let canRetryQuote: Bool
    let booking: ListingBookingRequestState

    init(
        content: ListingDetailContent?,
        monthTitle: String = "",
        canGoToPreviousMonth: Bool = true,
        canGoToNextMonth: Bool = true,
        calendarCells: [PublicCalendarCellItem] = [],
        isLoadingDetail: Bool = false,
        isLoadingMonth: Bool = false,
        hasLoadedDetail: Bool = true,
        detailError: String? = nil,
        isDetailNetworkError: Bool = false,
        isNotFound: Bool = false,
        canRetryDetail: Bool = false,
        checkInDisplay: String? = nil,
        checkOutDisplay: String? = nil,
        guestsCount: Int = StayQuoteCalculator.minGuests,
        quote: ListingQuoteDisplay? = nil,
        isLoadingQuote: Bool = false,
        quoteValidationError: String? = nil,
        quoteError: String? = nil,
        isQuoteNetworkError: Bool = false,
        canRetryQuote: Bool = false,
        booking: ListingBookingRequestState = ListingBookingRequestState()
    ) {
        self.content = content
        self.monthTitle = monthTitle
        self.canGoToPreviousMonth = canGoToPreviousMonth
        self.canGoToNextMonth = canGoToNextMonth
        self.calendarCells = calendarCells
        self.isLoadingDetail = isLoadingDetail
        self.isLoadingMonth = isLoadingMonth
        self.hasLoadedDetail = hasLoadedDetail
        self.detailError = detailError
        self.isDetailNetworkError = isDetailNetworkError
        self.isNotFound = isNotFound
        self.canRetryDetail = canRetryDetail
        self.checkInDisplay = checkInDisplay
        self.checkOutDisplay = checkOutDisplay
        self.guestsCount = guestsCount
        self.quote = quote
        self.isLoadingQuote = isLoadingQuote
        self.quoteValidationError = quoteValidationError
        self.quoteError = quoteError
        self.isQuoteNetworkError = isQuoteNetworkError
        self.canRetryQuote = canRetryQuote
        self.booking = booking
    }
}

struct ListingDetailScreen<HeaderAction: View, HostAction: View, ReviewsSection: View>: View {
    let state: ListingDetailScreenState
    @Binding var checkInInput: String
    @Binding var checkOutInput: String
    @Binding var guestNoteInput: String
    let onGuestsChange: (Int) -> Void
    let onPreviousMonth: () -> Void
    let onNextMonth: () -> Void
    let onRetryDetail: () -> Void
    let onCheckPrice: () -> Void
    let onRetryQuote: () -> Void
    let onRequestBooking: () -> Void
    let onRetryBooking: () -> Void
    @ViewBuilder let headerAction: () -> HeaderAction
    @ViewBuilder let hostAction: () -> HostAction
    @ViewBuilder let reviewsSection: () -> ReviewsSection

    @State private var activeDatePickerField: QuoteDateField?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                mainContent
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(AppTheme.Colors.background)
        .navigationTitle("Stay details")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $activeDatePickerField) { field in
            DetailDatePickerSheet(
                field: field,
                currentIsoDate: field == .checkIn ? checkInInput : checkOutInput,
                fallbackAfterIsoDate: field == .checkOut ? checkInInput : nil,
                onConfirm: { isoDate in
                    activeDatePickerField = nil
                    switch field {
                    case .checkIn:
                        checkInInput = isoDate
                    case .checkOut:
                        checkOutInput = isoDate
                    }
                },
                onCancel: {
                    activeDatePickerField = nil
                }
            )
        }
    }

    @ViewBuilder
    private var mainContent: some View {
        if state.isNotFound {
            ListingDetailNotFoundCard(
                message: state.detailError ?? state.quoteError
                    ?? "This stay is no longer available."
            )
        } else if let content = state.content {
            ListingPhotoGalleryCard(photos: content.photos)
            ListingHeaderCard(content: content, action: headerAction)
            ListingHostCard(
                hostName: content.hostName,
                hostInitials: content.hostInitials,
                hostAvatarURL: content.hostAvatarURL,
                action: {
                    if !state.booking.isOwnListing {
                        hostAction()
                    }
                }
            )
            ListingDetailsCard(content: content)
            PublicAvailabilityCalendarCard(
                monthTitle: state.monthTitle,
                canGoToPreviousMonth: state.canGoToPreviousMonth,
                canGoToNextMonth: state.canGoToNextMonth,
                cells: state.calendarCells,
                isLoadingMonth: state.isLoadingMonth,
                detailError: state.detailError,
                isDetailNetworkError: state.isDetailNetworkError,
                canRetryDetail: state.canRetryDetail,
                onPreviousMonth: onPreviousMonth,
                onNextMonth: onNextMonth,
                onRetryDetail: onRetryDetail
            )
            ListingPriceCalculatorCard(
                nightlyRateLabel: content.nightlyRateLabel,
                cleaningFeeSummary: content.cleaningFeeSummary,
                checkInInput: $checkInInput,
                checkOutInput: $checkOutInput,
                guestNoteInput: $guestNoteInput,
                checkInDisplay: state.checkInDisplay,
                checkOutDisplay: state.checkOutDisplay,
                guestsCount: state.guestsCount,
                quote: state.quote,
                isLoadingQuote: state.isLoadingQuote,
                quoteValidationError: state.quoteValidationError,
                quoteError: state.quoteError,
                isQuoteNetworkError: state.isQuoteNetworkError,
                canRetryQuote: state.canRetryQuote,
                booking: state.booking,
                onOpenCheckInPicker: { activeDatePickerField = .checkIn },
                onOpenCheckOutPicker: { activeDatePickerField = .checkOut },
                onGuestsChange: onGuestsChange,
                onCheckPrice: onCheckPrice,
                onRetryQuote: onRetryQuote,
                onRequestBooking: onRequestBooking,
                onRetryBooking: onRetryBooking
            )
            reviewsSection()
        } else if state.isLoadingDetail {
            ListingDetailLoadingCard()
        } else if let detailError = state.detailError {
            AuthErrorBanner(
                message: detailError,
                isNetworkError: state.isDetailNetworkError,
                showRetry: state.isDetailNetworkError || state.canRetryDetail,
                isRetrying: state.isLoadingDetail,
                onRetry: onRetryDetail
            )
        } else {
            ListingDetailLoadingCard()
        }
    }
}

extension ListingDetailScreen
where HeaderAction == EmptyView, HostAction == EmptyView, ReviewsSection == EmptyView {
    init(
        state: ListingDetailScreenState,
        checkInInput: Binding<String>,
        checkOutInput: Binding<String>,
        guestNoteInput: Binding<String>,
        onGuestsChange: @escaping (Int) -> Void,
        onPreviousMonth: @escaping () -> Void,
        onNextMonth: @escaping () -> Void,
        onRetryDetail: @escaping () -> Void,
        onCheckPrice: @escaping () -> Void,
        onRetryQuote: @escaping () -> Void,
        onRequestBooking: @escaping () -> Void,
        onRetryBooking: @escaping () -> Void
    ) {
        self.state = state
        _checkInInput = checkInInput
        _checkOutInput = checkOutInput
        _guestNoteInput = guestNoteInput
        self.onGuestsChange = onGuestsChange
        self.onPreviousMonth = onPreviousMonth
        self.onNextMonth = onNextMonth
        self.onRetryDetail = onRetryDetail
        self.onCheckPrice = onCheckPrice
        self.onRetryQuote = onRetryQuote
        self.onRequestBooking = onRequestBooking
        self.onRetryBooking = onRetryBooking
        self.headerAction = { EmptyView() }
        self.hostAction = { EmptyView() }
        self.reviewsSection = { EmptyView() }
    }
}

// MARK: - Loading & Not Found States

private struct ListingDetailLoadingCard: View {
    var body: some View {
        AuthCard {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading stay details...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct ListingDetailNotFoundCard: View {
    let message: String

    var body: some View {
        AuthCard {
            Label {
                Text("Stay unavailable")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "house.slash")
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

// MARK: - Photo Gallery

private struct ListingPhotoGalleryCard: View {
    let photos: [ListingDetailPhotoItem]
    @State private var selectedIndex = 0

    var body: some View {
        // Place counter at topTrailing so it never overlaps bottom page dots on narrow screens.
        ZStack(alignment: .topTrailing) {
            if photos.isEmpty {
                ListingPhotoPlaceholderView()
                    .frame(maxWidth: .infinity)
                    .frame(height: 240)
            } else {
                TabView(selection: $selectedIndex) {
                    ForEach(Array(photos.enumerated()), id: \.element.id) { index, photo in
                        ListingGalleryPhotoSlide(photo: photo)
                            .tag(index)
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: photos.count > 1 ? .automatic : .never))
                .frame(maxWidth: .infinity)
                .frame(height: 240)
                .onChange(of: photos.count) { _, newCount in
                    if newCount == 0 || selectedIndex >= newCount {
                        selectedIndex = 0
                    }
                }

                if let currentCounter = counterText {
                    Text(currentCounter)
                        .font(AppTheme.Fonts.badge)
                        .monospacedDigit()
                        .foregroundStyle(AppTheme.Colors.primaryText)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(
                            AppTheme.Colors.cardSurface.opacity(0.92),
                            in: AppTheme.Shapes.badge
                        )
                        .overlay(
                            AppTheme.Shapes.badge.stroke(AppTheme.Colors.border, lineWidth: 0.5)
                        )
                        .padding(12)
                        .accessibilityLabel(
                            "Showing photo \(selectedIndex + 1) of \(photos.count)"
                        )
                }
            }
        }
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.card)
        .clipShape(AppTheme.Shapes.card)
        .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
    }

    private var counterText: String? {
        guard !photos.isEmpty else {
            return nil
        }
        let safeIndex = min(max(selectedIndex, 0), photos.count - 1)
        return photos[safeIndex].counterLabel
    }
}

private struct ListingGalleryPhotoSlide: View {
    let photo: ListingDetailPhotoItem

    var body: some View {
        ZStack {
            AppTheme.Colors.subtleSurface

            if let url = photo.url {
                AsyncImage(url: url) { phase in
                    switch phase {
                    case .empty:
                        ProgressView()
                    case .success(let image):
                        image
                            .resizable()
                            .scaledToFill()
                    case .failure:
                        ListingPhotoPlaceholderView()
                    @unknown default:
                        ListingPhotoPlaceholderView()
                    }
                }
            } else {
                ListingPhotoPlaceholderView()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .clipped()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(photo.accessibilityLabel)
    }
}

private struct ListingPhotoPlaceholderView: View {
    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: "photo")
                .font(.title)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .accessibilityHidden(true)
            Text("Stay photo unavailable")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

// MARK: - Header, Host & Public Details

private struct ListingHeaderCard<Action: View>: View {
    let content: ListingDetailContent
    @ViewBuilder let action: () -> Action

    var body: some View {
        AuthCard {
            VStack(alignment: .leading, spacing: 8) {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .center, spacing: 8) {
                        propertyTypeBadge
                        Spacer(minLength: 8)
                        ratingBadge
                    }

                    VStack(alignment: .leading, spacing: 6) {
                        propertyTypeBadge
                        ratingBadge
                    }
                }

                Text(content.title)
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)

                Label {
                    Text(content.locationSummary)
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "mappin.and.ellipse")
                        .foregroundStyle(AppTheme.Colors.accent)
                        .accessibilityHidden(true)
                }

                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(content.nightlyRateLabel)
                            .font(AppTheme.Fonts.metricValue)
                            .foregroundStyle(AppTheme.Colors.primaryText)

                        Text(content.cleaningFeeSummary)
                            .font(AppTheme.Fonts.metricLabel)
                            .foregroundStyle(AppTheme.Colors.secondaryText)
                    }

                    VStack(alignment: .leading, spacing: 2) {
                        Text(content.nightlyRateLabel)
                            .font(AppTheme.Fonts.metricValue)
                            .foregroundStyle(AppTheme.Colors.primaryText)

                        Text(content.cleaningFeeSummary)
                            .font(AppTheme.Fonts.metricLabel)
                            .foregroundStyle(AppTheme.Colors.secondaryText)
                    }
                }
            }

            action()

            if let unlockedFullAddress = content.unlockedFullAddress {
                ListingUnlockedAddressPanel(
                    fullAddress: unlockedFullAddress,
                    checkInInstructions: content.unlockedCheckInInstructions
                )
            } else {
                ListingLockedAddressNotice()
            }
        }
    }

    private var propertyTypeBadge: some View {
        Text(content.propertyTypeLabel)
            .font(AppTheme.Fonts.badge)
            .foregroundStyle(AppTheme.Colors.accent)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.badge)
    }

    private var ratingBadge: some View {
        HStack(spacing: 4) {
            Image(systemName: content.hasReviews ? "star.fill" : "sparkles")
                .font(AppTheme.Fonts.badge)
                .foregroundStyle(
                    content.hasReviews
                        ? AppTheme.Colors.warningForeground : AppTheme.Colors.accent
                )
                .accessibilityHidden(true)

            Text(content.ratingLabel)
                .font(AppTheme.Fonts.badge)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .lineLimit(1)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 4)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.badge)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(content.ratingAccessibilityLabel)
    }
}

private struct ListingLockedAddressNotice: View {
    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: "lock.shield")
                .foregroundStyle(AppTheme.Colors.accent)
                .accessibilityHidden(true)

            Text(
                "Exact street address and check-in instructions are shared after a booking is confirmed."
            )
            .font(AppTheme.Fonts.metricLabel)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct ListingUnlockedAddressPanel: View {
    let fullAddress: String
    let checkInInstructions: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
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
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
    }

    private var headerLabel: some View {
        Label {
            Text("Address & check-in details")
                .font(AppTheme.Fonts.metricValue)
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

private struct ListingHostCard<Action: View>: View {
    let hostName: String
    let hostInitials: String
    let hostAvatarURL: URL?
    @ViewBuilder let action: () -> Action

    var body: some View {
        AuthCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    HostAvatarView(initials: hostInitials, avatarURL: hostAvatarURL)

                    VStack(alignment: .leading, spacing: 2) {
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

private struct HostAvatarView: View {
    let initials: String
    let avatarURL: URL?

    var body: some View {
        ZStack {
            Circle()
                .fill(AppTheme.Colors.subtleSurface)

            if let avatarURL {
                AsyncImage(url: avatarURL) { phase in
                    switch phase {
                    case .success(let image):
                        image
                            .resizable()
                            .scaledToFill()
                    case .empty, .failure:
                        initialsLabel
                    @unknown default:
                        initialsLabel
                    }
                }
            } else {
                initialsLabel
            }
        }
        .frame(width: 48, height: 48)
        .clipShape(Circle())
        .overlay(Circle().stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityHidden(true)
    }

    private var initialsLabel: some View {
        Text(initials)
            .font(AppTheme.Fonts.buttonLabel)
            .foregroundStyle(AppTheme.Colors.accent)
    }
}

private struct ListingDetailsCard: View {
    let content: ListingDetailContent

    var body: some View {
        AuthCard {
            ListingAboutSection(specs: content.specs, description: content.description)

            if !content.amenities.isEmpty {
                Divider()
                ListingAmenitiesSection(amenities: content.amenities)
            }

            if let houseRules = content.houseRules {
                Divider()
                ListingHouseRulesSection(houseRules: houseRules)
            }

            Divider()
            ListingCancellationSection(
                title: content.cancellationPolicyTitle,
                description: content.cancellationPolicyDescription
            )
        }
    }
}

private struct ListingAboutSection: View {
    let specs: [ListingDetailSpecItem]
    let description: String

    private let chipColumns = [GridItem(.adaptive(minimum: 132), spacing: 8)]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("About this stay")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityAddTraits(.isHeader)

            LazyVGrid(columns: chipColumns, alignment: .leading, spacing: 8) {
                ForEach(specs) { spec in
                    ListingInfoChip(symbolName: spec.symbolName, label: spec.label)
                }
            }

            Text(description)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct ListingAmenitiesSection: View {
    let amenities: [ListingDetailAmenityItem]

    private let chipColumns = [GridItem(.adaptive(minimum: 132), spacing: 8)]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Amenities")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityAddTraits(.isHeader)

            LazyVGrid(columns: chipColumns, alignment: .leading, spacing: 8) {
                ForEach(amenities) { amenity in
                    ListingInfoChip(symbolName: amenity.symbolName, label: amenity.label)
                }
            }
        }
    }
}

private struct ListingInfoChip: View {
    let symbolName: String
    let label: String

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: symbolName)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.accent)
                .accessibilityHidden(true)

            Text(label)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .lineLimit(2)

            Spacer(minLength: 0)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct ListingHouseRulesSection: View {
    let houseRules: String

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("House rules")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityAddTraits(.isHeader)

            Text(houseRules)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct ListingCancellationSection: View {
    let title: String
    let description: String

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Cancellation policy")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityAddTraits(.isHeader)

            Text(title)
                .font(AppTheme.Fonts.metricValue)
                .foregroundStyle(AppTheme.Colors.primaryText)

            Text(description)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: - Public Availability Calendar

private struct PublicAvailabilityCalendarCard: View {
    let monthTitle: String
    let canGoToPreviousMonth: Bool
    let canGoToNextMonth: Bool
    let cells: [PublicCalendarCellItem]
    let isLoadingMonth: Bool
    let detailError: String?
    let isDetailNetworkError: Bool
    let canRetryDetail: Bool
    let onPreviousMonth: () -> Void
    let onNextMonth: () -> Void
    let onRetryDetail: () -> Void

    private let columns = Array(
        repeating: GridItem(.flexible(), spacing: 4),
        count: 7
    )

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .center, spacing: 8) {
                Text("Availability")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .accessibilityAddTraits(.isHeader)

                Spacer(minLength: 8)

                if isLoadingMonth {
                    ProgressView()
                        .accessibilityLabel("Loading calendar month")
                }
            }

            monthNavigationBar
            PublicCalendarLegend()

            if let detailError {
                AuthErrorBanner(
                    message: detailError,
                    isNetworkError: isDetailNetworkError,
                    showRetry: isDetailNetworkError || canRetryDetail,
                    isRetrying: isLoadingMonth,
                    onRetry: onRetryDetail
                )
            }

            Divider()
            weekdayHeaderRow
            calendarGrid
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
        .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
    }

    private var monthNavigationBar: some View {
        HStack(alignment: .center, spacing: 8) {
            Button(action: onPreviousMonth) {
                Image(systemName: "chevron.left")
                    .font(AppTheme.Fonts.buttonLabel)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
            .disabled(!canGoToPreviousMonth || isLoadingMonth)
            .accessibilityLabel("Previous month")

            Spacer(minLength: 4)

            Text(monthTitle)
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .multilineTextAlignment(.center)
                .lineLimit(2)

            Spacer(minLength: 4)

            Button(action: onNextMonth) {
                Image(systemName: "chevron.right")
                    .font(AppTheme.Fonts.buttonLabel)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
            .disabled(!canGoToNextMonth || isLoadingMonth)
            .accessibilityLabel("Next month")
        }
    }

    private var weekdayHeaderRow: some View {
        LazyVGrid(columns: columns, spacing: 4) {
            ForEach(CalendarMonthMath.weekdaySymbols, id: \.self) { symbol in
                Text(symbol)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .frame(maxWidth: .infinity)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
        }
        .accessibilityHidden(true)
    }

    @ViewBuilder
    private var calendarGrid: some View {
        if cells.isEmpty {
            Text("Calendar dates are unavailable for this month.")
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .frame(maxWidth: .infinity, minHeight: 120, alignment: .center)
        } else {
            LazyVGrid(columns: columns, spacing: 6) {
                ForEach(cells) { cell in
                    if let dayNumber = cell.dayNumber {
                        PublicCalendarDayCell(
                            dayNumber: dayNumber,
                            isUnavailable: cell.isUnavailable,
                            accessibilityLabel: cell.accessibilityLabel
                        )
                    } else {
                        Color.clear
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .accessibilityHidden(true)
                    }
                }
            }
        }
    }
}

private struct PublicCalendarLegend: View {
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) {
                availableLegend
                unavailableLegend
            }

            VStack(alignment: .leading, spacing: 6) {
                availableLegend
                unavailableLegend
            }
        }
    }

    private var availableLegend: some View {
        PublicCalendarLegendBadge(isUnavailable: false)
    }

    private var unavailableLegend: some View {
        PublicCalendarLegendBadge(isUnavailable: true)
    }
}

private struct PublicCalendarLegendBadge: View {
    let isUnavailable: Bool

    var body: some View {
        let style = PublicCalendarDayStyle(isUnavailable: isUnavailable)

        HStack(spacing: 6) {
            Image(systemName: style.symbolName)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(style.symbolColor)
                .accessibilityHidden(true)

            Text(style.title)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.primaryText)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(style.background, in: AppTheme.Shapes.badge)
        .overlay(AppTheme.Shapes.badge.stroke(style.border, lineWidth: 0.5))
        .accessibilityElement(children: .combine)
    }
}

private struct PublicCalendarDayCell: View {
    let dayNumber: Int
    let isUnavailable: Bool
    let accessibilityLabel: String

    var body: some View {
        let style = PublicCalendarDayStyle(isUnavailable: isUnavailable)

        VStack(spacing: 3) {
            Text("\(dayNumber)")
                .font(AppTheme.Fonts.metricValue)
                .monospacedDigit()
                .strikethrough(isUnavailable, color: style.foreground)
                .foregroundStyle(style.foreground)
                .lineLimit(1)
                .minimumScaleFactor(0.8)

            Image(systemName: style.symbolName)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(style.symbolColor)
                .accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity, minHeight: 44)
        .padding(.vertical, 4)
        .background(style.background, in: AppTheme.Shapes.subtlePanel)
        .overlay(AppTheme.Shapes.subtlePanel.stroke(style.border, lineWidth: 0.75))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityLabel)
    }
}

private struct PublicCalendarDayStyle {
    let title: LocalizedStringKey
    let symbolName: String
    let foreground: Color
    let symbolColor: Color
    let background: Color
    let border: Color

    init(isUnavailable: Bool) {
        if isUnavailable {
            title = "Unavailable"
            symbolName = "slash.circle.fill"
            foreground = AppTheme.Colors.warningForeground
            symbolColor = AppTheme.Colors.warningForeground
            background = AppTheme.Colors.warningBackground
            border = AppTheme.Colors.warningForeground
        } else {
            title = "Available"
            symbolName = "circle"
            foreground = AppTheme.Colors.primaryText
            symbolColor = AppTheme.Colors.secondaryText
            background = AppTheme.Colors.subtleSurface
            border = AppTheme.Colors.border
        }
    }
}

// MARK: - Price Quote Calculator

private enum QuoteFormField: Hashable {
    case checkIn
    case checkOut
    case guestNote
}

private struct ListingPriceCalculatorCard: View {
    let nightlyRateLabel: String
    let cleaningFeeSummary: String
    @Binding var checkInInput: String
    @Binding var checkOutInput: String
    @Binding var guestNoteInput: String
    let checkInDisplay: String?
    let checkOutDisplay: String?
    let guestsCount: Int
    let quote: ListingQuoteDisplay?
    let isLoadingQuote: Bool
    let quoteValidationError: String?
    let quoteError: String?
    let isQuoteNetworkError: Bool
    let canRetryQuote: Bool
    let booking: ListingBookingRequestState
    let onOpenCheckInPicker: () -> Void
    let onOpenCheckOutPicker: () -> Void
    let onGuestsChange: (Int) -> Void
    let onCheckPrice: () -> Void
    let onRetryQuote: () -> Void
    let onRequestBooking: () -> Void
    let onRetryBooking: () -> Void

    @FocusState private var focusedField: QuoteFormField?

    private var areQuoteInputsDisabled: Bool {
        isLoadingQuote || booking.isSubmitting
    }

    var body: some View {
        AuthCard {
            VStack(alignment: .leading, spacing: 4) {
                Text("Price calculator")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .accessibilityAddTraits(.isHeader)

                Text("\(nightlyRateLabel) · \(cleaningFeeSummary)")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }

            VStack(spacing: 12) {
                checkInField
                checkOutField
            }

            QuoteGuestsStepperRow(
                guestsCount: guestsCount,
                isDisabled: areQuoteInputsDisabled,
                onGuestsChange: onGuestsChange
            )

            if let quoteValidationError {
                QuoteValidationBanner(message: quoteValidationError)
            }

            if let quoteError {
                AuthErrorBanner(
                    message: quoteError,
                    isNetworkError: isQuoteNetworkError,
                    showRetry: isQuoteNetworkError || canRetryQuote,
                    isRetrying: isLoadingQuote,
                    onRetry: onRetryQuote
                )
            }

            AuthPrimaryButton(
                title: "Check price",
                loadingTitle: "Calculating price...",
                isLoading: isLoadingQuote,
                action: {
                    focusedField = nil
                    onCheckPrice()
                }
            )
            .disabled(booking.isSubmitting)

            if let quote {
                Divider()
                ListingQuoteBreakdownView(quote: quote)
            }

            Divider()

            BookingRequestSectionView(
                quote: quote,
                booking: booking,
                guestNoteInput: $guestNoteInput,
                focusedField: $focusedField,
                onRequestBooking: {
                    focusedField = nil
                    onRequestBooking()
                },
                onRetryBooking: {
                    focusedField = nil
                    onRetryBooking()
                }
            )
        }
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") {
                    focusedField = nil
                }
            }
        }
    }

    private var checkInField: some View {
        QuoteDateInputField(
            label: "Check-in",
            helperDate: checkInDisplay,
            text: $checkInInput,
            pickerAccessibilityLabel: "Choose check-in date",
            field: .checkIn,
            focusedField: $focusedField,
            submitLabel: .next,
            isDisabled: areQuoteInputsDisabled,
            onSubmit: { focusedField = .checkOut },
            onOpenPicker: {
                focusedField = nil
                onOpenCheckInPicker()
            }
        )
    }

    private var checkOutField: some View {
        QuoteDateInputField(
            label: "Check-out",
            helperDate: checkOutDisplay,
            text: $checkOutInput,
            pickerAccessibilityLabel: "Choose check-out date",
            field: .checkOut,
            focusedField: $focusedField,
            submitLabel: .done,
            isDisabled: areQuoteInputsDisabled,
            onSubmit: {
                focusedField = nil
                onCheckPrice()
            },
            onOpenPicker: {
                focusedField = nil
                onOpenCheckOutPicker()
            }
        )
    }
}

private struct BookingRequestSectionView: View {
    let quote: ListingQuoteDisplay?
    let booking: ListingBookingRequestState
    @Binding var guestNoteInput: String
    let focusedField: FocusState<QuoteFormField?>.Binding
    let onRequestBooking: () -> Void
    let onRetryBooking: () -> Void

    private var helperCopy: LocalizedStringKey {
        if let quote {
            if quote.isOutOfDate {
                return "Tap Check price to refresh your quote before requesting to book."
            }
            if !quote.available {
                return "Select available dates and guest count to request this stay."
            }
            return
                "Your request stays pending until the host responds. Pricing and cancellation policy are locked in when you submit."
        }
        return "Check price for your dates before requesting to book."
    }

    var body: some View {
        if booking.isOwnListing {
            BookingOwnListingNoticeView()
        } else {
            VStack(alignment: .leading, spacing: 12) {
                BookingGuestNoteField(
                    guestNoteInput: $guestNoteInput,
                    noteCharacterCount: booking.noteCharacterCount,
                    maxNoteLength: booking.maxNoteLength,
                    isNoteOverLimit: booking.isNoteOverLimit,
                    validationError: booking.validationError,
                    isDisabled: booking.isSubmitting,
                    focusedField: focusedField
                )

                if let submitError = booking.submitError {
                    BookingSubmitErrorBox(
                        message: submitError,
                        isNetworkError: booking.isNetworkError,
                        unavailableDateLabels: booking.unavailableDateLabels,
                        showRetry: booking.canRetry,
                        isRetrying: booking.isSubmitting,
                        onRetry: onRetryBooking
                    )
                }

                AuthPrimaryButton(
                    title: "Request to book",
                    loadingTitle: "Sending request...",
                    isLoading: booking.isSubmitting,
                    action: onRequestBooking
                )
                .disabled(!booking.canSubmit)

                Text(helperCopy)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

private struct BookingGuestNoteField: View {
    @Binding var guestNoteInput: String
    let noteCharacterCount: Int
    let maxNoteLength: Int
    let isNoteOverLimit: Bool
    let validationError: String?
    let isDisabled: Bool
    let focusedField: FocusState<QuoteFormField?>.Binding

    private var isNoteFocused: Bool {
        focusedField.wrappedValue == .guestNote
    }

    private var noteBorderColor: Color {
        if validationError != nil {
            return AppTheme.Colors.dangerForeground
        }
        return isNoteFocused ? AppTheme.Colors.accent : AppTheme.Colors.border
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Message for host (optional)")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Spacer(minLength: 8)

                Text("\(noteCharacterCount) / \(maxNoteLength)")
                    .font(AppTheme.Fonts.metricLabel)
                    .monospacedDigit()
                    .foregroundStyle(
                        isNoteOverLimit
                            ? AppTheme.Colors.dangerForeground
                            : AppTheme.Colors.secondaryText
                    )
                    .accessibilityLabel("\(noteCharacterCount) of \(maxNoteLength) characters")
            }

            TextField(
                "Share your arrival window or questions for the host",
                text: $guestNoteInput,
                axis: .vertical
            )
            .font(AppTheme.Fonts.subheadline)
            .lineLimit(3...5)
            .focused(focusedField, equals: .guestNote)
            .disabled(isDisabled)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 44, alignment: .topLeading)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(
                AppTheme.Shapes.subtlePanel.stroke(
                    noteBorderColor,
                    lineWidth: (isNoteFocused || validationError != nil) ? 1 : 0.5
                )
            )
            .accessibilityLabel("Message for host (optional)")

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
        }
    }
}

private struct BookingOwnListingNoticeView: View {
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "info.circle.fill")
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .accessibilityHidden(true)

            Text("You are the host of this stay and cannot book your own listing.")
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
        .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityElement(children: .combine)
    }
}

private struct BookingSubmitErrorBox: View {
    let message: String
    let isNetworkError: Bool
    let unavailableDateLabels: [String]
    let showRetry: Bool
    let isRetrying: Bool
    let onRetry: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 10) {
                Image(
                    systemName: isNetworkError
                        ? "wifi.exclamationmark" : "exclamationmark.triangle.fill"
                )
                .foregroundStyle(AppTheme.Colors.dangerForeground)
                .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: 4) {
                    Text(
                        isNetworkError
                            ? "Connection error" : "Unable to send booking request"
                    )
                    .font(AppTheme.Fonts.metricValue)
                    .foregroundStyle(AppTheme.Colors.dangerForeground)

                    Text(message)
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.dangerForeground)
                        .fixedSize(horizontal: false, vertical: true)

                    if !unavailableDateLabels.isEmpty {
                        Text("Unavailable dates: \(unavailableDateLabels.joined(separator: ", "))")
                            .font(AppTheme.Fonts.metricLabel)
                            .foregroundStyle(AppTheme.Colors.dangerForeground)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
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

private struct QuoteDateInputField: View {
    let label: LocalizedStringKey
    let helperDate: String?
    @Binding var text: String
    let pickerAccessibilityLabel: LocalizedStringKey
    let field: QuoteFormField
    let focusedField: FocusState<QuoteFormField?>.Binding
    let submitLabel: SubmitLabel
    let isDisabled: Bool
    let onSubmit: () -> Void
    let onOpenPicker: () -> Void

    private var isFocused: Bool { focusedField.wrappedValue == field }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.primaryText)

            HStack(spacing: 4) {
                TextField("YYYY-MM-DD", text: $text)
                    .font(AppTheme.Fonts.monoFootnote)
                    .keyboardType(.numbersAndPunctuation)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(submitLabel)
                    .focused(focusedField, equals: field)
                    .disabled(isDisabled)
                    .onSubmit(onSubmit)

                Button(action: onOpenPicker) {
                    Image(systemName: "calendar")
                        .foregroundStyle(AppTheme.Colors.accent)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(isDisabled)
                .accessibilityLabel(pickerAccessibilityLabel)
            }
            .padding(.leading, 12)
            .padding(.trailing, 2)
            .frame(minHeight: 44)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(
                AppTheme.Shapes.subtlePanel.stroke(
                    isFocused ? AppTheme.Colors.accent : AppTheme.Colors.border,
                    lineWidth: isFocused ? 1 : 0.5
                )
            )

            if let helperDate {
                Text(helperDate)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct QuoteGuestsStepperRow: View {
    let guestsCount: Int
    let isDisabled: Bool
    let onGuestsChange: (Int) -> Void

    private var guestsLabel: String {
        guestsCount == 1 ? "1 guest" : "\(guestsCount) guests"
    }

    var body: some View {
        Stepper(
            onIncrement: {
                if guestsCount < StayQuoteCalculator.maxGuests {
                    onGuestsChange(guestsCount + 1)
                }
            },
            onDecrement: {
                if guestsCount > StayQuoteCalculator.minGuests {
                    onGuestsChange(guestsCount - 1)
                }
            }
        ) {
            HStack {
                Text("Guests")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                Spacer(minLength: 8)
                Text(guestsLabel)
                    .font(AppTheme.Fonts.metricValue)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            }
        }
        .frame(minHeight: 44)
        .disabled(isDisabled)
        .accessibilityLabel("Guests")
        .accessibilityValue(guestsLabel)
    }
}

private struct QuoteValidationBanner: View {
    let message: String

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.circle.fill")
                .foregroundStyle(AppTheme.Colors.dangerForeground)
                .accessibilityHidden(true)

            Text(message)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.dangerForeground)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.dangerBackground, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct ListingQuoteBreakdownView: View {
    let quote: ListingQuoteDisplay

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if quote.available {
                Label {
                    Text("Available for your dates")
                        .font(AppTheme.Fonts.badge)
                } icon: {
                    Image(systemName: "checkmark.circle.fill")
                        .accessibilityHidden(true)
                }
                .foregroundStyle(AppTheme.Colors.successForeground)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(AppTheme.Colors.successBackground, in: AppTheme.Shapes.badge)
                .accessibilityElement(children: .combine)
            } else {
                QuoteUnavailableReasonsBox(
                    reasons: quote.reasons,
                    unavailableDateLabels: quote.unavailableDateLabels
                )
            }

            Text("\(quote.dateRangeSummary) · \(quote.guestsSummary)")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)

            if quote.isOutOfDate {
                Text("Inputs changed. Tap Check price to recalculate.")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.warningForeground)
            }

            VStack(spacing: 8) {
                QuoteLineRow(label: quote.nightsFormulaLabel, value: quote.subtotalLabel)
                QuoteLineRow(label: "Cleaning fee", value: quote.cleaningFeeLabel)
                Divider()
                QuoteLineRow(label: "Total", value: quote.totalLabel, isTotal: true)
            }
        }
    }
}

private struct QuoteUnavailableReasonsBox: View {
    let reasons: [QuoteValidationReason]
    let unavailableDateLabels: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label {
                Text("Unavailable for selected stay")
                    .font(AppTheme.Fonts.metricValue)
            } icon: {
                Image(systemName: "exclamationmark.triangle.fill")
                    .accessibilityHidden(true)
            }
            .foregroundStyle(AppTheme.Colors.warningForeground)

            if reasons.isEmpty {
                Text("This stay is not available for the selected dates or guest count.")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.warningForeground)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(reasons) { reason in
                        HStack(alignment: .top, spacing: 8) {
                            Image(systemName: "circle.fill")
                                .font(.caption2)
                                .padding(.top, 5)
                                .accessibilityHidden(true)

                            Text(reason.message)
                                .font(AppTheme.Fonts.subheadline)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .foregroundStyle(AppTheme.Colors.warningForeground)
                    }
                }
            }

            if !unavailableDateLabels.isEmpty {
                Text("Unavailable nights: \(unavailableDateLabels.joined(separator: ", "))")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.warningForeground)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.warningBackground, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct QuoteLineRow: View {
    let label: String
    let value: String
    var isTotal = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(label)
                .font(isTotal ? AppTheme.Fonts.cardTitle : AppTheme.Fonts.subheadline)
                .foregroundStyle(
                    isTotal ? AppTheme.Colors.primaryText : AppTheme.Colors.secondaryText
                )

            Spacer(minLength: 8)

            Text(value)
                .font(isTotal ? AppTheme.Fonts.cardTitle : AppTheme.Fonts.metricValue)
                .monospacedDigit()
                .foregroundStyle(AppTheme.Colors.primaryText)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - UTC Date Picker Sheet

private enum QuoteDateField: String, Identifiable {
    case checkIn
    case checkOut

    var id: String { rawValue }

    var title: LocalizedStringKey {
        switch self {
        case .checkIn:
            return "Check-in date"
        case .checkOut:
            return "Check-out date"
        }
    }
}

private enum DetailUtcDateBridge {
    static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }

    static func todayUtc() -> Date {
        let components = calendar.dateComponents([.year, .month, .day], from: Date())
        return makeNoonDate(
            year: components.year ?? 2_026,
            month: components.month ?? 1,
            day: components.day ?? 1
        ) ?? Date()
    }

    static func date(from isoDate: String) -> Date? {
        let trimmed = isoDate.trimmingCharacters(in: .whitespacesAndNewlines)
        guard CalendarMonthMath.isValidIsoDate(trimmed) else {
            return nil
        }
        let parts = trimmed.split(separator: "-")
        guard parts.count == 3,
            let year = Int(parts[0]),
            let month = Int(parts[1]),
            let day = Int(parts[2])
        else {
            return nil
        }
        return makeNoonDate(year: year, month: month, day: day)
    }

    static func nextDay(after isoDate: String) -> Date? {
        guard let base = date(from: isoDate) else {
            return nil
        }
        return calendar.date(byAdding: .day, value: 1, to: base)
    }

    static func isoString(from date: Date) -> String {
        let components = calendar.dateComponents([.year, .month, .day], from: date)
        let year = components.year ?? 2_026
        let month = components.month ?? 1
        let day = components.day ?? 1
        return "\(pad(year, width: 4))-\(pad(month, width: 2))-\(pad(day, width: 2))"
    }

    private static func makeNoonDate(year: Int, month: Int, day: Int) -> Date? {
        var components = DateComponents()
        components.calendar = calendar
        components.timeZone = .gmt
        components.year = year
        components.month = month
        components.day = day
        // Anchor at 12:00 UTC to avoid DST or boundary rollover in DatePicker.
        components.hour = 12
        return calendar.date(from: components)
    }

    private static func pad(_ value: Int, width: Int) -> String {
        let raw = String(value)
        if raw.count >= width {
            return raw
        }
        return String(repeating: "0", count: width - raw.count) + raw
    }
}

private struct DetailDatePickerSheet: View {
    let field: QuoteDateField
    let onConfirm: (String) -> Void
    let onCancel: () -> Void

    @State private var selectedDate: Date

    init(
        field: QuoteDateField,
        currentIsoDate: String,
        fallbackAfterIsoDate: String?,
        onConfirm: @escaping (String) -> Void,
        onCancel: @escaping () -> Void
    ) {
        self.field = field
        self.onConfirm = onConfirm
        self.onCancel = onCancel

        let initialDate =
            DetailUtcDateBridge.date(from: currentIsoDate)
            ?? fallbackAfterIsoDate.flatMap(DetailUtcDateBridge.nextDay(after:))
            ?? DetailUtcDateBridge.todayUtc()
        _selectedDate = State(initialValue: initialDate)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    AuthCard {
                        DatePicker(
                            field.title,
                            selection: $selectedDate,
                            displayedComponents: .date
                        )
                        .datePickerStyle(.graphical)
                        .environment(\.calendar, DetailUtcDateBridge.calendar)
                        .environment(\.timeZone, .gmt)
                        .tint(AppTheme.Colors.accent)
                    }
                }
                .padding(16)
            }
            .background(AppTheme.Colors.background)
            .navigationTitle(field.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", action: onCancel)
                }
            }
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 0) {
                    Divider()
                    Button {
                        onConfirm(DetailUtcDateBridge.isoString(from: selectedDate))
                    } label: {
                        Text("Select date")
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
        .presentationDragIndicator(.visible)
    }
}

// MARK: - Preview Helpers & Previews

private func makePreviewPublicCalendarCells(
    month: String,
    unavailableDates: [String]
) -> [PublicCalendarCellItem] {
    StayQuoteCalculator.publicCalendarGridCells(
        month: month,
        unavailableDates: unavailableDates
    ).map { gridCell in
        guard let day = gridCell.day else {
            return PublicCalendarCellItem(
                id: gridCell.id,
                dayNumber: nil,
                isUnavailable: false,
                accessibilityLabel: ""
            )
        }
        let formattedDate = formatIsoDate(day.date) ?? day.date
        return PublicCalendarCellItem(
            id: gridCell.id,
            dayNumber: CalendarMonthMath.dayNumber(from: day.date),
            isUnavailable: day.isUnavailable,
            accessibilityLabel: "\(formattedDate), \(day.displayLabel)"
        )
    }
}

private let previewListingContent = ListingDetailContent(
    id: "lst-preview-1",
    title: "Sunlit Loft in Pearl District",
    locationSummary: "Pearl District, Portland",
    propertyTypeLabel: "Apartment",
    nightlyRateLabel: formatNightlyRate(14_500),
    cleaningFeeSummary: "+ \(formatUsdCents(4_000)) cleaning fee",
    ratingLabel: "4.9 (18 reviews)",
    ratingAccessibilityLabel: "Rated 4.9 out of 5 from 18 reviews",
    hasReviews: true,
    photos: [
        ListingDetailPhotoItem(
            id: "ph-1",
            url: nil,
            counterLabel: "1 / 2",
            accessibilityLabel: "Photo 1 of 2 for Sunlit Loft in Pearl District"
        ),
        ListingDetailPhotoItem(
            id: "ph-2",
            url: nil,
            counterLabel: "2 / 2",
            accessibilityLabel: "Photo 2 of 2 for Sunlit Loft in Pearl District"
        ),
    ],
    hostName: "Maya Lin",
    hostInitials: "ML",
    hostAvatarURL: nil,
    specs: [
        ListingDetailSpecItem(id: "guests", symbolName: "person.2", label: "Up to 4 guests"),
        ListingDetailSpecItem(
            id: "bedrooms",
            symbolName: "door.left.hand.closed",
            label: "2 bedrooms"
        ),
        ListingDetailSpecItem(id: "beds", symbolName: "bed.double", label: "2 beds"),
        ListingDetailSpecItem(id: "bathrooms", symbolName: "shower", label: "1.5 baths"),
        ListingDetailSpecItem(id: "min-nights", symbolName: "moon.stars", label: "2 nights min"),
    ],
    description:
        "Bright corner loft with floor-to-ceiling windows, full chef kitchen, and dedicated workspace steps from local bakeries and parks.",
    amenities: [
        ListingDetailAmenityItem(id: "wifi", label: "Wi-Fi", symbolName: "wifi"),
        ListingDetailAmenityItem(id: "kitchen", label: "Kitchen", symbolName: "fork.knife"),
        ListingDetailAmenityItem(
            id: "workspace",
            label: "Workspace",
            symbolName: "desktopcomputer"
        ),
        ListingDetailAmenityItem(id: "self_checkin", label: "Self check-in", symbolName: "key"),
    ],
    houseRules: "Quiet hours after 10:00 PM. No smoking indoors.",
    cancellationPolicyTitle: "Moderate",
    cancellationPolicyDescription: "Full refund up to 5 days before check-in.",
    unlockedFullAddress: nil,
    unlockedCheckInInstructions: nil
)

private let previewUnlockedListingContent = ListingDetailContent(
    id: "lst-preview-2",
    title: "Sunlit Loft in Pearl District",
    locationSummary: "Pearl District, Portland",
    propertyTypeLabel: "Apartment",
    nightlyRateLabel: formatNightlyRate(14_500),
    cleaningFeeSummary: "+ \(formatUsdCents(4_000)) cleaning fee",
    ratingLabel: "4.9 (18 reviews)",
    ratingAccessibilityLabel: "Rated 4.9 out of 5 from 18 reviews",
    hasReviews: true,
    photos: previewListingContent.photos,
    hostName: "Maya Lin",
    hostInitials: "ML",
    hostAvatarURL: nil,
    specs: previewListingContent.specs,
    description: previewListingContent.description,
    amenities: previewListingContent.amenities,
    houseRules: previewListingContent.houseRules,
    cancellationPolicyTitle: previewListingContent.cancellationPolicyTitle,
    cancellationPolicyDescription: previewListingContent.cancellationPolicyDescription,
    unlockedFullAddress: "1120 NW Flanders St, Unit 5A, Portland, OR 97209",
    unlockedCheckInInstructions:
        "Ring buzzer 501 at the main lobby entrance. Keypad code 3940 unlocks Unit 5A."
)

#Preview("Listing Detail Available Quote - Light") {
    NavigationStack {
        ListingDetailScreen(
            state: ListingDetailScreenState(
                content: previewListingContent,
                monthTitle: "July 2027",
                calendarCells: makePreviewPublicCalendarCells(
                    month: "2027-07",
                    unavailableDates: ["2027-07-04", "2027-07-05", "2027-07-18"]
                ),
                checkInDisplay: formatIsoDate("2027-07-10"),
                checkOutDisplay: formatIsoDate("2027-07-13"),
                guestsCount: 2,
                quote: ListingQuoteDisplay(
                    dateRangeSummary: "Jul 10, 2027 – Jul 13, 2027",
                    guestsSummary: "2 guests",
                    nightsFormulaLabel: "\(formatUsdCents(14_500)) × 3 nights",
                    subtotalLabel: formatUsdCents(43_500),
                    cleaningFeeLabel: formatUsdCents(4_000),
                    totalLabel: formatUsdCents(47_500),
                    available: true,
                    reasons: []
                ),
                booking: ListingBookingRequestState(
                    noteCharacterCount: 22,
                    canSubmit: true
                )
            ),
            checkInInput: .constant("2027-07-10"),
            checkOutInput: .constant("2027-07-13"),
            guestNoteInput: .constant("Arriving around 4 PM."),
            onGuestsChange: { _ in },
            onPreviousMonth: {},
            onNextMonth: {},
            onRetryDetail: {},
            onCheckPrice: {},
            onRetryQuote: {},
            onRequestBooking: {},
            onRetryBooking: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Listing Detail Unavailable Quote - Dark") {
    NavigationStack {
        ListingDetailScreen(
            state: ListingDetailScreenState(
                content: previewListingContent,
                monthTitle: "July 2027",
                calendarCells: makePreviewPublicCalendarCells(
                    month: "2027-07",
                    unavailableDates: ["2027-07-04", "2027-07-05"]
                ),
                checkInDisplay: formatIsoDate("2027-07-04"),
                checkOutDisplay: formatIsoDate("2027-07-05"),
                guestsCount: 6,
                quote: ListingQuoteDisplay(
                    dateRangeSummary: "Jul 4, 2027 – Jul 5, 2027",
                    guestsSummary: "6 guests",
                    nightsFormulaLabel: "\(formatUsdCents(14_500)) × 1 night",
                    subtotalLabel: formatUsdCents(14_500),
                    cleaningFeeLabel: formatUsdCents(4_000),
                    totalLabel: formatUsdCents(18_500),
                    available: false,
                    reasons: [
                        QuoteValidationReason(
                            code: .datesUnavailable,
                            message: "Selected dates include unavailable nights."
                        ),
                        QuoteValidationReason(
                            code: .belowMinNights,
                            message: "Minimum stay is 2 nights."
                        ),
                        QuoteValidationReason(
                            code: .exceedsMaxGuests,
                            message: "This stay accommodates up to 4 guests."
                        ),
                    ],
                    unavailableDateLabels: ["Jul 4, 2027"]
                ),
                booking: ListingBookingRequestState(
                    canSubmit: false,
                    submitError: "Selected dates are no longer available.",
                    unavailableDateLabels: ["Jul 4, 2027"]
                )
            ),
            checkInInput: .constant("2027-07-04"),
            checkOutInput: .constant("2027-07-05"),
            guestNoteInput: .constant(""),
            onGuestsChange: { _ in },
            onPreviousMonth: {},
            onNextMonth: {},
            onRetryDetail: {},
            onCheckPrice: {},
            onRetryQuote: {},
            onRequestBooking: {},
            onRetryBooking: {}
        )
    }
    .preferredColorScheme(.dark)
}

#Preview("Listing Detail Unlocked Address - Light") {
    NavigationStack {
        ListingDetailScreen(
            state: ListingDetailScreenState(
                content: previewUnlockedListingContent,
                monthTitle: "July 2027",
                calendarCells: makePreviewPublicCalendarCells(
                    month: "2027-07",
                    unavailableDates: ["2027-07-04", "2027-07-05"]
                ),
                checkInDisplay: formatIsoDate("2027-07-10"),
                checkOutDisplay: formatIsoDate("2027-07-13"),
                guestsCount: 2,
                booking: ListingBookingRequestState(isOwnListing: true)
            ),
            checkInInput: .constant("2027-07-10"),
            checkOutInput: .constant("2027-07-13"),
            guestNoteInput: .constant(""),
            onGuestsChange: { _ in },
            onPreviousMonth: {},
            onNextMonth: {},
            onRetryDetail: {},
            onCheckPrice: {},
            onRetryQuote: {},
            onRequestBooking: {},
            onRetryBooking: {}
        )
    }
    .preferredColorScheme(.light)
}
