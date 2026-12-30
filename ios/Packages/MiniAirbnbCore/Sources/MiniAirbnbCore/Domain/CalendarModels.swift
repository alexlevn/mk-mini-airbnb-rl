import Foundation

// MARK: - Enums

public enum CalendarDayStatus: String, Codable, CaseIterable, Equatable, Hashable, Sendable,
    Identifiable
{
    case available
    case blocked
    case confirmed

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .available:
            return "Available"
        case .blocked:
            return "Blocked"
        case .confirmed:
            return "Confirmed"
        }
    }
}

// MARK: - DTOs

public struct CalendarDay: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let date: String
    public let status: CalendarDayStatus
    public let reason: String?

    public var id: String { date }

    public init(date: String, status: CalendarDayStatus, reason: String? = nil) {
        self.date = date
        self.status = status
        self.reason = reason
    }
}

public struct BlockedDateRecord: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let listingID: String
    public let blockedDate: String
    public let reason: String?
    public let createdAt: String

    enum CodingKeys: String, CodingKey {
        case id
        case listingID = "listing_id"
        case blockedDate = "blocked_date"
        case reason
        case createdAt = "created_at"
    }

    public init(
        id: String,
        listingID: String,
        blockedDate: String,
        reason: String? = nil,
        createdAt: String
    ) {
        self.id = id
        self.listingID = listingID
        self.blockedDate = blockedDate
        self.reason = reason
        self.createdAt = createdAt
    }
}

public struct HostCalendarMonthResponse: Codable, Equatable, Sendable {
    public let listingID: String
    public let month: String
    public let days: [CalendarDay]

    enum CodingKeys: String, CodingKey {
        case listingID = "listing_id"
        case month
        case days
    }

    public init(listingID: String, month: String, days: [CalendarDay]) {
        self.listingID = listingID
        self.month = month
        self.days = days
    }
}

public struct BlockDatesPayload: Codable, Equatable, Sendable {
    public let startDate: String
    public let endDate: String
    public let reason: String?

    enum CodingKeys: String, CodingKey {
        case startDate = "start_date"
        case endDate = "end_date"
        case reason
    }

    public init(startDate: String, endDate: String, reason: String? = nil) {
        self.startDate = startDate
        self.endDate = endDate
        self.reason = reason
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(startDate, forKey: .startDate)
        try container.encode(endDate, forKey: .endDate)
        // Encode explicit JSON null so re-blocking can clear an existing reason idempotently.
        if let reason {
            try container.encode(reason, forKey: .reason)
        } else {
            try container.encodeNil(forKey: .reason)
        }
    }
}

public struct BlockDatesResponse: Codable, Equatable, Sendable {
    public let listingID: String
    public let blockedDates: [BlockedDateRecord]

    enum CodingKeys: String, CodingKey {
        case listingID = "listing_id"
        case blockedDates = "blocked_dates"
    }

    public init(listingID: String, blockedDates: [BlockedDateRecord]) {
        self.listingID = listingID
        self.blockedDates = blockedDates
    }
}

public struct UnblockDatesResponse: Codable, Equatable, Sendable {
    public let listingID: String
    public let unblockedDates: [String]

    enum CodingKeys: String, CodingKey {
        case listingID = "listing_id"
        case unblockedDates = "unblocked_dates"
    }

    public init(listingID: String, unblockedDates: [String]) {
        self.listingID = listingID
        self.unblockedDates = unblockedDates
    }
}

public struct CalendarGridCell: Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let day: CalendarDay?

    public init(id: String, day: CalendarDay?) {
        self.id = id
        self.day = day
    }
}

// MARK: - Errors

public enum CalendarError: Error, Equatable, Sendable {
    case networkUnavailable
    case serverError(
        statusCode: Int,
        code: String,
        message: String,
        fieldErrors: [String: String],
        conflictingDates: [String]
    )
    case invalidResponse

    public var userMessage: String {
        switch self {
        case .networkUnavailable:
            return
                "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        case .serverError(_, _, let message, _, _):
            return message
        case .invalidResponse:
            return "The API returned an unexpected response. Tap Retry to try again."
        }
    }

    public var errorCode: String? {
        switch self {
        case .networkUnavailable:
            return nil
        case .serverError(_, let code, _, _, _):
            return code
        case .invalidResponse:
            return "INVALID_RESPONSE"
        }
    }

    public var statusCode: Int? {
        switch self {
        case .networkUnavailable, .invalidResponse:
            return nil
        case .serverError(let statusCode, _, _, _, _):
            return statusCode
        }
    }

    public var fieldErrors: [String: String] {
        switch self {
        case .networkUnavailable, .invalidResponse:
            return [:]
        case .serverError(_, _, _, let fieldErrors, _):
            return fieldErrors
        }
    }

    public var isNetworkError: Bool {
        switch self {
        case .networkUnavailable:
            return true
        case .serverError, .invalidResponse:
            return false
        }
    }

    public var isConflictError: Bool {
        switch self {
        case .serverError(let statusCode, let code, _, _, _):
            return statusCode == 409 || code == "CALENDAR_DATE_CONFIRMED"
        case .networkUnavailable, .invalidResponse:
            return false
        }
    }

    public var conflictingDates: [String] {
        switch self {
        case .networkUnavailable, .invalidResponse:
            return []
        case .serverError(_, _, _, _, let conflictingDates):
            return conflictingDates
        }
    }
}

// MARK: - Pure UTC Calendar Math

public enum CalendarMonthMath {
    public static let maxRangeDays = 366
    public static let maxReasonLength = 200
    public static let weekdaySymbols = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

    private static let minSupportedYear = 100
    private static let maxSupportedYear = 9_999

    private static var gmtCalendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }

    public static func currentUtcMonth(now: Date = Date()) -> String {
        let components = gmtCalendar.dateComponents([.year, .month], from: now)
        let year = components.year ?? 1970
        let month = components.month ?? 1
        return formatYearMonth(year: year, month: month)
    }

    public static func shiftMonth(_ month: String, by deltaMonths: Int) -> String? {
        guard let parts = parseMonthComponents(month) else {
            return nil
        }

        let totalMonths = parts.year * 12 + (parts.month - 1) + deltaMonths
        let minTotalMonths = minSupportedYear * 12
        let maxTotalMonths = maxSupportedYear * 12 + 11
        guard totalMonths >= minTotalMonths, totalMonths <= maxTotalMonths else {
            return nil
        }

        let targetYear = totalMonths / 12
        let targetMonth = (totalMonths % 12) + 1
        return formatYearMonth(year: targetYear, month: targetMonth)
    }

    public static func monthDisplayTitle(_ month: String) -> String {
        guard let parts = parseMonthComponents(month),
            let date = makeGmtDate(year: parts.year, month: parts.month, day: 1)
        else {
            return month
        }

        let calendar = gmtCalendar
        return date.formatted(
            Date.FormatStyle(
                locale: Locale(identifier: "en_US"),
                calendar: calendar,
                timeZone: .gmt
            )
            .month(.wide)
            .year(.defaultDigits)
        )
    }

    public static func calendarGridCells(
        month: String,
        days: [CalendarDay]
    ) -> [CalendarGridCell] {
        guard !days.isEmpty,
            let parts = parseMonthComponents(month),
            let firstOfMonth = makeGmtDate(year: parts.year, month: parts.month, day: 1)
        else {
            return []
        }

        let calendar = gmtCalendar
        guard let weekday = calendar.dateComponents([.weekday], from: firstOfMonth).weekday,
            let dayRange = calendar.range(of: .day, in: .month, for: firstOfMonth)
        else {
            return []
        }

        var daysByDate: [String: CalendarDay] = [:]
        let monthPrefix = "\(month)-"
        var hasMatchingMonthDay = false
        for day in days {
            daysByDate[day.date] = day
            if day.date.hasPrefix(monthPrefix) {
                hasMatchingMonthDay = true
            }
        }

        guard hasMatchingMonthDay else {
            return []
        }

        // Gregorian Calendar weekday is 1-indexed starting on Sunday.
        let leadingBlanks = max(0, weekday - 1)
        var cells: [CalendarGridCell] = []

        for index in 0..<leadingBlanks {
            cells.append(CalendarGridCell(id: "leading-\(month)-\(index)", day: nil))
        }

        for dayOfMonth in dayRange {
            let isoDate = formatIsoDate(year: parts.year, month: parts.month, day: dayOfMonth)
            if let day = daysByDate[isoDate] {
                cells.append(CalendarGridCell(id: day.date, day: day))
            } else {
                cells.append(CalendarGridCell(id: "empty-\(isoDate)", day: nil))
            }
        }

        let remainder = cells.count % 7
        if remainder != 0 {
            let trailingBlanks = 7 - remainder
            for index in 0..<trailingBlanks {
                cells.append(CalendarGridCell(id: "trailing-\(month)-\(index)", day: nil))
            }
        }

        return cells
    }

    public static func dayNumber(from isoDate: String) -> Int? {
        guard let parts = parseIsoDateComponents(isoDate),
            makeGmtDate(year: parts.year, month: parts.month, day: parts.day) != nil
        else {
            return nil
        }

        return parts.day
    }

    public static func isValidMonth(_ month: String) -> Bool {
        parseMonthComponents(month) != nil
    }

    public static func isValidIsoDate(_ isoDate: String) -> Bool {
        guard let parts = parseIsoDateComponents(isoDate) else {
            return false
        }
        return makeGmtDate(year: parts.year, month: parts.month, day: parts.day) != nil
    }

    public static func inclusiveDayCount(startDate: String, endDate: String) -> Int? {
        guard let startParts = parseIsoDateComponents(startDate),
            let endParts = parseIsoDateComponents(endDate),
            let start = makeGmtDate(
                year: startParts.year,
                month: startParts.month,
                day: startParts.day
            ),
            let end = makeGmtDate(year: endParts.year, month: endParts.month, day: endParts.day)
        else {
            return nil
        }

        guard end >= start else {
            return nil
        }

        guard let dayDelta = gmtCalendar.dateComponents([.day], from: start, to: end).day else {
            return nil
        }

        return dayDelta + 1
    }

    public static func validateRange(
        startDate: String,
        endDate: String,
        reason: String?
    ) -> String? {
        guard let startParts = parseIsoDateComponents(startDate),
            let start = makeGmtDate(
                year: startParts.year,
                month: startParts.month,
                day: startParts.day
            )
        else {
            return "Start date must be a valid date (YYYY-MM-DD)."
        }

        guard let endParts = parseIsoDateComponents(endDate),
            let end = makeGmtDate(year: endParts.year, month: endParts.month, day: endParts.day)
        else {
            return "End date must be a valid date (YYYY-MM-DD)."
        }

        guard end >= start else {
            return "End date must be on or after start date."
        }

        let daySpan = (gmtCalendar.dateComponents([.day], from: start, to: end).day ?? 0) + 1
        if daySpan > maxRangeDays {
            return "Date range cannot exceed \(maxRangeDays) days."
        }

        if let reason {
            if reason.contains("\0") {
                return "Reason contains an unsupported character."
            }
            let trimmed = reason.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.count > maxReasonLength {
                return "Reason must be \(maxReasonLength) characters or fewer."
            }
        }

        return nil
    }

    public static func normalizeReason(_ rawReason: String?) -> String? {
        guard let rawReason else {
            return nil
        }

        let trimmed = rawReason.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    private static func parseMonthComponents(_ month: String) -> (year: Int, month: Int)? {
        let parts = month.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 2,
            parts[0].count == 4,
            parts[1].count == 2,
            isAllASCIIDigits(parts[0]),
            isAllASCIIDigits(parts[1]),
            let year = Int(parts[0]),
            let monthNumber = Int(parts[1]),
            year >= minSupportedYear,
            year <= maxSupportedYear,
            (1...12).contains(monthNumber)
        else {
            return nil
        }

        return (year: year, month: monthNumber)
    }

    private static func parseIsoDateComponents(
        _ isoDate: String
    ) -> (year: Int, month: Int, day: Int)? {
        let parts = isoDate.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 3,
            parts[0].count == 4,
            parts[1].count == 2,
            parts[2].count == 2,
            isAllASCIIDigits(parts[0]),
            isAllASCIIDigits(parts[1]),
            isAllASCIIDigits(parts[2]),
            let year = Int(parts[0]),
            let month = Int(parts[1]),
            let day = Int(parts[2]),
            year >= minSupportedYear,
            year <= maxSupportedYear,
            (1...12).contains(month),
            (1...31).contains(day)
        else {
            return nil
        }

        return (year: year, month: month, day: day)
    }

    private static func makeGmtDate(year: Int, month: Int, day: Int) -> Date? {
        let calendar = gmtCalendar
        var components = DateComponents()
        components.calendar = calendar
        components.timeZone = .gmt
        components.year = year
        components.month = month
        components.day = day

        guard let date = calendar.date(from: components) else {
            return nil
        }

        // Reject rolled-over dates such as Feb 29 on a non-leap year.
        let verified = calendar.dateComponents([.year, .month, .day], from: date)
        guard verified.year == year, verified.month == month, verified.day == day else {
            return nil
        }

        return date
    }

    private static func formatYearMonth(year: Int, month: Int) -> String {
        "\(zeroPad(year, width: 4))-\(zeroPad(month, width: 2))"
    }

    private static func formatIsoDate(year: Int, month: Int, day: Int) -> String {
        "\(zeroPad(year, width: 4))-\(zeroPad(month, width: 2))-\(zeroPad(day, width: 2))"
    }

    private static func zeroPad(_ value: Int, width: Int) -> String {
        let raw = String(value)
        if raw.count >= width {
            return raw
        }
        return String(repeating: "0", count: width - raw.count) + raw
    }

    private static func isAllASCIIDigits(_ substring: Substring) -> Bool {
        substring.unicodeScalars.allSatisfy { scalar in
            scalar.value >= 0x30 && scalar.value <= 0x39
        }
    }
}
