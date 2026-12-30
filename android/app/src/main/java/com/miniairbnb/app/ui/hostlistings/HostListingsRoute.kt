package com.miniairbnb.app.ui.hostlistings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.miniairbnb.app.data.CalendarRepository
import com.miniairbnb.app.data.ListingRepository
import com.miniairbnb.app.domain.HostListing
import com.miniairbnb.app.ui.hostcalendar.HostCalendarRoute
import java.util.UUID
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers

@Composable
fun HostListingsRoute(
    userId: String,
    viewModel: HostListingsViewModel,
    listingRepository: ListingRepository,
    calendarRepository: CalendarRepository,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier,
    ioDispatcher: CoroutineDispatcher = Dispatchers.IO
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    var hasRequestedInitialLoad by rememberSaveable(userId) { mutableStateOf(false) }
    var editorSessionKey by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var editingListingId by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var calendarSessionKey by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var calendarListingId by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var calendarListingTitle by rememberSaveable(userId) { mutableStateOf("") }

    // Fetch once per signed-in user so configuration changes keep active errors and retry state intact.
    LaunchedEffect(userId) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadListings()
        }
    }

    val activeEditorKey = editorSessionKey
    val activeCalendarKey = calendarSessionKey
    val activeCalendarListingId = calendarListingId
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
    } else if (activeCalendarKey != null && activeCalendarListingId != null) {
        val resolvedTitle = uiState.listings
            .firstOrNull { it.id == activeCalendarListingId }
            ?.title
            ?: calendarListingTitle
        HostCalendarRoute(
            calendarKey = activeCalendarKey,
            listingId = activeCalendarListingId,
            listingTitle = resolvedTitle,
            calendarRepository = calendarRepository,
            onNavigateBack = {
                calendarSessionKey = null
                calendarListingId = null
                calendarListingTitle = ""
            },
            modifier = modifier
        )
    } else {
        HostListingsScreen(
            uiState = uiState,
            resolveCoverUrl = viewModel::resolveCoverUrl,
            onCreateListing = {
                viewModel.clearBannerError()
                viewModel.clearInfoMessage()
                calendarSessionKey = null
                calendarListingId = null
                calendarListingTitle = ""
                editingListingId = null
                // Use a fresh UUID so leaving and re-entering the tab never collides with an old editor ViewModel.
                editorSessionKey = "$userId:new:${UUID.randomUUID()}"
            },
            onEditListing = { listing ->
                viewModel.clearBannerError()
                viewModel.clearInfoMessage()
                calendarSessionKey = null
                calendarListingId = null
                calendarListingTitle = ""
                editingListingId = listing.id
                editorSessionKey = "$userId:edit:${listing.id}:${UUID.randomUUID()}"
            },
            onOpenCalendar = { listing ->
                viewModel.clearBannerError()
                viewModel.clearInfoMessage()
                editorSessionKey = null
                editingListingId = null
                calendarListingId = listing.id
                calendarListingTitle = listing.title
                // Use a fresh UUID so leaving and re-entering the tab never collides with an old calendar ViewModel.
                calendarSessionKey = "$userId:calendar:${listing.id}:${UUID.randomUUID()}"
            },
            onRefresh = viewModel::refreshListings,
            onRetry = viewModel::retryLastAction,
            onChangeStatus = viewModel::updateStatus,
            onOpenHealthStatus = onOpenHealthStatus,
            modifier = modifier
        )
    }
}
