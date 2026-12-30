import Foundation
import MiniAirbnbCore
import SwiftUI

struct TripDetailContent: Equatable {
    let id: String
    let status: BookingStatus
    let expiresLabel: String?
    let confirmedAtLabel: String?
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

    init(
        content: TripDetailContent?,
        justCreated: Bool = false,
        isLoading: Bool = false,
        hasLoaded: Bool = true,
        isNotFound: Bool = false,
        isForbidden: Bool = false,
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false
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
    }
}

struct TripDetailScreen: View {
    let state: TripDetailScreenState
    let onRefresh: () async -> Void
    let onRetry: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                mainContent
            }
            .padding(16)
        }
        .refreshable {
            await onRefresh()
        }
        .background(AppTheme.Colors.background)
        .navigationTitle("Trip details")
        .navigationBarTitleDisplayMode(.inline)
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
        if state.justCreated {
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

        TripDetailStatusCard(
            status: content.status,
            expiresLabel: content.expiresLabel,
            confirmedAtLabel: content.confirmedAtLabel,
            requestedAtLabel: content.requestedAtLabel
        )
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

        TripDetailHostCard(
            hostName: content.hostName,
            hostAvatarURL: content.hostAvatarURL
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
        }
    }

    private var requestedAtText: some View {
        Text(requestedAtLabel)
            .font(AppTheme.Fonts.metricLabel)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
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

private struct TripDetailHostCard: View {
    let hostName: String
    let hostAvatarURL: URL?

    var body: some View {
        AuthCard {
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

// MARK: - Previews

private let sampleTripDetailContent = TripDetailContent(
    id: "bkg-preview-1",
    status: .pending,
    expiresLabel: "Expires Apr 9, 2027, 15:30 UTC",
    confirmedAtLabel: nil,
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
    nightsFormulaLabel: "$150 × 3 nights",
    subtotalLabel: "$450",
    cleaningFeeLabel: "$60",
    totalPriceLabel: "$510",
    cancellationPolicyTitle: "Moderate",
    cancellationPolicyDescription: "Full refund up to 5 days before check-in."
)

private let sampleConfirmedTripDetailContent = TripDetailContent(
    id: "bkg-preview-2",
    status: .confirmed,
    expiresLabel: nil,
    confirmedAtLabel: "Confirmed Apr 8, 2027, 16:45 UTC",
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
    nightsFormulaLabel: "$150 × 3 nights",
    subtotalLabel: "$450",
    cleaningFeeLabel: "$60",
    totalPriceLabel: "$510",
    cancellationPolicyTitle: "Moderate",
    cancellationPolicyDescription: "Full refund up to 5 days before check-in."
)

#Preview("Trip Detail - Light") {
    NavigationStack {
        TripDetailScreen(
            state: TripDetailScreenState(
                content: sampleTripDetailContent,
                justCreated: true
            ),
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Trip Detail Confirmed - Light") {
    NavigationStack {
        TripDetailScreen(
            state: TripDetailScreenState(
                content: sampleConfirmedTripDetailContent,
                justCreated: false
            ),
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Trip Detail - Dark") {
    NavigationStack {
        TripDetailScreen(
            state: TripDetailScreenState(
                content: sampleTripDetailContent,
                justCreated: false
            ),
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.dark)
}
