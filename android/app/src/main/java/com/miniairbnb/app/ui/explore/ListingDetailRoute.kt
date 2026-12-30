package com.miniairbnb.app.ui.explore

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
import com.miniairbnb.app.data.ExploreRepository
import com.miniairbnb.app.domain.ConversationResult
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.ui.trips.BookingRequestViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

@Composable
fun ListingDetailRoute(
    detailKey: String,
    listingId: String,
    exploreRepository: ExploreRepository,
    bookingRepository: BookingRepository,
    conversationRepository: ConversationRepository,
    currentUserId: String,
    initialCheckIn: String?,
    initialCheckOut: String?,
    initialGuests: Int?,
    onNavigateBack: () -> Unit,
    onBookingCreated: (GuestBookingDetail) -> Unit,
    onOpenConversation: (ConversationSummary) -> Unit,
    modifier: Modifier = Modifier
) {
    val viewModel: ListingDetailViewModel = viewModel(
        key = detailKey,
        factory = ListingDetailViewModel.factory(
            listingId = listingId,
            repository = exploreRepository,
            initialCheckIn = initialCheckIn,
            initialCheckOut = initialCheckOut,
            initialGuests = initialGuests
        )
    )
    val bookingViewModel: BookingRequestViewModel = viewModel(
        key = "$detailKey:booking",
        factory = BookingRequestViewModel.factory(repository = bookingRepository)
    )
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val bookingUiState by bookingViewModel.uiState.collectAsStateWithLifecycle()
    val coroutineScope = rememberCoroutineScope()
    val currentDetailKey by rememberUpdatedState(detailKey)
    val currentOnBookingCreated by rememberUpdatedState(onBookingCreated)
    val currentOnOpenConversation by rememberUpdatedState(onOpenConversation)
    val networkErrorMessage = stringResource(R.string.messaging_open_error_network)
    val unauthorizedErrorMessage = stringResource(R.string.messaging_open_error_unauthorized)
    val fallbackApiErrorMessage = stringResource(R.string.health_error_api_fallback_message)
    var hasRequestedInitialLoad by rememberSaveable(detailKey) { mutableStateOf(false) }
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

    // Fetch once per detail session so configuration changes keep edited dates, errors, and retry state intact.
    LaunchedEffect(detailKey) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadInitialIfNeeded()
        }
    }

    LaunchedEffect(bookingUiState.createdBooking) {
        val createdBooking = bookingUiState.createdBooking ?: return@LaunchedEffect
        bookingViewModel.consumeCreatedBooking()
        currentOnBookingCreated(createdBooking)
    }

    val handleMessageHost: () -> Unit = {
        if (!isOpeningConversation && !bookingUiState.isSubmitting) {
            isOpeningConversation = true
            val requestKey = detailKey
            openConversationJob = coroutineScope.launch {
                try {
                    val result = conversationRepository.createOrOpenConversation(
                        listingId = listingId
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

    ListingDetailScreen(
        uiState = uiState,
        bookingUiState = bookingUiState,
        currentUserId = currentUserId,
        resolvePhotoUrl = viewModel::resolvePhotoUrl,
        resolveHostAvatarUrl = viewModel::resolveHostAvatarUrl,
        onNavigateBack = onNavigateBack,
        onPreviousMonth = viewModel::goToPreviousMonth,
        onNextMonth = viewModel::goToNextMonth,
        onRetryDetail = viewModel::retryDetail,
        onCheckInChange = { value ->
            if (!bookingUiState.isSubmitting) {
                viewModel.onCheckInChanged(value)
                bookingViewModel.clearErrors()
            }
        },
        onCheckOutChange = { value ->
            if (!bookingUiState.isSubmitting) {
                viewModel.onCheckOutChanged(value)
                bookingViewModel.clearErrors()
            }
        },
        onGuestsChange = { guests ->
            if (!bookingUiState.isSubmitting) {
                viewModel.onGuestsChanged(guests)
                bookingViewModel.clearErrors()
            }
        },
        onCheckPrice = {
            if (!bookingUiState.isSubmitting) {
                bookingViewModel.clearErrors()
                viewModel.refreshQuote()
            }
        },
        onRetryQuote = {
            if (!bookingUiState.isSubmitting) {
                bookingViewModel.clearErrors()
                viewModel.retryQuote()
            }
        },
        onGuestNoteChange = bookingViewModel::onGuestNoteChanged,
        onRequestBooking = {
            bookingViewModel.submitBookingRequest(
                listingId = listingId,
                checkIn = uiState.checkInInput,
                checkOut = uiState.checkOutInput,
                guestsCount = uiState.guestsCount
            )
        },
        onRetryBooking = bookingViewModel::retryLastAction,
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
