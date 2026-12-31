import Foundation
import Observation

@MainActor
@Observable
public final class BookingReviewViewModel {
    public let bookingID: String
    public private(set) var submittedReview: ReviewItem?
    public var selectedRating: Int = ReviewConstraints.maxRating
    public var commentDraft = ""
    public private(set) var ratingError: String?
    public private(set) var commentError: String?
    public private(set) var isSubmitting = false
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false
    public private(set) var isUnauthorized = false

    public var hasSubmittedReview: Bool { submittedReview != nil }

    public var trimmedCommentLength: Int {
        commentDraft.trimmingCharacters(in: .whitespacesAndNewlines).unicodeScalars.count
    }

    public var canRetry: Bool {
        bannerError != nil
            && lastFailedPayload != nil
            && !isSubmitting
            && submittedReview == nil
    }

    private let repository: any ReviewRepository
    private let onReviewCreated: (@MainActor (ReviewItem, ListingRatingSummary) -> Void)?
    private var lastFailedPayload: CreateBookingReviewPayload?

    public init(
        bookingID: String,
        initialReview: ReviewItem? = nil,
        repository: any ReviewRepository,
        onReviewCreated: (@MainActor (ReviewItem, ListingRatingSummary) -> Void)? = nil
    ) {
        self.bookingID = bookingID
        self.submittedReview = initialReview
        self.repository = repository
        self.onReviewCreated = onReviewCreated
    }

    public func selectRating(_ rating: Int) {
        selectedRating = rating
        ratingError = nil
    }

    public func updateCommentDraft(_ text: String) {
        commentDraft = text
        commentError = nil
    }

    public func clearError() {
        ratingError = nil
        commentError = nil
        bannerError = nil
        isNetworkError = false
        lastFailedPayload = nil
    }

    public func syncSubmittedReview(_ review: ReviewItem?) {
        if let review {
            submittedReview = review
            ratingError = nil
            commentError = nil
            bannerError = nil
            isNetworkError = false
            lastFailedPayload = nil
        }
    }

    @discardableResult
    public func submitReview() async -> Bool {
        guard !isSubmitting, submittedReview == nil else {
            return false
        }

        switch validateReviewInput(rating: selectedRating, comment: commentDraft) {
        case .failure(let error):
            applyValidationError(error)
            return false
        case .success(let payload):
            return await performSubmit(payload)
        }
    }

    @discardableResult
    public func retry() async -> Bool {
        guard !isSubmitting,
            submittedReview == nil,
            let payload = lastFailedPayload
        else {
            return false
        }
        return await performSubmit(payload)
    }

    private func performSubmit(_ payload: CreateBookingReviewPayload) async -> Bool {
        isSubmitting = true
        ratingError = nil
        commentError = nil
        bannerError = nil
        isNetworkError = false
        isUnauthorized = false
        lastFailedPayload = nil

        defer {
            isSubmitting = false
        }

        do {
            let response = try await repository.createBookingReview(
                bookingID: bookingID,
                payload: payload
            )
            guard !Task.isCancelled else {
                return false
            }

            submittedReview = response.review
            commentDraft = ""
            ratingError = nil
            commentError = nil
            bannerError = nil
            isNetworkError = false
            isUnauthorized = false
            lastFailedPayload = nil
            onReviewCreated?(response.review, response.listingRating)
            return true
        } catch is CancellationError {
            return false
        } catch let urlError as URLError where urlError.code == .cancelled {
            return false
        } catch let error as ReviewError {
            guard !Task.isCancelled else {
                return false
            }
            applySubmitError(error, payload: payload)
            return false
        } catch {
            guard !Task.isCancelled else {
                return false
            }
            applySubmitError(.unexpected(), payload: payload)
            return false
        }
    }

    private func applyValidationError(_ error: ReviewError) {
        let fields = error.fieldErrors
        ratingError = fields["rating"]
        commentError = fields["comment"]
        if ratingError == nil && commentError == nil {
            bannerError = error.userMessage
        } else {
            bannerError = nil
        }
        isNetworkError = false
        lastFailedPayload = nil
    }

    private func applySubmitError(
        _ error: ReviewError,
        payload: CreateBookingReviewPayload
    ) {
        switch error {
        case .validation:
            applyValidationError(error)
        case .unauthorized:
            isUnauthorized = true
            bannerError = error.userMessage
            isNetworkError = false
            lastFailedPayload = nil
        case .forbidden, .notFound, .conflict:
            bannerError = error.userMessage
            isNetworkError = false
            lastFailedPayload = nil
        case .network, .unexpected:
            bannerError = error.userMessage
            isNetworkError = error.isNetworkError
            lastFailedPayload = payload
        }
    }
}
