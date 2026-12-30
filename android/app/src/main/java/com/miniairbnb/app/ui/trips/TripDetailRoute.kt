package com.miniairbnb.app.ui.trips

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
    justCreated: Boolean = false,
    onBookingUpdated: (GuestBookingDetail) -> Unit = {}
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
    val currentOnBookingUpdated by rememberUpdatedState(onBookingUpdated)
    val matchingInitialBooking = remember(detailKey, bookingId, initialBooking) {
        initialBooking?.takeIf { it.id == bookingId }
    }
    var hasRequestedInitialLoad by rememberSaveable(detailKey) { mutableStateOf(false) }
    var lastReportedBooking by remember(detailKey) { mutableStateOf(matchingInitialBooking) }

    // Fetch once per detail session so configuration changes preserve loaded state and retry errors.
    LaunchedEffect(detailKey) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadInitialIfNeeded()
        }
    }

    // Sync loaded or mutated booking details back to the trips list without cancelling initial fetches.
    LaunchedEffect(uiState.booking) {
        val updatedBooking = uiState.booking ?: return@LaunchedEffect
        if (updatedBooking != lastReportedBooking) {
            lastReportedBooking = updatedBooking
            currentOnBookingUpdated(updatedBooking)
        }
    }

    TripDetailScreen(
        uiState = uiState,
        justCreated = justCreated,
        resolveMediaUrl = viewModel::resolveMediaUrl,
        onNavigateBack = onNavigateBack,
        onRefresh = viewModel::refresh,
        onRetry = viewModel::retry,
        onBeginCancel = viewModel::beginCancel,
        onCancelReasonChange = viewModel::onCancelReasonChanged,
        onDismissCancel = viewModel::dismissCancel,
        onSubmitCancel = viewModel::submitCancel,
        onRetryCancel = viewModel::retryCancelAction,
        modifier = modifier
    )
}
