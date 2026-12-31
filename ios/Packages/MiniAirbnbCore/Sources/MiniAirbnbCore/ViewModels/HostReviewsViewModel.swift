import Foundation
import Observation

public enum HostReviewsFilter: String, CaseIterable, Equatable, Hashable, Sendable, Identifiable {
    case all
    case needsReply = "needs_reply"
    case replied

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .all:
            return "All"
        case .needsReply:
            return "Needs reply"
        case .replied:
            return "Replied"
        }
    }

    public func matches(_ review: HostReviewItem) -> Bool {
        switch self {
        case .all:
            return true
        case .needsReply:
            return !review.hasHostReply
        case .replied:
            return review.hasHostReply
        }
    }
}

public struct HostReviewsCounts: Equatable, Hashable, Sendable {
    public let all: Int
    public let needsReply: Int
    public let replied: Int

    public init(all: Int, needsReply: Int, replied: Int) {
        self.all = all
        self.needsReply = needsReply
        self.replied = replied
    }

    public func count(for filter: HostReviewsFilter) -> Int {
        switch filter {
        case .all:
            return all
        case .needsReply:
            return needsReply
        case .replied:
            return replied
        }
    }
}

@MainActor
@Observable
public final class HostReviewsViewModel {
    public private(set) var reviews: [HostReviewItem] = []
    public var selectedFilter: HostReviewsFilter = .all
    public private(set) var replyDrafts: [String: String] = [:]
    public private(set) var replyErrors: [String: String] = [:]
    public private(set) var submittingReviewIDs: Set<String> = []
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    public private(set) var bannerError: String?
    public private(set) var lastErrorCode: String?
    public private(set) var isNetworkError = false
    public private(set) var isUnauthorized = false

    public var filteredReviews: [HostReviewItem] {
        reviews.filter { selectedFilter.matches($0) }
    }

    public var counts: HostReviewsCounts {
        let repliedCount = reviews.count(where: \.hasHostReply)
        return HostReviewsCounts(
            all: reviews.count,
            needsReply: reviews.count - repliedCount,
            replied: repliedCount
        )
    }

    public var canRetry: Bool {
        bannerError != nil
            && lastFailedAction != nil
            && !isLoading
            && submittingReviewIDs.isEmpty
    }

    private enum FailedAction: Equatable {
        case load
        case reply(reviewID: String)
    }

    private let repository: any ReviewRepository
    private let listingID: String?
    private var latestLoadRequestID = 0
    private var activeLoadCount = 0
    private var lastFailedAction: FailedAction?

    public init(
        repository: any ReviewRepository,
        listingID: String? = nil
    ) {
        self.repository = repository
        self.listingID = listingID
    }

    public func resolveMediaURL(path: String?) -> URL? {
        repository.resolveMediaURL(path: path)
    }

    public func clearError() {
        bannerError = nil
        lastErrorCode = nil
        isNetworkError = false
        lastFailedAction = nil
    }

    public func draftText(for reviewID: String) -> String {
        replyDrafts[reviewID] ?? ""
    }

    public func replyError(for reviewID: String) -> String? {
        replyErrors[reviewID]
    }

    public func isSubmittingReply(for reviewID: String) -> Bool {
        submittingReviewIDs.contains(reviewID)
    }

    public func loadInitialIfNeeded() async {
        guard !hasLoaded, !isLoading else {
            return
        }
        await loadReviews()
    }

    public func refresh() async {
        await loadReviews()
    }

    public func updateDraft(reviewID: String, text: String) {
        replyDrafts[reviewID] = text
        replyErrors.removeValue(forKey: reviewID)
    }

    @discardableResult
    public func submitReply(reviewID: String) async -> Bool {
        guard !submittingReviewIDs.contains(reviewID) else {
            return false
        }

        let draft = replyDrafts[reviewID] ?? ""
        switch validateHostReplyInput(draft) {
        case .failure(let error):
            replyErrors[reviewID] = error.fieldErrors["host_reply"] ?? error.userMessage
            return false
        case .success(let payload):
            return await performSubmitReply(reviewID: reviewID, payload: payload)
        }
    }

    public func retry() async {
        guard !isLoading,
            submittingReviewIDs.isEmpty,
            let action = lastFailedAction
        else {
            return
        }

        switch action {
        case .load:
            await loadReviews()
        case .reply(let reviewID):
            // Re-validate current draft so edits made after a network error are respected.
            _ = await submitReply(reviewID: reviewID)
        }
    }

    private func loadReviews() async {
        latestLoadRequestID += 1
        let requestID = latestLoadRequestID

        activeLoadCount += 1
        isLoading = true
        isUnauthorized = false
        bannerError = nil
        lastErrorCode = nil
        isNetworkError = false
        lastFailedAction = nil

        defer {
            activeLoadCount -= 1
            isLoading = activeLoadCount > 0
        }

        do {
            let fetched = try await repository.fetchHostReviews(listingID: listingID)
            guard !Task.isCancelled, latestLoadRequestID == requestID else {
                return
            }

            let sorted = Self.sortReviews(fetched)
            reviews = sorted
            // Drop stale drafts for reviews that now already have a published host reply.
            for item in sorted where item.hasHostReply {
                replyDrafts.removeValue(forKey: item.id)
                replyErrors.removeValue(forKey: item.id)
            }
            hasLoaded = true
            isUnauthorized = false
            bannerError = nil
            lastErrorCode = nil
            isNetworkError = false
            lastFailedAction = nil
        } catch is CancellationError {
            return
        } catch let urlError as URLError where urlError.code == .cancelled {
            return
        } catch let error as ReviewError {
            guard !Task.isCancelled, latestLoadRequestID == requestID else {
                return
            }
            applyLoadError(error)
        } catch {
            guard !Task.isCancelled, latestLoadRequestID == requestID else {
                return
            }
            applyLoadError(.unexpected())
        }
    }

    private func performSubmitReply(
        reviewID: String,
        payload: ReplyToReviewPayload
    ) async -> Bool {
        guard !submittingReviewIDs.contains(reviewID) else {
            return false
        }

        // Invalidate older in-flight list loads so stale data cannot overwrite the new reply.
        latestLoadRequestID += 1
        submittingReviewIDs.insert(reviewID)
        replyErrors.removeValue(forKey: reviewID)
        bannerError = nil
        lastErrorCode = nil
        isNetworkError = false
        lastFailedAction = nil

        defer {
            submittingReviewIDs.remove(reviewID)
        }

        do {
            let response = try await repository.replyToReview(
                reviewID: reviewID,
                payload: payload
            )
            guard !Task.isCancelled else {
                return false
            }

            latestLoadRequestID += 1
            if let index = reviews.firstIndex(where: { $0.id == response.review.id }) {
                let existing = reviews[index]
                reviews[index] = HostReviewItem(
                    id: response.review.id,
                    bookingID: response.review.bookingID,
                    listingID: response.review.listingID,
                    guestID: response.review.guestID,
                    rating: response.review.rating,
                    comment: response.review.comment,
                    hostReply: response.review.hostReply,
                    hostRepliedAt: response.review.hostRepliedAt,
                    createdAt: response.review.createdAt,
                    guest: response.review.guest,
                    listing: existing.listing
                )
            }
            replyDrafts.removeValue(forKey: reviewID)
            replyErrors.removeValue(forKey: reviewID)
            isUnauthorized = false
            bannerError = nil
            lastErrorCode = nil
            isNetworkError = false
            lastFailedAction = nil
            return true
        } catch is CancellationError {
            return false
        } catch let urlError as URLError where urlError.code == .cancelled {
            return false
        } catch let error as ReviewError {
            guard !Task.isCancelled else {
                return false
            }
            applyReplyError(error, reviewID: reviewID)
            return false
        } catch {
            guard !Task.isCancelled else {
                return false
            }
            applyReplyError(.unexpected(), reviewID: reviewID)
            return false
        }
    }

    private func applyLoadError(_ error: ReviewError) {
        lastErrorCode = error.errorCode
        switch error {
        case .unauthorized:
            isUnauthorized = true
            reviews = []
            bannerError = error.userMessage
            isNetworkError = false
            lastFailedAction = nil
        case .forbidden, .notFound, .conflict, .validation:
            bannerError = error.userMessage
            isNetworkError = false
            lastFailedAction = nil
        case .network, .unexpected:
            bannerError = error.userMessage
            isNetworkError = error.isNetworkError
            lastFailedAction = .load
        }
    }

    private func applyReplyError(_ error: ReviewError, reviewID: String) {
        lastErrorCode = error.errorCode
        switch error {
        case .validation(let fieldErrors, _):
            replyErrors[reviewID] = fieldErrors["host_reply"] ?? error.userMessage
            isNetworkError = false
            lastFailedAction = nil
        case .unauthorized:
            isUnauthorized = true
            bannerError = error.userMessage
            isNetworkError = false
            lastFailedAction = nil
        case .forbidden, .notFound, .conflict:
            bannerError = error.userMessage
            isNetworkError = false
            lastFailedAction = nil
        case .network, .unexpected:
            bannerError = error.userMessage
            isNetworkError = error.isNetworkError
            lastFailedAction = .reply(reviewID: reviewID)
        }
    }

    // Match backend ordering: created_at DESC, id DESC.
    private static func sortReviews(_ items: [HostReviewItem]) -> [HostReviewItem] {
        var uniqueByID: [String: HostReviewItem] = [:]
        for item in items {
            uniqueByID[item.id] = item
        }
        return uniqueByID.values.sorted { lhs, rhs in
            let createdOrder = compareIsoTimestampsAscending(rhs.createdAt, lhs.createdAt)
            if createdOrder != .orderedSame {
                return createdOrder == .orderedAscending
            }
            return rhs.id < lhs.id
        }
    }
}
