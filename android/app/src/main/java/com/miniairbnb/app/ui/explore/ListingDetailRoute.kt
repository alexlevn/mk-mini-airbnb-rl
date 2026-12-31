package com.miniairbnb.app.ui.explore

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.miniairbnb.app.R
import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.data.ExploreRepository
import com.miniairbnb.app.data.ReviewRepository
import com.miniairbnb.app.domain.ConversationResult
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.domain.ReviewResult
import com.miniairbnb.app.domain.validateHostReplyInput
import com.miniairbnb.app.ui.reviews.ListingReviewReplyError
import com.miniairbnb.app.ui.reviews.ListingReviewsReplyState
import com.miniairbnb.app.ui.reviews.ListingReviewsSection
import com.miniairbnb.app.ui.trips.BookingRequestViewModel
import com.miniairbnb.app.ui.wishlist.FavoriteHeartButton
import com.miniairbnb.app.ui.wishlist.FavoriteHeartButtonStyle
import com.miniairbnb.app.ui.wishlist.WishlistViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

@Composable
fun ListingDetailRoute(
    detailKey: String,
    listingId: String,
    wishlistViewModel: WishlistViewModel,
    exploreRepository: ExploreRepository,
    bookingRepository: BookingRepository,
    conversationRepository: ConversationRepository,
    reviewRepository: ReviewRepository,
    currentUserId: String,
    initialCheckIn: String?,
    initialCheckOut: String?,
    initialGuests: Int?,
    onNavigateBack: () -> Unit,
    onBookingCreated: (GuestBookingDetail) -> Unit,
    onOpenConversation: (ConversationSummary) -> Unit,
    modifier: Modifier = Modifier,
    onHostReviewReplied: () -> Unit = {}
) {
    val viewModel: ListingDetailViewModel = viewModel(
        key = detailKey,
        factory = ListingDetailViewModel.factory(
            listingId = listingId,
            repository = exploreRepository,
            initialCheckIn = initialCheckIn,
            initialCheckOut = initialCheckOut,
            initialGuests = initialGuests
        )
    )
    val bookingViewModel: BookingRequestViewModel = viewModel(
        key = "$detailKey:booking",
        factory = BookingRequestViewModel.factory(repository = bookingRepository)
    )
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val bookingUiState by bookingViewModel.uiState.collectAsStateWithLifecycle()
    val wishlistUiState by wishlistViewModel.uiState.collectAsStateWithLifecycle()
    val coroutineScope = rememberCoroutineScope()
    val currentDetailKey by rememberUpdatedState(detailKey)
    val currentOnBookingCreated by rememberUpdatedState(onBookingCreated)
    val currentOnOpenConversation by rememberUpdatedState(onOpenConversation)
    val currentOnHostReviewReplied by rememberUpdatedState(onHostReviewReplied)
    val networkErrorMessage = stringResource(R.string.messaging_open_error_network)
    val unauthorizedErrorMessage = stringResource(R.string.messaging_open_error_unauthorized)
    val fallbackApiErrorMessage = stringResource(R.string.health_error_api_fallback_message)
    val replyConflictFallback = stringResource(R.string.listing_reviews_reply_conflict_fallback)
    val replyForbiddenFallback = stringResource(R.string.listing_reviews_reply_forbidden_fallback)
    val replyNotFoundFallback = stringResource(R.string.listing_reviews_reply_not_found_fallback)
    val replyErrorFallback = stringResource(R.string.listing_reviews_reply_error_fallback)

    var hasRequestedInitialLoad by rememberSaveable(detailKey) { mutableStateOf(false) }
    var favoriteMutationVersion by remember(detailKey) { mutableIntStateOf(0) }
    var detailSyncToken by remember(detailKey) {
        mutableIntStateOf(
            if (viewModel.uiState.value.isLoadingDetail || viewModel.uiState.value.isLoadingMonth) 1 else 0
        )
    }
    var isOpeningConversation by remember(detailKey) { mutableStateOf(false) }
    var messageHostError by rememberSaveable(detailKey) { mutableStateOf<String?>(null) }
    var isMessageHostNetworkError by rememberSaveable(detailKey) { mutableStateOf(false) }
    var canRetryMessageHost by rememberSaveable(detailKey) { mutableStateOf(false) }
    var openConversationJob by remember { mutableStateOf<Job?>(null) }

    var expandedReplyReviewIds by rememberSaveable(detailKey, stateSaver = stringSetSaver) {
        mutableStateOf(emptySet())
    }
    var replyDrafts by rememberSaveable(detailKey, stateSaver = stringMapSaver) {
        mutableStateOf(emptyMap())
    }
    var replyValidationErrors by remember(detailKey) { mutableStateOf<Map<String, String>>(emptyMap()) }
    var replySubmitErrors by remember(detailKey) { mutableStateOf<Map<String, ListingReviewReplyError>>(emptyMap()) }
    var submittingReviewId by remember(detailKey) { mutableStateOf<String?>(null) }
    var replyJob by remember { mutableStateOf<Job?>(null) }

    val triggerDetailWithFavoriteSync: (() -> Unit) -> Unit = { action ->
        val before = viewModel.uiState.value
        action()
        val after = viewModel.uiState.value
        val isBusy = after.isLoadingDetail || after.isLoadingMonth
        val completedSynchronously = after !== before &&
            after.hasLoadedDetail &&
            after.detailError == null &&
            !after.isNotFound &&
            after.listing != null
        if (isBusy || completedSynchronously) {
            detailSyncToken += 1
        }
    }

    // Cancel in-flight requests if this detail session changes or leaves composition.
    DisposableEffect(detailKey) {
        onDispose {
            openConversationJob?.cancel()
            openConversationJob = null
            replyJob?.cancel()
            replyJob = null
        }
    }

    // Fetch once per detail session so configuration changes keep edited dates, errors, and retry state intact.
    LaunchedEffect(detailKey) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            triggerDetailWithFavoriteSync { viewModel.loadInitialIfNeeded() }
        }
    }

    // Sync favorite state only after fresh detail fetches, avoiding overwrites of newer user heart toggles.
    LaunchedEffect(detailKey, detailSyncToken) {
        if (detailSyncToken == 0) {
            return@LaunchedEffect
        }
        val versionBeforeLoad = favoriteMutationVersion
        val wasTogglingAtStart = listingId in wishlistViewModel.uiState.value.togglingListingIds
        val completed = viewModel.uiState.first { !it.isLoadingDetail && !it.isLoadingMonth }
        val loadedListing = completed.listing
        if (
            !wasTogglingAtStart &&
            favoriteMutationVersion == versionBeforeLoad &&
            completed.hasLoadedDetail &&
            completed.detailError == null &&
            !completed.isNotFound &&
            loadedListing != null
        ) {
            wishlistViewModel.syncKnownState(loadedListing.id, loadedListing.isFavorited)
            // Clear a stale boot-time wishlist preload error once connectivity recovers on ListingDetail.
            val wishlistSnapshot = wishlistViewModel.uiState.value
            if (
                !wishlistSnapshot.hasLoaded &&
                wishlistSnapshot.bannerError != null &&
                !wishlistSnapshot.isLoading &&
                wishlistSnapshot.togglingListingIds.isEmpty()
            ) {
                wishlistViewModel.clearError()
            }
        }
    }

    // Drop stale reply drafts and errors once a review receives a published host reply or leaves the list.
    LaunchedEffect(uiState.reviews) {
        val activeUnrepliedIds = uiState.reviews
            .filterNot { it.hasHostReply }
            .map { it.id }
            .toSet()
        expandedReplyReviewIds = expandedReplyReviewIds.filterTo(LinkedHashSet()) { it in activeUnrepliedIds }
        replyDrafts = replyDrafts.filterKeys { it in activeUnrepliedIds }
        replyValidationErrors = replyValidationErrors.filterKeys { it in activeUnrepliedIds }
        replySubmitErrors = replySubmitErrors.filterKeys { it in activeUnrepliedIds }
    }

    LaunchedEffect(bookingUiState.createdBooking) {
        val createdBooking = bookingUiState.createdBooking ?: return@LaunchedEffect
        bookingViewModel.consumeCreatedBooking()
        currentOnBookingCreated(createdBooking)
    }

    val handleMessageHost: () -> Unit = {
        if (!isOpeningConversation && !bookingUiState.isSubmitting) {
            isOpeningConversation = true
            val requestKey = detailKey
            openConversationJob = coroutineScope.launch {
                try {
                    val result = conversationRepository.createOrOpenConversation(
                        listingId = listingId
                    )
                    if (currentDetailKey != requestKey) {
                        return@launch
                    }

                    when (result) {
                        is ConversationResult.Success -> {
                            messageHostError = null
                            isMessageHostNetworkError = false
                            canRetryMessageHost = false
                            currentOnOpenConversation(result.data)
                        }

                        ConversationResult.Unauthorized -> {
                            messageHostError = unauthorizedErrorMessage
                            isMessageHostNetworkError = false
                            canRetryMessageHost = false
                        }

                        is ConversationResult.ApiError -> {
                            val resolvedMessage = result.fieldErrors.values
                                .firstOrNull { it.isNotBlank() }
                                ?: result.message.takeIf { it.isNotBlank() }
                                ?: fallbackApiErrorMessage
                            messageHostError = resolvedMessage
                            isMessageHostNetworkError = false
                            canRetryMessageHost = isRetryableHttpStatus(result.statusCode)
                        }

                        is ConversationResult.NetworkError -> {
                            messageHostError = networkErrorMessage
                            isMessageHostNetworkError = true
                            canRetryMessageHost = true
                        }
                    }
                } finally {
                    if (currentDetailKey == requestKey) {
                        isOpeningConversation = false
                    }
                }
            }
        }
    }

    val handleSubmitHostReply: (String) -> Unit = { reviewId ->
        if (submittingReviewId == null) {
            val rawDraft = replyDrafts[reviewId].orEmpty()
            when (val validation = validateHostReplyInput(rawDraft)) {
                is ReviewResult.ApiError -> {
                    val message = validation.fieldErrors["host_reply"]
                        ?: validation.message.ifBlank { replyErrorFallback }
                    replyValidationErrors = replyValidationErrors + (reviewId to message)
                    replySubmitErrors = replySubmitErrors - reviewId
                }

                is ReviewResult.NetworkError -> {
                    replyValidationErrors = replyValidationErrors - reviewId
                    replySubmitErrors = replySubmitErrors + (
                        reviewId to ListingReviewReplyError(
                            message = validation.message.ifBlank { networkErrorMessage },
                            isNetworkError = true,
                            canRetry = true
                        )
                        )
                }

                ReviewResult.Unauthorized -> {
                    replyValidationErrors = replyValidationErrors - reviewId
                    replySubmitErrors = replySubmitErrors + (
                        reviewId to ListingReviewReplyError(
                            message = unauthorizedErrorMessage,
                            isNetworkError = false,
                            canRetry = false
                        )
                        )
                }

                is ReviewResult.Success -> {
                    val validatedReply = validation.data
                    val requestKey = detailKey
                    submittingReviewId = reviewId
                    replyValidationErrors = replyValidationErrors - reviewId
                    replySubmitErrors = replySubmitErrors - reviewId

                    replyJob = coroutineScope.launch {
                        try {
                            val result = reviewRepository.replyToReview(
                                reviewId = reviewId,
                                hostReply = validatedReply
                            )
                            if (currentDetailKey != requestKey) {
                                return@launch
                            }

                            when (result) {
                                is ReviewResult.Success -> {
                                    viewModel.upsertReview(result.data)
                                    expandedReplyReviewIds = expandedReplyReviewIds - reviewId
                                    replyDrafts = replyDrafts - reviewId
                                    replyValidationErrors = replyValidationErrors - reviewId
                                    replySubmitErrors = replySubmitErrors - reviewId
                                    currentOnHostReviewReplied()
                                }

                                ReviewResult.Unauthorized -> {
                                    replySubmitErrors = replySubmitErrors + (
                                        reviewId to ListingReviewReplyError(
                                            message = unauthorizedErrorMessage,
                                            isNetworkError = false,
                                            canRetry = false
                                        )
                                        )
                                }

                                is ReviewResult.NetworkError -> {
                                    replySubmitErrors = replySubmitErrors + (
                                        reviewId to ListingReviewReplyError(
                                            message = result.message.ifBlank { networkErrorMessage },
                                            isNetworkError = true,
                                            canRetry = true
                                        )
                                        )
                                }

                                is ReviewResult.ApiError -> {
                                    val fieldError = result.fieldErrors["host_reply"]?.takeIf { it.isNotBlank() }
                                    if (fieldError != null) {
                                        replyValidationErrors = replyValidationErrors + (reviewId to fieldError)
                                        replySubmitErrors = replySubmitErrors - reviewId
                                    } else {
                                        val retryable = !result.isForbidden &&
                                            !result.isNotFound &&
                                            !result.isConflict &&
                                            isRetryableHttpStatus(result.statusCode)
                                        val resolvedMessage = result.message.takeIf { it.isNotBlank() }
                                            ?: when {
                                                result.isConflict -> replyConflictFallback
                                                result.isForbidden -> replyForbiddenFallback
                                                result.isNotFound -> replyNotFoundFallback
                                                retryable -> fallbackApiErrorMessage
                                                else -> replyErrorFallback
                                            }
                                        replySubmitErrors = replySubmitErrors + (
                                            reviewId to ListingReviewReplyError(
                                                message = resolvedMessage,
                                                isNetworkError = false,
                                                canRetry = retryable
                                            )
                                            )
                                        if (result.isConflict) {
                                            // Reload detail so an already-published reply replaces the inline form.
                                            triggerDetailWithFavoriteSync {
                                                viewModel.loadDetail(month = viewModel.uiState.value.currentMonth)
                                            }
                                        }
                                    }
                                }
                            }
                        } finally {
                            if (currentDetailKey == requestKey && submittingReviewId == reviewId) {
                                submittingReviewId = null
                            }
                        }
                    }
                }
            }
        }
    }

    val activeListing = uiState.listing?.takeIf { !uiState.isNotFound }
    val favoriteBannerError = wishlistUiState.bannerError?.takeIf {
        activeListing != null && it != uiState.detailError
    }
    val replyState = ListingReviewsReplyState(
        expandedReviewIds = expandedReplyReviewIds,
        replyDrafts = replyDrafts,
        validationErrors = replyValidationErrors,
        submitErrors = replySubmitErrors,
        submittingReviewId = submittingReviewId
    )

    ListingDetailScreen(
        uiState = uiState,
        bookingUiState = bookingUiState,
        currentUserId = currentUserId,
        resolvePhotoUrl = viewModel::resolvePhotoUrl,
        resolveHostAvatarUrl = viewModel::resolveHostAvatarUrl,
        onNavigateBack = onNavigateBack,
        onPreviousMonth = { triggerDetailWithFavoriteSync { viewModel.goToPreviousMonth() } },
        onNextMonth = { triggerDetailWithFavoriteSync { viewModel.goToNextMonth() } },
        onRetryDetail = { triggerDetailWithFavoriteSync { viewModel.retryDetail() } },
        onCheckInChange = { value ->
            if (!bookingUiState.isSubmitting) {
                viewModel.onCheckInChanged(value)
                bookingViewModel.clearErrors()
            }
        },
        onCheckOutChange = { value ->
            if (!bookingUiState.isSubmitting) {
                viewModel.onCheckOutChanged(value)
                bookingViewModel.clearErrors()
            }
        },
        onGuestsChange = { guests ->
            if (!bookingUiState.isSubmitting) {
                viewModel.onGuestsChanged(guests)
                bookingViewModel.clearErrors()
            }
        },
        onCheckPrice = {
            if (!bookingUiState.isSubmitting) {
                bookingViewModel.clearErrors()
                viewModel.refreshQuote()
            }
        },
        onRetryQuote = {
            if (!bookingUiState.isSubmitting) {
                bookingViewModel.clearErrors()
                viewModel.retryQuote()
            }
        },
        onGuestNoteChange = bookingViewModel::onGuestNoteChanged,
        onRequestBooking = {
            bookingViewModel.submitBookingRequest(
                listingId = listingId,
                checkIn = uiState.checkInInput,
                checkOut = uiState.checkOutInput,
                guestsCount = uiState.guestsCount
            )
        },
        onRetryBooking = bookingViewModel::retryLastAction,
        modifier = modifier,
        isOpeningConversation = isOpeningConversation,
        messageHostError = messageHostError,
        isMessageHostNetworkError = isMessageHostNetworkError,
        canRetryMessageHost = canRetryMessageHost,
        onMessageHost = handleMessageHost,
        headerAction = {
            if (activeListing != null) {
                FavoriteHeartButton(
                    isFavorited = wishlistUiState.isFavorited(activeListing.id),
                    onToggle = {
                        favoriteMutationVersion += 1
                        wishlistViewModel.toggleFavorite(activeListing.id)
                    },
                    isToggling = wishlistUiState.isToggling(activeListing.id),
                    style = FavoriteHeartButtonStyle.LABELED
                )
            }
        },
        headerBanner = {
            if (favoriteBannerError != null) {
                ListingDetailErrorBanner(
                    message = favoriteBannerError,
                    isNetworkError = wishlistUiState.isNetworkError,
                    showRetry = wishlistUiState.canRetry || wishlistUiState.isNetworkError,
                    isRetrying = wishlistUiState.isLoading || wishlistUiState.togglingListingIds.isNotEmpty(),
                    onRetry = {
                        favoriteMutationVersion += 1
                        wishlistViewModel.retry()
                    }
                )
            }
        },
        reviewsSection = {
            if (activeListing != null) {
                ListingReviewsSection(
                    avgRating = activeListing.avgRating,
                    reviewCount = activeListing.reviewCount,
                    reviews = uiState.reviews,
                    canHostReply = currentUserId == activeListing.hostId,
                    resolveAvatarUrl = viewModel::resolvePhotoUrl,
                    replyState = replyState,
                    onOpenReplyComposer = { reviewId ->
                        expandedReplyReviewIds = expandedReplyReviewIds + reviewId
                        replySubmitErrors = replySubmitErrors - reviewId
                    },
                    onCancelReplyComposer = { reviewId ->
                        if (submittingReviewId != reviewId) {
                            expandedReplyReviewIds = expandedReplyReviewIds - reviewId
                            replyValidationErrors = replyValidationErrors - reviewId
                            replySubmitErrors = replySubmitErrors - reviewId
                        }
                    },
                    onReplyDraftChange = { reviewId, text ->
                        if (submittingReviewId != reviewId) {
                            replyDrafts = replyDrafts + (reviewId to text)
                            replyValidationErrors = replyValidationErrors - reviewId
                            replySubmitErrors = replySubmitErrors - reviewId
                        }
                    },
                    onSubmitHostReply = handleSubmitHostReply
                )
            }
        }
    )
}

private const val HTTP_REQUEST_TIMEOUT = 408
private const val HTTP_TOO_MANY_REQUESTS = 429
private const val HTTP_SERVER_ERROR_START = 500

private fun isRetryableHttpStatus(statusCode: Int): Boolean = statusCode == 0 ||
    statusCode == HTTP_REQUEST_TIMEOUT ||
    statusCode == HTTP_TOO_MANY_REQUESTS ||
    statusCode >= HTTP_SERVER_ERROR_START

private val stringSetSaver = listSaver<Set<String>, String>(
    save = { it.toList() },
    restore = { it.toSet() }
)

private val stringMapSaver = listSaver<Map<String, String>, String>(
    save = { map ->
        buildList(map.size * 2) {
            map.forEach { (key, value) ->
                add(key)
                add(value)
            }
        }
    },
    restore = { flat ->
        buildMap(flat.size / 2) {
            var index = 0
            while (index + 1 < flat.size) {
                put(flat[index], flat[index + 1])
                index += 2
            }
        }
    }
)
