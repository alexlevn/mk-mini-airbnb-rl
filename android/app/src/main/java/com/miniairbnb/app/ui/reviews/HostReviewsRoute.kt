package com.miniairbnb.app.ui.reviews

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle

@Composable
fun HostReviewsRoute(
    userId: String,
    viewModel: HostReviewsViewModel,
    onSelectListing: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    var hasRequestedInitialLoad by rememberSaveable(userId) { mutableStateOf(false) }

    // Fetch once per signed-in user while preserving active error/retry state across configuration changes.
    LaunchedEffect(userId) {
        val snapshot = viewModel.uiState.value
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadInitialIfNeeded()
        } else if (!snapshot.hasLoaded && snapshot.bannerError == null) {
            viewModel.loadInitialIfNeeded()
        }
    }

    HostReviewsScreen(
        uiState = uiState,
        resolveMediaUrl = viewModel::resolveMediaUrl,
        onSelectFilter = viewModel::selectFilter,
        onSelectListing = onSelectListing,
        onReplyDraftChange = viewModel::onReplyDraftChanged,
        onSubmitReply = viewModel::submitReply,
        onRefresh = viewModel::refresh,
        onRetry = viewModel::retry,
        modifier = modifier
    )
}
