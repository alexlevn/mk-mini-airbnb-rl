import Foundation
import MiniAirbnbCore
import SwiftUI

struct HostCalendarRoute: View {
    @State private var viewModel: HostCalendarViewModel
    @State private var pendingAction: PendingHostCalendarAction?
    @State private var nextActionID = 0

    init(
        repository: any CalendarRepository,
        listingID: String,
        listingTitle: String
    ) {
        _viewModel = State(
            initialValue: HostCalendarViewModel(
                listingID: listingID,
                listingTitle: listingTitle,
                repository: repository
            )
        )
    }

    var body: some View {
        HostCalendarScreen(
            state: screenState,
            reasonInput: $viewModel.reasonInput,
            onPreviousMonth: { enqueue(.previousMonth) },
            onNextMonth: { enqueue(.nextMonth) },
            onRefresh: { enqueue(.refresh) },
            onSelectDate: { isoDate in
                viewModel.selectDate(isoDate)
            },
            onReasonEdited: {
                if viewModel.bannerError != nil {
                    viewModel.clearBannerError()
                }
            },
            onBlockDates: { enqueue(.blockDates) },
            onUnblockDates: { enqueue(.unblockDates) },
            onClearSelection: {
                viewModel.clearSelection()
            },
            onRetry: { enqueue(.retryLastAction) }
        )
        .task {
            if !viewModel.hasLoaded {
                await viewModel.loadMonth()
            }
        }
        .task(id: pendingAction) {
            guard let action = pendingAction else {
                return
            }
            await perform(action.kind)
        }
    }

    private var screenState: HostCalendarScreenState {
        let cells = viewModel.gridCells.map { gridCell in
            makeCellItem(from: gridCell)
        }

        let selectedBlockedReasons: [SelectedBlockedReasonItem] = viewModel.days.compactMap { day in
            guard viewModel.isDateSelected(day.date),
                day.status == .blocked,
                let reason = day.reason,
                !reason.isEmpty
            else {
                return nil
            }
            return SelectedBlockedReasonItem(
                id: day.date,
                formattedDate: formatIsoDate(day.date) ?? day.date,
                reason: reason
            )
        }

        let selectedHasConfirmedDay = viewModel.days.contains { day in
            viewModel.isDateSelected(day.date) && day.status == .confirmed
        }

        let conflictingItems = viewModel.conflictingDates.map { isoDate in
            CalendarConflictDateItem(
                id: isoDate,
                formattedDate: formatIsoDate(isoDate) ?? isoDate
            )
        }

        return HostCalendarScreenState(
            listingTitle: viewModel.listingTitle,
            monthTitle: viewModel.monthTitle,
            canGoToPreviousMonth: CalendarMonthMath.shiftMonth(viewModel.currentMonth, by: -1)
                != nil,
            canGoToNextMonth: CalendarMonthMath.shiftMonth(viewModel.currentMonth, by: 1) != nil,
            cells: cells,
            hasSelection: viewModel.hasSelection,
            selectedRangeSummary: formattedSelectionSummary,
            selectedDayCount: viewModel.selectedDayCount,
            selectedBlockedReasons: selectedBlockedReasons,
            selectedHasConfirmedDay: selectedHasConfirmedDay,
            isLoading: viewModel.isLoading,
            isMutating: viewModel.isMutating,
            hasLoaded: viewModel.hasLoaded,
            canMutateSelection: viewModel.canMutateSelection,
            canRetry: viewModel.canRetry,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            conflictingDates: conflictingItems,
            infoMessage: viewModel.infoMessage
        )
    }

    private var formattedSelectionSummary: String? {
        guard let start = viewModel.selectedStartDate, let end = viewModel.selectedEndDate else {
            return nil
        }

        let formattedStart = formatIsoDate(start) ?? start
        if start == end {
            return formattedStart
        }

        let formattedEnd = formatIsoDate(end) ?? end
        return "\(formattedStart) – \(formattedEnd)"
    }

    private func makeCellItem(from gridCell: CalendarGridCell) -> HostCalendarCellItem {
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

        let isSelected = viewModel.isDateSelected(day.date)
        let formattedDate = formatIsoDate(day.date) ?? day.date
        var parts = [formattedDate, day.status.displayLabel]
        if let reason = day.reason, !reason.isEmpty {
            parts.append("Reason: \(reason)")
        }
        if isSelected {
            parts.append("Selected")
        }

        return HostCalendarCellItem(
            id: gridCell.id,
            date: day.date,
            dayNumber: CalendarMonthMath.dayNumber(from: day.date),
            status: day.status,
            reason: day.reason,
            isSelected: isSelected,
            accessibilityLabel: parts.joined(separator: ", ")
        )
    }

    private func enqueue(_ kind: PendingHostCalendarAction.Kind) {
        // Avoid replacing an active structured task while loading or mutating.
        guard !viewModel.isLoading, !viewModel.isMutating else {
            return
        }
        nextActionID += 1
        pendingAction = PendingHostCalendarAction(id: nextActionID, kind: kind)
    }

    private func perform(_ kind: PendingHostCalendarAction.Kind) async {
        switch kind {
        case .refresh:
            await viewModel.loadMonth()
        case .previousMonth:
            await viewModel.goToPreviousMonth()
        case .nextMonth:
            await viewModel.goToNextMonth()
        case .blockDates:
            await viewModel.blockSelectedDates()
        case .unblockDates:
            await viewModel.unblockSelectedDates()
        case .retryLastAction:
            await viewModel.retryLastAction()
        }
    }
}

private struct PendingHostCalendarAction: Equatable {
    enum Kind: Equatable {
        case refresh
        case previousMonth
        case nextMonth
        case blockDates
        case unblockDates
        case retryLastAction
    }

    let id: Int
    let kind: Kind
}
