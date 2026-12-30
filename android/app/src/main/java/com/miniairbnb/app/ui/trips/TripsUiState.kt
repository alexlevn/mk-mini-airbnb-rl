package com.miniairbnb.app.ui.trips

import com.miniairbnb.app.domain.GuestBookingSummary

data class TripsUiState(
    val trips: List<GuestBookingSummary> = emptyList(),
    val isLoading: Boolean = false,
    val isRefreshing: Boolean = false,
    val hasLoaded: Boolean = false,
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false
)
