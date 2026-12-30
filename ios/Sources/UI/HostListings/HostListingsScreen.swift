import Foundation
import MiniAirbnbCore
import SwiftUI

struct HostListingCardItem: Equatable, Identifiable {
    let id: String
    let title: String
    let locationSummary: String
    let propertyTypeLabel: String
    let nightlyRateLabel: String
    let photoCount: Int
    let maxPhotos: Int
    let status: ListingStatus
    let coverPhotoURL: URL?
    let isUpdatingStatus: Bool
}

struct HostListingsScreenState: Equatable {
    let items: [HostListingCardItem]
    let isLoading: Bool
    let hasLoaded: Bool
    let bannerError: String?
    let isNetworkError: Bool
    let missingPublishFields: [String]
    let infoMessage: String?

    init(
        items: [HostListingCardItem],
        isLoading: Bool = false,
        hasLoaded: Bool = true,
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        missingPublishFields: [String] = [],
        infoMessage: String? = nil
    ) {
        self.items = items
        self.isLoading = isLoading
        self.hasLoaded = hasLoaded
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.missingPublishFields = missingPublishFields
        self.infoMessage = infoMessage
    }
}

struct HostListingsScreen<Header: View, Footer: View>: View {
    let state: HostListingsScreenState
    let onCreateListing: () -> Void
    let onSelectListing: (String) -> Void
    let onOpenCalendar: (HostListingCardItem) -> Void
    let onRefresh: () -> Void
    let onRetry: () -> Void
    @ViewBuilder let header: () -> Header
    @ViewBuilder let footer: () -> Footer

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header()
                feedbackSection
                HostListingsActionsCard(
                    listingCount: state.items.count,
                    isLoading: state.isLoading,
                    onCreateListing: onCreateListing,
                    onRefresh: onRefresh
                )
                listingsContent
                footer()
            }
            .padding(16)
        }
        .background(AppTheme.Colors.background)
        .navigationTitle("Listings")
        .navigationBarTitleDisplayMode(.large)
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
                showRetry: state.isNetworkError || !state.hasLoaded,
                isRetrying: state.isLoading,
                onRetry: onRetry
            )
        }

        if !state.missingPublishFields.isEmpty {
            MissingPublishRequirementsBox(missingFields: state.missingPublishFields)
        }
    }

    @ViewBuilder
    private var listingsContent: some View {
        if state.isLoading, !state.hasLoaded, state.items.isEmpty {
            HostListingsLoadingCard()
        } else if !state.hasLoaded, state.bannerError != nil, state.items.isEmpty {
            EmptyView()
        } else if state.items.isEmpty {
            HostListingsEmptyCard(onCreateListing: onCreateListing)
        } else {
            LazyVStack(alignment: .leading, spacing: 12) {
                ForEach(state.items) { item in
                    HostListingCard(
                        item: item,
                        onEdit: { onSelectListing(item.id) },
                        onOpenCalendar: { onOpenCalendar(item) }
                    )
                }
            }
        }
    }
}

extension HostListingsScreen where Header == EmptyView, Footer == EmptyView {
    init(
        state: HostListingsScreenState,
        onCreateListing: @escaping () -> Void,
        onSelectListing: @escaping (String) -> Void,
        onOpenCalendar: @escaping (HostListingCardItem) -> Void,
        onRefresh: @escaping () -> Void,
        onRetry: @escaping () -> Void
    ) {
        self.state = state
        self.onCreateListing = onCreateListing
        self.onSelectListing = onSelectListing
        self.onOpenCalendar = onOpenCalendar
        self.onRefresh = onRefresh
        self.onRetry = onRetry
        self.header = { EmptyView() }
        self.footer = { EmptyView() }
    }
}

private struct HostListingsActionsCard: View {
    let listingCount: Int
    let isLoading: Bool
    let onCreateListing: () -> Void
    let onRefresh: () -> Void

    var body: some View {
        AuthCard {
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Your listings")
                        .font(AppTheme.Fonts.cardTitle)
                        .foregroundStyle(AppTheme.Colors.primaryText)

                    Text("\(listingCount) stays in your workspace")
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                }
                .accessibilityElement(children: .combine)

                Spacer(minLength: 8)

                Button(action: onRefresh) {
                    Group {
                        if isLoading {
                            ProgressView()
                                .accessibilityHidden(true)
                        } else {
                            Image(systemName: "arrow.clockwise")
                                .accessibilityHidden(true)
                        }
                    }
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.bordered)
                .tint(AppTheme.Colors.accent)
                .disabled(isLoading)
                .accessibilityLabel("Refresh listings")
            }

            Button(action: onCreateListing) {
                Label {
                    Text("Create listing")
                        .font(AppTheme.Fonts.buttonLabel)
                } icon: {
                    Image(systemName: "plus.circle.fill")
                        .accessibilityHidden(true)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .tint(AppTheme.Colors.accent)
        }
    }
}

private struct HostListingsLoadingCard: View {
    var body: some View {
        AuthCard {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading your listings...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct HostListingsEmptyCard: View {
    let onCreateListing: () -> Void

    var body: some View {
        AuthCard {
            Label {
                Text("No listings yet")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "house")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text(
                "Create a draft stay, upload up to 15 photos, and publish it when all required details are complete."
            )
            .font(AppTheme.Fonts.subheadline)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)

            Button(action: onCreateListing) {
                Text("Create your first listing")
                    .font(AppTheme.Fonts.buttonLabel)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
        }
    }
}

private struct HostListingCard: View {
    let item: HostListingCardItem
    let onEdit: () -> Void
    let onOpenCalendar: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 12) {
                ListingCoverImage(url: item.coverPhotoURL)

                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: 8) {
                        titleBlock
                        Spacer(minLength: 8)
                        ListingStatusBadge(status: item.status)
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        titleBlock
                        ListingStatusBadge(status: item.status)
                    }
                }

                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .center, spacing: 12) {
                        priceText
                        Spacer(minLength: 8)
                        photoCountLabel
                    }

                    VStack(alignment: .leading, spacing: 6) {
                        priceText
                        photoCountLabel
                    }
                }
            }
            .accessibilityElement(children: .combine)

            Divider()

            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    editListingButton
                    calendarButton
                }

                VStack(spacing: 8) {
                    editListingButton
                    calendarButton
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
        .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
    }

    private var titleBlock: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(item.title)
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .multilineTextAlignment(.leading)
                .lineLimit(2)

            Text("\(item.propertyTypeLabel) · \(item.locationSummary)")
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .multilineTextAlignment(.leading)
                .lineLimit(2)
        }
    }

    private var priceText: some View {
        Text(item.nightlyRateLabel)
            .font(AppTheme.Fonts.metricValue)
            .foregroundStyle(AppTheme.Colors.primaryText)
    }

    private var photoCountLabel: some View {
        Label {
            Text("\(item.photoCount) / \(item.maxPhotos) photos")
                .font(AppTheme.Fonts.metricLabel)
        } icon: {
            Image(systemName: "photo.on.rectangle")
                .accessibilityHidden(true)
        }
        .foregroundStyle(AppTheme.Colors.secondaryText)
    }

    private var editListingButton: some View {
        Button(action: onEdit) {
            Label {
                Text("Edit listing")
                    .font(AppTheme.Fonts.buttonLabel)
                    .lineLimit(1)
            } icon: {
                Image(systemName: "square.and.pencil")
                    .accessibilityHidden(true)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.accent)
        .accessibilityHint("Opens listing editor for \(item.title)")
    }

    private var calendarButton: some View {
        Button(action: onOpenCalendar) {
            Label {
                Text("Calendar")
                    .font(AppTheme.Fonts.buttonLabel)
                    .lineLimit(1)
            } icon: {
                Image(systemName: "calendar")
                    .accessibilityHidden(true)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .tint(AppTheme.Colors.accent)
        .accessibilityHint("Opens availability calendar for \(item.title)")
    }
}

private struct ListingCoverImage: View {
    let url: URL?

    var body: some View {
        ZStack {
            AppTheme.Colors.subtleSurface

            if let url {
                AsyncImage(url: url) { phase in
                    switch phase {
                    case .empty:
                        ProgressView()
                    case .success(let image):
                        image
                            .resizable()
                            .scaledToFill()
                    case .failure:
                        placeholderContent
                    @unknown default:
                        placeholderContent
                    }
                }
            } else {
                placeholderContent
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: 164)
        .clipShape(AppTheme.Shapes.subtlePanel)
        .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityHidden(true)
    }

    private var placeholderContent: some View {
        VStack(spacing: 6) {
            Image(systemName: "photo")
                .font(.title2)
                .foregroundStyle(AppTheme.Colors.secondaryText)
            Text("No cover photo")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
    }
}

struct ListingStatusBadge: View {
    let status: ListingStatus

    var body: some View {
        let presentation = StatusBadgePresentation(status: status)

        Label {
            Text(presentation.title)
                .font(AppTheme.Fonts.badge)
        } icon: {
            Image(systemName: presentation.symbolName)
                .accessibilityHidden(true)
        }
        .foregroundStyle(presentation.foreground)
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(presentation.background, in: AppTheme.Shapes.badge)
        .accessibilityElement(children: .combine)
    }
}

private struct StatusBadgePresentation {
    let title: LocalizedStringKey
    let symbolName: String
    let foreground: Color
    let background: Color

    init(status: ListingStatus) {
        switch status {
        case .draft:
            title = "Draft"
            symbolName = "doc.text"
            foreground = AppTheme.Colors.warningForeground
            background = AppTheme.Colors.warningBackground
        case .published:
            title = "Published"
            symbolName = "checkmark.circle.fill"
            foreground = AppTheme.Colors.successForeground
            background = AppTheme.Colors.successBackground
        case .unlisted:
            title = "Unlisted"
            symbolName = "eye.slash"
            foreground = AppTheme.Colors.secondaryText
            background = AppTheme.Colors.subtleSurface
        case .suspended:
            title = "Suspended"
            symbolName = "exclamationmark.octagon.fill"
            foreground = AppTheme.Colors.dangerForeground
            background = AppTheme.Colors.dangerBackground
        }
    }
}

struct MissingPublishRequirementsBox: View {
    let missingFields: [String]

    private var uniqueItems: [MissingFieldRowItem] {
        var seen: Set<String> = []
        var items: [MissingFieldRowItem] = []
        for field in missingFields {
            if seen.insert(field).inserted {
                items.append(
                    MissingFieldRowItem(
                        id: field,
                        label: ListingValidation.publishFieldLabel(for: field)
                    )
                )
            }
        }
        return items
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label {
                Text("Complete these items to publish")
                    .font(AppTheme.Fonts.metricValue)
            } icon: {
                Image(systemName: "checklist")
                    .accessibilityHidden(true)
            }
            .foregroundStyle(AppTheme.Colors.dangerForeground)

            VStack(alignment: .leading, spacing: 6) {
                ForEach(uniqueItems) { item in
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: "exclamationmark.circle.fill")
                            .font(AppTheme.Fonts.metricLabel)
                            .padding(.top, 2)
                            .accessibilityHidden(true)
                        Text(item.label)
                            .font(AppTheme.Fonts.subheadline)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .foregroundStyle(AppTheme.Colors.dangerForeground)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.dangerBackground, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct MissingFieldRowItem: Identifiable {
    let id: String
    let label: String
}

#Preview("Host Listings - Light") {
    NavigationStack {
        HostListingsScreen(
            state: HostListingsScreenState(
                items: [
                    HostListingCardItem(
                        id: "lst-1",
                        title: "Sunlit Loft in Pearl District",
                        locationSummary: "Pearl District, Portland",
                        propertyTypeLabel: "Apartment",
                        nightlyRateLabel: formatNightlyRate(14_500),
                        photoCount: 6,
                        maxPhotos: 15,
                        status: .published,
                        coverPhotoURL: nil,
                        isUpdatingStatus: false
                    ),
                    HostListingCardItem(
                        id: "lst-2",
                        title: "Cedar Creek Cabin",
                        locationSummary: "West Hills, Portland",
                        propertyTypeLabel: "House",
                        nightlyRateLabel: formatNightlyRate(22_000),
                        photoCount: 0,
                        maxPhotos: 15,
                        status: .draft,
                        coverPhotoURL: nil,
                        isUpdatingStatus: false
                    ),
                ]
            ),
            onCreateListing: {},
            onSelectListing: { _ in },
            onOpenCalendar: { _ in },
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Host Listings Empty & Error - Dark") {
    NavigationStack {
        HostListingsScreen(
            state: HostListingsScreenState(
                items: [],
                isLoading: false,
                hasLoaded: false,
                bannerError:
                    "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry.",
                isNetworkError: true
            ),
            onCreateListing: {},
            onSelectListing: { _ in },
            onOpenCalendar: { _ in },
            onRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.dark)
}
