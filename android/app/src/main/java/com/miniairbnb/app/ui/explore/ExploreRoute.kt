package com.miniairbnb.app.ui.explore

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.data.ExploreRepository
import com.miniairbnb.app.data.ReviewRepository
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.ui.wishlist.WishlistViewModel
import java.util.UUID
import kotlinx.coroutines.flow.first

@Composable
fun ExploreRoute(
    userId: String,
    viewModel: SearchViewModel,
    wishlistViewModel: WishlistViewModel,
    exploreRepository: ExploreRepository,
    bookingRepository: BookingRepository,
    conversationRepository: ConversationRepository,
    reviewRepository: ReviewRepository,
    onBookingCreated: (GuestBookingDetail) -> Unit,
    onOpenConversation: (ConversationSummary) -> Unit,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier,
    onHostReviewReplied: () -> Unit = {},
    pendingOpenListingId: String? = null,
    onConsumePendingOpenListingId: () -> Unit = {}
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val wishlistUiState by wishlistViewModel.uiState.collectAsStateWithLifecycle()
    val currentOnConsumePendingOpenListingId by rememberUpdatedState(onConsumePendingOpenListingId)
    var hasRequestedInitialLoad by rememberSaveable(userId) { mutableStateOf(false) }
    var searchSyncToken by remember(userId) {
        mutableIntStateOf(if (viewModel.uiState.value.isLoading) 1 else 0)
    }
    var detailSessionKey by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedListingId by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedCheckIn by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedCheckOut by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedGuests by rememberSaveable(userId) { mutableStateOf<Int?>(null) }

    val triggerSearchWithFavoriteSync: (() -> Unit) -> Unit = { action ->
        val before = viewModel.uiState.value
        action()
        val after = viewModel.uiState.value
        val completedSynchronously = after !== before &&
            after.hasLoaded &&
            after.bannerError == null &&
            after.validationError == null
        if (after.isLoading || completedSynchronously) {
            searchSyncToken += 1
        }
    }

    // Fetch once per signed-in user so configuration changes keep active filters, errors, and retry state intact.
    LaunchedEffect(userId) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            triggerSearchWithFavoriteSync { viewModel.loadInitialIfNeeded() }
        }
    }

    // Await each triggered search completion directly on StateFlow so fast responses are not missed by UI conflation,
    // while returning to Explore with an already-loaded list never overwrites newer wishlist toggles.
    LaunchedEffect(userId, searchSyncToken) {
        if (searchSyncToken == 0) {
            return@LaunchedEffect
        }
        val completed = viewModel.uiState.first { !it.isLoading }
        if (completed.hasLoaded && completed.bannerError == null && completed.validationError == null) {
            wishlistViewModel.syncKnownStates(completed.listings)
            // Clear a stale boot-time wishlist preload error once connectivity recovers on Explore.
            val wishlistSnapshot = wishlistViewModel.uiState.value
            if (!wishlistSnapshot.hasLoaded &&
                wishlistSnapshot.bannerError != null &&
                !wishlistSnapshot.isLoading &&
                wishlistSnapshot.togglingListingIds.isEmpty()
            ) {
                wishlistViewModel.clearError()
            }
        }
    }

    LaunchedEffect(pendingOpenListingId) {
        val listingId = pendingOpenListingId ?: return@LaunchedEffect
        val trimmedId = listingId.trim()
        if (trimmedId.isNotEmpty()) {
            selectedListingId = trimmedId
            selectedCheckIn = null
            selectedCheckOut = null
            selectedGuests = null
            // Use a fresh UUID so reopening a stay never collides with a previous detail ViewModel instance.
            detailSessionKey = "$userId:detail:$trimmedId:${UUID.randomUUID()}"
        }
        currentOnConsumePendingOpenListingId()
    }

    val clearSelection = {
        detailSessionKey = null
        selectedListingId = null
        selectedCheckIn = null
        selectedCheckOut = null
        selectedGuests = null
    }

    val handleBookingCreated: (GuestBookingDetail) -> Unit = { createdBooking ->
        clearSelection()
        onBookingCreated(createdBooking)
    }

    val handleOpenConversation: (ConversationSummary) -> Unit = { conversation ->
        clearSelection()
        onOpenConversation(conversation)
    }

    val activeDetailKey = detailSessionKey
    val activeListingId = selectedListingId
    BackHandler(enabled = activeDetailKey != null && activeListingId != null) {
        clearSelection()
    }

    if (activeDetailKey != null && activeListingId != null) {
        ListingDetailRoute(
            detailKey = activeDetailKey,
            listingId = activeListingId,
            wishlistViewModel = wishlistViewModel,
            exploreRepository = exploreRepository,
            bookingRepository = bookingRepository,
            conversationRepository = conversationRepository,
            reviewRepository = reviewRepository,
            currentUserId = userId,
            initialCheckIn = selectedCheckIn,
            initialCheckOut = selectedCheckOut,
            initialGuests = selectedGuests,
            onNavigateBack = clearSelection,
            onBookingCreated = handleBookingCreated,
            onOpenConversation = handleOpenConversation,
            modifier = modifier,
            onHostReviewReplied = onHostReviewReplied
        )
    } else if (pendingOpenListingId != null) {
        // Hold one frame while pending listing navigation transitions directly into ListingDetailRoute.
        Box(modifier = modifier.fillMaxSize())
    } else {
        ExploreScreen(
            uiState = uiState,
            resolveCoverUrl = viewModel::resolveCoverUrl,
            onQueryChange = viewModel::onQueryChanged,
            onCheckInChange = viewModel::onCheckInChanged,
            onCheckOutChange = viewModel::onCheckOutChanged,
            onGuestsChange = viewModel::onGuestsChanged,
            onMinPriceChange = viewModel::onMinPriceChanged,
            onMaxPriceChange = viewModel::onMaxPriceChanged,
            onPropertyTypeSelect = viewModel::onPropertyTypeSelected,
            onToggleAmenity = viewModel::toggleAmenity,
            onSortSelect = { sort ->
                viewModel.onSortSelected(sort)
                triggerSearchWithFavoriteSync { viewModel.applySearch() }
            },
            onApplySearch = { triggerSearchWithFavoriteSync { viewModel.applySearch() } },
            onClearFilters = { triggerSearchWithFavoriteSync { viewModel.clearFilters() } },
            onRetry = { triggerSearchWithFavoriteSync { viewModel.retryLastAction() } },
            onSelectListing = { listing ->
                val applied = uiState.appliedQuery
                selectedListingId = listing.id
                selectedCheckIn = applied.checkIn
                selectedCheckOut = applied.checkOut
                selectedGuests = applied.guests
                // Use a fresh UUID so reopening a stay never collides with a previous detail ViewModel instance.
                detailSessionKey = "$userId:detail:${listing.id}:${UUID.randomUUID()}"
            },
            onOpenHealthStatus = onOpenHealthStatus,
            modifier = modifier,
            favoriteIds = wishlistUiState.favoriteIds,
            togglingFavoriteListingIds = wishlistUiState.togglingListingIds,
            favoriteBannerError = wishlistUiState.bannerError,
            isFavoriteNetworkError = wishlistUiState.isNetworkError,
            canRetryFavorite = wishlistUiState.canRetry,
            isFavoriteRetrying = wishlistUiState.isLoading || wishlistUiState.togglingListingIds.isNotEmpty(),
            onToggleFavorite = wishlistViewModel::toggleFavorite,
            onRetryFavorite = wishlistViewModel::retry
        )
    }
}
