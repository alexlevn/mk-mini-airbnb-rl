package com.miniairbnb.app.ui.trips

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.domain.GuestBookingDetail

@Composable
fun TripDetailRoute(
    detailKey: String,
    bookingId: String,
    bookingRepository: BookingRepository,
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier,
    initialBooking: GuestBookingDetail? = null,
    justCreated: Boolean = false
) {
    val viewModel: TripDetailViewModel = viewModel(
        key = detailKey,
        factory = TripDetailViewModel.factory(
            bookingId = bookingId,
            repository = bookingRepository,
            initialBooking = initialBooking
        )
    )
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    var hasRequestedInitialLoad by rememberSaveable(detailKey) { mutableStateOf(false) }

    // Fetch once per detail session so configuration changes preserve loaded state and retry errors.
    LaunchedEffect(detailKey) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadInitialIfNeeded()
        }
    }

    TripDetailScreen(
        uiState = uiState,
        justCreated = justCreated,
        resolveMediaUrl = viewModel::resolveMediaUrl,
        onNavigateBack = onNavigateBack,
        onRefresh = viewModel::refresh,
        onRetry = viewModel::retry,
        modifier = modifier
    )
}
