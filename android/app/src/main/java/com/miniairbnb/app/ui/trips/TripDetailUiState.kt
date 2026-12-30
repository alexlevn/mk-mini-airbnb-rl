package com.miniairbnb.app.ui.trips

import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.CancelBookingPreview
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
    val canRetry: Boolean = false,
    val isCancelSectionVisible: Boolean = false,
    val isLoadingCancelPreview: Boolean = false,
    val cancelPreview: CancelBookingPreview? = null,
    val cancelReasonInput: String = "",
    val cancelValidationError: String? = null,
    val isSubmittingCancel: Boolean = false,
    val cancelBannerError: String? = null,
    val isCancelNetworkError: Boolean = false,
    val canRetryCancel: Boolean = false,
    val infoMessage: String? = null
) {
    val canCancelBooking: Boolean
        get() = booking?.status == BookingStatus.PENDING || booking?.status == BookingStatus.CONFIRMED
}
