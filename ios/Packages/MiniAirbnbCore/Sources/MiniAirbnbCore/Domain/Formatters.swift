import Foundation

public func formatUsdCents(_ cents: Int) -> String {
    // Use integer division and modulo on magnitude to avoid Double drift and Int.min overflow.
    let isNegative = cents < 0
    let absCents = cents.magnitude
    let wholeDollars = absCents / 100
    let remainderCents = absCents % 100
    let formattedDollars = wholeDollars.formatted(
        .number.locale(Locale(identifier: "en_US"))
    )
    let sign = isNegative ? "-" : ""

    if remainderCents == 0 {
        return "\(sign)$\(formattedDollars)"
    }

    let paddedCents = remainderCents < 10 ? "0\(remainderCents)" : "\(remainderCents)"
    return "\(sign)$\(formattedDollars).\(paddedCents)"
}

public func formatNightlyRate(_ cents: Int) -> String {
    "\(formatUsdCents(cents)) / night"
}

public func formatIsoDate(_ isoDate: String) -> String? {
    let parts = isoDate.split(separator: "-", omittingEmptySubsequences: false)
    guard parts.count == 3,
        parts[0].count == 4,
        parts[1].count == 2,
        parts[2].count == 2,
        parts.allSatisfy({ part in part.allSatisfy(\.isASCII) && part.allSatisfy(\.isNumber) }),
        let year = Int(parts[0]),
        let month = Int(parts[1]),
        let day = Int(parts[2])
    else {
        return nil
    }

    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .gmt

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

    return date.formatted(
        Date.FormatStyle(
            date: .abbreviated,
            time: .omitted,
            locale: Locale(identifier: "en_US"),
            calendar: calendar,
            timeZone: .gmt
        )
    )
}
