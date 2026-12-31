package com.miniairbnb.app.ui.trips

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.data.ReviewRepository
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.GuestBookingDetail
import java.util.UUID

@Composable
fun TripsRoute(
    userId: String,
    viewModel: TripsViewModel,
    bookingRepository: BookingRepository,
    conversationRepository: ConversationRepository,
    reviewRepository: ReviewRepository,
    pendingOpenBooking: GuestBookingDetail?,
    onConsumePendingOpenBooking: () -> Unit,
    onOpenConversation: (ConversationSummary) -> Unit,
    onExploreStays: () -> Unit,
    modifier: Modifier = Modifier,
    pendingOpenBookingId: String? = null,
    onConsumePendingOpenBookingId: () -> Unit = {}
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val currentOnConsumePendingOpenBooking by rememberUpdatedState(onConsumePendingOpenBooking)
    val currentOnConsumePendingOpenBookingId by rememberUpdatedState(onConsumePendingOpenBookingId)
    var hasRequestedInitialLoad by rememberSaveable(userId) { mutableStateOf(false) }
    var detailSessionKey by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedBookingId by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedJustCreated by rememberSaveable(userId) { mutableStateOf(false) }
    var initialDetailBooking by remember(userId) { mutableStateOf<GuestBookingDetail?>(null) }

    // Fetch once per signed-in user so configuration changes keep active errors and retry state intact.
    LaunchedEffect(userId) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadInitialIfNeeded()
        }
    }

    LaunchedEffect(pendingOpenBooking) {
        val createdBooking = pendingOpenBooking ?: return@LaunchedEffect
        selectedBookingId = createdBooking.id
        initialDetailBooking = createdBooking
        selectedJustCreated = true
        // Use a fresh UUID so reopening a trip never collides with a previous detail ViewModel instance.
        detailSessionKey = "$userId:trip:${createdBooking.id}:${UUID.randomUUID()}"
        currentOnConsumePendingOpenBooking()
    }

    LaunchedEffect(pendingOpenBookingId) {
        val bookingId = pendingOpenBookingId ?: return@LaunchedEffect
        val trimmedId = bookingId.trim()
        if (trimmedId.isNotEmpty()) {
            selectedBookingId = trimmedId
            initialDetailBooking = null
            selectedJustCreated = false
            // Use a fresh UUID so reopening a trip never collides with a previous detail ViewModel instance.
            detailSessionKey = "$userId:trip:$trimmedId:${UUID.randomUUID()}"
        }
        currentOnConsumePendingOpenBookingId()
    }

    val clearSelection = {
        detailSessionKey = null
        selectedBookingId = null
        selectedJustCreated = false
        initialDetailBooking = null
    }

    val activeDetailKey = detailSessionKey
    val activeBookingId = selectedBookingId
    BackHandler(enabled = activeDetailKey != null && activeBookingId != null) {
        clearSelection()
    }

    if (activeDetailKey != null && activeBookingId != null) {
        TripDetailRoute(
            detailKey = activeDetailKey,
            bookingId = activeBookingId,
            bookingRepository = bookingRepository,
            conversationRepository = conversationRepository,
            reviewRepository = reviewRepository,
            onNavigateBack = clearSelection,
            onOpenConversation = onOpenConversation,
            modifier = modifier,
            initialBooking = initialDetailBooking?.takeIf { it.id == activeBookingId },
            justCreated = selectedJustCreated,
            onBookingUpdated = viewModel::prependOrUpdate
        )
    } else if (pendingOpenBooking != null || pendingOpenBookingId != null) {
        // Hold one frame while pending booking navigation transitions straight into TripDetailRoute.
        Box(modifier = modifier.fillMaxSize())
    } else {
        TripsScreen(
            uiState = uiState,
            resolveMediaUrl = viewModel::resolveMediaUrl,
            onSelectFilter = viewModel::selectFilter,
            onSelectTrip = { trip ->
                selectedBookingId = trip.id
                initialDetailBooking = null
                selectedJustCreated = false
                detailSessionKey = "$userId:trip:${trip.id}:${UUID.randomUUID()}"
            },
            onRefresh = viewModel::refresh,
            onRetry = viewModel::retry,
            onExploreStays = onExploreStays,
            modifier = modifier
        )
    }
}
