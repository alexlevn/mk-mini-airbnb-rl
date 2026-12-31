package com.miniairbnb.app

import com.miniairbnb.app.data.FavoriteRepository
import com.miniairbnb.app.data.ReviewRepository
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.CreateBookingReviewResultData
import com.miniairbnb.app.domain.FavoriteItem
import com.miniairbnb.app.domain.FavoriteResult
import com.miniairbnb.app.domain.HostReviewItem
import com.miniairbnb.app.domain.HostReviewListingSummary
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingRatingSummary
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.MAX_HOST_REPLY_LENGTH
import com.miniairbnb.app.domain.MAX_REVIEW_COMMENT_LENGTH
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingSummary
import com.miniairbnb.app.domain.ReviewAuthor
import com.miniairbnb.app.domain.ReviewItem
import com.miniairbnb.app.domain.ReviewResult
import com.miniairbnb.app.ui.reviews.BookingReviewViewModel
import com.miniairbnb.app.ui.reviews.HostReviewsFilter
import com.miniairbnb.app.ui.reviews.HostReviewsViewModel
import com.miniairbnb.app.ui.wishlist.WishlistViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class WishlistAndReviewsViewModelsTest {
    private val hostId = "110e8400-e29b-41d4-a716-446655440001"
    private val guestId = "220e8400-e29b-41d4-a716-446655440001"
    private val listingAId = "330e8400-e29b-41d4-a716-446655440001"
    private val listingBId = "330e8400-e29b-41d4-a716-446655440002"
    private val listingCId = "330e8400-e29b-41d4-a716-446655440003"
    private val bookingId = "440e8400-e29b-41d4-a716-446655440001"
    private val reviewAId = "550e8400-e29b-41d4-a716-446655440001"
    private val reviewBId = "550e8400-e29b-41d4-a716-446655440002"
    private val reviewCId = "550e8400-e29b-41d4-a716-446655440003"

    @Test
    fun `wishlist loads once, sorts newest first with id tiebreaker, and resolves media URLs`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeFavoriteRepository()
        val older = FavoriteItem(
            listing = sampleListing(id = listingAId, title = "Older Loft", isFavorited = true),
            favoritedAt = "2027-06-08T10:00:00.000Z"
        )
        val tiedLowerId = FavoriteItem(
            listing = sampleListing(id = listingBId, title = "Tied B", isFavorited = true),
            favoritedAt = "2027-06-09T12:00:00.000Z"
        )
        val tiedHigherId = FavoriteItem(
            listing = sampleListing(id = listingCId, title = "Tied C", isFavorited = true),
            favoritedAt = "2027-06-09T12:00:00.000Z"
        )
        repository.fetchResponses.addLast(FavoriteResult.Success(listOf(older, tiedLowerId, tiedHigherId)))

        val viewModel = WishlistViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        val state = viewModel.uiState.value
        assertTrue(state.hasLoaded)
        assertFalse(state.isLoading)
        assertNull(state.bannerError)
        assertEquals(listOf(listingCId, listingBId, listingAId), state.favorites.map { it.listing.id })
        assertEquals(setOf(listingAId, listingBId, listingCId), state.favoriteIds)
        assertTrue(viewModel.isFavorited(listingBId))
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/loft.jpg",
            viewModel.resolveMediaUrl("/uploads/listings/loft.jpg")
        )

        // Repeat loadInitialIfNeeded is a no-op once loaded.
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(1, repository.fetchCallCount)
    }

    @Test
    fun `wishlist toggleFavorite adds and removes stays and updates favorites and favoriteIds`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeFavoriteRepository()
        val savedListingA = FavoriteItem(
            listing = sampleListing(id = listingAId, title = "Marina Loft", isFavorited = true),
            favoritedAt = "2027-06-10T10:00:00.000Z"
        )
        repository.fetchResponses.addLast(FavoriteResult.Success(emptyList()))
        repository.addResponses.addLast(FavoriteResult.Success(savedListingA))
        repository.removeResponses.addLast(FavoriteResult.Success(listingAId))

        val viewModel = WishlistViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertFalse(viewModel.isFavorited(listingAId))

        // First toggle adds listingA.
        viewModel.toggleFavorite(listingAId)
        advanceUntilIdle()
        assertEquals(listOf(listingAId), repository.addCalls)
        assertTrue(viewModel.isFavorited(listingAId))
        assertEquals(listOf(savedListingA), viewModel.uiState.value.favorites)

        // Second toggle removes listingA.
        viewModel.toggleFavorite(listingAId)
        advanceUntilIdle()
        assertEquals(listOf(listingAId), repository.removeCalls)
        assertFalse(viewModel.isFavorited(listingAId))
        assertTrue(viewModel.uiState.value.favorites.isEmpty())
    }

    @Test
    fun `wishlist concurrent toggle lock blocks duplicate taps on same listing while allowing distinct listings`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val repository = FakeFavoriteRepository()
            val gateA = CompletableDeferred<Unit>()
            val gateB = CompletableDeferred<Unit>()

            repository.addHandler = { listingId ->
                when (listingId) {
                    listingAId -> {
                        gateA.await()
                        FavoriteResult.Success(
                            FavoriteItem(
                                listing = sampleListing(id = listingAId, title = "Stay A", isFavorited = true),
                                favoritedAt = "2027-06-10T10:00:00.000Z"
                            )
                        )
                    }

                    else -> {
                        gateB.await()
                        FavoriteResult.Success(
                            FavoriteItem(
                                listing = sampleListing(id = listingBId, title = "Stay B", isFavorited = true),
                                favoritedAt = "2027-06-10T11:00:00.000Z"
                            )
                        )
                    }
                }
            }

            val viewModel = WishlistViewModel(repository = repository, dispatcher = dispatcher)

            // Trigger duplicate toggles on listingA and a concurrent toggle on listingB.
            viewModel.toggleFavorite(listingAId)
            viewModel.toggleFavorite(listingAId)
            viewModel.toggleFavorite(listingBId)
            runCurrent()

            assertEquals(listOf(listingAId, listingBId), repository.addCalls)
            assertEquals(setOf(listingAId, listingBId), viewModel.uiState.value.togglingListingIds)
            assertTrue(viewModel.isToggling(listingAId))
            assertTrue(viewModel.isToggling(listingBId))

            // Stale syncKnownState for an in-flight listing must not clobber the active toggle.
            viewModel.syncKnownState(listingId = listingAId, isFavorited = false)
            assertTrue(viewModel.isToggling(listingAId))

            // Finish listingB first, then listingA.
            gateB.complete(Unit)
            runCurrent()
            assertTrue(viewModel.isFavorited(listingBId))
            assertFalse(viewModel.isToggling(listingBId))
            assertTrue(viewModel.isToggling(listingAId))

            gateA.complete(Unit)
            advanceUntilIdle()
            assertEquals(setOf(listingAId, listingBId), viewModel.uiState.value.favoriteIds)
            assertEquals(listOf(listingBId, listingAId), viewModel.uiState.value.favorites.map { it.listing.id })
            assertTrue(viewModel.uiState.value.togglingListingIds.isEmpty())
        }

    @Test
    fun `wishlist network error on load and toggle sets retry state and retry recovers cleanly`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeFavoriteRepository()
        val savedListing = FavoriteItem(
            listing = sampleListing(id = listingAId, title = "Sunset Villa", isFavorited = true),
            favoritedAt = "2027-06-10T10:00:00.000Z"
        )
        repository.fetchResponses.addLast(FavoriteResult.NetworkError(""))
        repository.fetchResponses.addLast(FavoriteResult.Success(emptyList()))
        repository.addResponses.addLast(FavoriteResult.NetworkError("Offline while saving."))
        repository.addResponses.addLast(FavoriteResult.Success(savedListing))

        val viewModel = WishlistViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        val loadError = viewModel.uiState.value
        assertFalse(loadError.hasLoaded)
        assertTrue(loadError.isNetworkError)
        assertTrue(loadError.canRetry)
        assertEquals(WishlistViewModel.NETWORK_ERROR_MESSAGE, loadError.bannerError)

        // Retry recovers the initial load.
        viewModel.retry()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.hasLoaded)
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)

        // Toggle fails with network error, then retry replays the same addFavorite call.
        viewModel.toggleFavorite(listingAId)
        advanceUntilIdle()
        assertEquals("Offline while saving.", viewModel.uiState.value.bannerError)
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertFalse(viewModel.isFavorited(listingAId))

        viewModel.retry()
        advanceUntilIdle()
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)
        assertTrue(viewModel.isFavorited(listingAId))
        assertEquals(listOf(listingAId, listingAId), repository.addCalls)
    }

    @Test
    fun `wishlist syncKnownStates updates ids, 404 evicts listing, and unauthorized clears state`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeFavoriteRepository()
        val initialFavorite = FavoriteItem(
            listing = sampleListing(id = listingAId, title = "Old Title", isFavorited = true),
            favoritedAt = "2027-06-10T10:00:00.000Z"
        )
        repository.fetchResponses.addLast(FavoriteResult.Success(listOf(initialFavorite)))
        repository.addResponses.addLast(
            FavoriteResult.ApiError(statusCode = 404, code = "NOT_FOUND", message = "Listing not found.")
        )
        repository.fetchResponses.addLast(FavoriteResult.Unauthorized)

        val viewModel = WishlistViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        // syncKnownStates refreshes existing favorite listing metadata and adds newly favorited id.
        viewModel.syncKnownStates(
            listOf(
                sampleListing(id = listingAId, title = "Updated Title", isFavorited = true),
                sampleListing(id = listingBId, title = "New Fav", isFavorited = true)
            )
        )
        assertEquals("Updated Title", viewModel.uiState.value.favorites.single().listing.title)
        assertEquals(setOf(listingAId, listingBId), viewModel.uiState.value.favoriteIds)

        // 404 on addFavorite is non-retryable and ensures listingC is not marked favorited.
        viewModel.toggleFavorite(listingCId)
        advanceUntilIdle()
        assertEquals("Listing not found.", viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)
        assertFalse(viewModel.isFavorited(listingCId))

        // Unauthorized clears favorites and disables retry.
        viewModel.refresh()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isUnauthorized)
        assertTrue(viewModel.uiState.value.favorites.isEmpty())
        assertTrue(viewModel.uiState.value.favoriteIds.isEmpty())
        assertFalse(viewModel.uiState.value.canRetry)
    }

    @Test
    fun `booking review validates rating and comment bounds without calling repository`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeReviewRepository()
        val viewModel = BookingReviewViewModel(
            bookingId = bookingId,
            repository = repository,
            dispatcher = dispatcher
        )

        assertEquals(5, viewModel.uiState.value.selectedRating)
        assertFalse(viewModel.uiState.value.hasSubmittedReview)

        // Invalid rating (0) and short trimmed comment (< 10 chars) both surface inline field errors.
        viewModel.onRatingSelected(0)
        viewModel.onCommentChanged("   short   ")
        viewModel.submitReview()
        advanceUntilIdle()

        assertEquals(0, repository.createCalls.size)
        assertNotNull(viewModel.uiState.value.ratingError)
        assertNotNull(viewModel.uiState.value.commentError)
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)

        // Updating rating and comment clears their respective field errors.
        viewModel.onRatingSelected(4)
        assertNull(viewModel.uiState.value.ratingError)
        assertNotNull(viewModel.uiState.value.commentError)

        viewModel.onCommentChanged("a".repeat(MAX_REVIEW_COMMENT_LENGTH + 1))
        assertNull(viewModel.uiState.value.commentError)
        assertEquals(MAX_REVIEW_COMMENT_LENGTH + 1, viewModel.uiState.value.trimmedCommentLength)

        // Over-limit comment fails validation cleanly.
        viewModel.submitReview()
        advanceUntilIdle()
        assertEquals(0, repository.createCalls.size)
        assertNull(viewModel.uiState.value.ratingError)
        assertNotNull(viewModel.uiState.value.commentError)
    }

    @Test
    fun `booking review submits valid review, clears draft, invokes onCreated, and blocks duplicate submit`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val repository = FakeReviewRepository()
            val createdReview = sampleReviewItem(
                id = reviewAId,
                bookingId = bookingId,
                rating = 5,
                comment = "Spotless loft with sunny harbor views and easy check-in."
            )
            val ratingSummary = ListingRatingSummary(listingId = listingAId, avgRating = 4.8, reviewCount = 5)
            repository.createResponses.addLast(
                ReviewResult.Success(
                    CreateBookingReviewResultData(
                        review = createdReview,
                        listingRating = ratingSummary
                    )
                )
            )

            val viewModel = BookingReviewViewModel(
                bookingId = bookingId,
                repository = repository,
                dispatcher = dispatcher
            )
            viewModel.onRatingSelected(5)
            viewModel.onCommentChanged("  Spotless loft with sunny harbor views and easy check-in.  ")

            var callbackData: CreateBookingReviewResultData? = null
            viewModel.submitReview { callbackData = it }
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isSubmitting)
            assertTrue(state.hasSubmittedReview)
            assertEquals(createdReview, state.submittedReview)
            assertEquals("", state.commentDraft)
            assertNull(state.bannerError)
            assertEquals(createdReview, callbackData?.review)
            assertEquals(ratingSummary, callbackData?.listingRating)
            assertEquals(1, repository.createCalls.size)
            assertEquals(
                "Spotless loft with sunny harbor views and easy check-in.",
                repository.createCalls.single().comment
            )

            // Submitting again once submittedReview exists is ignored.
            viewModel.submitReview()
            advanceUntilIdle()
            assertEquals(1, repository.createCalls.size)
        }

    @Test
    fun `booking review handles 409 conflict without retry and syncSubmittedReview updates state`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeReviewRepository()
        repository.createResponses.addLast(
            ReviewResult.ApiError(
                statusCode = 409,
                code = BookingReviewViewModel.REVIEW_ALREADY_EXISTS_CODE,
                message = "A review already exists for this booking."
            )
        )

        val viewModel = BookingReviewViewModel(
            bookingId = bookingId,
            repository = repository,
            dispatcher = dispatcher
        )
        viewModel.onCommentChanged("Great neighborhood and quiet apartment for our trip.")
        viewModel.submitReview()
        advanceUntilIdle()

        val conflictState = viewModel.uiState.value
        assertEquals("A review already exists for this booking.", conflictState.bannerError)
        assertTrue(conflictState.isReviewAlreadyExistsConflict)
        assertFalse(conflictState.isNetworkError)
        assertFalse(conflictState.canRetry)

        // Retry is a no-op on 409 conflict.
        viewModel.retry()
        advanceUntilIdle()
        assertEquals(1, repository.createCalls.size)

        // Syncing the existing review from booking detail clears the conflict banner and locks the form.
        val synced = sampleReviewItem(id = reviewAId, bookingId = bookingId, rating = 4)
        viewModel.syncSubmittedReview(synced)
        assertEquals(synced, viewModel.uiState.value.submittedReview)
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.isReviewAlreadyExistsConflict)

        // Syncing null does not erase an already-synced review.
        viewModel.syncSubmittedReview(null)
        assertEquals(synced, viewModel.uiState.value.submittedReview)
    }

    @Test
    fun `booking review network error allows retry with edited comment and still invokes onCreated`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeReviewRepository()
        val updatedComment = "Updated review after reconnecting — super clean and bright."
        val createdReview = sampleReviewItem(
            id = reviewAId,
            bookingId = bookingId,
            rating = 4,
            comment = updatedComment
        )
        repository.createResponses.addLast(ReviewResult.NetworkError("Connection timed out."))
        repository.createResponses.addLast(
            ReviewResult.Success(
                CreateBookingReviewResultData(
                    review = createdReview,
                    listingRating = ListingRatingSummary(listingId = listingAId, avgRating = 4.0, reviewCount = 1)
                )
            )
        )

        val viewModel = BookingReviewViewModel(
            bookingId = bookingId,
            repository = repository,
            dispatcher = dispatcher
        )
        viewModel.onRatingSelected(4)
        viewModel.onCommentChanged("Initial review draft before timeout.")

        var callbackReview: ReviewItem? = null
        viewModel.submitReview { callbackReview = it.review }
        advanceUntilIdle()

        assertEquals("Connection timed out.", viewModel.uiState.value.bannerError)
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertNull(callbackReview)

        // Edit the comment before tapping Retry; retry must re-validate and send the updated text.
        viewModel.onCommentChanged(updatedComment)
        viewModel.retry()
        advanceUntilIdle()

        assertEquals(createdReview, viewModel.uiState.value.submittedReview)
        assertEquals(createdReview, callbackReview)
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)
        assertEquals(updatedComment, repository.createCalls.last().comment)
    }

    @Test
    fun `host reviews loads once, sorts newest first, filters All Needs reply and Replied, and drops replied drafts`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val repository = FakeReviewRepository()
            val olderReplied = sampleHostReviewItem(
                id = reviewAId,
                createdAt = "2027-06-08T10:00:00.000Z",
                hostReply = "Thank you for visiting!",
                hostRepliedAt = "2027-06-08T14:00:00.000Z"
            )
            val newerPending = sampleHostReviewItem(
                id = reviewBId,
                createdAt = "2027-06-09T12:00:00.000Z",
                hostReply = null,
                hostRepliedAt = null
            )
            val tiedHigherPending = sampleHostReviewItem(
                id = reviewCId,
                createdAt = "2027-06-09T12:00:00.000Z",
                hostReply = null,
                hostRepliedAt = null
            )
            repository.hostReviewsResponses.addLast(
                ReviewResult.Success(listOf(olderReplied, newerPending, tiedHigherPending))
            )

            val viewModel = HostReviewsViewModel(
                repository = repository,
                listingId = listingAId,
                dispatcher = dispatcher
            )
            // Seed a stale draft on a review that turns out to already be replied on the server.
            viewModel.onReplyDraftChanged(reviewAId, "Stale draft")
            viewModel.onReplyDraftChanged(reviewBId, "In-progress draft")

            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertTrue(state.hasLoaded)
            assertFalse(state.isLoading)
            assertEquals(listOf(listingAId), repository.hostReviewsCalls)
            assertEquals(listOf(reviewCId, reviewBId, reviewAId), state.reviews.map { it.id })
            assertEquals(3, state.allCount)
            assertEquals(2, state.needsReplyCount)
            assertEquals(1, state.repliedCount)
            assertEquals("", state.draftText(reviewAId))
            assertEquals("In-progress draft", state.draftText(reviewBId))
            assertEquals(
                "http://10.0.2.2:23313/uploads/avatars/guest.jpg",
                viewModel.resolveMediaUrl("/uploads/avatars/guest.jpg")
            )

            // Repeat loadInitialIfNeeded is ignored once loaded.
            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()
            assertEquals(1, repository.hostReviewsCalls.size)

            viewModel.selectFilter(HostReviewsFilter.NEEDS_REPLY)
            assertEquals(listOf(reviewCId, reviewBId), viewModel.uiState.value.filteredReviews.map { it.id })

            viewModel.selectFilter(HostReviewsFilter.REPLIED)
            assertEquals(listOf(reviewAId), viewModel.uiState.value.filteredReviews.map { it.id })

            viewModel.selectFilter(HostReviewsFilter.ALL)
            assertEquals(3, viewModel.uiState.value.filteredReviews.size)
        }

    @Test
    fun `host reviews validates reply draft and posts public reply updating item and counts`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeReviewRepository()
        val pending = sampleHostReviewItem(id = reviewAId, hostReply = null, hostRepliedAt = null)
        val replied = pending.toReviewItem().copy(
            hostReply = "So glad you enjoyed the stay!",
            hostRepliedAt = "2027-06-15T09:00:00.000Z"
        )
        repository.hostReviewsResponses.addLast(ReviewResult.Success(listOf(pending)))
        repository.replyResponses.addLast(ReviewResult.Success(replied))

        val viewModel = HostReviewsViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        // Blank draft fails validation locally without calling repository.
        viewModel.onReplyDraftChanged(reviewAId, "   ")
        viewModel.submitReply(reviewAId)
        advanceUntilIdle()
        assertEquals(0, repository.replyCalls.size)
        assertNotNull(viewModel.uiState.value.replyError(reviewAId))

        // Over-limit draft also fails validation locally.
        viewModel.onReplyDraftChanged(reviewAId, "x".repeat(MAX_HOST_REPLY_LENGTH + 1))
        assertNull(viewModel.uiState.value.replyError(reviewAId))
        viewModel.submitReply(reviewAId)
        advanceUntilIdle()
        assertEquals(0, repository.replyCalls.size)
        assertNotNull(viewModel.uiState.value.replyError(reviewAId))

        // Valid trimmed draft succeeds and moves item from Needs reply to Replied.
        viewModel.onReplyDraftChanged(reviewAId, "  So glad you enjoyed the stay!  ")
        viewModel.submitReply(reviewAId)
        advanceUntilIdle()

        val state = viewModel.uiState.value
        assertEquals(1, repository.replyCalls.size)
        assertEquals("So glad you enjoyed the stay!", repository.replyCalls.single().second)
        assertEquals(0, state.needsReplyCount)
        assertEquals(1, state.repliedCount)
        assertEquals("So glad you enjoyed the stay!", state.reviews.single().hostReply)
        assertEquals("2027-06-15T09:00:00.000Z", state.reviews.single().hostRepliedAt)
        assertEquals("", state.draftText(reviewAId))
        assertNull(state.replyError(reviewAId))
    }

    @Test
    fun `host reviews handles 403 forbidden and 409 conflict as non-retryable and retries network errors`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeReviewRepository()
        val reviewA = sampleHostReviewItem(id = reviewAId, hostReply = null)
        val reviewB = sampleHostReviewItem(id = reviewBId, hostReply = null)
        repository.hostReviewsResponses.addLast(ReviewResult.NetworkError(""))
        repository.hostReviewsResponses.addLast(ReviewResult.Success(listOf(reviewA, reviewB)))
        repository.replyResponses.addLast(
            ReviewResult.ApiError(
                statusCode = 403,
                code = "FORBIDDEN",
                message = "Only the listing host can reply to this review."
            )
        )
        repository.replyResponses.addLast(
            ReviewResult.ApiError(
                statusCode = 409,
                code = HostReviewsViewModel.HOST_REPLY_ALREADY_EXISTS_CODE,
                message = "A reply has already been posted."
            )
        )
        repository.replyResponses.addLast(ReviewResult.NetworkError("Lost connection."))
        repository.replyResponses.addLast(
            ReviewResult.Success(
                reviewB.toReviewItem().copy(
                    hostReply = "Edited reply after reconnect.",
                    hostRepliedAt = "2027-06-16T10:00:00.000Z"
                )
            )
        )

        val viewModel = HostReviewsViewModel(repository = repository, dispatcher = dispatcher)

        // Initial load network error -> retry recovers.
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertEquals(HostReviewsViewModel.NETWORK_ERROR_MESSAGE, viewModel.uiState.value.bannerError)

        viewModel.retry()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.hasLoaded)
        assertNull(viewModel.uiState.value.bannerError)

        // 403 forbidden on reply -> non-retryable.
        viewModel.onReplyDraftChanged(reviewAId, "Thanks for staying!")
        viewModel.submitReply(reviewAId)
        advanceUntilIdle()
        assertEquals("Only the listing host can reply to this review.", viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)
        viewModel.retry()
        advanceUntilIdle()
        assertEquals(1, repository.replyCalls.size)

        // 409 conflict on reply -> non-retryable.
        viewModel.submitReply(reviewAId)
        advanceUntilIdle()
        assertEquals("A reply has already been posted.", viewModel.uiState.value.bannerError)
        assertEquals(HostReviewsViewModel.HOST_REPLY_ALREADY_EXISTS_CODE, viewModel.uiState.value.lastErrorCode)
        assertFalse(viewModel.uiState.value.canRetry)

        // Network error on replyB -> edit draft -> retry sends edited draft and succeeds.
        viewModel.onReplyDraftChanged(reviewBId, "Initial reply draft.")
        viewModel.submitReply(reviewBId)
        advanceUntilIdle()
        assertEquals("Lost connection.", viewModel.uiState.value.bannerError)
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)

        viewModel.onReplyDraftChanged(reviewBId, "Edited reply after reconnect.")
        viewModel.retry()
        advanceUntilIdle()
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)
        assertEquals("Edited reply after reconnect.", repository.replyCalls.last().second)
        assertTrue(viewModel.uiState.value.reviews.first { it.id == reviewBId }.hasHostReply)
    }

    @Test
    fun `host reviews concurrent lock prevents duplicate replies to same review`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeReviewRepository()
        val reviewA = sampleHostReviewItem(id = reviewAId, hostReply = null)
        repository.hostReviewsResponses.addLast(ReviewResult.Success(listOf(reviewA)))

        val replyGate = CompletableDeferred<Unit>()
        repository.replyHandler = { reviewId, hostReply ->
            replyGate.await()
            ReviewResult.Success(
                reviewA.toReviewItem().copy(
                    id = reviewId,
                    hostReply = hostReply,
                    hostRepliedAt = "2027-06-16T12:00:00.000Z"
                )
            )
        }

        val viewModel = HostReviewsViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        viewModel.onReplyDraftChanged(reviewAId, "Welcome back anytime!")
        viewModel.submitReply(reviewAId)
        viewModel.submitReply(reviewAId)
        runCurrent()

        assertEquals(1, repository.replyCalls.size)
        assertTrue(viewModel.uiState.value.isSubmittingReply(reviewAId))

        replyGate.complete(Unit)
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.isSubmittingReply(reviewAId))
        assertEquals("Welcome back anytime!", viewModel.uiState.value.reviews.single().hostReply)
    }

    @Test
    fun `booking review ignores late failure if syncSubmittedReview already populated review`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeReviewRepository()
        val submitGate = CompletableDeferred<Unit>()
        repository.createHandler = { _, _, _ ->
            submitGate.await()
            ReviewResult.ApiError(
                statusCode = 409,
                code = BookingReviewViewModel.REVIEW_ALREADY_EXISTS_CODE,
                message = "Review already exists."
            )
        }

        val viewModel = BookingReviewViewModel(
            bookingId = bookingId,
            repository = repository,
            dispatcher = dispatcher
        )
        viewModel.onCommentChanged("Very cozy apartment close to transit and cafes.")
        viewModel.submitReview()
        runCurrent()
        assertTrue(viewModel.uiState.value.isSubmitting)

        val synced = sampleReviewItem(id = reviewAId, bookingId = bookingId, rating = 5)
        viewModel.syncSubmittedReview(synced)

        submitGate.complete(Unit)
        advanceUntilIdle()

        assertFalse(viewModel.uiState.value.isSubmitting)
        assertEquals(synced, viewModel.uiState.value.submittedReview)
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.isReviewAlreadyExistsConflict)
    }

    private fun sampleListing(id: String, title: String, isFavorited: Boolean = false): PublicListingSummary =
        PublicListingSummary(
            id = id,
            hostId = hostId,
            title = title,
            description = "Bright coastal apartment.",
            propertyType = PropertyType.APARTMENT,
            city = "San Francisco",
            neighborhood = "Marina",
            houseRules = null,
            maxGuests = 4,
            bedrooms = 2,
            beds = 2,
            bathrooms = 1.5,
            amenities = listOf(ListingAmenity.WIFI),
            nightlyPriceCents = 15_000L,
            cleaningFeeCents = 3_500L,
            minNights = 2,
            cancellationPolicy = CancellationPolicy.MODERATE,
            status = ListingStatus.PUBLISHED,
            avgRating = 4.8,
            reviewCount = 4,
            photos = emptyList(),
            createdAt = "2027-06-01T10:00:00.000Z",
            updatedAt = "2027-06-02T10:00:00.000Z",
            isFavorited = isFavorited
        )

    private fun sampleReviewItem(
        id: String,
        bookingId: String = this.bookingId,
        rating: Int = 5,
        comment: String = "Spotless loft with easy self check-in and bright light.",
        hostReply: String? = null,
        hostRepliedAt: String? = null,
        createdAt: String = "2027-06-14T18:00:00.000Z"
    ): ReviewItem = ReviewItem(
        id = id,
        bookingId = bookingId,
        listingId = listingAId,
        guestId = guestId,
        rating = rating,
        comment = comment,
        hostReply = hostReply,
        hostRepliedAt = hostRepliedAt,
        createdAt = createdAt,
        guest = ReviewAuthor(
            id = guestId,
            fullName = "Alex Guest",
            avatarUrl = "/uploads/avatars/guest.jpg"
        )
    )

    private fun sampleHostReviewItem(
        id: String,
        rating: Int = 5,
        comment: String = "Spotless loft with easy self check-in and bright light.",
        hostReply: String? = null,
        hostRepliedAt: String? = null,
        createdAt: String = "2027-06-14T18:00:00.000Z"
    ): HostReviewItem = HostReviewItem(
        id = id,
        bookingId = bookingId,
        listingId = listingAId,
        guestId = guestId,
        rating = rating,
        comment = comment,
        hostReply = hostReply,
        hostRepliedAt = hostRepliedAt,
        createdAt = createdAt,
        guest = ReviewAuthor(
            id = guestId,
            fullName = "Alex Guest",
            avatarUrl = "/uploads/avatars/guest.jpg"
        ),
        listing = HostReviewListingSummary(
            id = listingAId,
            title = "Sunny Marina Loft",
            city = "San Francisco",
            neighborhood = "Marina",
            coverPhotoUrl = "/uploads/listings/loft.jpg"
        )
    )

    private class FakeFavoriteRepository : FavoriteRepository {
        val fetchResponses = ArrayDeque<FavoriteResult<List<FavoriteItem>>>()
        val addResponses = ArrayDeque<FavoriteResult<FavoriteItem>>()
        val removeResponses = ArrayDeque<FavoriteResult<String>>()

        var addHandler: (suspend (String) -> FavoriteResult<FavoriteItem>)? = null
        var removeHandler: (suspend (String) -> FavoriteResult<String>)? = null

        var fetchCallCount = 0
        val addCalls = mutableListOf<String>()
        val removeCalls = mutableListOf<String>()

        override suspend fun fetchFavorites(): FavoriteResult<List<FavoriteItem>> {
            fetchCallCount += 1
            return fetchResponses.removeFirstOrNull()
                ?: FavoriteResult.NetworkError("Missing stubbed favorites response.")
        }

        override suspend fun addFavorite(listingId: String): FavoriteResult<FavoriteItem> {
            addCalls.add(listingId)
            addHandler?.let { return it(listingId) }
            return addResponses.removeFirstOrNull()
                ?: FavoriteResult.NetworkError("Missing stubbed addFavorite response.")
        }

        override suspend fun removeFavorite(listingId: String): FavoriteResult<String> {
            removeCalls.add(listingId)
            removeHandler?.let { return it(listingId) }
            return removeResponses.removeFirstOrNull()
                ?: FavoriteResult.NetworkError("Missing stubbed removeFavorite response.")
        }

        override fun resolveMediaUrl(path: String?): String? = path?.let { "http://10.0.2.2:23313$it" }
    }

    private data class CreateReviewCall(
        val bookingId: String,
        val rating: Int,
        val comment: String
    )

    private class FakeReviewRepository : ReviewRepository {
        val createResponses = ArrayDeque<ReviewResult<CreateBookingReviewResultData>>()
        val replyResponses = ArrayDeque<ReviewResult<ReviewItem>>()
        val hostReviewsResponses = ArrayDeque<ReviewResult<List<HostReviewItem>>>()

        var createHandler: (suspend (String, Int, String) -> ReviewResult<CreateBookingReviewResultData>)? = null
        var replyHandler: (suspend (String, String) -> ReviewResult<ReviewItem>)? = null

        val createCalls = mutableListOf<CreateReviewCall>()
        val replyCalls = mutableListOf<Pair<String, String>>()
        val hostReviewsCalls = mutableListOf<String?>()

        override suspend fun createBookingReview(
            bookingId: String,
            rating: Int,
            comment: String
        ): ReviewResult<CreateBookingReviewResultData> {
            createCalls.add(CreateReviewCall(bookingId = bookingId, rating = rating, comment = comment))
            createHandler?.let { return it(bookingId, rating, comment) }
            return createResponses.removeFirstOrNull()
                ?: ReviewResult.NetworkError("Missing stubbed createBookingReview response.")
        }

        override suspend fun replyToReview(reviewId: String, hostReply: String): ReviewResult<ReviewItem> {
            replyCalls.add(reviewId to hostReply)
            replyHandler?.let { return it(reviewId, hostReply) }
            return replyResponses.removeFirstOrNull()
                ?: ReviewResult.NetworkError("Missing stubbed replyToReview response.")
        }

        override suspend fun fetchHostReviews(listingId: String?): ReviewResult<List<HostReviewItem>> {
            hostReviewsCalls.add(listingId)
            return hostReviewsResponses.removeFirstOrNull()
                ?: ReviewResult.NetworkError("Missing stubbed fetchHostReviews response.")
        }

        override fun resolveMediaUrl(path: String?): String? = path?.let { "http://10.0.2.2:23313$it" }
    }
}
