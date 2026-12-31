import Foundation
import Observation

@MainActor
@Observable
public final class BookingReviewViewModel {
    public let bookingID: String
    public private(set) var submittedReview: ReviewItem?
    public var selectedRating: Int = ReviewConstraints.maxRating {
        didSet {
            if selectedRating != oldValue {
                ratingError = nil
            }
        }
    }
    public var commentDraft = "" {
        didSet {
            if commentDraft != oldValue {
                commentError = nil
            }
        }
    }
    public private(set) var ratingError: String?
    public private(set) var commentError: String?
    public private(set) var isSubmitting = false
    public private(set) var bannerError: String?
    public private(set) var lastErrorCode: String?
    public private(set) var isNetworkError = false
    public private(set) var isUnauthorized = false

    public var hasSubmittedReview: Bool { submittedReview != nil }

    public var isReviewAlreadyExistsConflict: Bool {
        lastErrorCode == "REVIEW_ALREADY_EXISTS"
    }

    public var trimmedCommentLength: Int {
        commentDraft.trimmingCharacters(in: .whitespacesAndNewlines).unicodeScalars.count
    }

    public var canRetry: Bool {
        bannerError != nil
            && hasRetryableSubmitFailure
            && !isSubmitting
            && submittedReview == nil
    }

    private let repository: any ReviewRepository
    private let onReviewCreated: (@MainActor (ReviewItem, ListingRatingSummary) -> Void)?
    private var hasRetryableSubmitFailure = false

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
        lastErrorCode = nil
        isNetworkError = false
        hasRetryableSubmitFailure = false
    }

    public func syncSubmittedReview(_ review: ReviewItem?) {
        if let review {
            submittedReview = review
            ratingError = nil
            commentError = nil
            bannerError = nil
            lastErrorCode = nil
            isNetworkError = false
            hasRetryableSubmitFailure = false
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
            hasRetryableSubmitFailure
        else {
            return false
        }
        // Re-validate current inputs so edits made after a network error are not discarded.
        return await submitReview()
    }

    private func performSubmit(_ payload: CreateBookingReviewPayload) async -> Bool {
        isSubmitting = true
        ratingError = nil
        commentError = nil
        bannerError = nil
        lastErrorCode = nil
        isNetworkError = false
        isUnauthorized = false
        hasRetryableSubmitFailure = false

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
            lastErrorCode = nil
            isNetworkError = false
            isUnauthorized = false
            hasRetryableSubmitFailure = false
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
            applySubmitError(error)
            return false
        } catch {
            guard !Task.isCancelled else {
                return false
            }
            applySubmitError(.unexpected())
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
        lastErrorCode = error.errorCode
        isNetworkError = false
        hasRetryableSubmitFailure = false
    }

    private func applySubmitError(_ error: ReviewError) {
        lastErrorCode = error.errorCode
        switch error {
        case .validation:
            applyValidationError(error)
        case .unauthorized:
            isUnauthorized = true
            bannerError = error.userMessage
            isNetworkError = false
            hasRetryableSubmitFailure = false
        case .forbidden, .notFound, .conflict:
            bannerError = error.userMessage
            isNetworkError = false
            hasRetryableSubmitFailure = false
        case .network, .unexpected:
            bannerError = error.userMessage
            isNetworkError = error.isNetworkError
            hasRetryableSubmitFailure = true
        }
    }
}
