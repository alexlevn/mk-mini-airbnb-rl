package com.miniairbnb.app.ui.notifications

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.miniairbnb.app.domain.NotificationNavigationTarget
import kotlinx.coroutines.launch

@Composable
fun NotificationsRoute(
    userId: String,
    viewModel: NotificationsViewModel,
    onNavigateBack: () -> Unit,
    onNavigateToTarget: (NotificationNavigationTarget) -> Unit,
    modifier: Modifier = Modifier
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val currentOnNavigateToTarget by rememberUpdatedState(onNavigateToTarget)
    val coroutineScope = rememberCoroutineScope()
    var hasEnteredSession by rememberSaveable(userId) { mutableStateOf(false) }
    var openingNotificationId by remember(userId) { mutableStateOf<String?>(null) }

    BackHandler {
        onNavigateBack()
    }

    // Refresh when reopening the center while preserving active error/retry state across rotation.
    LaunchedEffect(userId) {
        if (!hasEnteredSession) {
            hasEnteredSession = true
            if (viewModel.uiState.value.hasLoaded) {
                viewModel.refresh()
            } else {
                viewModel.loadInitialIfNeeded()
            }
        } else if (!viewModel.uiState.value.hasLoaded && viewModel.uiState.value.bannerError == null) {
            viewModel.loadInitialIfNeeded()
        }
    }

    // Cancel polling on exit or 401, and resume automatically if a manual refresh recovers the session.
    LaunchedEffect(userId, uiState.isUnauthorized) {
        if (!uiState.isUnauthorized) {
            viewModel.runListPollingLoop()
        }
    }

    NotificationsScreen(
        uiState = uiState,
        onNavigateBack = onNavigateBack,
        onSelectFilter = viewModel::selectFilter,
        onOpenNotification = { item ->
            if (openingNotificationId != null) {
                return@NotificationsScreen
            }
            openingNotificationId = item.id
            // Scope to composition so pressing Back cancels pending navigation instead of hijacking the shell.
            coroutineScope.launch {
                try {
                    val target = viewModel.openNotification(item)
                    currentOnNavigateToTarget(target)
                } finally {
                    if (openingNotificationId == item.id) {
                        openingNotificationId = null
                    }
                }
            }
        },
        onMarkAsRead = viewModel::markAsRead,
        onMarkAllAsRead = viewModel::markAllAsRead,
        onRefresh = viewModel::refresh,
        onRetry = viewModel::retry,
        modifier = modifier,
        isOpeningNotification = openingNotificationId != null
    )
}
