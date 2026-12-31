import Foundation
import MiniAirbnbCore
import SwiftUI

struct HostReviewsFilterOption: Equatable, Identifiable {
    let filter: HostReviewsFilter
    let count: Int

    var id: HostReviewsFilter { filter }
}

struct HostReviewCardItem: Equatable, Identifiable {
    let id: String
    let listingID: String
    let listingTitle: String
    let listingLocationSummary: String
    let listingCoverPhotoURL: URL?
    let guestName: String
    let guestAvatarURL: URL?
    let rating: Int
    let comment: String
    let createdAtLabel: String
    let hostReply: String?
    let hostRepliedAtLabel: String?
    let hasHostReply: Bool
    let replyDraft: String
    let replyCharacterCount: Int
    let maxReplyLength: Int
    let isReplyOverLimit: Bool
    let replyError: String?
    let isSubmittingReply: Bool

    init(
        id: String,
        listingID: String,
        listingTitle: String,
        listingLocationSummary: String,
        listingCoverPhotoURL: URL? = nil,
        guestName: String,
        guestAvatarURL: URL? = nil,
        rating: Int,
        comment: String,
        createdAtLabel: String,
        hostReply: String? = nil,
        hostRepliedAtLabel: String? = nil,
        hasHostReply: Bool = false,
        replyDraft: String = "",
        replyCharacterCount: Int = 0,
        maxReplyLength: Int = ReviewConstraints.maxHostReplyLength,
        isReplyOverLimit: Bool = false,
        replyError: String? = nil,
        isSubmittingReply: Bool = false
    ) {
        self.id = id
        self.listingID = listingID
        self.listingTitle = listingTitle
        self.listingLocationSummary = listingLocationSummary
        self.listingCoverPhotoURL = listingCoverPhotoURL
        self.guestName = guestName
        self.guestAvatarURL = guestAvatarURL
        self.rating = rating
        self.comment = comment
        self.createdAtLabel = createdAtLabel
        self.hostReply = hostReply
        self.hostRepliedAtLabel = hostRepliedAtLabel
        self.hasHostReply = hasHostReply
        self.replyDraft = replyDraft
        self.replyCharacterCount = replyCharacterCount
        self.maxReplyLength = maxReplyLength
        self.isReplyOverLimit = isReplyOverLimit
        self.replyError = replyError
        self.isSubmittingReply = isSubmittingReply
    }
}

struct HostReviewsScreenState: Equatable {
    let items: [HostReviewCardItem]
    let totalCount: Int
    let selectedFilter: HostReviewsFilter
    let filterOptions: [HostReviewsFilterOption]
    let isLoading: Bool
    let hasLoaded: Bool
    let isAnyReplySubmitting: Bool
    let bannerError: String?
    let isNetworkError: Bool
    let canRetry: Bool

    init(
        items: [HostReviewCardItem],
        totalCount: Int? = nil,
        selectedFilter: HostReviewsFilter = .all,
        filterOptions: [HostReviewsFilterOption] = [],
        isLoading: Bool = false,
        hasLoaded: Bool = true,
        isAnyReplySubmitting: Bool = false,
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false
    ) {
        self.items = items
        self.totalCount = totalCount ?? items.count
        self.selectedFilter = selectedFilter
        self.filterOptions = filterOptions
        self.isLoading = isLoading
        self.hasLoaded = hasLoaded
        self.isAnyReplySubmitting = isAnyReplySubmitting
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
    }
}

struct HostReviewsScreen<Header: View>: View {
    let state: HostReviewsScreenState
    let onSelectFilter: (HostReviewsFilter) -> Void
    let onSelectListing: (String) -> Void
    let onUpdateReplyDraft: (String, String) -> Void
    let onSubmitReply: (String) -> Void
    let onRefresh: () async -> Void
    let onManualRefresh: () -> Void
    let onRetry: () -> Void
    @ViewBuilder let header: () -> Header

    @FocusState private var focusedReviewID: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header()
                if state.hasLoaded || state.totalCount > 0 {
                    HostReviewsHeaderControls(
                        filterOptions: state.filterOptions,
                        selectedFilter: state.selectedFilter,
                        totalCount: state.totalCount,
                        isLoading: state.isLoading,
                        isAnyReplySubmitting: state.isAnyReplySubmitting,
                        onSelectFilter: onSelectFilter,
                        onManualRefresh: onManualRefresh
                    )
                }
                feedbackSection
                reviewsContent
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable {
            await onRefresh()
        }
        .background(AppTheme.Colors.background)
        .navigationTitle("Reviews")
        .navigationBarTitleDisplayMode(.large)
        .onChange(of: state.selectedFilter) { _, _ in
            focusedReviewID = nil
        }
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") {
                    focusedReviewID = nil
                }
            }
        }
    }

    @ViewBuilder
    private var feedbackSection: some View {
        if let bannerError = state.bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: state.isNetworkError,
                showRetry: state.isNetworkError || state.canRetry,
                isRetrying: state.isLoading || state.isAnyReplySubmitting,
                onRetry: onRetry
            )
        }
    }

    @ViewBuilder
    private var reviewsContent: some View {
        if state.items.isEmpty, !state.hasLoaded, state.bannerError == nil {
            HostReviewsLoadingCard()
        } else if !state.hasLoaded, state.items.isEmpty, state.bannerError != nil {
            EmptyView()
        } else if state.items.isEmpty {
            HostReviewsEmptyCard(selectedFilter: state.selectedFilter)
        } else {
            LazyVStack(alignment: .leading, spacing: 12) {
                ForEach(state.items) { item in
                    HostReviewCard(
                        item: item,
                        focusedReviewID: $focusedReviewID,
                        onSelectListing: onSelectListing,
                        onUpdateReplyDraft: onUpdateReplyDraft,
                        onSubmitReply: { reviewID in
                            if focusedReviewID == reviewID {
                                focusedReviewID = nil
                            }
                            onSubmitReply(reviewID)
                        }
                    )
                }
            }
        }
    }
}

extension HostReviewsScreen where Header == EmptyView {
    init(
        state: HostReviewsScreenState,
        onSelectFilter: @escaping (HostReviewsFilter) -> Void,
        onSelectListing: @escaping (String) -> Void,
        onUpdateReplyDraft: @escaping (String, String) -> Void,
        onSubmitReply: @escaping (String) -> Void,
        onRefresh: @escaping () async -> Void,
        onManualRefresh: @escaping () -> Void,
        onRetry: @escaping () -> Void
    ) {
        self.state = state
        self.onSelectFilter = onSelectFilter
        self.onSelectListing = onSelectListing
        self.onUpdateReplyDraft = onUpdateReplyDraft
        self.onSubmitReply = onSubmitReply
        self.onRefresh = onRefresh
        self.onManualRefresh = onManualRefresh
        self.onRetry = onRetry
        self.header = { EmptyView() }
    }
}

// MARK: - Header Controls

private struct HostReviewsHeaderControls: View {
    let filterOptions: [HostReviewsFilterOption]
    let selectedFilter: HostReviewsFilter
    let totalCount: Int
    let isLoading: Bool
    let isAnyReplySubmitting: Bool
    let onSelectFilter: (HostReviewsFilter) -> Void
    let onManualRefresh: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if !filterOptions.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(filterOptions) { option in
                            HostReviewsFilterChip(
                                option: option,
                                isSelected: option.filter == selectedFilter,
                                onTap: { onSelectFilter(option.filter) }
                            )
                        }
                    }
                    .padding(.vertical, 2)
                }
            }

            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 12) {
                    summaryLabel
                    Spacer(minLength: 8)
                    refreshButton
                }

                VStack(alignment: .leading, spacing: 10) {
                    summaryLabel
                    refreshButton
                }
            }
        }
    }

    private var summaryLabel: some View {
        Text(totalCount == 1 ? "1 guest review" : "\(totalCount) guest reviews")
            .font(AppTheme.Fonts.metricValue)
            .monospacedDigit()
            .foregroundStyle(AppTheme.Colors.primaryText)
    }

    private var refreshButton: some View {
        Button(action: onManualRefresh) {
            HStack(spacing: 6) {
                if isLoading {
                    ProgressView()
                        .controlSize(.small)
                        .accessibilityHidden(true)
                } else {
                    Image(systemName: "arrow.clockwise")
                        .accessibilityHidden(true)
                }
                Text(isLoading ? "Refreshing..." : "Refresh")
                    .font(AppTheme.Fonts.buttonLabel)
                    .lineLimit(1)
            }
            .frame(minHeight: 44)
            .padding(.horizontal, 12)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.accent)
        .disabled(isLoading || isAnyReplySubmitting)
        .accessibilityLabel("Refresh guest reviews")
    }
}

private struct HostReviewsFilterChip: View {
    let option: HostReviewsFilterOption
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
        .accessibilityLabel("\(option.filter.displayLabel), \(option.count)")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

// MARK: - Loading & Empty States

private struct HostReviewsLoadingCard: View {
    var body: some View {
        AuthCard {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading guest reviews...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct HostReviewsEmptyCard: View {
    let selectedFilter: HostReviewsFilter

    var body: some View {
        AuthCard {
            Label {
                Text(titleText)
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: symbolName)
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text(descriptionText)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var titleText: LocalizedStringKey {
        switch selectedFilter {
        case .all:
            return "No guest reviews yet"
        case .needsReply:
            return "All reviews replied"
        case .replied:
            return "No replied reviews yet"
        }
    }

    private var descriptionText: LocalizedStringKey {
        switch selectedFilter {
        case .all:
            return "Reviews submitted by guests after completed stays will appear here."
        case .needsReply:
            return "You have posted a public reply to every guest review so far."
        case .replied:
            return "Once you post a public reply to a guest review, it will show up here."
        }
    }

    private var symbolName: String {
        switch selectedFilter {
        case .all:
            return "star"
        case .needsReply:
            return "checkmark.circle"
        case .replied:
            return "text.bubble"
        }
    }
}

// MARK: - Review Card

private struct HostReviewCard: View {
    let item: HostReviewCardItem
    let focusedReviewID: FocusState<String?>.Binding
    let onSelectListing: (String) -> Void
    let onUpdateReplyDraft: (String, String) -> Void
    let onSubmitReply: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HostReviewListingHeaderButton(
                title: item.listingTitle,
                locationSummary: item.listingLocationSummary,
                coverPhotoURL: item.listingCoverPhotoURL,
                onTap: { onSelectListing(item.listingID) }
            )

            Divider()

            HostReviewGuestSection(
                guestName: item.guestName,
                guestAvatarURL: item.guestAvatarURL,
                rating: item.rating,
                createdAtLabel: item.createdAtLabel,
                hasHostReply: item.hasHostReply,
                comment: item.comment
            )

            Divider()

            if item.hasHostReply, let hostReply = item.hostReply {
                HostReviewPublishedReplyBox(
                    replyText: hostReply,
                    repliedAtLabel: item.hostRepliedAtLabel
                )
            } else {
                HostReviewReplyComposer(
                    reviewID: item.id,
                    replyDraft: item.replyDraft,
                    characterCount: item.replyCharacterCount,
                    maxLength: item.maxReplyLength,
                    isOverLimit: item.isReplyOverLimit,
                    replyError: item.replyError,
                    isSubmitting: item.isSubmittingReply,
                    focusedReviewID: focusedReviewID,
                    onUpdateDraft: { text in
                        onUpdateReplyDraft(item.id, text)
                    },
                    onSubmit: {
                        onSubmitReply(item.id)
                    }
                )
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
        .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
    }
}

private struct HostReviewListingHeaderButton: View {
    let title: String
    let locationSummary: String
    let coverPhotoURL: URL?
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            HStack(spacing: 12) {
                HostReviewListingThumbnail(url: coverPhotoURL)

                VStack(alignment: .leading, spacing: 4) {
                    Text(title)
                        .font(AppTheme.Fonts.cardTitle)
                        .foregroundStyle(AppTheme.Colors.primaryText)
                        .multilineTextAlignment(.leading)
                        .lineLimit(2)

                    Text(locationSummary)
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                        .lineLimit(1)
                }

                Spacer(minLength: 8)

                Image(systemName: "chevron.right")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens listing details for \(title)")
    }
}

private struct HostReviewListingThumbnail: View {
    let url: URL?

    var body: some View {
        ZStack {
            AppTheme.Colors.subtleSurface

            if let url {
                AsyncImage(url: url) { phase in
                    switch phase {
                    case .empty:
                        ProgressView()
                            .controlSize(.small)
                    case .success(let image):
                        image
                            .resizable()
                            .scaledToFill()
                    case .failure:
                        placeholderIcon
                    @unknown default:
                        placeholderIcon
                    }
                }
            } else {
                placeholderIcon
            }
        }
        .frame(width: 56, height: 56)
        .clipShape(AppTheme.Shapes.subtlePanel)
        .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityHidden(true)
    }

    private var placeholderIcon: some View {
        Image(systemName: "house")
            .font(AppTheme.Fonts.subheadline)
            .foregroundStyle(AppTheme.Colors.secondaryText)
    }
}

private struct HostReviewGuestSection: View {
    let guestName: String
    let guestAvatarURL: URL?
    let rating: Int
    let createdAtLabel: String
    let hasHostReply: Bool
    let comment: String

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 10) {
                    guestIdentity
                    Spacer(minLength: 8)
                    statusBadge
                }

                VStack(alignment: .leading, spacing: 8) {
                    guestIdentity
                    statusBadge
                }
            }

            HostReviewStarRatingRow(rating: rating)

            Text(comment)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var guestIdentity: some View {
        HStack(spacing: 10) {
            HostReviewGuestAvatar(url: guestAvatarURL)

            VStack(alignment: .leading, spacing: 2) {
                Text(guestName)
                    .font(AppTheme.Fonts.metricValue)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .lineLimit(2)

                Text(createdAtLabel)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var statusBadge: some View {
        Label {
            Text(hasHostReply ? "Replied" : "Needs reply")
                .font(AppTheme.Fonts.badge)
                .lineLimit(1)
        } icon: {
            Image(
                systemName: hasHostReply ? "checkmark.circle.fill" : "exclamationmark.bubble.fill"
            )
            .font(AppTheme.Fonts.badge)
            .accessibilityHidden(true)
        }
        .foregroundStyle(
            hasHostReply ? AppTheme.Colors.successForeground : AppTheme.Colors.warningForeground
        )
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(
            hasHostReply ? AppTheme.Colors.successBackground : AppTheme.Colors.warningBackground,
            in: AppTheme.Shapes.badge
        )
    }
}

private struct HostReviewGuestAvatar: View {
    let url: URL?

    var body: some View {
        ZStack {
            AppTheme.Colors.subtleSurface

            if let url {
                AsyncImage(url: url) { phase in
                    switch phase {
                    case .empty:
                        ProgressView()
                            .controlSize(.small)
                    case .success(let image):
                        image
                            .resizable()
                            .scaledToFill()
                    case .failure:
                        placeholderIcon
                    @unknown default:
                        placeholderIcon
                    }
                }
            } else {
                placeholderIcon
            }
        }
        .frame(width: 36, height: 36)
        .clipShape(AppTheme.Shapes.badge)
        .overlay(AppTheme.Shapes.badge.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityHidden(true)
    }

    private var placeholderIcon: some View {
        Image(systemName: "person.fill")
            .font(AppTheme.Fonts.metricLabel)
            .foregroundStyle(AppTheme.Colors.secondaryText)
    }
}

private struct HostReviewStarRatingRow: View {
    let rating: Int

    var body: some View {
        HStack(spacing: 4) {
            ForEach(ReviewConstraints.minRating...ReviewConstraints.maxRating, id: \.self) { star in
                Image(systemName: star <= rating ? "star.fill" : "star")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(
                        star <= rating
                            ? AppTheme.Colors.warningForeground
                            : AppTheme.Colors.border
                    )
            }

            Text("\(rating).0")
                .font(AppTheme.Fonts.badge)
                .monospacedDigit()
                .foregroundStyle(AppTheme.Colors.primaryText)
                .padding(.leading, 4)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Rated \(rating) out of 5 stars")
    }
}

private struct HostReviewPublishedReplyBox: View {
    let replyText: String
    let repliedAtLabel: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    replyHeading
                    Spacer(minLength: 8)
                    if let repliedAtLabel {
                        repliedDateText(repliedAtLabel)
                    }
                }

                VStack(alignment: .leading, spacing: 4) {
                    replyHeading
                    if let repliedAtLabel {
                        repliedDateText(repliedAtLabel)
                    }
                }
            }

            Text(replyText)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
        .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityElement(children: .combine)
    }

    private var replyHeading: some View {
        Label {
            Text("Your public reply")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.primaryText)
        } icon: {
            Image(systemName: "arrowshape.turn.up.left.fill")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.accent)
                .accessibilityHidden(true)
        }
    }

    private func repliedDateText(_ dateLabel: String) -> some View {
        Text(dateLabel)
            .font(AppTheme.Fonts.metricLabel)
            .foregroundStyle(AppTheme.Colors.secondaryText)
    }
}

private struct HostReviewReplyComposer: View {
    let reviewID: String
    let replyDraft: String
    let characterCount: Int
    let maxLength: Int
    let isOverLimit: Bool
    let replyError: String?
    let isSubmitting: Bool
    let focusedReviewID: FocusState<String?>.Binding
    let onUpdateDraft: (String) -> Void
    let onSubmit: () -> Void

    private var isFocused: Bool {
        focusedReviewID.wrappedValue == reviewID
    }

    private var fieldBorderColor: Color {
        if replyError != nil || isOverLimit {
            return AppTheme.Colors.dangerForeground
        }
        return isFocused ? AppTheme.Colors.accent : AppTheme.Colors.border
    }

    private var draftBinding: Binding<String> {
        Binding(
            get: { replyDraft },
            set: { newValue in
                guard newValue != replyDraft else {
                    return
                }
                onUpdateDraft(newValue)
            }
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Public host reply")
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
                "Write a public reply to this guest...",
                text: draftBinding,
                axis: .vertical
            )
            .font(AppTheme.Fonts.subheadline)
            .lineLimit(3...6)
            .focused(focusedReviewID, equals: reviewID)
            .disabled(isSubmitting)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 44, alignment: .topLeading)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(
                AppTheme.Shapes.subtlePanel.stroke(
                    fieldBorderColor,
                    lineWidth: isFocused || replyError != nil || isOverLimit ? 1.25 : 0.5
                )
            )
            .accessibilityLabel("Public host reply")

            if let replyError {
                Label {
                    Text(replyError)
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.dangerForeground)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "exclamationmark.circle.fill")
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.dangerForeground)
                        .accessibilityHidden(true)
                }
            }

            Text("Public replies can be posted once and appear on your listing page.")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)

            Button(action: onSubmit) {
                HStack(spacing: 8) {
                    if isSubmitting {
                        ProgressView()
                            .controlSize(.small)
                            .accessibilityHidden(true)
                    }
                    Text(isSubmitting ? "Posting reply..." : "Post public reply")
                        .font(AppTheme.Fonts.buttonLabel)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .tint(AppTheme.Colors.accent)
            .disabled(isSubmitting)
        }
    }
}

// MARK: - Previews

private enum HostReviewsPreviewData {
    static let filterOptions: [HostReviewsFilterOption] = [
        HostReviewsFilterOption(filter: .all, count: 2),
        HostReviewsFilterOption(filter: .needsReply, count: 1),
        HostReviewsFilterOption(filter: .replied, count: 1),
    ]

    static let sampleItems: [HostReviewCardItem] = [
        HostReviewCardItem(
            id: "review-1",
            listingID: "listing-1",
            listingTitle: "Sunlit Cedar Loft",
            listingLocationSummary: "Capitol Hill, Seattle",
            guestName: "Jordan Lee",
            rating: 5,
            comment:
                "Spotless loft with great natural light and easy self check-in. Walking distance to coffee shops and transit.",
            createdAtLabel: "May 12, 2027",
            hasHostReply: false,
            replyDraft: "Thank you for staying with us, Jordan!",
            replyCharacterCount: 38
        ),
        HostReviewCardItem(
            id: "review-2",
            listingID: "listing-2",
            listingTitle: "Harbor View Studio",
            listingLocationSummary: "Ballard, Seattle",
            guestName: "Alex Morgan",
            rating: 4,
            comment:
                "Cozy space with a lovely harbor view and fast Wi-Fi for remote work. Would happily stay again.",
            createdAtLabel: "May 6, 2027",
            hostReply: "Thanks so much, Alex! We loved hosting you and hope to welcome you back.",
            hostRepliedAtLabel: "May 7, 2027",
            hasHostReply: true
        ),
    ]
}

#Preview("Host Reviews - Light") {
    NavigationStack {
        HostReviewsScreen(
            state: HostReviewsScreenState(
                items: HostReviewsPreviewData.sampleItems,
                totalCount: HostReviewsPreviewData.sampleItems.count,
                selectedFilter: .all,
                filterOptions: HostReviewsPreviewData.filterOptions
            ),
            onSelectFilter: { _ in },
            onSelectListing: { _ in },
            onUpdateReplyDraft: { _, _ in },
            onSubmitReply: { _ in },
            onRefresh: {},
            onManualRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Host Reviews - Dark") {
    NavigationStack {
        HostReviewsScreen(
            state: HostReviewsScreenState(
                items: HostReviewsPreviewData.sampleItems,
                totalCount: HostReviewsPreviewData.sampleItems.count,
                selectedFilter: .all,
                filterOptions: HostReviewsPreviewData.filterOptions
            ),
            onSelectFilter: { _ in },
            onSelectListing: { _ in },
            onUpdateReplyDraft: { _, _ in },
            onSubmitReply: { _ in },
            onRefresh: {},
            onManualRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.dark)
}

#Preview("Host Reviews - Empty Needs Reply - Light") {
    NavigationStack {
        HostReviewsScreen(
            state: HostReviewsScreenState(
                items: [],
                totalCount: 1,
                selectedFilter: .needsReply,
                filterOptions: [
                    HostReviewsFilterOption(filter: .all, count: 1),
                    HostReviewsFilterOption(filter: .needsReply, count: 0),
                    HostReviewsFilterOption(filter: .replied, count: 1),
                ]
            ),
            onSelectFilter: { _ in },
            onSelectListing: { _ in },
            onUpdateReplyDraft: { _, _ in },
            onSubmitReply: { _ in },
            onRefresh: {},
            onManualRefresh: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.light)
}
