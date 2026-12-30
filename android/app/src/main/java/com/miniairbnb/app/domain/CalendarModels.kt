package com.miniairbnb.app.domain

import java.time.Clock
import java.time.DateTimeException
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.format.ResolverStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

const val MAX_CALENDAR_RANGE_DAYS = 366
const val MAX_BLOCK_REASON_LENGTH = 200
const val CALENDAR_DATE_CONFIRMED_CODE = "CALENDAR_DATE_CONFIRMED"

val CALENDAR_WEEKDAY_LABELS: List<String> = listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")

private const val MIN_SUPPORTED_YEAR = 100
private const val MAX_SUPPORTED_YEAR = 9_999
private const val HTTP_CONFLICT = 409

private val CALENDAR_MONTH_REGEX = Regex("^\\d{4}-(0[1-9]|1[0-2])$")
private val CALENDAR_ISO_DATE_REGEX = Regex("^\\d{4}-\\d{2}-\\d{2}$")
private val CALENDAR_MONTH_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("uuuu-MM", Locale.US)
private val CALENDAR_MONTH_HEADING_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("MMMM uuuu", Locale.US)
private val STRICT_CALENDAR_ISO_DATE_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("uuuu-MM-dd", Locale.US).withResolverStyle(ResolverStyle.STRICT)

enum class CalendarDayStatus(val wireValue: String, val displayLabel: String) {
    AVAILABLE("available", "Available"),
    BLOCKED("blocked", "Blocked"),
    CONFIRMED("confirmed", "Confirmed");

    companion object {
        fun fromWireValue(value: String): CalendarDayStatus? = entries.firstOrNull { it.wireValue == value }
    }
}

data class CalendarDay(
    val date: String,
    val status: CalendarDayStatus,
    val reason: String? = null
)

data class BlockedDateRecord(
    val id: String,
    val listingId: String,
    val blockedDate: String,
    val reason: String?,
    val createdAt: String
)

data class HostCalendarMonth(
    val listingId: String,
    val month: String,
    val days: List<CalendarDay>
)

data class BlockDatesResult(
    val listingId: String,
    val blockedDates: List<BlockedDateRecord>
)

data class UnblockDatesResult(
    val listingId: String,
    val unblockedDates: List<String>
)

sealed interface CalendarResult<out T> {
    data class Success<out T>(val data: T) : CalendarResult<T>

    data class ApiError(
        val statusCode: Int,
        val code: String,
        val message: String,
        val fieldErrors: Map<String, String> = emptyMap(),
        val conflictingDates: List<String> = emptyList()
    ) : CalendarResult<Nothing> {
        val isConflictError: Boolean
            get() = statusCode == HTTP_CONFLICT || code == CALENDAR_DATE_CONFIRMED_CODE
    }

    data object NetworkError : CalendarResult<Nothing>
}

fun currentUtcMonth(clock: Clock = Clock.systemUTC()): String =
    YearMonth.now(clock.withZone(ZoneOffset.UTC)).format(CALENDAR_MONTH_FORMATTER)

fun isValidCalendarMonth(month: String): Boolean = parseCalendarMonth(month) != null

fun parseCalendarMonth(month: String): YearMonth? {
    if (!CALENDAR_MONTH_REGEX.matches(month)) {
        return null
    }

    val year = month.substring(0, 4).toIntOrNull() ?: return null
    val monthNumber = month.substring(5, 7).toIntOrNull() ?: return null
    if (year !in MIN_SUPPORTED_YEAR..MAX_SUPPORTED_YEAR) {
        return null
    }

    return try {
        YearMonth.of(year, monthNumber)
    } catch (_: DateTimeException) {
        null
    }
}

fun isValidIsoCalendarDate(isoDate: String): Boolean = parseIsoCalendarDate(isoDate) != null

fun parseIsoCalendarDate(isoDate: String): LocalDate? {
    if (!CALENDAR_ISO_DATE_REGEX.matches(isoDate)) {
        return null
    }

    val parsed = try {
        LocalDate.parse(isoDate, STRICT_CALENDAR_ISO_DATE_FORMATTER)
    } catch (_: DateTimeParseException) {
        return null
    }

    if (parsed.year !in MIN_SUPPORTED_YEAR..MAX_SUPPORTED_YEAR) {
        return null
    }
    return parsed
}

fun shiftCalendarMonth(month: String, deltaMonths: Long): String? {
    val parsed = parseCalendarMonth(month) ?: return null
    val shifted = try {
        parsed.plusMonths(deltaMonths)
    } catch (_: DateTimeException) {
        return null
    } catch (_: ArithmeticException) {
        return null
    }

    if (shifted.year !in MIN_SUPPORTED_YEAR..MAX_SUPPORTED_YEAR) {
        return null
    }
    return shifted.format(CALENDAR_MONTH_FORMATTER)
}

fun formatCalendarMonthHeading(month: String): String {
    val parsed = parseCalendarMonth(month) ?: return month
    return parsed.format(CALENDAR_MONTH_HEADING_FORMATTER)
}

fun calendarDayNumber(isoDate: String): Int? = parseIsoCalendarDate(isoDate)?.dayOfMonth

fun inclusiveCalendarDayCount(startDate: String, endDate: String): Int? {
    val start = parseIsoCalendarDate(startDate) ?: return null
    val end = parseIsoCalendarDate(endDate) ?: return null
    if (end.isBefore(start)) {
        return null
    }

    val span = ChronoUnit.DAYS.between(start, end) + 1L
    if (span > Int.MAX_VALUE.toLong()) {
        return null
    }
    return span.toInt()
}

fun buildCalendarMonthCells(month: String, days: List<CalendarDay>): List<CalendarDay?> {
    if (days.isEmpty()) {
        return emptyList()
    }
    val yearMonth = parseCalendarMonth(month) ?: return emptyList()

    val monthPrefix = "$month-"
    val daysByDate = LinkedHashMap<String, CalendarDay>(days.size)
    var hasMatchingMonthDay = false
    for (day in days) {
        daysByDate[day.date] = day
        if (day.date.startsWith(monthPrefix)) {
            hasMatchingMonthDay = true
        }
    }
    if (!hasMatchingMonthDay) {
        return emptyList()
    }

    // ISO DayOfWeek runs 1 (Mon) .. 7 (Sun), so mod 7 produces 0-indexed Sunday-first leading blanks.
    val leadingBlanks = yearMonth.atDay(1).dayOfWeek.value % 7
    val totalDays = yearMonth.lengthOfMonth()
    val cells = ArrayList<CalendarDay?>(leadingBlanks + totalDays + 6)

    repeat(leadingBlanks) {
        cells.add(null)
    }

    for (dayOfMonth in 1..totalDays) {
        val isoDate = yearMonth.atDay(dayOfMonth).format(STRICT_CALENDAR_ISO_DATE_FORMATTER)
        cells.add(daysByDate[isoDate])
    }

    val remainder = cells.size % 7
    if (remainder != 0) {
        repeat(7 - remainder) {
            cells.add(null)
        }
    }

    return cells
}

fun normalizeCalendarReason(rawReason: String?): String? = rawReason?.trim()?.takeIf { it.isNotEmpty() }

fun validateCalendarRange(startDate: String, endDate: String, reason: String?): String? {
    val start = parseIsoCalendarDate(startDate)
        ?: return "Start date must be a valid date (YYYY-MM-DD)."
    val end = parseIsoCalendarDate(endDate)
        ?: return "End date must be a valid date (YYYY-MM-DD)."

    if (end.isBefore(start)) {
        return "End date must be on or after start date."
    }

    val daySpan = ChronoUnit.DAYS.between(start, end) + 1L
    if (daySpan > MAX_CALENDAR_RANGE_DAYS.toLong()) {
        return "Date range cannot exceed $MAX_CALENDAR_RANGE_DAYS days."
    }

    if (reason != null) {
        if (reason.contains('\u0000')) {
            return "Reason contains an unsupported character."
        }
        if (reason.trim().length > MAX_BLOCK_REASON_LENGTH) {
            return "Reason must be $MAX_BLOCK_REASON_LENGTH characters or fewer."
        }
    }

    return null
}
