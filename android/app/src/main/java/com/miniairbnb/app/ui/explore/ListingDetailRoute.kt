package com.miniairbnb.app.ui.explore

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.miniairbnb.app.data.ExploreRepository

@Composable
fun ListingDetailRoute(
    detailKey: String,
    listingId: String,
    exploreRepository: ExploreRepository,
    initialCheckIn: String?,
    initialCheckOut: String?,
    initialGuests: Int?,
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier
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
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    var hasRequestedInitialLoad by rememberSaveable(detailKey) { mutableStateOf(false) }

    // Fetch once per detail session so configuration changes keep edited dates, errors, and retry state intact.
    LaunchedEffect(detailKey) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadInitialIfNeeded()
        }
    }

    ListingDetailScreen(
        uiState = uiState,
        resolvePhotoUrl = viewModel::resolvePhotoUrl,
        resolveHostAvatarUrl = viewModel::resolveHostAvatarUrl,
        onNavigateBack = onNavigateBack,
        onPreviousMonth = viewModel::goToPreviousMonth,
        onNextMonth = viewModel::goToNextMonth,
        onRetryDetail = viewModel::retryDetail,
        onCheckInChange = viewModel::onCheckInChanged,
        onCheckOutChange = viewModel::onCheckOutChanged,
        onGuestsChange = viewModel::onGuestsChanged,
        onCheckPrice = viewModel::refreshQuote,
        onRetryQuote = viewModel::retryQuote,
        modifier = modifier
    )
}
