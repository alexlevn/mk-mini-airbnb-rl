import Foundation
import MiniAirbnbCore
import SwiftUI

struct HostCalendarCellItem: Equatable, Identifiable {
    let id: String
    let date: String?
    let dayNumber: Int?
    let status: CalendarDayStatus?
    let reason: String?
    let isSelected: Bool
    let accessibilityLabel: String
}

struct SelectedBlockedReasonItem: Equatable, Identifiable {
    let id: String
    let formattedDate: String
    let reason: String
}

struct CalendarConflictDateItem: Equatable, Identifiable {
    let id: String
    let formattedDate: String
}

struct HostCalendarScreenState: Equatable {
    let listingTitle: String
    let monthTitle: String
    let canGoToPreviousMonth: Bool
    let canGoToNextMonth: Bool
    let cells: [HostCalendarCellItem]
    let hasSelection: Bool
    let selectedRangeSummary: String?
    let selectedDayCount: Int
    let selectedBlockedReasons: [SelectedBlockedReasonItem]
    let selectedHasConfirmedDay: Bool
    let isLoading: Bool
    let isMutating: Bool
    let hasLoaded: Bool
    let canMutateSelection: Bool
    let canRetry: Bool
    let bannerError: String?
    let isNetworkError: Bool
    let conflictingDates: [CalendarConflictDateItem]
    let infoMessage: String?

    init(
        listingTitle: String,
        monthTitle: String,
        canGoToPreviousMonth: Bool = true,
        canGoToNextMonth: Bool = true,
        cells: [HostCalendarCellItem],
        hasSelection: Bool = false,
        selectedRangeSummary: String? = nil,
        selectedDayCount: Int = 0,
        selectedBlockedReasons: [SelectedBlockedReasonItem] = [],
        selectedHasConfirmedDay: Bool = false,
        isLoading: Bool = false,
        isMutating: Bool = false,
        hasLoaded: Bool = true,
        canMutateSelection: Bool = false,
        canRetry: Bool = false,
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        conflictingDates: [CalendarConflictDateItem] = [],
        infoMessage: String? = nil
    ) {
        self.listingTitle = listingTitle
        self.monthTitle = monthTitle
        self.canGoToPreviousMonth = canGoToPreviousMonth
        self.canGoToNextMonth = canGoToNextMonth
        self.cells = cells
        self.hasSelection = hasSelection
        self.selectedRangeSummary = selectedRangeSummary
        self.selectedDayCount = selectedDayCount
        self.selectedBlockedReasons = selectedBlockedReasons
        self.selectedHasConfirmedDay = selectedHasConfirmedDay
        self.isLoading = isLoading
        self.isMutating = isMutating
        self.hasLoaded = hasLoaded
        self.canMutateSelection = canMutateSelection
        self.canRetry = canRetry
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.conflictingDates = conflictingDates
        self.infoMessage = infoMessage
    }
}

struct HostCalendarScreen: View {
    let state: HostCalendarScreenState
    @Binding var reasonInput: String
    let onPreviousMonth: () -> Void
    let onNextMonth: () -> Void
    let onRefresh: () -> Void
    let onSelectDate: (String) -> Void
    let onReasonEdited: () -> Void
    let onBlockDates: () -> Void
    let onUnblockDates: () -> Void
    let onClearSelection: () -> Void
    let onRetry: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HostCalendarHeaderCard(
                    listingTitle: state.listingTitle,
                    isLoading: state.isLoading,
                    isBusy: state.isLoading || state.isMutating,
                    onRefresh: onRefresh
                )

                feedbackSection

                HostCalendarGridCard(
                    monthTitle: state.monthTitle,
                    canGoToPreviousMonth: state.canGoToPreviousMonth,
                    canGoToNextMonth: state.canGoToNextMonth,
                    cells: state.cells,
                    isLoading: state.isLoading,
                    hasLoaded: state.hasLoaded,
                    isBusy: state.isLoading || state.isMutating,
                    onPreviousMonth: onPreviousMonth,
                    onNextMonth: onNextMonth,
                    onSelectDate: onSelectDate
                )

                HostCalendarActionsCard(
                    hasSelection: state.hasSelection,
                    selectedRangeSummary: state.selectedRangeSummary,
                    selectedDayCount: state.selectedDayCount,
                    selectedBlockedReasons: state.selectedBlockedReasons,
                    selectedHasConfirmedDay: state.selectedHasConfirmedDay,
                    reasonInput: $reasonInput,
                    isMutating: state.isMutating,
                    canMutateSelection: state.canMutateSelection,
                    onReasonEdited: onReasonEdited,
                    onBlockDates: onBlockDates,
                    onUnblockDates: onUnblockDates,
                    onClearSelection: onClearSelection
                )
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(AppTheme.Colors.background)
        .navigationTitle("Calendar")
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder
    private var feedbackSection: some View {
        if let infoMessage = state.infoMessage {
            AuthInfoBanner(message: infoMessage)
        }

        if let bannerError = state.bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: state.isNetworkError,
                showRetry: state.isNetworkError || state.canRetry,
                isRetrying: state.isLoading || state.isMutating,
                onRetry: onRetry
            )
        }

        if !state.conflictingDates.isEmpty {
            CalendarConflictDatesBox(dates: state.conflictingDates)
        }
    }
}

private struct HostCalendarHeaderCard: View {
    let listingTitle: String
    let isLoading: Bool
    let isBusy: Bool
    let onRefresh: () -> Void

    var body: some View {
        AuthCard {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(listingTitle)
                        .font(AppTheme.Fonts.cardTitle)
                        .foregroundStyle(AppTheme.Colors.primaryText)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)

                    Text("Manage availability by blocking or unblocking dates.")
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)

                Spacer(minLength: 8)

                Button(action: onRefresh) {
                    Group {
                        if isLoading {
                            ProgressView()
                                .accessibilityHidden(true)
                        } else {
                            Image(systemName: "arrow.clockwise")
                                .accessibilityHidden(true)
                        }
                    }
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.bordered)
                .tint(AppTheme.Colors.accent)
                .disabled(isBusy)
                .accessibilityLabel("Refresh calendar")
            }
        }
    }
}

private struct HostCalendarGridCard: View {
    let monthTitle: String
    let canGoToPreviousMonth: Bool
    let canGoToNextMonth: Bool
    let cells: [HostCalendarCellItem]
    let isLoading: Bool
    let hasLoaded: Bool
    let isBusy: Bool
    let onPreviousMonth: () -> Void
    let onNextMonth: () -> Void
    let onSelectDate: (String) -> Void

    private let columns = Array(
        repeating: GridItem(.flexible(), spacing: 4),
        count: 7
    )

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            monthNavigationBar
            HostCalendarLegend()
            Divider()
            weekdayHeaderRow
            gridBody
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
        .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
    }

    private var monthNavigationBar: some View {
        HStack(alignment: .center, spacing: 8) {
            Button(action: onPreviousMonth) {
                Image(systemName: "chevron.left")
                    .font(AppTheme.Fonts.buttonLabel)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
            .disabled(!canGoToPreviousMonth || isBusy)
            .accessibilityLabel("Previous month")

            Spacer(minLength: 4)

            Text(monthTitle)
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .accessibilityAddTraits(.isHeader)

            Spacer(minLength: 4)

            Button(action: onNextMonth) {
                Image(systemName: "chevron.right")
                    .font(AppTheme.Fonts.buttonLabel)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
            .disabled(!canGoToNextMonth || isBusy)
            .accessibilityLabel("Next month")
        }
    }

    private var weekdayHeaderRow: some View {
        LazyVGrid(columns: columns, spacing: 4) {
            ForEach(CalendarMonthMath.weekdaySymbols, id: \.self) { symbol in
                Text(symbol)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .frame(maxWidth: .infinity)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
        }
        .accessibilityHidden(true)
    }

    @ViewBuilder
    private var gridBody: some View {
        if isLoading, !hasLoaded, cells.isEmpty {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading monthly calendar...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, minHeight: 160, alignment: .center)
            .accessibilityElement(children: .combine)
        } else if cells.isEmpty {
            VStack(spacing: 8) {
                Image(systemName: "calendar.badge.exclamationmark")
                    .font(.title2)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .accessibilityHidden(true)
                Text("Calendar dates are unavailable for this month.")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity, minHeight: 160, alignment: .center)
            .accessibilityElement(children: .combine)
        } else {
            LazyVGrid(columns: columns, spacing: 6) {
                ForEach(cells) { cell in
                    if let date = cell.date,
                        let dayNumber = cell.dayNumber,
                        let status = cell.status
                    {
                        HostCalendarDayCell(
                            dayNumber: dayNumber,
                            status: status,
                            isSelected: cell.isSelected,
                            accessibilityLabel: cell.accessibilityLabel,
                            isDisabled: isBusy,
                            onSelect: { onSelectDate(date) }
                        )
                    } else {
                        Color.clear
                            .frame(maxWidth: .infinity, minHeight: 46)
                            .accessibilityHidden(true)
                    }
                }
            }
        }
    }
}

private struct HostCalendarLegend: View {
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) {
                legendItems
            }

            VStack(alignment: .leading, spacing: 6) {
                legendItems
            }
        }
    }

    @ViewBuilder
    private var legendItems: some View {
        ForEach(CalendarDayStatus.allCases) { status in
            HostCalendarLegendItem(status: status)
        }
    }
}

private struct HostCalendarLegendItem: View {
    let status: CalendarDayStatus

    var body: some View {
        let style = CalendarDayVisualStyle(status: status)

        HStack(spacing: 6) {
            Image(systemName: style.symbolName)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(style.symbolColor)
                .accessibilityHidden(true)

            Text(style.title)
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.primaryText)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(style.background, in: AppTheme.Shapes.badge)
        .overlay(AppTheme.Shapes.badge.stroke(style.border, lineWidth: 0.5))
        .accessibilityElement(children: .combine)
    }
}

private struct HostCalendarDayCell: View {
    let dayNumber: Int
    let status: CalendarDayStatus
    let isSelected: Bool
    let accessibilityLabel: String
    let isDisabled: Bool
    let onSelect: () -> Void

    var body: some View {
        let style = CalendarDayVisualStyle(status: status)

        Button(action: onSelect) {
            VStack(spacing: 3) {
                Text("\(dayNumber)")
                    .font(AppTheme.Fonts.metricValue)
                    .monospacedDigit()
                    .foregroundStyle(style.foreground)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)

                Image(systemName: style.symbolName)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(style.symbolColor)
                    .accessibilityHidden(true)
            }
            .frame(maxWidth: .infinity, minHeight: 46)
            .padding(.vertical, 4)
            .background(style.background, in: AppTheme.Shapes.subtlePanel)
            .overlay(
                AppTheme.Shapes.subtlePanel.stroke(
                    isSelected ? AppTheme.Colors.accent : style.border,
                    lineWidth: isSelected ? 2 : 0.75
                )
            )
            .contentShape(AppTheme.Shapes.subtlePanel)
        }
        .buttonStyle(.plain)
        .disabled(isDisabled)
        .accessibilityLabel(accessibilityLabel)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

private struct HostCalendarActionsCard: View {
    let hasSelection: Bool
    let selectedRangeSummary: String?
    let selectedDayCount: Int
    let selectedBlockedReasons: [SelectedBlockedReasonItem]
    let selectedHasConfirmedDay: Bool
    @Binding var reasonInput: String
    let isMutating: Bool
    let canMutateSelection: Bool
    let onReasonEdited: () -> Void
    let onBlockDates: () -> Void
    let onUnblockDates: () -> Void
    let onClearSelection: () -> Void

    var body: some View {
        AuthCard {
            VStack(alignment: .leading, spacing: 6) {
                Text("Selected dates")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                selectionSummaryView
            }

            if !selectedBlockedReasons.isEmpty {
                SelectedBlockedReasonsBox(items: selectedBlockedReasons)
            }

            if selectedHasConfirmedDay {
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "checkmark.seal.fill")
                        .foregroundStyle(AppTheme.Colors.warningForeground)
                        .accessibilityHidden(true)

                    Text(
                        "Your selection includes confirmed booking dates, which cannot be blocked or unblocked."
                    )
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.warningForeground)
                    .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(10)
                .background(AppTheme.Colors.warningBackground, in: AppTheme.Shapes.subtlePanel)
                .accessibilityElement(children: .combine)
            }

            AuthFieldBlock(
                label: "Reason (optional)",
                helperText: "Up to 200 characters. Private note for blocked dates.",
                errorMessage: nil
            ) {
                TextField("Maintenance, personal stay, deep cleaning...", text: $reasonInput)
                    .submitLabel(.done)
                    .disabled(isMutating)
                    .onChange(of: reasonInput) { _, _ in
                        onReasonEdited()
                    }
            }

            actionButtons
        }
    }

    @ViewBuilder
    private var selectionSummaryView: some View {
        if let selectedRangeSummary {
            VStack(alignment: .leading, spacing: 4) {
                Text(selectedRangeSummary)
                    .font(AppTheme.Fonts.metricValue)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .fixedSize(horizontal: false, vertical: true)

                Text(
                    selectedDayCount == 1
                        ? "1 day selected (inclusive)"
                        : "\(selectedDayCount) days selected (inclusive)"
                )
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .accessibilityElement(children: .combine)
        } else {
            Text(
                "Tap one date to select a single day, then tap another date to select an inclusive range."
            )
            .font(AppTheme.Fonts.subheadline)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var actionButtons: some View {
        VStack(spacing: 10) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    blockDatesButton
                    unblockDatesButton
                }

                VStack(spacing: 10) {
                    blockDatesButton
                    unblockDatesButton
                }
            }

            Button(action: onClearSelection) {
                Text("Clear selection")
                    .font(AppTheme.Fonts.buttonLabel)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.secondaryText)
            .disabled(!hasSelection || isMutating)
        }
    }

    private var blockDatesButton: some View {
        Button(action: onBlockDates) {
            HStack(spacing: 6) {
                if isMutating {
                    ProgressView()
                        .accessibilityHidden(true)
                }
                Text(isMutating ? "Updating..." : "Block dates")
                    .font(AppTheme.Fonts.buttonLabel)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .tint(AppTheme.Colors.accent)
        .disabled(!canMutateSelection)
    }

    private var unblockDatesButton: some View {
        Button(action: onUnblockDates) {
            Text("Unblock dates")
                .font(AppTheme.Fonts.buttonLabel)
                .lineLimit(1)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.accent)
        .disabled(!canMutateSelection)
    }
}

private struct SelectedBlockedReasonsBox: View {
    let items: [SelectedBlockedReasonItem]

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label {
                Text("Current block reason")
                    .font(AppTheme.Fonts.metricLabel)
            } icon: {
                Image(systemName: "slash.circle.fill")
                    .accessibilityHidden(true)
            }
            .foregroundStyle(AppTheme.Colors.warningForeground)

            ForEach(items) { item in
                Text(
                    items.count == 1
                        ? item.reason
                        : "\(item.formattedDate): \(item.reason)"
                )
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(AppTheme.Colors.warningBackground, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct CalendarConflictDatesBox: View {
    let dates: [CalendarConflictDateItem]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label {
                Text("Confirmed booking dates in selection")
                    .font(AppTheme.Fonts.metricValue)
            } icon: {
                Image(systemName: "exclamationmark.octagon.fill")
                    .accessibilityHidden(true)
            }
            .foregroundStyle(AppTheme.Colors.dangerForeground)

            VStack(alignment: .leading, spacing: 4) {
                ForEach(dates) { item in
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: "checkmark.seal.fill")
                            .font(AppTheme.Fonts.metricLabel)
                            .padding(.top, 2)
                            .accessibilityHidden(true)
                        Text(item.formattedDate)
                            .font(AppTheme.Fonts.subheadline)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .foregroundStyle(AppTheme.Colors.dangerForeground)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.dangerBackground, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct CalendarDayVisualStyle {
    let title: LocalizedStringKey
    let symbolName: String
    let foreground: Color
    let symbolColor: Color
    let background: Color
    let border: Color

    init(status: CalendarDayStatus) {
        switch status {
        case .available:
            title = "Available"
            symbolName = "circle"
            foreground = AppTheme.Colors.primaryText
            symbolColor = AppTheme.Colors.secondaryText
            background = AppTheme.Colors.subtleSurface
            border = AppTheme.Colors.border
        case .blocked:
            title = "Blocked"
            symbolName = "slash.circle.fill"
            foreground = AppTheme.Colors.warningForeground
            symbolColor = AppTheme.Colors.warningForeground
            background = AppTheme.Colors.warningBackground
            border = AppTheme.Colors.warningForeground
        case .confirmed:
            title = "Confirmed"
            symbolName = "checkmark.seal.fill"
            foreground = AppTheme.Colors.successForeground
            symbolColor = AppTheme.Colors.successForeground
            background = AppTheme.Colors.successBackground
            border = AppTheme.Colors.successForeground
        }
    }
}

private func makePreviewMay2027Cells(
    selectedDates: Set<String>
) -> [HostCalendarCellItem] {
    let blockedReasons: [String: String] = [
        "2027-05-10": "Owner maintenance",
        "2027-05-11": "Owner maintenance",
    ]
    let confirmedDates: Set<String> = ["2027-05-18", "2027-05-19"]

    let days: [CalendarDay] = (1...31).map { dayNumber in
        let dayPart = dayNumber < 10 ? "0\(dayNumber)" : "\(dayNumber)"
        let isoDate = "2027-05-\(dayPart)"
        if confirmedDates.contains(isoDate) {
            return CalendarDay(date: isoDate, status: .confirmed, reason: nil)
        }
        if let reason = blockedReasons[isoDate] {
            return CalendarDay(date: isoDate, status: .blocked, reason: reason)
        }
        return CalendarDay(date: isoDate, status: .available, reason: nil)
    }

    return CalendarMonthMath.calendarGridCells(month: "2027-05", days: days).map { gridCell in
        guard let day = gridCell.day else {
            return HostCalendarCellItem(
                id: gridCell.id,
                date: nil,
                dayNumber: nil,
                status: nil,
                reason: nil,
                isSelected: false,
                accessibilityLabel: ""
            )
        }

        let isSelected = selectedDates.contains(day.date)
        let formattedDate = formatIsoDate(day.date) ?? day.date
        return HostCalendarCellItem(
            id: gridCell.id,
            date: day.date,
            dayNumber: CalendarMonthMath.dayNumber(from: day.date),
            status: day.status,
            reason: day.reason,
            isSelected: isSelected,
            accessibilityLabel: "\(formattedDate), \(day.status.displayLabel)"
        )
    }
}

#Preview("Host Calendar - Light") {
    NavigationStack {
        HostCalendarScreen(
            state: HostCalendarScreenState(
                listingTitle: "Sunlit Loft in Pearl District",
                monthTitle: "May 2027",
                cells: makePreviewMay2027Cells(selectedDates: ["2027-05-10", "2027-05-11"]),
                hasSelection: true,
                selectedRangeSummary: "May 10, 2027 – May 11, 2027",
                selectedDayCount: 2,
                selectedBlockedReasons: [
                    SelectedBlockedReasonItem(
                        id: "2027-05-10",
                        formattedDate: "May 10, 2027",
                        reason: "Owner maintenance"
                    ),
                    SelectedBlockedReasonItem(
                        id: "2027-05-11",
                        formattedDate: "May 11, 2027",
                        reason: "Owner maintenance"
                    ),
                ],
                canMutateSelection: true,
                infoMessage: "Blocked 2 dates."
            ),
            reasonInput: .constant(""),
            onPreviousMonth: {},
            onNextMonth: {},
            onRefresh: {},
            onSelectDate: { _ in },
            onReasonEdited: {},
            onBlockDates: {},
            onUnblockDates: {},
            onClearSelection: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Host Calendar Conflict 409 - Dark") {
    NavigationStack {
        HostCalendarScreen(
            state: HostCalendarScreenState(
                listingTitle: "Cedar Creek Cabin",
                monthTitle: "May 2027",
                cells: makePreviewMay2027Cells(
                    selectedDates: ["2027-05-17", "2027-05-18", "2027-05-19"]
                ),
                hasSelection: true,
                selectedRangeSummary: "May 17, 2027 – May 19, 2027",
                selectedDayCount: 3,
                selectedHasConfirmedDay: true,
                canMutateSelection: true,
                bannerError: "Cannot block dates that already have a confirmed booking.",
                conflictingDates: [
                    CalendarConflictDateItem(id: "2027-05-18", formattedDate: "May 18, 2027"),
                    CalendarConflictDateItem(id: "2027-05-19", formattedDate: "May 19, 2027"),
                ]
            ),
            reasonInput: .constant("Seasonal inspection"),
            onPreviousMonth: {},
            onNextMonth: {},
            onRefresh: {},
            onSelectDate: { _ in },
            onReasonEdited: {},
            onBlockDates: {},
            onUnblockDates: {},
            onClearSelection: {},
            onRetry: {}
        )
    }
    .preferredColorScheme(.dark)
}
