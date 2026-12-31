package com.miniairbnb.app.ui.hostbookings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.miniairbnb.app.R
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.domain.ConversationResult
import com.miniairbnb.app.domain.ConversationSummary
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

@Composable
fun HostBookingsRoute(
    userId: String,
    viewModel: HostBookingsViewModel,
    conversationRepository: ConversationRepository,
    onOpenConversation: (ConversationSummary) -> Unit,
    modifier: Modifier = Modifier,
    pendingFocusBookingId: String? = null,
    onConsumePendingFocusBookingId: () -> Unit = {}
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val coroutineScope = rememberCoroutineScope()
    val currentUserId by rememberUpdatedState(userId)
    val currentOnOpenConversation by rememberUpdatedState(onOpenConversation)
    val currentOnConsumePendingFocusBookingId by rememberUpdatedState(onConsumePendingFocusBookingId)
    val networkErrorMessage = stringResource(R.string.messaging_open_error_network)
    val unauthorizedErrorMessage = stringResource(R.string.messaging_open_error_unauthorized)
    val fallbackApiErrorMessage = stringResource(R.string.health_error_api_fallback_message)
    var openingConversationBookingId by remember(userId) { mutableStateOf<String?>(null) }
    var messageGuestErrorBookingId by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var messageGuestError by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var isMessageGuestNetworkError by rememberSaveable(userId) { mutableStateOf(false) }
    var canRetryMessageGuest by rememberSaveable(userId) { mutableStateOf(false) }
    var openConversationJob by remember { mutableStateOf<Job?>(null) }

    // Cancel any in-flight open-conversation request if the signed-in user changes or screen leaves composition.
    DisposableEffect(userId) {
        onDispose {
            openConversationJob?.cancel()
            openConversationJob = null
        }
    }

    // Skip auto-reload when an active error is displayed or a notification focus refresh is pending.
    LaunchedEffect(viewModel) {
        if (pendingFocusBookingId.isNullOrBlank() && viewModel.uiState.value.bannerError == null) {
            viewModel.loadInitialIfNeeded()
        }
    }

    LaunchedEffect(pendingFocusBookingId) {
        val bookingId = pendingFocusBookingId ?: return@LaunchedEffect
        if (bookingId.isNotBlank()) {
            viewModel.selectFilter(HostBookingsFilter.ALL)
            viewModel.refresh()
        }
        currentOnConsumePendingFocusBookingId()
    }

    val handleMessageGuest: (String) -> Unit = { bookingId ->
        if (openingConversationBookingId == null && uiState.processingBookingId == null) {
            if (messageGuestErrorBookingId != bookingId) {
                messageGuestErrorBookingId = null
                messageGuestError = null
                isMessageGuestNetworkError = false
                canRetryMessageGuest = false
            }
            openingConversationBookingId = bookingId
            val requestUserId = userId
            openConversationJob = coroutineScope.launch {
                try {
                    val result = conversationRepository.createOrOpenConversation(
                        bookingId = bookingId
                    )
                    if (currentUserId != requestUserId) {
                        return@launch
                    }

                    when (result) {
                        is ConversationResult.Success -> {
                            messageGuestErrorBookingId = null
                            messageGuestError = null
                            isMessageGuestNetworkError = false
                            canRetryMessageGuest = false
                            currentOnOpenConversation(result.data)
                        }

                        ConversationResult.Unauthorized -> {
                            messageGuestErrorBookingId = bookingId
                            messageGuestError = unauthorizedErrorMessage
                            isMessageGuestNetworkError = false
                            canRetryMessageGuest = false
                        }

                        is ConversationResult.ApiError -> {
                            val resolvedMessage = result.fieldErrors.values
                                .firstOrNull { it.isNotBlank() }
                                ?: result.message.takeIf { it.isNotBlank() }
                                ?: fallbackApiErrorMessage
                            messageGuestErrorBookingId = bookingId
                            messageGuestError = resolvedMessage
                            isMessageGuestNetworkError = false
                            canRetryMessageGuest = isRetryableOpenConversationError(result)
                        }

                        is ConversationResult.NetworkError -> {
                            messageGuestErrorBookingId = bookingId
                            messageGuestError = networkErrorMessage
                            isMessageGuestNetworkError = true
                            canRetryMessageGuest = true
                        }
                    }
                } finally {
                    if (currentUserId == requestUserId && openingConversationBookingId == bookingId) {
                        openingConversationBookingId = null
                    }
                }
            }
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
        modifier = modifier,
        openingConversationBookingId = openingConversationBookingId,
        messageGuestErrorBookingId = messageGuestErrorBookingId,
        messageGuestError = messageGuestError,
        isMessageGuestNetworkError = isMessageGuestNetworkError,
        canRetryMessageGuest = canRetryMessageGuest,
        onMessageGuest = handleMessageGuest
    )
}

private const val HTTP_REQUEST_TIMEOUT = 408
private const val HTTP_TOO_MANY_REQUESTS = 429
private const val HTTP_SERVER_ERROR_START = 500

private fun isRetryableOpenConversationError(error: ConversationResult.ApiError): Boolean = error.statusCode == 0 ||
    error.statusCode == HTTP_REQUEST_TIMEOUT ||
    error.statusCode == HTTP_TOO_MANY_REQUESTS ||
    error.statusCode >= HTTP_SERVER_ERROR_START
