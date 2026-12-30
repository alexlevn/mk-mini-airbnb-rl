package com.miniairbnb.app.ui.trips

import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.BookingStatusGroup
import com.miniairbnb.app.domain.GuestBookingSummary

enum class TripsFilter(val displayLabel: String) {
    ALL("All"),
    PENDING(BookingStatusGroup.PENDING.displayLabel),
    UPCOMING(BookingStatusGroup.UPCOMING.displayLabel),
    COMPLETED(BookingStatusGroup.COMPLETED.displayLabel),
    CANCELLED(BookingStatusGroup.CANCELLED.displayLabel);

    val statusGroup: BookingStatusGroup?
        get() = when (this) {
            ALL -> null
            PENDING -> BookingStatusGroup.PENDING
            UPCOMING -> BookingStatusGroup.UPCOMING
            COMPLETED -> BookingStatusGroup.COMPLETED
            CANCELLED -> BookingStatusGroup.CANCELLED
        }

    fun matches(status: BookingStatus): Boolean = statusGroup?.matches(status) ?: true
}

data class TripsUiState(
    val trips: List<GuestBookingSummary> = emptyList(),
    val selectedFilter: TripsFilter = TripsFilter.ALL,
    val isLoading: Boolean = false,
    val isRefreshing: Boolean = false,
    val hasLoaded: Boolean = false,
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false
) {
    val filteredTrips: List<GuestBookingSummary>
        get() = trips.filter { selectedFilter.matches(it.status) }

    val pendingCount: Int
        get() = trips.count { BookingStatusGroup.PENDING.matches(it.status) }

    val upcomingCount: Int
        get() = trips.count { BookingStatusGroup.UPCOMING.matches(it.status) }

    val completedCount: Int
        get() = trips.count { BookingStatusGroup.COMPLETED.matches(it.status) }

    val cancelledCount: Int
        get() = trips.count { BookingStatusGroup.CANCELLED.matches(it.status) }
}
