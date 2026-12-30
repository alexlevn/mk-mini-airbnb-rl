package com.miniairbnb.app.ui.trips

import com.miniairbnb.app.domain.GuestBookingDetail

data class TripDetailUiState(
    val bookingId: String = "",
    val booking: GuestBookingDetail? = null,
    val isLoading: Boolean = false,
    val isRefreshing: Boolean = false,
    val hasLoaded: Boolean = false,
    val isNotFound: Boolean = false,
    val isForbidden: Boolean = false,
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false
)
