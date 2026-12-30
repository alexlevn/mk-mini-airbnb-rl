package com.miniairbnb.app.ui.hostbookings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle

@Composable
fun HostBookingsRoute(viewModel: HostBookingsViewModel, modifier: Modifier = Modifier) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()

    // Skip auto-reload when an active error is displayed so configuration changes preserve Retry state.
    LaunchedEffect(viewModel) {
        if (viewModel.uiState.value.bannerError == null) {
            viewModel.loadInitialIfNeeded()
        }
    }

    HostBookingsScreen(
        uiState = uiState,
        resolveMediaUrl = viewModel::resolveMediaUrl,
        onSelectFilter = viewModel::selectFilter,
        onRefresh = viewModel::refresh,
        onRetry = viewModel::retryLastAction,
        onConfirmBooking = viewModel::confirmBooking,
        onBeginDecline = viewModel::beginDecline,
        onDeclineReasonChange = viewModel::onDeclineReasonChanged,
        onCancelDecline = viewModel::cancelDecline,
        onSubmitDecline = viewModel::submitDecline,
        onBeginCancel = viewModel::beginCancel,
        onCancelReasonChange = viewModel::onCancelReasonChanged,
        onDismissCancel = viewModel::cancelCancellation,
        onSubmitCancel = viewModel::submitCancel,
        modifier = modifier
    )
}
