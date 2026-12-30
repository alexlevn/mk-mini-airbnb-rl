package com.miniairbnb.app.ui.trips

import com.miniairbnb.app.domain.GuestBookingDetail

data class BookingRequestUiState(
    val guestNote: String = "",
    val isSubmitting: Boolean = false,
    val validationError: String? = null,
    val submitError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false,
    val unavailableDates: List<String> = emptyList(),
    val createdBooking: GuestBookingDetail? = null
)
