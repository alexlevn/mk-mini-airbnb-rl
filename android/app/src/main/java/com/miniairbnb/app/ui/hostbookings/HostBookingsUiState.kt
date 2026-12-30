package com.miniairbnb.app.ui.hostbookings

import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.BookingStatusGroup
import com.miniairbnb.app.domain.HostBookingDetail
import com.miniairbnb.app.domain.findOverlappingPendingBookingIds

enum class HostBookingsFilter(val displayLabel: String) {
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

data class HostBookingsUiState(
    val bookings: List<HostBookingDetail> = emptyList(),
    val selectedFilter: HostBookingsFilter = HostBookingsFilter.ALL,
    val isLoading: Boolean = false,
    val isRefreshing: Boolean = false,
    val hasLoaded: Boolean = false,
    val processingBookingId: String? = null,
    val decliningBookingId: String? = null,
    val declineReasonInput: String = "",
    val declineValidationError: String? = null,
    val cancellingBookingId: String? = null,
    val cancelReasonInput: String = "",
    val cancelValidationError: String? = null,
    val bannerError: String? = null,
    val infoMessage: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false
) {
    val filteredBookings: List<HostBookingDetail>
        get() = bookings.filter { selectedFilter.matches(it.status) }

    val pendingCount: Int
        get() = bookings.count { BookingStatusGroup.PENDING.matches(it.status) }

    val upcomingCount: Int
        get() = bookings.count { BookingStatusGroup.UPCOMING.matches(it.status) }

    val completedCount: Int
        get() = bookings.count { BookingStatusGroup.COMPLETED.matches(it.status) }

    val cancelledCount: Int
        get() = bookings.count { BookingStatusGroup.CANCELLED.matches(it.status) }

    val overlappingPendingIds: Set<String>
        get() = findOverlappingPendingBookingIds(bookings)
}
