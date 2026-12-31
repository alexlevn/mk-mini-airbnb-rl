import Foundation
import MiniAirbnbCore
import SwiftUI

struct ListingReviewsSection: View {
    let avgRating: Double?
    let reviewCount: Int
    let reviews: [ReviewItem]
    let canHostReply: Bool
    let resolveAvatarURL: (String?) -> URL?
    let onSubmitHostReply: ((String, String) async throws -> Void)?
    let onReplyConflict: (() -> Void)?

    @State private var expandedReplyReviewIDs: Set<String>
    @State private var replyDrafts: [String: String] = [:]
    @State private var validationErrors: [String: String] = [:]
    @State private var submitErrors: [String: InlineReplySubmitError] = [:]
    @State private var pendingSubmission: PendingHostReplySubmission?
    @State private var nextSubmissionID = 0
    @FocusState private var focusedReviewID: String?

    init(
        avgRating: Double?,
        reviewCount: Int,
        reviews: [ReviewItem],
        canHostReply: Bool,
        resolveAvatarURL: @escaping (String?) -> URL? = { _ in nil },
        onSubmitHostReply: ((String, String) async throws -> Void)? = nil,
        onReplyConflict: (() -> Void)? = nil,
        initiallyExpandedReviewIDs: Set<String> = []
    ) {
        self.avgRating = avgRating
        self.reviewCount = reviewCount
        self.reviews = reviews
        self.canHostReply = canHostReply
        self.resolveAvatarURL = resolveAvatarURL
        self.onSubmitHostReply = onSubmitHostReply
        self.onReplyConflict = onReplyConflict
        _expandedReplyReviewIDs = State(initialValue: initiallyExpandedReviewIDs)
    }

    private var isAnySubmissionInFlight: Bool {
        pendingSubmission != nil
    }

    var body: some View {
        AuthCard {
            ListingReviewsHeader(
                avgRating: avgRating,
                reviewCount: reviewCount,
                loadedReviewCount: reviews.count
            )

            Divider()

            if reviews.isEmpty {
                ListingReviewsEmptyState()
            } else {
                LazyVStack(alignment: .leading, spacing: 12) {
                    ForEach(reviews) { review in
                        ListingReviewCard(
                            review: review,
                            avatarURL: resolveAvatarURL(review.guest.avatarURL),
                            canHostReply: canHostReply && onSubmitHostReply != nil,
                            isComposerExpanded: expandedReplyReviewIDs.contains(review.id),
                            replyDraft: replyDrafts[review.id] ?? "",
                            validationError: validationErrors[review.id],
                            submitError: submitErrors[review.id],
                            isSubmittingThisReview: pendingSubmission?.reviewID == review.id,
                            isAnySubmissionInFlight: isAnySubmissionInFlight,
                            focusedReviewID: $focusedReviewID,
                            onOpenComposer: { openComposer(for: review.id) },
                            onCancelComposer: { closeComposer(for: review.id) },
                            onUpdateDraft: { text in updateDraft(for: review.id, text: text) },
                            onSubmitReply: { enqueueReplySubmission(for: review.id) }
                        )
                    }
                }
            }
        }
        .task(id: pendingSubmission) {
            guard let submission = pendingSubmission else {
                return
            }
            defer {
                if pendingSubmission == submission {
                    pendingSubmission = nil
                }
            }
            await executeReplySubmission(submission)
        }
        .onChange(of: reviews) { _, updatedReviews in
            // Drop stale drafts, errors, and focus for reviews that now have a reply or left the list.
            let activeUnrepliedIDs = Set(
                updatedReviews.filter { !$0.hasHostReply }.map(\.id)
            )
            expandedReplyReviewIDs.formIntersection(activeUnrepliedIDs)
            replyDrafts = replyDrafts.filter { activeUnrepliedIDs.contains($0.key) }
            validationErrors = validationErrors.filter { activeUnrepliedIDs.contains($0.key) }
            submitErrors = submitErrors.filter { activeUnrepliedIDs.contains($0.key) }
            if let focusedID = focusedReviewID, !activeUnrepliedIDs.contains(focusedID) {
                focusedReviewID = nil
            }
        }
    }

    private func openComposer(for reviewID: String) {
        expandedReplyReviewIDs.insert(reviewID)
        submitErrors.removeValue(forKey: reviewID)
    }

    private func closeComposer(for reviewID: String) {
        guard pendingSubmission?.reviewID != reviewID else {
            return
        }
        expandedReplyReviewIDs.remove(reviewID)
        validationErrors.removeValue(forKey: reviewID)
        submitErrors.removeValue(forKey: reviewID)
        if focusedReviewID == reviewID {
            focusedReviewID = nil
        }
    }

    private func updateDraft(for reviewID: String, text: String) {
        replyDrafts[reviewID] = text
        validationErrors.removeValue(forKey: reviewID)
        submitErrors.removeValue(forKey: reviewID)
    }

    private func enqueueReplySubmission(for reviewID: String) {
        guard pendingSubmission == nil, onSubmitHostReply != nil else {
            return
        }

        let rawDraft = replyDrafts[reviewID] ?? ""
        switch validateHostReplyInput(rawDraft) {
        case .failure(let error):
            validationErrors[reviewID] = error.fieldErrors["host_reply"] ?? error.userMessage
            submitErrors.removeValue(forKey: reviewID)
        case .success(let payload):
            if focusedReviewID == reviewID {
                focusedReviewID = nil
            }
            validationErrors.removeValue(forKey: reviewID)
            submitErrors.removeValue(forKey: reviewID)
            nextSubmissionID += 1
            pendingSubmission = PendingHostReplySubmission(
                id: nextSubmissionID,
                reviewID: reviewID,
                replyText: payload.hostReply
            )
        }
    }

    private func executeReplySubmission(_ submission: PendingHostReplySubmission) async {
        guard let onSubmitHostReply else {
            return
        }

        do {
            try await onSubmitHostReply(submission.reviewID, submission.replyText)
            guard !Task.isCancelled else {
                return
            }
            expandedReplyReviewIDs.remove(submission.reviewID)
            replyDrafts.removeValue(forKey: submission.reviewID)
            validationErrors.removeValue(forKey: submission.reviewID)
            submitErrors.removeValue(forKey: submission.reviewID)
        } catch is CancellationError {
            return
        } catch let urlError as URLError where urlError.code == .cancelled {
            return
        } catch let error as ReviewError {
            guard !Task.isCancelled else {
                return
            }
            applySubmitError(error, for: submission.reviewID)
        } catch {
            guard !Task.isCancelled else {
                return
            }
            applySubmitError(.unexpected(), for: submission.reviewID)
        }
    }

    private func applySubmitError(_ error: ReviewError, for reviewID: String) {
        switch error {
        case .validation(let fieldErrors, _):
            validationErrors[reviewID] = fieldErrors["host_reply"] ?? error.userMessage
            submitErrors.removeValue(forKey: reviewID)
        case .conflict:
            validationErrors.removeValue(forKey: reviewID)
            submitErrors[reviewID] = InlineReplySubmitError(
                message: error.userMessage,
                isNetworkError: false,
                isRetryable: false
            )
            // Refresh listing detail when another tab or device already posted the one-time reply.
            onReplyConflict?()
        case .unauthorized, .forbidden, .notFound:
            validationErrors.removeValue(forKey: reviewID)
            submitErrors[reviewID] = InlineReplySubmitError(
                message: error.userMessage,
                isNetworkError: false,
                isRetryable: false
            )
        case .network, .unexpected:
            validationErrors.removeValue(forKey: reviewID)
            submitErrors[reviewID] = InlineReplySubmitError(
                message: error.userMessage,
                isNetworkError: error.isNetworkError,
                isRetryable: true
            )
        }
    }
}

private struct PendingHostReplySubmission: Equatable {
    let id: Int
    let reviewID: String
    let replyText: String
}

private struct InlineReplySubmitError: Equatable {
    let message: String
    let isNetworkError: Bool
    let isRetryable: Bool
}

// MARK: - Section Header & Empty State

private struct ListingReviewsHeader: View {
    let avgRating: Double?
    let reviewCount: Int
    let loadedReviewCount: Int

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                titleBlock
                Spacer(minLength: 8)
                subtitleLabel
            }

            VStack(alignment: .leading, spacing: 4) {
                titleBlock
                subtitleLabel
            }
        }
    }

    private var titleBlock: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Guest reviews")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.accent)
                .accessibilityAddTraits(.isHeader)

            HStack(spacing: 6) {
                Image(systemName: hasRatingSummary ? "star.fill" : "sparkles")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(
                        hasRatingSummary
                            ? AppTheme.Colors.warningForeground
                            : AppTheme.Colors.accent
                    )
                    .accessibilityHidden(true)

                Text(summaryTitle)
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var subtitleLabel: some View {
        Text(subtitleText)
            .font(AppTheme.Fonts.metricLabel)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var effectiveReviewCount: Int {
        max(reviewCount, loadedReviewCount)
    }

    private var hasRatingSummary: Bool {
        avgRating != nil && effectiveReviewCount > 0
    }

    private var summaryTitle: String {
        if let avgRating, effectiveReviewCount > 0 {
            let formatted = avgRating.formatted(
                .number
                    .locale(Locale(identifier: "en_US"))
                    .precision(.fractionLength(1))
            )
            let unit = effectiveReviewCount == 1 ? "review" : "reviews"
            return "\(formatted) · \(effectiveReviewCount) \(unit)"
        }
        if loadedReviewCount > 0 {
            let unit = loadedReviewCount == 1 ? "review" : "reviews"
            return "\(loadedReviewCount) \(unit)"
        }
        return "New stay"
    }

    private var subtitleText: String {
        if effectiveReviewCount > 0 {
            let unit = effectiveReviewCount == 1 ? "completed stay" : "completed stays"
            return "Based on \(effectiveReviewCount) \(unit)"
        }
        return "No guest reviews yet"
    }
}

private struct ListingReviewsEmptyState: View {
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "text.bubble")
                .foregroundStyle(AppTheme.Colors.accent)
                .accessibilityHidden(true)

            Text(
                "No guest reviews yet. Guests can leave a rating and review after completing a stay."
            )
            .font(AppTheme.Fonts.subheadline)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Review Card

private struct ListingReviewCard: View {
    let review: ReviewItem
    let avatarURL: URL?
    let canHostReply: Bool
    let isComposerExpanded: Bool
    let replyDraft: String
    let validationError: String?
    let submitError: InlineReplySubmitError?
    let isSubmittingThisReview: Bool
    let isAnySubmissionInFlight: Bool
    let focusedReviewID: FocusState<String?>.Binding
    let onOpenComposer: () -> Void
    let onCancelComposer: () -> Void
    let onUpdateDraft: (String) -> Void
    let onSubmitReply: () -> Void

    private var createdAtLabel: String {
        ListingReviewDateFormatter.format(review.createdAt) ?? review.createdAt
    }

    private var hostRepliedAtLabel: String? {
        review.hostRepliedAt.flatMap(ListingReviewDateFormatter.format)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 10) {
                    guestIdentity
                    Spacer(minLength: 8)
                    ListingReviewStarRatingRow(rating: review.rating)
                }

                VStack(alignment: .leading, spacing: 8) {
                    guestIdentity
                    ListingReviewStarRatingRow(rating: review.rating)
                }
            }

            Text(review.comment)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .fixedSize(horizontal: false, vertical: true)

            if review.hasHostReply, let hostReply = review.hostReply {
                ListingReviewHostResponseBox(
                    replyText: hostReply,
                    repliedAtLabel: hostRepliedAtLabel
                )
            } else if canHostReply {
                hostReplyActionArea
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
        .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
    }

    private var guestIdentity: some View {
        HStack(spacing: 10) {
            UserAvatarView(
                fullName: review.guest.fullName,
                avatarURL: avatarURL,
                size: 36
            )

            VStack(alignment: .leading, spacing: 2) {
                Text(review.guest.fullName)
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

    @ViewBuilder
    private var hostReplyActionArea: some View {
        Divider()

        if !isComposerExpanded {
            Button(action: onOpenComposer) {
                Label {
                    Text("Reply to review")
                        .font(AppTheme.Fonts.buttonLabel)
                } icon: {
                    Image(systemName: "arrowshape.turn.up.left")
                        .accessibilityHidden(true)
                }
                .frame(minHeight: 44)
                .padding(.horizontal, 12)
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
            .disabled(isAnySubmissionInFlight)
        } else {
            ListingReviewInlineReplyComposer(
                reviewID: review.id,
                replyDraft: replyDraft,
                validationError: validationError,
                submitError: submitError,
                isSubmittingThisReview: isSubmittingThisReview,
                isAnySubmissionInFlight: isAnySubmissionInFlight,
                focusedReviewID: focusedReviewID,
                onUpdateDraft: onUpdateDraft,
                onSubmit: onSubmitReply,
                onCancel: onCancelComposer
            )
        }
    }
}

private struct ListingReviewStarRatingRow: View {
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
        .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.badge)
        .overlay(AppTheme.Shapes.badge.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Rated \(rating) out of 5 stars")
    }
}

private struct ListingReviewHostResponseBox: View {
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
        .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.subtlePanel)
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

// MARK: - Inline Host Reply Composer

private struct ListingReviewInlineReplyComposer: View {
    let reviewID: String
    let replyDraft: String
    let validationError: String?
    let submitError: InlineReplySubmitError?
    let isSubmittingThisReview: Bool
    let isAnySubmissionInFlight: Bool
    let focusedReviewID: FocusState<String?>.Binding
    let onUpdateDraft: (String) -> Void
    let onSubmit: () -> Void
    let onCancel: () -> Void

    private var trimmedScalarCount: Int {
        replyDraft.trimmingCharacters(in: .whitespacesAndNewlines).unicodeScalars.count
    }

    private var maxLength: Int {
        ReviewConstraints.maxHostReplyLength
    }

    private var isOverLimit: Bool {
        trimmedScalarCount > maxLength
    }

    private var effectiveValidationError: String? {
        if replyDraft.unicodeScalars.contains("\0") {
            return "Reply contains invalid characters."
        }
        if isOverLimit {
            return "Reply must be at most \(maxLength) characters."
        }
        return validationError
    }

    private var isFocused: Bool {
        focusedReviewID.wrappedValue == reviewID
    }

    private var fieldBorderColor: Color {
        if effectiveValidationError != nil || isOverLimit {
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
            if let submitError {
                AuthErrorBanner(
                    message: submitError.message,
                    isNetworkError: submitError.isNetworkError,
                    showRetry: submitError.isNetworkError || submitError.isRetryable,
                    isRetrying: isSubmittingThisReview,
                    onRetry: onSubmit
                )
            }

            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Reply to review")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Spacer(minLength: 8)

                Text("\(trimmedScalarCount) / \(maxLength)")
                    .font(AppTheme.Fonts.metricLabel)
                    .monospacedDigit()
                    .foregroundStyle(
                        isOverLimit
                            ? AppTheme.Colors.dangerForeground
                            : AppTheme.Colors.secondaryText
                    )
                    .accessibilityLabel("\(trimmedScalarCount) of \(maxLength) characters")
            }

            TextField(
                "Write a public response to this guest review...",
                text: draftBinding,
                axis: .vertical
            )
            .font(AppTheme.Fonts.subheadline)
            .lineLimit(3...6)
            .focused(focusedReviewID, equals: reviewID)
            .disabled(isSubmittingThisReview)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 44, alignment: .topLeading)
            .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(
                AppTheme.Shapes.subtlePanel.stroke(
                    fieldBorderColor,
                    lineWidth: isFocused || effectiveValidationError != nil ? 1.25 : 0.5
                )
            )
            .accessibilityLabel("Public host reply")

            if let effectiveValidationError {
                Label {
                    Text(effectiveValidationError)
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

            Text("Public replies can be posted once and appear on this listing page.")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)

            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    submitButton
                    cancelButton
                }

                VStack(alignment: .leading, spacing: 8) {
                    submitButton
                    cancelButton
                }
            }
        }
    }

    private var submitButton: some View {
        Button(action: onSubmit) {
            HStack(spacing: 8) {
                if isSubmittingThisReview {
                    ProgressView()
                        .controlSize(.small)
                        .accessibilityHidden(true)
                }
                Text(isSubmittingThisReview ? "Posting reply..." : "Post public reply")
                    .font(AppTheme.Fonts.buttonLabel)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .tint(AppTheme.Colors.accent)
        .disabled(isAnySubmissionInFlight)
    }

    private var cancelButton: some View {
        Button(action: onCancel) {
            Text("Cancel")
                .font(AppTheme.Fonts.buttonLabel)
                .lineLimit(1)
                .padding(.horizontal, 12)
                .frame(minWidth: 44, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.accent)
        .disabled(isSubmittingThisReview)
    }
}

// MARK: - Date Formatting

private enum ListingReviewDateFormatter {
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

private enum ListingReviewsPreviewData {
    static let sampleReviews: [ReviewItem] = [
        ReviewItem(
            id: "rev-preview-1",
            bookingID: "bkg-preview-1",
            listingID: "lst-preview-1",
            guestID: "usr-guest-1",
            rating: 5,
            comment:
                "Spotless loft with great natural light, fast Wi-Fi, and easy self check-in near coffee shops.",
            hostReply: nil,
            hostRepliedAt: nil,
            createdAt: "2027-06-14T15:30:00.000Z",
            guest: ReviewAuthor(
                id: "usr-guest-1",
                fullName: "Jordan Lee",
                avatarURL: nil
            )
        ),
        ReviewItem(
            id: "rev-preview-2",
            bookingID: "bkg-preview-2",
            listingID: "lst-preview-1",
            guestID: "usr-guest-2",
            rating: 4,
            comment:
                "Quiet street and well-stocked kitchen. Ideal base for a weekend conference trip.",
            hostReply:
                "Thank you for staying with us, Alex! We are glad you enjoyed the neighborhood.",
            hostRepliedAt: "2027-06-05T10:15:00.000Z",
            createdAt: "2027-06-04T18:00:00.000Z",
            guest: ReviewAuthor(
                id: "usr-guest-2",
                fullName: "Alex Morgan",
                avatarURL: nil
            )
        ),
    ]
}

#Preview("Listing Reviews - Guest View (Light)") {
    ScrollView {
        ListingReviewsSection(
            avgRating: 4.5,
            reviewCount: 2,
            reviews: ListingReviewsPreviewData.sampleReviews,
            canHostReply: false
        )
        .padding(16)
    }
    .background(AppTheme.Colors.background)
    .preferredColorScheme(.light)
}

#Preview("Listing Reviews - Host Reply Inline (Dark)") {
    ScrollView {
        ListingReviewsSection(
            avgRating: 4.5,
            reviewCount: 2,
            reviews: ListingReviewsPreviewData.sampleReviews,
            canHostReply: true,
            onSubmitHostReply: { _, _ in },
            initiallyExpandedReviewIDs: ["rev-preview-1"]
        )
        .padding(16)
    }
    .background(AppTheme.Colors.background)
    .preferredColorScheme(.dark)
}

#Preview("Listing Reviews - Empty (Light)") {
    ScrollView {
        ListingReviewsSection(
            avgRating: nil,
            reviewCount: 0,
            reviews: [],
            canHostReply: false
        )
        .padding(16)
    }
    .background(AppTheme.Colors.background)
    .preferredColorScheme(.light)
}
