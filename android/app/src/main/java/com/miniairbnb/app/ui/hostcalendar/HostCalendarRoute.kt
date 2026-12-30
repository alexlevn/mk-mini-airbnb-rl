package com.miniairbnb.app.ui.hostcalendar

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.miniairbnb.app.data.CalendarRepository

@Composable
fun HostCalendarRoute(
    calendarKey: String,
    listingId: String,
    listingTitle: String,
    calendarRepository: CalendarRepository,
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier
) {
    val viewModel: HostCalendarViewModel = viewModel(
        key = calendarKey,
        factory = HostCalendarViewModel.factory(
            listingId = listingId,
            listingTitle = listingTitle,
            repository = calendarRepository
        )
    )
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    var hasRequestedInitialLoad by rememberSaveable(calendarKey) { mutableStateOf(false) }

    // Fetch once per calendar session so configuration changes keep active errors and retry state intact.
    LaunchedEffect(calendarKey) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadMonth()
        }
    }

    BackHandler(enabled = true) {
        if (!uiState.isMutating) {
            onNavigateBack()
        }
    }

    HostCalendarScreen(
        uiState = uiState,
        onNavigateBack = {
            if (!uiState.isMutating) {
                onNavigateBack()
            }
        },
        onRefresh = { viewModel.loadMonth() },
        onPreviousMonth = viewModel::goToPreviousMonth,
        onNextMonth = viewModel::goToNextMonth,
        onSelectDate = viewModel::onSelectDate,
        onReasonChange = { value ->
            if (!uiState.isMutating) {
                viewModel.clearInfoMessage()
                viewModel.onReasonChanged(value)
            }
        },
        onBlockSelectedDates = viewModel::blockSelectedDates,
        onUnblockSelectedDates = viewModel::unblockSelectedDates,
        onClearSelection = viewModel::clearSelection,
        onRetry = viewModel::retryLastAction,
        modifier = modifier
    )
}
