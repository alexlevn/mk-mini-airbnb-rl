package com.miniairbnb.app.ui.explore

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.miniairbnb.app.data.ExploreRepository
import java.util.UUID

@Composable
fun ExploreRoute(
    userId: String,
    viewModel: SearchViewModel,
    exploreRepository: ExploreRepository,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier,
    detailContent: (
        @Composable (
            detailKey: String,
            listingId: String,
            exploreRepository: ExploreRepository,
            initialCheckIn: String?,
            initialCheckOut: String?,
            initialGuests: Int?,
            onNavigateBack: () -> Unit
        ) -> Unit
    )? = null
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    var hasRequestedInitialLoad by rememberSaveable(userId) { mutableStateOf(false) }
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

    val clearSelection = {
        detailSessionKey = null
        selectedListingId = null
        selectedCheckIn = null
        selectedCheckOut = null
        selectedGuests = null
    }

    val activeDetailKey = detailSessionKey
    val activeListingId = selectedListingId
    BackHandler(enabled = activeDetailKey != null && activeListingId != null) {
        clearSelection()
    }

    if (activeDetailKey != null && activeListingId != null) {
        if (detailContent != null) {
            detailContent(
                activeDetailKey,
                activeListingId,
                exploreRepository,
                selectedCheckIn,
                selectedCheckOut,
                selectedGuests,
                clearSelection
            )
        } else {
            ListingDetailRoute(
                detailKey = activeDetailKey,
                listingId = activeListingId,
                exploreRepository = exploreRepository,
                initialCheckIn = selectedCheckIn,
                initialCheckOut = selectedCheckOut,
                initialGuests = selectedGuests,
                onNavigateBack = clearSelection,
                modifier = modifier
            )
        }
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
            modifier = modifier
        )
    }
}
