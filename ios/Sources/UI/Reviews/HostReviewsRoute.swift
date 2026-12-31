import Foundation
import MiniAirbnbCore
import SwiftUI

struct HostReviewsRoute<Header: View>: View {
    @State private var viewModel: HostReviewsViewModel
    @State private var pendingAction: PendingHostReviewsAction?
    @State private var nextActionID = 0

    private let onSelectListing: (String) -> Void
    @ViewBuilder private let header: () -> Header

    init(
        reviewRepository: any ReviewRepository,
        listingID: String? = nil,
        onSelectListing: @escaping (String) -> Void,
        @ViewBuilder header: @escaping () -> Header
    ) {
        _viewModel = State(
            initialValue: HostReviewsViewModel(
                repository: reviewRepository,
                listingID: listingID
            )
        )
        self.onSelectListing = onSelectListing
        self.header = header
    }

    var body: some View {
        HostReviewsScreen(
            state: screenState,
            onSelectFilter: { filter in
                viewModel.selectedFilter = filter
            },
            onSelectListing: onSelectListing,
            onUpdateReplyDraft: { reviewID, text in
                viewModel.updateDraft(reviewID: reviewID, text: text)
            },
            onSubmitReply: { reviewID in
                enqueue(.submitReply(reviewID: reviewID))
            },
            onRefresh: {
                // Skip pull-to-refresh while a review action is queued or in flight.
                guard pendingAction == nil, viewModel.submittingReviewIDs.isEmpty else {
                    return
                }
                await viewModel.refresh()
            },
            onManualRefresh: {
                enqueue(.refresh)
            },
            onRetry: {
                enqueue(.retry)
            },
            header: header
        )
        .task {
            if viewModel.hasLoaded {
                guard pendingAction == nil, viewModel.submittingReviewIDs.isEmpty else {
                    return
                }
                await viewModel.refresh()
            } else {
                await viewModel.loadInitialIfNeeded()
            }
        }
        .task(id: pendingAction) {
            guard let action = pendingAction else {
                return
            }
            defer {
                if pendingAction == action {
                    pendingAction = nil
                }
            }
            await perform(action.kind)
        }
    }

    private var screenState: HostReviewsScreenState {
        let counts = viewModel.counts
        let filterOptions = HostReviewsFilter.allCases.map { filter in
            HostReviewsFilterOption(filter: filter, count: counts.count(for: filter))
        }

        return HostReviewsScreenState(
            items: viewModel.filteredReviews.map(makeCardItem),
            totalCount: counts.all,
            selectedFilter: viewModel.selectedFilter,
            filterOptions: filterOptions,
            isLoading: viewModel.isLoading,
            hasLoaded: viewModel.hasLoaded,
            isAnyReplySubmitting: !viewModel.submittingReviewIDs.isEmpty,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            canRetry: viewModel.canRetry
        )
    }

    private func makeCardItem(from review: HostReviewItem) -> HostReviewCardItem {
        let draft = viewModel.draftText(for: review.id)
        let trimmedDraft = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        let scalarCount = trimmedDraft.unicodeScalars.count
        let maxReplyLength = ReviewConstraints.maxHostReplyLength
        let isOverLimit = scalarCount > maxReplyLength

        let inlineError: String?
        if draft.unicodeScalars.contains("\0") {
            inlineError = "Reply contains invalid characters."
        } else if isOverLimit {
            inlineError = "Reply must be at most \(maxReplyLength) characters."
        } else {
            inlineError = viewModel.replyError(for: review.id)
        }

        let createdAtLabel = formatReviewDateLabel(review.createdAt) ?? review.createdAt
        let repliedAtLabel = review.hostRepliedAt.flatMap(formatReviewDateLabel)

        return HostReviewCardItem(
            id: review.id,
            listingID: review.listing.id,
            listingTitle: review.listing.title,
            listingLocationSummary: "\(review.listing.neighborhood), \(review.listing.city)",
            listingCoverPhotoURL: viewModel.resolveMediaURL(path: review.listing.coverPhotoURL),
            guestName: review.guest.fullName,
            guestAvatarURL: viewModel.resolveMediaURL(path: review.guest.avatarURL),
            rating: review.rating,
            comment: review.comment,
            createdAtLabel: createdAtLabel,
            hostReply: review.hostReply,
            hostRepliedAtLabel: repliedAtLabel,
            hasHostReply: review.hasHostReply,
            replyDraft: draft,
            replyCharacterCount: scalarCount,
            maxReplyLength: maxReplyLength,
            isReplyOverLimit: isOverLimit,
            replyError: inlineError,
            isSubmittingReply: viewModel.isSubmittingReply(for: review.id)
        )
    }

    private func formatReviewDateLabel(_ rawTimestamp: String) -> String? {
        let trimmed = rawTimestamp.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return nil
        }

        if let dateOnly = formatIsoDate(trimmed) {
            return dateOnly
        }

        let fractionalStyle = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
        let standardStyle = Date.ISO8601FormatStyle()
        guard
            let parsedDate = (try? fractionalStyle.parse(trimmed))
                ?? (try? standardStyle.parse(trimmed))
        else {
            return nil
        }

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return parsedDate.formatted(
            Date.FormatStyle(
                date: .abbreviated,
                time: .omitted,
                locale: Locale(identifier: "en_US"),
                calendar: calendar,
                timeZone: .gmt
            )
        )
    }

    private func enqueue(_ kind: PendingHostReviewsAction.Kind) {
        guard pendingAction == nil else {
            return
        }
        nextActionID += 1
        pendingAction = PendingHostReviewsAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingHostReviewsAction.Kind) async {
        switch kind {
        case .submitReply(let reviewID):
            _ = await viewModel.submitReply(reviewID: reviewID)
        case .refresh:
            guard viewModel.submittingReviewIDs.isEmpty else {
                return
            }
            await viewModel.refresh()
        case .retry:
            await viewModel.retry()
        }
    }
}

extension HostReviewsRoute where Header == EmptyView {
    init(
        reviewRepository: any ReviewRepository,
        listingID: String? = nil,
        onSelectListing: @escaping (String) -> Void
    ) {
        self.init(
            reviewRepository: reviewRepository,
            listingID: listingID,
            onSelectListing: onSelectListing,
            header: { EmptyView() }
        )
    }
}

private struct PendingHostReviewsAction: Equatable {
    enum Kind: Equatable {
        case submitReply(reviewID: String)
        case refresh
        case retry
    }

    let id: Int
    let kind: Kind
}
