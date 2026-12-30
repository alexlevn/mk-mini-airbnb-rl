package com.miniairbnb.app.ui.hostcalendar

import com.miniairbnb.app.domain.CalendarDay
import com.miniairbnb.app.domain.buildCalendarMonthCells
import com.miniairbnb.app.domain.currentUtcMonth
import com.miniairbnb.app.domain.formatCalendarMonthHeading
import com.miniairbnb.app.domain.inclusiveCalendarDayCount

data class HostCalendarUiState(
    val listingId: String = "",
    val listingTitle: String = "",
    val currentMonth: String = currentUtcMonth(),
    val days: List<CalendarDay> = emptyList(),
    val selectedStartDate: String? = null,
    val selectedEndDate: String? = null,
    val reasonInput: String = "",
    val isLoading: Boolean = false,
    val isMutating: Boolean = false,
    val hasLoaded: Boolean = false,
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false,
    val conflictingDates: List<String> = emptyList(),
    val infoMessage: String? = null
) {
    val monthHeading: String
        get() = formatCalendarMonthHeading(currentMonth)

    val gridCells: List<CalendarDay?>
        get() = buildCalendarMonthCells(month = currentMonth, days = days)

    val hasSelection: Boolean
        get() = selectedStartDate != null && selectedEndDate != null

    val selectedDayCount: Int
        get() {
            val start = selectedStartDate ?: return 0
            val end = selectedEndDate ?: return 0
            return inclusiveCalendarDayCount(startDate = start, endDate = end) ?: 0
        }

    val canMutateSelection: Boolean
        get() = hasSelection && !isLoading && !isMutating

    fun isDateSelected(isoDate: String): Boolean {
        val start = selectedStartDate ?: return false
        val end = selectedEndDate ?: return false
        return isoDate >= start && isoDate <= end
    }
}
