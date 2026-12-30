package com.miniairbnb.app.ui.trips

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
import androidx.lifecycle.viewmodel.compose.viewModel
import com.miniairbnb.app.R
import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.domain.ConversationResult
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.GuestBookingDetail
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

@Composable
fun TripDetailRoute(
    detailKey: String,
    bookingId: String,
    bookingRepository: BookingRepository,
    conversationRepository: ConversationRepository,
    onNavigateBack: () -> Unit,
    onOpenConversation: (ConversationSummary) -> Unit,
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
    val coroutineScope = rememberCoroutineScope()
    val currentDetailKey by rememberUpdatedState(detailKey)
    val currentOnBookingUpdated by rememberUpdatedState(onBookingUpdated)
    val currentOnOpenConversation by rememberUpdatedState(onOpenConversation)
    val networkErrorMessage = stringResource(R.string.messaging_open_error_network)
    val unauthorizedErrorMessage = stringResource(R.string.messaging_open_error_unauthorized)
    val fallbackApiErrorMessage = stringResource(R.string.health_error_api_fallback_message)
    var hasRequestedInitialLoad by rememberSaveable(detailKey) { mutableStateOf(false) }
    var lastReportedBooking by remember(detailKey) { mutableStateOf(uiState.booking) }
    var isOpeningConversation by remember(detailKey) { mutableStateOf(false) }
    var messageHostError by rememberSaveable(detailKey) { mutableStateOf<String?>(null) }
    var isMessageHostNetworkError by rememberSaveable(detailKey) { mutableStateOf(false) }
    var canRetryMessageHost by rememberSaveable(detailKey) { mutableStateOf(false) }
    var openConversationJob by remember { mutableStateOf<Job?>(null) }

    // Cancel any in-flight open-conversation request if this detail session changes or leaves composition.
    DisposableEffect(detailKey) {
        onDispose {
            openConversationJob?.cancel()
            openConversationJob = null
        }
    }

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

    val handleMessageHost: () -> Unit = {
        if (!isOpeningConversation && !uiState.isSubmittingCancel) {
            isOpeningConversation = true
            val requestKey = detailKey
            openConversationJob = coroutineScope.launch {
                try {
                    val result = conversationRepository.createOrOpenConversation(
                        bookingId = bookingId
                    )
                    if (currentDetailKey != requestKey) {
                        return@launch
                    }

                    when (result) {
                        is ConversationResult.Success -> {
                            messageHostError = null
                            isMessageHostNetworkError = false
                            canRetryMessageHost = false
                            currentOnOpenConversation(result.data)
                        }

                        ConversationResult.Unauthorized -> {
                            messageHostError = unauthorizedErrorMessage
                            isMessageHostNetworkError = false
                            canRetryMessageHost = false
                        }

                        is ConversationResult.ApiError -> {
                            val resolvedMessage = result.fieldErrors.values
                                .firstOrNull { it.isNotBlank() }
                                ?: result.message.takeIf { it.isNotBlank() }
                                ?: fallbackApiErrorMessage
                            messageHostError = resolvedMessage
                            isMessageHostNetworkError = false
                            canRetryMessageHost = isRetryableOpenConversationError(result)
                        }

                        is ConversationResult.NetworkError -> {
                            messageHostError = networkErrorMessage
                            isMessageHostNetworkError = true
                            canRetryMessageHost = true
                        }
                    }
                } finally {
                    if (currentDetailKey == requestKey) {
                        isOpeningConversation = false
                    }
                }
            }
        }
    }

    TripDetailScreen(
        uiState = uiState,
        justCreated = justCreated,
        resolveMediaUrl = viewModel::resolveMediaUrl,
        onNavigateBack = onNavigateBack,
        onRefresh = viewModel::refresh,
        onRetry = viewModel::retry,
        onBeginCancel = {
            if (!isOpeningConversation) {
                viewModel.beginCancel()
            }
        },
        onCancelReasonChange = viewModel::onCancelReasonChanged,
        onDismissCancel = viewModel::dismissCancel,
        onSubmitCancel = {
            if (!isOpeningConversation) {
                viewModel.submitCancel()
            }
        },
        onRetryCancel = {
            if (!isOpeningConversation) {
                viewModel.retryCancelAction()
            }
        },
        modifier = modifier,
        isOpeningConversation = isOpeningConversation,
        messageHostError = messageHostError,
        isMessageHostNetworkError = isMessageHostNetworkError,
        canRetryMessageHost = canRetryMessageHost,
        onMessageHost = handleMessageHost
    )
}

private const val HTTP_REQUEST_TIMEOUT = 408
private const val HTTP_TOO_MANY_REQUESTS = 429
private const val HTTP_SERVER_ERROR_START = 500

private fun isRetryableOpenConversationError(error: ConversationResult.ApiError): Boolean = error.statusCode == 0 ||
    error.statusCode == HTTP_REQUEST_TIMEOUT ||
    error.statusCode == HTTP_TOO_MANY_REQUESTS ||
    error.statusCode >= HTTP_SERVER_ERROR_START
