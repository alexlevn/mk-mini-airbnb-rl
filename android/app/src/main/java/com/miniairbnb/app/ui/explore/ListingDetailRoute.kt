package com.miniairbnb.app.ui.explore

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.data.ExploreRepository
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.ui.trips.BookingRequestViewModel

@Composable
fun ListingDetailRoute(
    detailKey: String,
    listingId: String,
    exploreRepository: ExploreRepository,
    bookingRepository: BookingRepository,
    currentUserId: String,
    initialCheckIn: String?,
    initialCheckOut: String?,
    initialGuests: Int?,
    onNavigateBack: () -> Unit,
    onBookingCreated: (GuestBookingDetail) -> Unit,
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
    val currentOnBookingCreated by rememberUpdatedState(onBookingCreated)
    var hasRequestedInitialLoad by rememberSaveable(detailKey) { mutableStateOf(false) }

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
        modifier = modifier
    )
}
