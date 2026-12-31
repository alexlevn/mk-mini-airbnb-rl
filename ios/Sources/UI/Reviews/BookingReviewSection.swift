import Foundation
import MiniAirbnbCore
import SwiftUI

struct SubmittedBookingReviewDisplay: Equatable {
    let rating: Int
    let comment: String
    let createdAtLabel: String
    let hostReply: String?
    let hostRepliedAtLabel: String?

    init(
        rating: Int,
        comment: String,
        createdAtLabel: String,
        hostReply: String? = nil,
        hostRepliedAtLabel: String? = nil
    ) {
        self.rating = rating
        self.comment = comment
        self.createdAtLabel = createdAtLabel
        self.hostReply = hostReply
        self.hostRepliedAtLabel = hostRepliedAtLabel
    }

    init(review: ReviewItem) {
        self.rating = review.rating
        self.comment = review.comment
        self.createdAtLabel =
            BookingReviewDateFormatter.format(review.createdAt) ?? review.createdAt
        let trimmedReply = review.hostReply?.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedReply = (trimmedReply?.isEmpty == false) ? trimmedReply : nil
        self.hostReply = normalizedReply
        self.hostRepliedAtLabel =
            normalizedReply == nil
            ? nil
            : review.hostRepliedAt.flatMap(BookingReviewDateFormatter.format)
    }
}

struct BookingReviewSectionState: Equatable {
    let submittedReview: SubmittedBookingReviewDisplay?
    let selectedRating: Int
    let trimmedCommentLength: Int
    let ratingError: String?
    let commentError: String?
    let bannerError: String?
    let isNetworkError: Bool
    let canRetry: Bool
    let isSubmitting: Bool
    let justSubmitted: Bool

    init(
        submittedReview: SubmittedBookingReviewDisplay? = nil,
        selectedRating: Int = ReviewConstraints.maxRating,
        trimmedCommentLength: Int = 0,
        ratingError: String? = nil,
        commentError: String? = nil,
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false,
        isSubmitting: Bool = false,
        justSubmitted: Bool = false
    ) {
        self.submittedReview = submittedReview
        self.selectedRating = selectedRating
        self.trimmedCommentLength = trimmedCommentLength
        self.ratingError = ratingError
        self.commentError = commentError
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
        self.isSubmitting = isSubmitting
        self.justSubmitted = justSubmitted
    }
}

struct BookingReviewSection: View {
    let state: BookingReviewSectionState
    @Binding var commentDraft: String
    let onSelectRating: (Int) -> Void
    let onSubmitReview: () -> Void
    let onRetry: () -> Void

    @FocusState private var isCommentFocused: Bool

    var body: some View {
        Group {
            if let submittedReview = state.submittedReview {
                BookingReviewPublishedCard(
                    review: submittedReview,
                    justSubmitted: state.justSubmitted
                )
            } else {
                BookingReviewComposerCard(
                    state: state,
                    commentDraft: $commentDraft,
                    isCommentFocused: $isCommentFocused,
                    onSelectRating: onSelectRating,
                    onSubmitReview: {
                        isCommentFocused = false
                        onSubmitReview()
                    },
                    onRetry: {
                        isCommentFocused = false
                        onRetry()
                    }
                )
            }
        }
        .onChange(of: state.submittedReview != nil) { _, hasSubmitted in
            if hasSubmitted {
                isCommentFocused = false
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                if isCommentFocused {
                    Spacer()
                    Button("Done") {
                        isCommentFocused = false
                    }
                }
            }
        }
    }
}

// MARK: - Review Composer

private struct BookingReviewComposerCard: View {
    let state: BookingReviewSectionState
    @Binding var commentDraft: String
    let isCommentFocused: FocusState<Bool>.Binding
    let onSelectRating: (Int) -> Void
    let onSubmitReview: () -> Void
    let onRetry: () -> Void

    var body: some View {
        AuthCard {
            BookingReviewComposerHeader()

            if let bannerError = state.bannerError {
                AuthErrorBanner(
                    message: bannerError,
                    isNetworkError: state.isNetworkError,
                    showRetry: state.isNetworkError || state.canRetry,
                    isRetrying: state.isSubmitting,
                    onRetry: onRetry
                )
            }

            BookingReviewStarPicker(
                selectedRating: state.selectedRating,
                ratingError: state.ratingError,
                isDisabled: state.isSubmitting,
                onSelectRating: onSelectRating
            )

            Divider()

            BookingReviewCommentField(
                commentDraft: $commentDraft,
                trimmedCommentLength: state.trimmedCommentLength,
                commentError: state.commentError,
                isSubmitting: state.isSubmitting,
                isCommentFocused: isCommentFocused
            )

            Button(action: onSubmitReview) {
                HStack(spacing: 8) {
                    if state.isSubmitting {
                        ProgressView()
                            .controlSize(.small)
                            .accessibilityHidden(true)
                    }
                    Text(state.isSubmitting ? "Submitting review..." : "Submit review")
                        .font(AppTheme.Fonts.buttonLabel)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .tint(AppTheme.Colors.accent)
            .disabled(state.isSubmitting)
        }
    }
}

private struct BookingReviewComposerHeader: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Post-stay review")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.accent)

            Text("Leave a review")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityAddTraits(.isHeader)

            Text("Share how your stay went to help future guests and your host.")
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct BookingReviewCommentField: View {
    @Binding var commentDraft: String
    let trimmedCommentLength: Int
    let commentError: String?
    let isSubmitting: Bool
    let isCommentFocused: FocusState<Bool>.Binding

    private var maxLength: Int {
        ReviewConstraints.maxCommentLength
    }

    private var isOverLimit: Bool {
        trimmedCommentLength > maxLength
    }

    private var editorBorderColor: Color {
        if commentError != nil || isOverLimit {
            return AppTheme.Colors.dangerForeground
        }
        return isCommentFocused.wrappedValue ? AppTheme.Colors.accent : AppTheme.Colors.border
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Your review")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Spacer(minLength: 8)

                Text("\(trimmedCommentLength) / \(maxLength)")
                    .font(AppTheme.Fonts.metricLabel)
                    .monospacedDigit()
                    .foregroundStyle(
                        isOverLimit
                            ? AppTheme.Colors.dangerForeground
                            : AppTheme.Colors.secondaryText
                    )
                    .accessibilityLabel("\(trimmedCommentLength) of \(maxLength) characters")
            }

            ZStack(alignment: .topLeading) {
                if commentDraft.isEmpty {
                    Text(
                        "Tell future guests what stood out about the space, cleanliness, communication, and location..."
                    )
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 14)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                }

                TextEditor(text: $commentDraft)
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .scrollContentBackground(.hidden)
                    .focused(isCommentFocused)
                    .disabled(isSubmitting)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 6)
                    .frame(minHeight: 112)
                    .accessibilityLabel("Review comment")
                    .accessibilityHint(
                        "Enter between \(ReviewConstraints.minCommentLength) and \(maxLength) characters"
                    )
            }
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(
                AppTheme.Shapes.subtlePanel.stroke(
                    editorBorderColor,
                    lineWidth: (isCommentFocused.wrappedValue || commentError != nil)
                        ? 1.25 : 0.5
                )
            )

            if let commentError {
                BookingReviewInlineError(message: commentError)
            }

            Text(
                "Minimum \(ReviewConstraints.minCommentLength) characters. Reviews can be submitted once after a completed stay."
            )
            .font(AppTheme.Fonts.metricLabel)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct BookingReviewStarPicker: View {
    let selectedRating: Int
    let ratingError: String?
    let isDisabled: Bool
    let onSelectRating: (Int) -> Void

    private var ratingSummaryLabel: String {
        "\(selectedRating) \(selectedRating == 1 ? "star" : "stars")"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("Overall rating")
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.primaryText)

                    Spacer(minLength: 8)

                    Text(ratingSummaryLabel)
                        .font(AppTheme.Fonts.metricValue)
                        .foregroundStyle(AppTheme.Colors.warningForeground)
                }

                VStack(alignment: .leading, spacing: 2) {
                    Text("Overall rating")
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.primaryText)

                    Text(ratingSummaryLabel)
                        .font(AppTheme.Fonts.metricValue)
                        .foregroundStyle(AppTheme.Colors.warningForeground)
                }
            }

            HStack(spacing: 4) {
                ForEach(ReviewConstraints.minRating...ReviewConstraints.maxRating, id: \.self) {
                    star in
                    let isFilled = star <= selectedRating
                    let isSelected = star == selectedRating

                    Button {
                        onSelectRating(star)
                    } label: {
                        Image(systemName: isFilled ? "star.fill" : "star")
                            .font(AppTheme.Fonts.cardTitle)
                            .foregroundStyle(
                                isFilled
                                    ? AppTheme.Colors.warningForeground
                                    : AppTheme.Colors.border
                            )
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(isDisabled)
                    .accessibilityLabel("\(star) \(star == 1 ? "star" : "stars")")
                    .accessibilityValue(isSelected ? "Selected" : "Not selected")
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                }

                Spacer(minLength: 0)
            }

            if let ratingError {
                BookingReviewInlineError(message: ratingError)
            }
        }
    }
}

private struct BookingReviewInlineError: View {
    let message: String

    var body: some View {
        Label {
            Text(message)
                .font(AppTheme.Fonts.metricLabel)
                .fixedSize(horizontal: false, vertical: true)
        } icon: {
            Image(systemName: "exclamationmark.circle.fill")
                .font(AppTheme.Fonts.metricLabel)
                .accessibilityHidden(true)
        }
        .foregroundStyle(AppTheme.Colors.dangerForeground)
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Published Review Card

private struct BookingReviewPublishedCard: View {
    let review: SubmittedBookingReviewDisplay
    let justSubmitted: Bool

    var body: some View {
        AuthCard {
            if justSubmitted {
                AuthInfoBanner(message: "Thank you! Your review has been published.")
            }

            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 10) {
                    headingBlock
                    Spacer(minLength: 8)
                    BookingReviewStarRatingBadge(rating: review.rating)
                }

                VStack(alignment: .leading, spacing: 8) {
                    headingBlock
                    BookingReviewStarRatingBadge(rating: review.rating)
                }
            }

            Text(review.comment)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .fixedSize(horizontal: false, vertical: true)

            if let hostReply = review.hostReply {
                BookingReviewHostResponsePanel(
                    replyText: hostReply,
                    repliedAtLabel: review.hostRepliedAtLabel
                )
            }
        }
    }

    private var headingBlock: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Your review")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .accessibilityAddTraits(.isHeader)

            Text("Published \(review.createdAtLabel)")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
    }
}

private struct BookingReviewStarRatingBadge: View {
    let rating: Int

    var body: some View {
        HStack(spacing: 3) {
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
                .padding(.leading, 3)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.badge)
        .overlay(AppTheme.Shapes.badge.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Rated \(rating) out of 5 stars")
    }
}

private struct BookingReviewHostResponsePanel: View {
    let replyText: String
    let repliedAtLabel: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    headingLabel
                    Spacer(minLength: 8)
                    if let repliedAtLabel {
                        repliedDateText(repliedAtLabel)
                    }
                }

                VStack(alignment: .leading, spacing: 4) {
                    headingLabel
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

    private var headingLabel: some View {
        Label {
            Text("Host response")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.accent)
        } icon: {
            Image(systemName: "arrowshape.turn.up.left.fill")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.accent)
                .accessibilityHidden(true)
        }
    }

    private func repliedDateText(_ label: String) -> some View {
        Text(label)
            .font(AppTheme.Fonts.metricLabel)
            .foregroundStyle(AppTheme.Colors.secondaryText)
    }
}

// MARK: - Date Formatting

private enum BookingReviewDateFormatter {
    private static let fractionalIso = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
    private static let standardIso = Date.ISO8601FormatStyle()
    private static let displayFormat: Date.FormatStyle = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return Date.FormatStyle(
            date: .abbreviated,
            time: .omitted,
            locale: Locale(identifier: "en_US"),
            calendar: calendar,
            timeZone: .gmt
        )
    }()

    static func format(_ rawTimestamp: String) -> String? {
        let trimmed = rawTimestamp.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return nil
        }

        if let dateOnly = formatIsoDate(trimmed) {
            return dateOnly
        }

        guard
            let parsedDate = (try? fractionalIso.parse(trimmed))
                ?? (try? standardIso.parse(trimmed))
        else {
            return nil
        }

        return parsedDate.formatted(displayFormat)
    }
}

// MARK: - Previews

private enum BookingReviewPreviewData {
    static let sampleReviewWithReply = ReviewItem(
        id: "rev-preview-1",
        bookingID: "bkg-preview-completed-1",
        listingID: "lst-preview-1",
        guestID: "usr-guest-1",
        rating: 5,
        comment:
            "Bright, spotless loft with seamless self check-in and walkable neighborhood cafes. Would happily stay again.",
        hostReply:
            "Thank you for being a wonderful guest! We hope to welcome you back on your next visit.",
        hostRepliedAt: "2027-06-16T11:20:00.000Z",
        createdAt: "2027-06-15T16:45:00.000Z",
        guest: ReviewAuthor(
            id: "usr-guest-1",
            fullName: "Alex Morgan",
            avatarURL: nil
        )
    )

    static let sampleReviewWithoutReply = ReviewItem(
        id: "rev-preview-2",
        bookingID: "bkg-preview-completed-2",
        listingID: "lst-preview-2",
        guestID: "usr-guest-1",
        rating: 4,
        comment:
            "Quiet cabin with everything we needed for a relaxing weekend in the mountains.",
        hostReply: nil,
        hostRepliedAt: nil,
        createdAt: "2027-06-18T09:10:00.000Z",
        guest: ReviewAuthor(
            id: "usr-guest-1",
            fullName: "Alex Morgan",
            avatarURL: nil
        )
    )
}

#Preview("Booking Review Form - Light") {
    ScrollView {
        BookingReviewSection(
            state: BookingReviewSectionState(
                selectedRating: 5,
                trimmedCommentLength: 44
            ),
            commentDraft: .constant("Quiet neighborhood and seamless check-in!"),
            onSelectRating: { _ in },
            onSubmitReview: {},
            onRetry: {}
        )
        .padding(16)
    }
    .background(AppTheme.Colors.background)
    .preferredColorScheme(.light)
}

#Preview("Booking Review Form Error - Dark") {
    ScrollView {
        BookingReviewSection(
            state: BookingReviewSectionState(
                selectedRating: 4,
                trimmedCommentLength: 5,
                commentError: "Review comment must be at least 10 characters.",
                bannerError:
                    "Could not reach the local Mini-airbnb API. Check that the server is running and try again.",
                isNetworkError: true,
                canRetry: true
            ),
            commentDraft: .constant("Great"),
            onSelectRating: { _ in },
            onSubmitReview: {},
            onRetry: {}
        )
        .padding(16)
    }
    .background(AppTheme.Colors.background)
    .preferredColorScheme(.dark)
}

#Preview("Booking Review Submitted - Light") {
    ScrollView {
        BookingReviewSection(
            state: BookingReviewSectionState(
                submittedReview: SubmittedBookingReviewDisplay(
                    review: BookingReviewPreviewData.sampleReviewWithReply
                )
            ),
            commentDraft: .constant(""),
            onSelectRating: { _ in },
            onSubmitReview: {},
            onRetry: {}
        )
        .padding(16)
    }
    .background(AppTheme.Colors.background)
    .preferredColorScheme(.light)
}

#Preview("Booking Review Submitted - Dark") {
    ScrollView {
        BookingReviewSection(
            state: BookingReviewSectionState(
                submittedReview: SubmittedBookingReviewDisplay(
                    review: BookingReviewPreviewData.sampleReviewWithoutReply
                ),
                justSubmitted: true
            ),
            commentDraft: .constant(""),
            onSelectRating: { _ in },
            onSubmitReview: {},
            onRetry: {}
        )
        .padding(16)
    }
    .background(AppTheme.Colors.background)
    .preferredColorScheme(.dark)
}
