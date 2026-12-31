package com.miniairbnb.app.ui.explore

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.ui.wishlist.WishlistViewModel
import java.util.UUID

@Composable
fun ExploreRoute(
    userId: String,
    viewModel: SearchViewModel,
    wishlistViewModel: WishlistViewModel,
    exploreRepository: ExploreRepository,
    bookingRepository: BookingRepository,
    conversationRepository: ConversationRepository,
    onBookingCreated: (GuestBookingDetail) -> Unit,
    onOpenConversation: (ConversationSummary) -> Unit,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier,
    pendingOpenListingId: String? = null,
    onConsumePendingOpenListingId: () -> Unit = {}
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val wishlistUiState by wishlistViewModel.uiState.collectAsStateWithLifecycle()
    val currentOnConsumePendingOpenListingId by rememberUpdatedState(onConsumePendingOpenListingId)
    var hasRequestedInitialLoad by rememberSaveable(userId) { mutableStateOf(false) }
    var awaitingSearchResult by remember(userId) {
        mutableStateOf(!uiState.hasLoaded || uiState.isLoading)
    }
    var detailSessionKey by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedListingId by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedCheckIn by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedCheckOut by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedGuests by rememberSaveable(userId) { mutableStateOf<Int?>(null) }

    // Fetch once per signed-in user so configuration changes keep active filters, errors, and retry state intact.
    LaunchedEffect(userId) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadInitialIfNeeded()
        }
    }

    // Sync only fresh search completions so returning to Explore never overwrites newer wishlist toggles.
    LaunchedEffect(
        uiState.isLoading,
        uiState.hasLoaded,
        uiState.bannerError,
        uiState.validationError,
        uiState.listings
    ) {
        if (uiState.isLoading) {
            awaitingSearchResult = true
        } else if (awaitingSearchResult) {
            awaitingSearchResult = false
            if (uiState.hasLoaded && uiState.bannerError == null && uiState.validationError == null) {
                wishlistViewModel.syncKnownStates(uiState.listings)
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
            exploreRepository = exploreRepository,
            bookingRepository = bookingRepository,
            conversationRepository = conversationRepository,
            currentUserId = userId,
            initialCheckIn = selectedCheckIn,
            initialCheckOut = selectedCheckOut,
            initialGuests = selectedGuests,
            onNavigateBack = clearSelection,
            onBookingCreated = handleBookingCreated,
            onOpenConversation = handleOpenConversation,
            modifier = modifier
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
                viewModel.applySearch()
            },
            onApplySearch = viewModel::applySearch,
            onClearFilters = viewModel::clearFilters,
            onRetry = viewModel::retryLastAction,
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
