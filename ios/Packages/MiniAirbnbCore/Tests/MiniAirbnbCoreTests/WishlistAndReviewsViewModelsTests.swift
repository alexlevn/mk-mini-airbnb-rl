import Foundation
import MiniAirbnbCore
import Testing

private let sampleHostID = "11111111-1111-4111-8111-111111111111"
private let sampleGuestID = "22222222-2222-4222-8222-222222222222"
private let sampleListingID1 = "33333333-3333-4333-8333-333333333331"
private let sampleListingID2 = "33333333-3333-4333-8333-333333333332"
private let sampleBookingID1 = "44444444-4444-4444-8444-444444444441"
private let sampleBookingID2 = "44444444-4444-4444-8444-444444444442"
private let sampleReviewID1 = "55555555-5555-4555-8555-555555555551"
private let sampleReviewID2 = "55555555-5555-4555-8555-555555555552"
private let sampleReviewID3 = "55555555-5555-4555-8555-555555555553"

private func makeSamplePublicListing(
    id: String,
    title: String = "Sunny Mission Loft",
    isFavorited: Bool = false,
    avgRating: Double? = 4.8,
    reviewCount: Int = 5
) -> PublicListingSummary {
    PublicListingSummary(
        id: id,
        hostID: sampleHostID,
        title: title,
        description: "Bright neighborhood loft with fast Wi-Fi and coffee bar.",
        propertyType: .apartment,
        city: "San Francisco",
        neighborhood: "Mission District",
        houseRules: "No smoking.",
        maxGuests: 3,
        bedrooms: 1,
        beds: 1,
        bathrooms: 1,
        amenities: [.wifi, .kitchen],
        nightlyPriceCents: 14_500,
        cleaningFeeCents: 3_500,
        minNights: 2,
        cancellationPolicy: .flexible,
        status: .published,
        avgRating: avgRating,
        reviewCount: reviewCount,
        photos: [
            ListingPhoto(
                id: "photo-\(id)",
                listingID: id,
                url: "/uploads/listings/\(id).jpg",
                sortOrder: 0,
                createdAt: "2027-06-01T10:00:00.000Z"
            )
        ],
        createdAt: "2027-06-01T10:00:00.000Z",
        updatedAt: "2027-06-02T10:00:00.000Z",
        isFavorited: isFavorited
    )
}

private func makeSampleFavorite(
    listingID: String,
    title: String = "Sunny Mission Loft",
    favoritedAt: String = "2027-06-10T12:00:00.000Z"
) -> FavoriteItem {
    FavoriteItem(
        listing: makeSamplePublicListing(id: listingID, title: title, isFavorited: true),
        favoritedAt: favoritedAt
    )
}

private func makeSampleReview(
    id: String = sampleReviewID1,
    bookingID: String = sampleBookingID1,
    listingID: String = sampleListingID1,
    rating: Int = 5,
    comment: String = "Spotless loft with smooth check-in and great light.",
    hostReply: String? = nil,
    hostRepliedAt: String? = nil,
    createdAt: String = "2027-06-15T10:00:00.000Z"
) -> ReviewItem {
    ReviewItem(
        id: id,
        bookingID: bookingID,
        listingID: listingID,
        guestID: sampleGuestID,
        rating: rating,
        comment: comment,
        hostReply: hostReply,
        hostRepliedAt: hostRepliedAt,
        createdAt: createdAt,
        guest: ReviewAuthor(
            id: sampleGuestID,
            fullName: "Alex Guest",
            avatarURL: "/uploads/avatars/guest.jpg"
        )
    )
}

private func makeSampleHostReview(
    id: String,
    bookingID: String = sampleBookingID1,
    listingID: String = sampleListingID1,
    listingTitle: String = "Sunny Mission Loft",
    rating: Int = 5,
    comment: String = "Spotless loft with smooth check-in and great light.",
    hostReply: String? = nil,
    hostRepliedAt: String? = nil,
    createdAt: String = "2027-06-15T10:00:00.000Z"
) -> HostReviewItem {
    HostReviewItem(
        id: id,
        bookingID: bookingID,
        listingID: listingID,
        guestID: sampleGuestID,
        rating: rating,
        comment: comment,
        hostReply: hostReply,
        hostRepliedAt: hostRepliedAt,
        createdAt: createdAt,
        guest: ReviewAuthor(
            id: sampleGuestID,
            fullName: "Alex Guest",
            avatarURL: "/uploads/avatars/guest.jpg"
        ),
        listing: HostReviewListingSummary(
            id: listingID,
            title: listingTitle,
            city: "San Francisco",
            neighborhood: "Mission District",
            coverPhotoURL: "/uploads/listings/\(listingID).jpg"
        )
    )
}

// Suspends an in-flight request until the test explicitly releases it to verify race protection.
private actor AsyncRequestBarrier {
    private var hasEntered = false
    private var entryWaiters: [CheckedContinuation<Void, Never>] = []
    private var isReleased = false
    private var releaseWaiters: [CheckedContinuation<Void, Never>] = []

    func enterAndWaitForRelease() async {
        hasEntered = true
        let pendingEntryWaiters = entryWaiters
        entryWaiters.removeAll()
        for waiter in pendingEntryWaiters {
            waiter.resume()
        }

        if isReleased {
            return
        }
        await withCheckedContinuation { continuation in
            releaseWaiters.append(continuation)
        }
    }

    func waitUntilEntered() async {
        if hasEntered {
            return
        }
        await withCheckedContinuation { continuation in
            entryWaiters.append(continuation)
        }
    }

    func release() {
        isReleased = true
        let pendingReleaseWaiters = releaseWaiters
        releaseWaiters.removeAll()
        for waiter in pendingReleaseWaiters {
            waiter.resume()
        }
    }
}

private actor FakeFavoriteRepository: FavoriteRepository {
    private var fetchResponses: [Result<[FavoriteItem], Error>] = []
    private var addResponses: [Result<AddFavoriteResponse, Error>] = []
    private var removeResponses: [Result<RemoveFavoriteResponse, Error>] = []

    private var fetchHandler: (@Sendable () async throws -> [FavoriteItem])?
    private var addHandler: (@Sendable (String) async throws -> AddFavoriteResponse)?
    private var removeHandler: (@Sendable (String) async throws -> RemoveFavoriteResponse)?

    private(set) var fetchCallCount = 0
    private(set) var addCalls: [String] = []
    private(set) var removeCalls: [String] = []

    nonisolated func resolveMediaURL(path: String?) -> URL? {
        guard let path, !path.isEmpty else {
            return nil
        }
        if path.hasPrefix("http://") || path.hasPrefix("https://") {
            return URL(string: path)
        }
        return URL(string: "http://127.0.0.1:23313\(path)")
    }

    func fetchFavorites() async throws -> [FavoriteItem] {
        fetchCallCount += 1
        if let fetchHandler {
            return try await fetchHandler()
        }
        guard !fetchResponses.isEmpty else {
            throw FavoriteError.unexpected()
        }
        return try fetchResponses.removeFirst().get()
    }

    func addFavorite(listingID: String) async throws -> AddFavoriteResponse {
        addCalls.append(listingID)
        if let addHandler {
            return try await addHandler(listingID)
        }
        guard !addResponses.isEmpty else {
            throw FavoriteError.unexpected()
        }
        return try addResponses.removeFirst().get()
    }

    func removeFavorite(listingID: String) async throws -> RemoveFavoriteResponse {
        removeCalls.append(listingID)
        if let removeHandler {
            return try await removeHandler(listingID)
        }
        guard !removeResponses.isEmpty else {
            throw FavoriteError.unexpected()
        }
        return try removeResponses.removeFirst().get()
    }

    func enqueueFetch(_ result: Result<[FavoriteItem], Error>) {
        fetchResponses.append(result)
    }

    func enqueueAdd(_ result: Result<AddFavoriteResponse, Error>) {
        addResponses.append(result)
    }

    func enqueueRemove(_ result: Result<RemoveFavoriteResponse, Error>) {
        removeResponses.append(result)
    }

    func setFetchHandler(_ handler: (@Sendable () async throws -> [FavoriteItem])?) {
        fetchHandler = handler
    }

    func setAddHandler(_ handler: (@Sendable (String) async throws -> AddFavoriteResponse)?) {
        addHandler = handler
    }

    func setRemoveHandler(_ handler: (@Sendable (String) async throws -> RemoveFavoriteResponse)?) {
        removeHandler = handler
    }
}

private actor FakeReviewRepository: ReviewRepository {
    private var createResponses: [Result<CreateBookingReviewResponse, Error>] = []
    private var replyResponses: [Result<ReplyToReviewResponse, Error>] = []
    private var hostReviewsResponses: [Result<[HostReviewItem], Error>] = []

    private var replyHandler:
        (@Sendable (String, ReplyToReviewPayload) async throws -> ReplyToReviewResponse)?

    private(set) var createCalls: [(bookingID: String, payload: CreateBookingReviewPayload)] = []
    private(set) var replyCalls: [(reviewID: String, payload: ReplyToReviewPayload)] = []
    private(set) var hostReviewCalls: [String?] = []

    nonisolated func resolveMediaURL(path: String?) -> URL? {
        guard let path, !path.isEmpty else {
            return nil
        }
        if path.hasPrefix("http://") || path.hasPrefix("https://") {
            return URL(string: path)
        }
        return URL(string: "http://127.0.0.1:23313\(path)")
    }

    func createBookingReview(
        bookingID: String,
        payload: CreateBookingReviewPayload
    ) async throws -> CreateBookingReviewResponse {
        createCalls.append((bookingID: bookingID, payload: payload))
        guard !createResponses.isEmpty else {
            throw ReviewError.unexpected()
        }
        return try createResponses.removeFirst().get()
    }

    func replyToReview(
        reviewID: String,
        payload: ReplyToReviewPayload
    ) async throws -> ReplyToReviewResponse {
        replyCalls.append((reviewID: reviewID, payload: payload))
        if let replyHandler {
            return try await replyHandler(reviewID, payload)
        }
        guard !replyResponses.isEmpty else {
            throw ReviewError.unexpected()
        }
        return try replyResponses.removeFirst().get()
    }

    func fetchHostReviews(listingID: String?) async throws -> [HostReviewItem] {
        hostReviewCalls.append(listingID)
        guard !hostReviewsResponses.isEmpty else {
            throw ReviewError.unexpected()
        }
        return try hostReviewsResponses.removeFirst().get()
    }

    func enqueueCreate(_ result: Result<CreateBookingReviewResponse, Error>) {
        createResponses.append(result)
    }

    func enqueueReply(_ result: Result<ReplyToReviewResponse, Error>) {
        replyResponses.append(result)
    }

    func enqueueHostReviews(_ result: Result<[HostReviewItem], Error>) {
        hostReviewsResponses.append(result)
    }

    func setReplyHandler(
        _ handler: (@Sendable (String, ReplyToReviewPayload) async throws -> ReplyToReviewResponse)?
    ) {
        replyHandler = handler
    }
}

// MARK: - WishlistViewModel Tests

@Suite("WishlistViewModel")
@MainActor
struct WishlistViewModelTests {
    @Test("Loads favorites once, sorts newest first, and resolves media URLs")
    func initialLoadSortingAndMediaResolution() async {
        let repo = FakeFavoriteRepository()
        let older = makeSampleFavorite(
            listingID: sampleListingID1,
            title: "Older Stay",
            favoritedAt: "2027-06-08T10:00:00.000Z"
        )
        let newer = makeSampleFavorite(
            listingID: sampleListingID2,
            title: "Newer Stay",
            favoritedAt: "2027-06-09T10:00:00.000Z"
        )
        await repo.enqueueFetch(.success([older, newer]))

        let viewModel = WishlistViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.isLoading == false)
        #expect(viewModel.favorites.map(\.listing.id) == [sampleListingID2, sampleListingID1])
        #expect(viewModel.favoriteIDs == [sampleListingID1, sampleListingID2])
        #expect(viewModel.isFavorited(listingID: sampleListingID1) == true)
        #expect(viewModel.isFavorited(listingID: "unknown") == false)
        #expect(await repo.fetchCallCount == 1)

        // Calling loadInitialIfNeeded again does not refetch once loaded.
        await viewModel.loadInitialIfNeeded()
        #expect(await repo.fetchCallCount == 1)

        #expect(
            viewModel.resolveMediaURL(path: "/uploads/listings/a.jpg")?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/a.jpg"
        )
        #expect(viewModel.resolveMediaURL(path: nil) == nil)
    }

    @Test("Toggles favorite add and remove immediately and ignores duplicate taps while in flight")
    func toggleAddRemoveAndInFlightIdempotency() async {
        let repo = FakeFavoriteRepository()
        let savedItem = makeSampleFavorite(
            listingID: sampleListingID1,
            favoritedAt: "2027-06-11T09:00:00.000Z"
        )
        let barrier = AsyncRequestBarrier()
        await repo.setAddHandler { _ in
            await barrier.enterAndWaitForRelease()
            return AddFavoriteResponse(favorite: savedItem, isFavorited: true)
        }
        await repo.enqueueRemove(
            .success(RemoveFavoriteResponse(listingID: sampleListingID1, isFavorited: false))
        )

        let viewModel = WishlistViewModel(repository: repo)

        let firstToggle = Task {
            await viewModel.toggleFavorite(listingID: sampleListingID1)
        }
        await barrier.waitUntilEntered()
        #expect(viewModel.togglingListingIDs.contains(sampleListingID1) == true)

        // Second tap while the first toggle is still in flight is ignored without a second API call.
        let duplicateResult = await viewModel.toggleFavorite(listingID: sampleListingID1)
        #expect(duplicateResult == false)
        #expect(await repo.addCalls == [sampleListingID1])

        await barrier.release()
        let addSucceeded = await firstToggle.value
        #expect(addSucceeded == true)
        #expect(viewModel.togglingListingIDs.isEmpty == true)
        #expect(viewModel.isFavorited(listingID: sampleListingID1) == true)
        #expect(viewModel.favorites.map(\.listing.id) == [sampleListingID1])

        // Toggling again removes the saved listing immediately.
        let removeSucceeded = await viewModel.toggleFavorite(listingID: sampleListingID1)
        #expect(removeSucceeded == true)
        #expect(await repo.removeCalls == [sampleListingID1])
        #expect(viewModel.isFavorited(listingID: sampleListingID1) == false)
        #expect(viewModel.favorites.isEmpty == true)
    }

    @Test("Syncs known favorite states from search listings without clobbering active toggles")
    func syncKnownStatesAndRaceProtection() async {
        let repo = FakeFavoriteRepository()
        let existing = makeSampleFavorite(listingID: sampleListingID1)
        await repo.enqueueFetch(.success([existing]))

        let viewModel = WishlistViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.isFavorited(listingID: sampleListingID1) == true)

        let listings = [
            makeSamplePublicListing(id: sampleListingID1, isFavorited: false),
            makeSamplePublicListing(id: sampleListingID2, isFavorited: true),
        ]
        viewModel.syncKnownStates(from: listings)

        #expect(viewModel.isFavorited(listingID: sampleListingID1) == false)
        #expect(viewModel.favorites.isEmpty == true)
        #expect(viewModel.isFavorited(listingID: sampleListingID2) == true)

        // Start a refresh that suspends with stale data, then toggle while refresh is in flight.
        let refreshBarrier = AsyncRequestBarrier()
        await repo.setFetchHandler {
            await refreshBarrier.enterAndWaitForRelease()
            return [existing]
        }
        await repo.enqueueRemove(
            .success(RemoveFavoriteResponse(listingID: sampleListingID2, isFavorited: false))
        )

        let staleRefresh = Task {
            await viewModel.refresh()
        }
        await refreshBarrier.waitUntilEntered()

        let removed = await viewModel.toggleFavorite(listingID: sampleListingID2)
        #expect(removed == true)
        #expect(viewModel.isFavorited(listingID: sampleListingID2) == false)

        await refreshBarrier.release()
        await staleRefresh.value

        // Stale refresh response must not overwrite the newer toggle mutation.
        #expect(viewModel.isFavorited(listingID: sampleListingID1) == false)
        #expect(viewModel.isFavorited(listingID: sampleListingID2) == false)
        #expect(viewModel.favorites.isEmpty == true)
    }

    @Test("Handles network error with retry and unauthorized / notFound without retry")
    func errorHandlingAndRetry() async {
        let repo = FakeFavoriteRepository()
        let savedItem = makeSampleFavorite(listingID: sampleListingID1)

        await repo.enqueueFetch(.failure(FavoriteError.network()))
        await repo.enqueueFetch(.success([]))
        await repo.enqueueAdd(.failure(FavoriteError.network("Offline")))
        await repo.enqueueAdd(.success(AddFavoriteResponse(favorite: savedItem, isFavorited: true)))
        await repo.enqueueAdd(.failure(FavoriteError.notFound("Stay is no longer published.")))
        await repo.enqueueFetch(.failure(FavoriteError.unauthorized))

        let viewModel = WishlistViewModel(repository: repo)

        // Load network error -> retry recovers.
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.hasLoaded == false)
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.bannerError == FavoriteError.defaultNetworkMessage)
        #expect(viewModel.canRetry == true)

        await viewModel.retry()
        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)

        // Toggle network error -> retry re-runs the failed addFavorite and succeeds.
        let failedToggle = await viewModel.toggleFavorite(listingID: sampleListingID1)
        #expect(failedToggle == false)
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.bannerError == "Offline")
        #expect(viewModel.canRetry == true)
        #expect(viewModel.isFavorited(listingID: sampleListingID1) == false)

        await viewModel.retry()
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isFavorited(listingID: sampleListingID1) == true)
        #expect(viewModel.favorites.count == 1)

        // 404 on unlisted stay shows banner and does not enable retry.
        let notFoundToggle = await viewModel.toggleFavorite(listingID: sampleListingID2)
        #expect(notFoundToggle == false)
        #expect(viewModel.bannerError == "Stay is no longer published.")
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)

        // 401 clears cached favorites and marks unauthorized.
        await viewModel.refresh()
        #expect(viewModel.isUnauthorized == true)
        #expect(viewModel.favorites.isEmpty == true)
        #expect(viewModel.favoriteIDs.isEmpty == true)
        #expect(viewModel.canRetry == false)

        // CancellationError is ignored without showing a user-facing banner.
        viewModel.clearError()
        await repo.enqueueFetch(.failure(CancellationError()))
        await viewModel.refresh()
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
    }
}

// MARK: - BookingReviewViewModel Tests

@Suite("BookingReviewViewModel")
@MainActor
struct BookingReviewViewModelTests {
    @Test("Validates rating and comment bounds before calling the repository")
    func clientValidationBounds() async {
        let repo = FakeReviewRepository()
        let viewModel = BookingReviewViewModel(bookingID: sampleBookingID1, repository: repo)

        // Comment too short (< 10 chars after trimming).
        viewModel.updateCommentDraft("   short   ")
        let shortResult = await viewModel.submitReview()
        #expect(shortResult == false)
        #expect(viewModel.commentError != nil)
        #expect(viewModel.ratingError == nil)
        #expect(viewModel.bannerError == nil)
        #expect(await repo.createCalls.isEmpty == true)

        // Out-of-bounds rating and over-limit comment (> 1500 scalars).
        viewModel.selectRating(0)
        viewModel.updateCommentDraft(String(repeating: "a", count: 1_501))
        let boundsResult = await viewModel.submitReview()
        #expect(boundsResult == false)
        #expect(viewModel.ratingError != nil)
        #expect(viewModel.commentError != nil)
        #expect(await repo.createCalls.isEmpty == true)

        // NUL byte rejected, and direct property mutation clears inline validation errors.
        viewModel.selectedRating = 5
        #expect(viewModel.ratingError == nil)
        viewModel.commentDraft = "Clean stay\0with hidden byte"
        #expect(viewModel.commentError == nil)
        let nulResult = await viewModel.submitReview()
        #expect(nulResult == false)
        #expect(viewModel.commentError != nil)
        #expect(await repo.createCalls.isEmpty == true)
    }

    @Test("Submits valid review, trims comment, invokes callback, and blocks duplicate submit")
    func validSubmissionAndCallback() async {
        let repo = FakeReviewRepository()
        let createdReview = makeSampleReview(
            rating: 4,
            comment: "Great neighborhood stay with responsive host."
        )
        let updatedRating = ListingRatingSummary(
            listingID: sampleListingID1,
            avgRating: 4.5,
            reviewCount: 2
        )
        await repo.enqueueCreate(
            .success(
                CreateBookingReviewResponse(
                    review: createdReview,
                    listingRating: updatedRating
                )
            )
        )

        var receivedReview: ReviewItem?
        var receivedRating: ListingRatingSummary?

        let viewModel = BookingReviewViewModel(
            bookingID: sampleBookingID1,
            repository: repo,
            onReviewCreated: { review, ratingSummary in
                receivedReview = review
                receivedRating = ratingSummary
            }
        )

        viewModel.selectRating(4)
        viewModel.updateCommentDraft("  Great neighborhood stay with responsive host.  ")

        let succeeded = await viewModel.submitReview()
        #expect(succeeded == true)
        #expect(viewModel.submittedReview == createdReview)
        #expect(viewModel.hasSubmittedReview == true)
        #expect(viewModel.commentDraft.isEmpty == true)
        #expect(viewModel.ratingError == nil)
        #expect(viewModel.commentError == nil)
        #expect(viewModel.bannerError == nil)
        #expect(receivedReview == createdReview)
        #expect(receivedRating == updatedRating)

        let calls = await repo.createCalls
        #expect(calls.count == 1)
        #expect(calls[0].bookingID == sampleBookingID1)
        #expect(calls[0].payload.rating == 4)
        #expect(calls[0].payload.comment == "Great neighborhood stay with responsive host.")

        // Attempting to submit again after review exists is a no-op.
        let duplicate = await viewModel.submitReview()
        #expect(duplicate == false)
        #expect(await repo.createCalls.count == 1)
    }

    @Test(
        "Handles 409 conflict and 403 forbidden without retry, and recovers network error via retry"
    )
    func serverConflictForbiddenAndNetworkRetry() async {
        let repo = FakeReviewRepository()
        let createdReview = makeSampleReview(
            rating: 5,
            comment: "Wonderful stay from start to finish."
        )
        let ratingSummary = ListingRatingSummary(
            listingID: sampleListingID1,
            avgRating: 5.0,
            reviewCount: 1
        )
        await repo.enqueueCreate(
            .failure(ReviewError.conflict(code: "REVIEW_ALREADY_EXISTS", message: ""))
        )
        await repo.enqueueCreate(.failure(ReviewError.forbidden("Not your booking.")))
        await repo.enqueueCreate(.failure(ReviewError.network()))
        await repo.enqueueCreate(
            .success(
                CreateBookingReviewResponse(review: createdReview, listingRating: ratingSummary)
            )
        )

        let viewModel = BookingReviewViewModel(bookingID: sampleBookingID1, repository: repo)
        viewModel.updateCommentDraft("Wonderful stay from start to finish.")

        // 409 conflict displays clear message, exposes conflict flag, and disables retry.
        let conflictResult = await viewModel.submitReview()
        #expect(conflictResult == false)
        #expect(viewModel.bannerError == "You have already submitted a review for this stay.")
        #expect(viewModel.isReviewAlreadyExistsConflict == true)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)

        // 403 forbidden displays clear message and disables retry.
        let forbiddenResult = await viewModel.submitReview()
        #expect(forbiddenResult == false)
        #expect(viewModel.bannerError == "Not your booking.")
        #expect(viewModel.isReviewAlreadyExistsConflict == false)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)

        // Network failure enables retry and uses any draft edits made before tapping Retry.
        let networkResult = await viewModel.submitReview()
        #expect(networkResult == false)
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.bannerError == ReviewError.defaultNetworkMessage)
        #expect(viewModel.canRetry == true)

        viewModel.commentDraft = "Wonderful stay from start to finish — loved the sunlight."
        let retrySucceeded = await viewModel.retry()
        #expect(retrySucceeded == true)
        #expect(viewModel.submittedReview == createdReview)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)
        #expect(
            await repo.createCalls.last?.payload.comment
                == "Wonderful stay from start to finish — loved the sunlight."
        )
    }
}

// MARK: - HostReviewsViewModel Tests

@Suite("HostReviewsViewModel")
@MainActor
struct HostReviewsViewModelTests {
    @Test("Loads host reviews sorted newest first and filters All / Needs reply / Replied")
    func loadSortingCountsAndFiltering() async {
        let repo = FakeReviewRepository()
        let oldestReplied = makeSampleHostReview(
            id: sampleReviewID1,
            hostReply: "Thank you for staying with us!",
            hostRepliedAt: "2027-06-14T12:00:00.000Z",
            createdAt: "2027-06-13T10:00:00.000Z"
        )
        let middleNeedsReply = makeSampleHostReview(
            id: sampleReviewID2,
            bookingID: sampleBookingID2,
            hostReply: nil,
            hostRepliedAt: nil,
            createdAt: "2027-06-15T10:00:00.000Z"
        )
        let newestNeedsReply = makeSampleHostReview(
            id: sampleReviewID3,
            bookingID: "44444444-4444-4444-8444-444444444443",
            hostReply: nil,
            hostRepliedAt: nil,
            createdAt: "2027-06-15T10:00:00.000Z"
        )
        await repo.enqueueHostReviews(
            .success([oldestReplied, middleNeedsReply, newestNeedsReply])
        )

        let viewModel = HostReviewsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.isLoading == false)
        #expect(viewModel.reviews.map(\.id) == [sampleReviewID3, sampleReviewID2, sampleReviewID1])
        #expect(viewModel.counts == HostReviewsCounts(all: 3, needsReply: 2, replied: 1))
        #expect(viewModel.counts.count(for: .all) == 3)
        #expect(viewModel.counts.count(for: .needsReply) == 2)
        #expect(viewModel.counts.count(for: .replied) == 1)
        #expect(await repo.hostReviewCalls.count == 1)

        // Calling loadInitialIfNeeded a second time does not refetch.
        await viewModel.loadInitialIfNeeded()
        #expect(await repo.hostReviewCalls.count == 1)

        viewModel.selectedFilter = .needsReply
        #expect(viewModel.filteredReviews.map(\.id) == [sampleReviewID3, sampleReviewID2])

        viewModel.selectedFilter = .replied
        #expect(viewModel.filteredReviews.map(\.id) == [sampleReviewID1])

        viewModel.selectedFilter = .all
        #expect(viewModel.filteredReviews.count == 3)

        #expect(HostReviewsFilter.all.displayLabel == "All")
        #expect(HostReviewsFilter.needsReply.displayLabel == "Needs reply")
        #expect(HostReviewsFilter.replied.displayLabel == "Replied")
        #expect(
            viewModel.resolveMediaURL(path: "/uploads/avatars/guest.jpg")?.absoluteString
                == "http://127.0.0.1:23313/uploads/avatars/guest.jpg"
        )
    }

    @Test("Validates host reply draft, submits once, updates review in place, and clears draft")
    func validateAndSubmitReplyInPlace() async {
        let repo = FakeReviewRepository()
        let pendingReview = makeSampleHostReview(
            id: sampleReviewID1,
            listingTitle: "Sunny Mission Loft",
            hostReply: nil
        )
        await repo.enqueueHostReviews(.success([pendingReview]))

        let barrier = AsyncRequestBarrier()
        let repliedItem = makeSampleReview(
            id: sampleReviewID1,
            hostReply: "Thanks so much for the kind words!",
            hostRepliedAt: "2027-06-16T08:00:00.000Z"
        )
        await repo.setReplyHandler { _, _ in
            await barrier.enterAndWaitForRelease()
            return ReplyToReviewResponse(review: repliedItem)
        }

        let viewModel = HostReviewsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        // Blank draft fails validation without calling repository.
        viewModel.updateDraft(reviewID: sampleReviewID1, text: "   ")
        let emptyResult = await viewModel.submitReply(reviewID: sampleReviewID1)
        #expect(emptyResult == false)
        #expect(viewModel.replyError(for: sampleReviewID1) != nil)
        #expect(await repo.replyCalls.isEmpty == true)

        // Over-limit draft (> 1000 scalars) fails validation.
        viewModel.updateDraft(reviewID: sampleReviewID1, text: String(repeating: "x", count: 1_001))
        let longResult = await viewModel.submitReply(reviewID: sampleReviewID1)
        #expect(longResult == false)
        #expect(viewModel.replyError(for: sampleReviewID1) != nil)
        #expect(await repo.replyCalls.isEmpty == true)

        // Valid draft trims and submits; duplicate submit while in flight is ignored.
        viewModel.updateDraft(
            reviewID: sampleReviewID1,
            text: "  Thanks so much for the kind words!  "
        )
        #expect(viewModel.replyError(for: sampleReviewID1) == nil)

        let submitTask = Task {
            await viewModel.submitReply(reviewID: sampleReviewID1)
        }
        await barrier.waitUntilEntered()
        #expect(viewModel.isSubmittingReply(for: sampleReviewID1) == true)

        let duplicateResult = await viewModel.submitReply(reviewID: sampleReviewID1)
        #expect(duplicateResult == false)
        #expect(await repo.replyCalls.count == 1)

        await barrier.release()
        let succeeded = await submitTask.value
        #expect(succeeded == true)
        #expect(viewModel.isSubmittingReply(for: sampleReviewID1) == false)
        #expect(viewModel.draftText(for: sampleReviewID1).isEmpty == true)
        #expect(viewModel.replyError(for: sampleReviewID1) == nil)
        #expect(viewModel.counts == HostReviewsCounts(all: 1, needsReply: 0, replied: 1))
        #expect(viewModel.reviews.first?.hostReply == "Thanks so much for the kind words!")
        #expect(viewModel.reviews.first?.listing.title == "Sunny Mission Loft")

        let replyCalls = await repo.replyCalls
        #expect(replyCalls.count == 1)
        #expect(replyCalls[0].payload.hostReply == "Thanks so much for the kind words!")
    }

    @Test("Handles 403 / 409 without retry and recovers load & reply network errors via retry")
    func hostReviewsErrorsAndRetry() async {
        let repo = FakeReviewRepository()
        let pendingReview = makeSampleHostReview(id: sampleReviewID1, hostReply: nil)
        let repliedReview = makeSampleReview(
            id: sampleReviewID1,
            hostReply: "Glad you enjoyed the stay!",
            hostRepliedAt: "2027-06-16T09:00:00.000Z"
        )

        await repo.enqueueHostReviews(.failure(ReviewError.network()))
        await repo.enqueueHostReviews(.success([pendingReview]))
        await repo.enqueueReply(.failure(ReviewError.forbidden("Only the listing host can reply.")))
        await repo.enqueueReply(
            .failure(ReviewError.conflict(code: "HOST_REPLY_ALREADY_EXISTS", message: ""))
        )
        await repo.enqueueReply(.failure(ReviewError.network("Server unreachable")))
        await repo.enqueueReply(.success(ReplyToReviewResponse(review: repliedReview)))

        let viewModel = HostReviewsViewModel(repository: repo)

        // Load network error -> retry recovers.
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.hasLoaded == false)
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)

        await viewModel.retry()
        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.reviews.count == 1)

        viewModel.updateDraft(reviewID: sampleReviewID1, text: "Glad you enjoyed the stay!")

        // 403 forbidden -> clear banner, no retry, draft preserved.
        let forbidden = await viewModel.submitReply(reviewID: sampleReviewID1)
        #expect(forbidden == false)
        #expect(viewModel.bannerError == "Only the listing host can reply.")
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)
        #expect(viewModel.draftText(for: sampleReviewID1) == "Glad you enjoyed the stay!")

        // 409 conflict -> clear banner, no retry.
        let conflict = await viewModel.submitReply(reviewID: sampleReviewID1)
        #expect(conflict == false)
        #expect(
            viewModel.bannerError
                == "A public host reply has already been posted for this review."
        )
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)

        // Network error on reply -> retry submits current draft and updates review in place.
        let networkFailed = await viewModel.submitReply(reviewID: sampleReviewID1)
        #expect(networkFailed == false)
        #expect(viewModel.bannerError == "Server unreachable")
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)

        viewModel.updateDraft(
            reviewID: sampleReviewID1,
            text: "Glad you enjoyed the stay — welcome back anytime!"
        )
        await viewModel.retry()
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)
        #expect(viewModel.reviews.first?.hostReply == "Glad you enjoyed the stay!")
        #expect(viewModel.draftText(for: sampleReviewID1).isEmpty == true)
        #expect(
            await repo.replyCalls.last?.payload.hostReply
                == "Glad you enjoyed the stay — welcome back anytime!"
        )
    }
}
