import Foundation
import MiniAirbnbCore
import SwiftUI

struct ListingDetailRoute: View {
    @State private var viewModel: ListingDetailViewModel
    @State private var bookingViewModel: BookingRequestViewModel
    @State private var pendingDetailAction: PendingDetailAction?
    @State private var nextDetailActionID = 0
    @State private var pendingQuoteAction: PendingQuoteAction?
    @State private var nextQuoteActionID = 0
    @State private var pendingBookingAction: PendingBookingAction?
    @State private var nextBookingActionID = 0
    @State private var pendingFavoriteAction: PendingDetailFavoriteAction?
    @State private var nextFavoriteActionID = 0
    @State private var favoriteMutationVersion = 0

    private let conversationRepository: any ConversationRepository
    private let reviewRepository: any ReviewRepository
    private let wishlistViewModel: WishlistViewModel
    private let currentUserID: String
    private let onBookingCreated: (GuestBookingDetail) -> Void
    private let onOpenConversation: (ConversationSummary) -> Void

    init(
        repository: any ExploreRepository,
        bookingRepository: any BookingRepository,
        conversationRepository: any ConversationRepository,
        reviewRepository: any ReviewRepository,
        wishlistViewModel: WishlistViewModel,
        listingID: String,
        currentUserID: String,
        initialCheckIn: String? = nil,
        initialCheckOut: String? = nil,
        initialGuests: Int? = nil,
        onBookingCreated: @escaping (GuestBookingDetail) -> Void,
        onOpenConversation: @escaping (ConversationSummary) -> Void
    ) {
        _viewModel = State(
            initialValue: ListingDetailViewModel(
                listingID: listingID,
                repository: repository,
                initialCheckIn: initialCheckIn,
                initialCheckOut: initialCheckOut,
                initialGuests: initialGuests
            )
        )
        _bookingViewModel = State(
            initialValue: BookingRequestViewModel(repository: bookingRepository)
        )
        self.conversationRepository = conversationRepository
        self.reviewRepository = reviewRepository
        self.wishlistViewModel = wishlistViewModel
        self.currentUserID = currentUserID
        self.onBookingCreated = onBookingCreated
        self.onOpenConversation = onOpenConversation
    }

    var body: some View {
        ListingDetailScreen(
            state: screenState,
            checkInInput: checkInBinding,
            checkOutInput: checkOutBinding,
            guestNoteInput: guestNoteBinding,
            onGuestsChange: { newGuests in
                viewModel.guestsCount = newGuests
                if viewModel.quoteError != nil {
                    viewModel.clearQuoteError()
                }
                clearBookingFeedbackIfNeeded()
            },
            onPreviousMonth: {
                enqueueDetail(.previousMonth)
            },
            onNextMonth: {
                enqueueDetail(.nextMonth)
            },
            onRetryDetail: {
                enqueueDetail(.retryDetail)
            },
            onCheckPrice: {
                clearBookingFeedbackIfNeeded()
                enqueueQuote(.checkPrice)
            },
            onRetryQuote: {
                clearBookingFeedbackIfNeeded()
                enqueueQuote(.retryQuote)
            },
            onRequestBooking: {
                enqueueBooking(.submit)
            },
            onRetryBooking: {
                enqueueBooking(.retry)
            },
            headerAction: {
                if let listing = viewModel.listing {
                    VStack(alignment: .leading, spacing: 10) {
                        FavoriteHeartButton(
                            isFavorited: wishlistViewModel.isFavorited(listingID: listing.id),
                            isToggling: wishlistViewModel.isToggling(listingID: listing.id),
                            style: .labeled,
                            onToggle: {
                                enqueueFavorite(.toggleFavorite(listingID: listing.id))
                            }
                        )

                        if let favoriteBannerError = wishlistViewModel.bannerError,
                            favoriteBannerError != viewModel.detailError
                        {
                            AuthErrorBanner(
                                message: favoriteBannerError,
                                isNetworkError: wishlistViewModel.isNetworkError,
                                showRetry: wishlistViewModel.isNetworkError
                                    || wishlistViewModel.canRetry,
                                isRetrying: wishlistViewModel.isLoading
                                    || !wishlistViewModel.togglingListingIDs.isEmpty,
                                onRetry: {
                                    enqueueFavorite(.retryFavorite)
                                }
                            )
                        }
                    }
                }
            },
            hostAction: {
                if let listing = viewModel.listing, listing.host.id != currentUserID {
                    MessageLaunchButton(
                        title: "Message Host",
                        conversationRepository: conversationRepository,
                        listingID: listing.id,
                        bookingID: nil,
                        onConversationOpened: onOpenConversation
                    )
                }
            },
            reviewsSection: {
                if let listing = viewModel.listing {
                    ListingReviewsSection(
                        avgRating: listing.avgRating,
                        reviewCount: listing.reviewCount,
                        reviews: viewModel.reviews,
                        canHostReply: currentUserID == listing.hostID,
                        resolveAvatarURL: { path in
                            viewModel.resolveMediaURL(path: path)
                        },
                        onSubmitHostReply: { reviewID, replyText in
                            let response = try await reviewRepository.replyToReview(
                                reviewID: reviewID,
                                payload: ReplyToReviewPayload(hostReply: replyText)
                            )
                            viewModel.upsertReview(response.review)
                        },
                        onReplyConflict: {
                            enqueueDetail(.refreshDetail)
                        }
                    )
                }
            }
        )
        .task(id: viewModel.listingID) {
            let versionBeforeLoad = favoriteMutationVersion
            await viewModel.loadInitialIfNeeded()
            if favoriteMutationVersion == versionBeforeLoad {
                syncFavoriteStateAfterDetailLoad()
            }
        }
        .task(id: pendingDetailAction) {
            guard let action = pendingDetailAction else {
                return
            }
            await performDetail(action.kind)
        }
        .task(id: pendingQuoteAction) {
            guard let action = pendingQuoteAction else {
                return
            }
            await performQuote(action.kind)
        }
        .task(id: pendingBookingAction) {
            guard let action = pendingBookingAction else {
                return
            }
            await performBooking(action.kind)
        }
        .task(id: pendingFavoriteAction) {
            guard let action = pendingFavoriteAction else {
                return
            }
            defer {
                if pendingFavoriteAction == action {
                    pendingFavoriteAction = nil
                }
            }
            await performFavorite(action.kind)
        }
        .onChange(of: bookingViewModel.createdBooking) { _, createdBooking in
            guard let createdBooking else {
                return
            }
            bookingViewModel.resetCreatedBooking()
            onBookingCreated(createdBooking)
        }
    }

    private var checkInBinding: Binding<String> {
        Binding(
            get: { viewModel.checkInInput },
            set: { newValue in
                guard newValue != viewModel.checkInInput else {
                    return
                }
                viewModel.checkInInput = newValue
                if viewModel.quoteError != nil {
                    viewModel.clearQuoteError()
                }
                clearBookingFeedbackIfNeeded()
            }
        )
    }

    private var checkOutBinding: Binding<String> {
        Binding(
            get: { viewModel.checkOutInput },
            set: { newValue in
                guard newValue != viewModel.checkOutInput else {
                    return
                }
                viewModel.checkOutInput = newValue
                if viewModel.quoteError != nil {
                    viewModel.clearQuoteError()
                }
                clearBookingFeedbackIfNeeded()
            }
        )
    }

    private var guestNoteBinding: Binding<String> {
        Binding(
            get: { bookingViewModel.guestNoteInput },
            set: { newValue in
                guard newValue != bookingViewModel.guestNoteInput else {
                    return
                }
                bookingViewModel.guestNoteInput = newValue
                clearBookingFeedbackIfNeeded()
            }
        )
    }

    private var screenState: ListingDetailScreenState {
        let trimmedCheckIn = viewModel.checkInInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedCheckOut = viewModel.checkOutInput.trimmingCharacters(
            in: .whitespacesAndNewlines
        )
        let quoteDisplay = viewModel.quote.map { quote in
            makeQuoteDisplay(
                from: quote,
                currentCheckIn: trimmedCheckIn,
                currentCheckOut: trimmedCheckOut,
                currentGuests: viewModel.guestsCount
            )
        }

        return ListingDetailScreenState(
            content: viewModel.listing.map(makeListingContent),
            monthTitle: viewModel.monthTitle,
            canGoToPreviousMonth: CalendarMonthMath.shiftMonth(viewModel.currentMonth, by: -1)
                != nil,
            canGoToNextMonth: CalendarMonthMath.shiftMonth(viewModel.currentMonth, by: 1) != nil,
            calendarCells: viewModel.calendarGridCells.map(makeCalendarCellItem),
            isLoadingDetail: viewModel.isLoadingDetail,
            isLoadingMonth: viewModel.isLoadingMonth,
            hasLoadedDetail: viewModel.hasLoadedDetail,
            detailError: viewModel.detailError,
            isDetailNetworkError: viewModel.isDetailNetworkError,
            isNotFound: viewModel.isNotFound,
            canRetryDetail: viewModel.canRetryDetail,
            checkInDisplay: formatIsoDate(trimmedCheckIn),
            checkOutDisplay: formatIsoDate(trimmedCheckOut),
            guestsCount: viewModel.guestsCount,
            quote: quoteDisplay,
            isLoadingQuote: viewModel.isLoadingQuote,
            quoteValidationError: viewModel.quoteValidationError,
            quoteError: viewModel.quoteError,
            isQuoteNetworkError: viewModel.isQuoteNetworkError,
            canRetryQuote: viewModel.canRetryQuote,
            booking: makeBookingRequestState(quoteDisplay: quoteDisplay)
        )
    }

    private func makeBookingRequestState(
        quoteDisplay: ListingQuoteDisplay?
    ) -> ListingBookingRequestState {
        let isOwnListing = viewModel.listing.map { $0.host.id == currentUserID } ?? false
        let trimmedNoteCount = bookingViewModel.guestNoteInput
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .count
        let maxNoteLength = BookingRequestViewModel.maxGuestNoteLength
        let isNoteOverLimit = trimmedNoteCount > maxNoteLength
        let validationError =
            isNoteOverLimit
            ? "Guest note must be \(maxNoteLength) characters or fewer."
            : bookingViewModel.validationError
        let hasValidMatchingQuote =
            quoteDisplay.map { $0.available && !$0.isOutOfDate } ?? false
        let canSubmit =
            !isOwnListing
            && !bookingViewModel.isSubmitting
            && !viewModel.isLoadingQuote
            && hasValidMatchingQuote
            && !isNoteOverLimit

        return ListingBookingRequestState(
            isOwnListing: isOwnListing,
            noteCharacterCount: trimmedNoteCount,
            maxNoteLength: maxNoteLength,
            isNoteOverLimit: isNoteOverLimit,
            isSubmitting: bookingViewModel.isSubmitting,
            canSubmit: canSubmit,
            validationError: validationError,
            submitError: bookingViewModel.submitError,
            isNetworkError: bookingViewModel.isNetworkError,
            canRetry: bookingViewModel.canRetry,
            unavailableDateLabels: bookingViewModel.unavailableDates.map { formatIsoDate($0) ?? $0 }
        )
    }

    private func clearBookingFeedbackIfNeeded() {
        if bookingViewModel.validationError != nil || bookingViewModel.submitError != nil {
            bookingViewModel.clearErrors()
        }
    }

    private func makeListingContent(from listing: PublicListingDetail) -> ListingDetailContent {
        let sortedPhotos = listing.sortedPhotos
        let photoItems = sortedPhotos.enumerated().map { index, photo in
            ListingDetailPhotoItem(
                id: photo.id,
                url: viewModel.resolvePhotoURL(for: photo),
                counterLabel: "\(index + 1) / \(sortedPhotos.count)",
                accessibilityLabel:
                    "Photo \(index + 1) of \(sortedPhotos.count) for \(listing.title)"
            )
        }

        let rating = makeRatingSummary(
            avgRating: listing.avgRating,
            reviewCount: listing.reviewCount
        )

        let cleaningFeeSummary =
            listing.cleaningFeeCents > 0
            ? "+ \(formatUsdCents(listing.cleaningFeeCents)) cleaning fee"
            : "No cleaning fee"

        let trimmedHouseRules = listing.houseRules?.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedHouseRules =
            (trimmedHouseRules?.isEmpty ?? true) ? nil : trimmedHouseRules

        let unlockedFullAddress: String?
        let unlockedCheckInInstructions: String?
        if listing.hasUnlockedAddress {
            let trimmedAddress = listing.fullAddress?.trimmingCharacters(
                in: .whitespacesAndNewlines
            )
            unlockedFullAddress = (trimmedAddress?.isEmpty == false) ? trimmedAddress : nil

            let trimmedInstructions = listing.checkInInstructions?.trimmingCharacters(
                in: .whitespacesAndNewlines
            )
            unlockedCheckInInstructions =
                (trimmedInstructions?.isEmpty == false) ? trimmedInstructions : nil
        } else {
            unlockedFullAddress = nil
            unlockedCheckInInstructions = nil
        }

        return ListingDetailContent(
            id: listing.id,
            title: listing.title,
            locationSummary: "\(listing.neighborhood), \(listing.city)",
            propertyTypeLabel: listing.propertyType.displayLabel,
            nightlyRateLabel: formatNightlyRate(listing.nightlyPriceCents),
            cleaningFeeSummary: cleaningFeeSummary,
            ratingLabel: rating.label,
            ratingAccessibilityLabel: rating.accessibilityLabel,
            hasReviews: rating.hasReviews,
            photos: photoItems,
            hostName: listing.host.fullName,
            hostInitials: makeInitials(from: listing.host.fullName),
            hostAvatarURL: viewModel.resolveHostAvatarURL(),
            specs: makeSpecItems(for: listing),
            description: listing.description,
            amenities: listing.amenities.map(makeAmenityItem),
            houseRules: normalizedHouseRules,
            cancellationPolicyTitle: listing.cancellationPolicy.displayLabel,
            cancellationPolicyDescription: listing.cancellationPolicy.policyDescription,
            unlockedFullAddress: unlockedFullAddress,
            unlockedCheckInInstructions: unlockedCheckInInstructions
        )
    }

    private func makeRatingSummary(
        avgRating: Double?,
        reviewCount: Int
    ) -> (label: String, accessibilityLabel: String, hasReviews: Bool) {
        if let avgRating, reviewCount > 0 {
            let formatted = avgRating.formatted(
                .number
                    .locale(Locale(identifier: "en_US"))
                    .precision(.fractionLength(1))
            )
            let reviewUnit = reviewCount == 1 ? "review" : "reviews"
            return (
                label: "\(formatted) (\(reviewCount) \(reviewUnit))",
                accessibilityLabel: "Rated \(formatted) out of 5 from \(reviewCount) \(reviewUnit)",
                hasReviews: true
            )
        }

        return (
            label: "New stay",
            accessibilityLabel: "New stay, no reviews yet",
            hasReviews: false
        )
    }

    private func makeSpecItems(for listing: PublicListingDetail) -> [ListingDetailSpecItem] {
        let guestUnit = listing.maxGuests == 1 ? "guest" : "guests"
        let bedroomText: String
        if listing.bedrooms == 0 {
            bedroomText = "Studio"
        } else {
            let unit = listing.bedrooms == 1 ? "bedroom" : "bedrooms"
            bedroomText = "\(listing.bedrooms) \(unit)"
        }
        let bedUnit = listing.beds == 1 ? "bed" : "beds"
        let formattedBathrooms = listing.bathrooms.formatted(
            .number
                .locale(Locale(identifier: "en_US"))
                .precision(.fractionLength(0...1))
        )
        let bathUnit = listing.bathrooms == 1 ? "bath" : "baths"
        let minNightsUnit = listing.minNights == 1 ? "night min" : "nights min"

        return [
            ListingDetailSpecItem(
                id: "guests",
                symbolName: "person.2",
                label: "Up to \(listing.maxGuests) \(guestUnit)"
            ),
            ListingDetailSpecItem(
                id: "bedrooms",
                symbolName: "door.left.hand.closed",
                label: bedroomText
            ),
            ListingDetailSpecItem(
                id: "beds",
                symbolName: "bed.double",
                label: "\(listing.beds) \(bedUnit)"
            ),
            ListingDetailSpecItem(
                id: "bathrooms",
                symbolName: "shower",
                label: "\(formattedBathrooms) \(bathUnit)"
            ),
            ListingDetailSpecItem(
                id: "min-nights",
                symbolName: "moon.stars",
                label: "\(listing.minNights) \(minNightsUnit)"
            ),
        ]
    }

    private func makeAmenityItem(for amenity: ListingAmenity) -> ListingDetailAmenityItem {
        let symbolName: String
        switch amenity {
        case .wifi:
            symbolName = "wifi"
        case .kitchen:
            symbolName = "fork.knife"
        case .ac:
            symbolName = "snowflake"
        case .washer:
            symbolName = "washer"
        case .parking:
            symbolName = "car"
        case .pool:
            symbolName = "figure.pool.swim"
        case .workspace:
            symbolName = "desktopcomputer"
        case .tv:
            symbolName = "tv"
        case .petFriendly:
            symbolName = "pawprint"
        case .selfCheckin:
            symbolName = "key"
        }

        return ListingDetailAmenityItem(
            id: amenity.id,
            label: amenity.displayLabel,
            symbolName: symbolName
        )
    }

    private func makeInitials(from fullName: String) -> String {
        let words =
            fullName
            .split(whereSeparator: \.isWhitespace)
            .prefix(2)
        let letters = words.compactMap(\.first).map { String($0).uppercased() }.joined()
        return letters.isEmpty ? "H" : letters
    }

    private func makeCalendarCellItem(from gridCell: PublicCalendarGridCell)
        -> PublicCalendarCellItem
    {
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

    private func makeQuoteDisplay(
        from quote: ListingQuote,
        currentCheckIn: String,
        currentCheckOut: String,
        currentGuests: Int
    ) -> ListingQuoteDisplay {
        let formattedStart = formatIsoDate(quote.checkIn) ?? quote.checkIn
        let formattedEnd = formatIsoDate(quote.checkOut) ?? quote.checkOut
        let guestUnit = quote.guests == 1 ? "guest" : "guests"
        let nightUnit = quote.nights == 1 ? "night" : "nights"
        let isOutOfDate =
            currentCheckIn != quote.checkIn
            || currentCheckOut != quote.checkOut
            || currentGuests != quote.guests

        return ListingQuoteDisplay(
            dateRangeSummary: "\(formattedStart) – \(formattedEnd)",
            guestsSummary: "\(quote.guests) \(guestUnit)",
            nightsFormulaLabel:
                "\(formatUsdCents(quote.nightlyPriceCents)) × \(quote.nights) \(nightUnit)",
            subtotalLabel: formatUsdCents(quote.subtotalCents),
            cleaningFeeLabel: formatUsdCents(quote.cleaningFeeCents),
            totalLabel: formatUsdCents(quote.totalPriceCents),
            available: quote.available,
            reasons: quote.reasons,
            unavailableDateLabels: quote.unavailableDates.map { formatIsoDate($0) ?? $0 },
            isOutOfDate: isOutOfDate
        )
    }

    private func enqueueDetail(_ kind: PendingDetailAction.Kind) {
        if kind == .retryDetail || kind == .refreshDetail,
            viewModel.isLoadingDetail || viewModel.isLoadingMonth
        {
            return
        }
        nextDetailActionID += 1
        pendingDetailAction = PendingDetailAction(id: nextDetailActionID, kind: kind)
    }

    private func performDetail(_ kind: PendingDetailAction.Kind) async {
        let versionBeforeLoad = favoriteMutationVersion
        switch kind {
        case .previousMonth:
            await viewModel.goToPreviousMonth()
        case .nextMonth:
            await viewModel.goToNextMonth()
        case .retryDetail:
            await viewModel.retryDetail()
        case .refreshDetail:
            await viewModel.loadDetail(month: viewModel.currentMonth)
        }
        if favoriteMutationVersion == versionBeforeLoad {
            syncFavoriteStateAfterDetailLoad()
        }
    }

    private func enqueueFavorite(_ kind: PendingDetailFavoriteAction.Kind) {
        guard pendingFavoriteAction == nil else {
            return
        }
        favoriteMutationVersion += 1
        nextFavoriteActionID += 1
        pendingFavoriteAction = PendingDetailFavoriteAction(
            id: nextFavoriteActionID,
            kind: kind
        )
    }

    private func performFavorite(_ kind: PendingDetailFavoriteAction.Kind) async {
        switch kind {
        case .toggleFavorite(let listingID):
            _ = await wishlistViewModel.toggleFavorite(listingID: listingID)
        case .retryFavorite:
            await wishlistViewModel.retry()
        }
    }

    private func syncFavoriteStateAfterDetailLoad() {
        // Sync fresh detail favorite state and clear stale boot-time preload errors on recovery.
        guard !Task.isCancelled,
            viewModel.hasLoadedDetail,
            viewModel.detailError == nil,
            let listing = viewModel.listing
        else {
            return
        }
        wishlistViewModel.syncKnownState(
            listingID: listing.id,
            isFavorited: listing.isFavorited
        )
        if !wishlistViewModel.hasLoaded,
            wishlistViewModel.bannerError != nil,
            !wishlistViewModel.isLoading,
            wishlistViewModel.togglingListingIDs.isEmpty
        {
            wishlistViewModel.clearError()
        }
    }

    private func enqueueQuote(_ kind: PendingQuoteAction.Kind) {
        if kind == .retryQuote, viewModel.isLoadingQuote {
            return
        }
        nextQuoteActionID += 1
        pendingQuoteAction = PendingQuoteAction(id: nextQuoteActionID, kind: kind)
    }

    private func performQuote(_ kind: PendingQuoteAction.Kind) async {
        switch kind {
        case .checkPrice:
            await viewModel.loadQuote()
        case .retryQuote:
            await viewModel.retryQuote()
        }
    }

    private func enqueueBooking(_ kind: PendingBookingAction.Kind) {
        guard !bookingViewModel.isSubmitting else {
            return
        }
        nextBookingActionID += 1
        pendingBookingAction = PendingBookingAction(id: nextBookingActionID, kind: kind)
    }

    private func performBooking(_ kind: PendingBookingAction.Kind) async {
        switch kind {
        case .submit:
            await bookingViewModel.submit(
                listingID: viewModel.listingID,
                checkIn: viewModel.checkInInput,
                checkOut: viewModel.checkOutInput,
                guestsCount: viewModel.guestsCount
            )
        case .retry:
            await bookingViewModel.retryLastAction()
        }
    }
}

private struct PendingDetailAction: Equatable {
    enum Kind: Equatable {
        case previousMonth
        case nextMonth
        case retryDetail
        case refreshDetail
    }

    let id: Int
    let kind: Kind
}

private struct PendingDetailFavoriteAction: Equatable {
    enum Kind: Equatable {
        case toggleFavorite(listingID: String)
        case retryFavorite
    }

    let id: Int
    let kind: Kind
}

private struct PendingQuoteAction: Equatable {
    enum Kind: Equatable {
        case checkPrice
        case retryQuote
    }

    let id: Int
    let kind: Kind
}

private struct PendingBookingAction: Equatable {
    enum Kind: Equatable {
        case submit
        case retry
    }

    let id: Int
    let kind: Kind
}
