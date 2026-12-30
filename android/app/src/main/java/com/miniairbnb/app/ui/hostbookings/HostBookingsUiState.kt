package com.miniairbnb.app.ui.hostbookings

import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.HostBookingDetail
import com.miniairbnb.app.domain.findOverlappingPendingBookingIds

enum class HostBookingsFilter(val displayLabel: String) {
    ALL("All"),
    PENDING("Pending"),
    CONFIRMED("Confirmed"),
    PAST("Past");

    fun matches(status: BookingStatus): Boolean = when (this) {
        ALL -> true
        PENDING -> status == BookingStatus.PENDING
        CONFIRMED -> status == BookingStatus.CONFIRMED
        PAST -> when (status) {
            BookingStatus.DECLINED,
            BookingStatus.EXPIRED,
            BookingStatus.CANCELLED_BY_GUEST,
            BookingStatus.CANCELLED_BY_HOST,
            BookingStatus.COMPLETED -> true

            BookingStatus.PENDING,
            BookingStatus.CONFIRMED -> false
        }
    }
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
    val bannerError: String? = null,
    val infoMessage: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false
) {
    val filteredBookings: List<HostBookingDetail>
        get() = bookings.filter { selectedFilter.matches(it.status) }

    val pendingCount: Int
        get() = bookings.count { it.status == BookingStatus.PENDING }

    val confirmedCount: Int
        get() = bookings.count { it.status == BookingStatus.CONFIRMED }

    val pastCount: Int
        get() = bookings.count { HostBookingsFilter.PAST.matches(it.status) }

    val overlappingPendingIds: Set<String>
        get() = findOverlappingPendingBookingIds(bookings)
}
