package com.miniairbnb.app.ui.explore

import com.miniairbnb.app.domain.ListingQuote
import com.miniairbnb.app.domain.MIN_SEARCH_GUESTS
import com.miniairbnb.app.domain.PublicCalendarDay
import com.miniairbnb.app.domain.PublicListingDetail
import com.miniairbnb.app.domain.ReviewItem
import com.miniairbnb.app.domain.buildPublicCalendarMonthCells
import com.miniairbnb.app.domain.currentUtcMonth
import com.miniairbnb.app.domain.formatCalendarMonthHeading

data class ListingDetailUiState(
    val listingId: String = "",
    val listing: PublicListingDetail? = null,
    val reviews: List<ReviewItem> = emptyList(),
    val currentMonth: String = currentUtcMonth(),
    val unavailableDates: List<String> = emptyList(),
    val isLoadingDetail: Boolean = false,
    val isLoadingMonth: Boolean = false,
    val hasLoadedDetail: Boolean = false,
    val detailError: String? = null,
    val isDetailNetworkError: Boolean = false,
    val canRetryDetail: Boolean = false,
    val isNotFound: Boolean = false,
    val checkInInput: String = "",
    val checkOutInput: String = "",
    val guestsCount: Int = MIN_SEARCH_GUESTS,
    val quote: ListingQuote? = null,
    val isLoadingQuote: Boolean = false,
    val quoteValidationError: String? = null,
    val quoteError: String? = null,
    val isQuoteNetworkError: Boolean = false,
    val canRetryQuote: Boolean = false
) {
    val monthHeading: String
        get() = formatCalendarMonthHeading(currentMonth)

    val calendarGridCells: List<PublicCalendarDay?>
        get() = if (hasLoadedDetail) {
            buildPublicCalendarMonthCells(month = currentMonth, unavailableDates = unavailableDates)
        } else {
            emptyList()
        }

    val hasCompleteQuoteDates: Boolean
        get() = checkInInput.isNotBlank() && checkOutInput.isNotBlank()
}
