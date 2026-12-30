package com.miniairbnb.app.ui.hostlistings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.miniairbnb.app.data.ListingRepository
import com.miniairbnb.app.domain.HostListing
import java.util.UUID
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers

@Composable
fun HostListingsRoute(
    userId: String,
    viewModel: HostListingsViewModel,
    listingRepository: ListingRepository,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier,
    ioDispatcher: CoroutineDispatcher = Dispatchers.IO
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    var hasRequestedInitialLoad by rememberSaveable(userId) { mutableStateOf(false) }
    var editorSessionKey by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var editingListingId by rememberSaveable(userId) { mutableStateOf<String?>(null) }

    // Fetch once per signed-in user so configuration changes keep active errors and retry state intact.
    LaunchedEffect(userId) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadListings()
        }
    }

    val activeEditorKey = editorSessionKey
    if (activeEditorKey != null) {
        val initialListing: HostListing? = editingListingId?.let { id ->
            uiState.listings.firstOrNull { it.id == id }
        }
        ListingEditorRoute(
            editorKey = activeEditorKey,
            listingRepository = listingRepository,
            initialListing = initialListing,
            editingListingId = editingListingId,
            onListingSaved = viewModel::upsertListing,
            onNavigateBack = {
                editorSessionKey = null
                editingListingId = null
            },
            modifier = modifier,
            ioDispatcher = ioDispatcher
        )
    } else {
        HostListingsScreen(
            uiState = uiState,
            resolveCoverUrl = viewModel::resolveCoverUrl,
            onCreateListing = {
                viewModel.clearBannerError()
                viewModel.clearInfoMessage()
                editingListingId = null
                // Use a fresh UUID so leaving and re-entering the tab never collides with an old editor ViewModel.
                editorSessionKey = "$userId:new:${UUID.randomUUID()}"
            },
            onEditListing = { listing ->
                viewModel.clearBannerError()
                viewModel.clearInfoMessage()
                editingListingId = listing.id
                editorSessionKey = "$userId:edit:${listing.id}:${UUID.randomUUID()}"
            },
            onRefresh = viewModel::refreshListings,
            onRetry = viewModel::retryLastAction,
            onChangeStatus = viewModel::updateStatus,
            onOpenHealthStatus = onOpenHealthStatus,
            modifier = modifier
        )
    }
}
