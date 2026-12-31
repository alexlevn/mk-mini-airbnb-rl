import Foundation
import MiniAirbnbCore
import SwiftUI

struct ExploreListingCardItem: Equatable, Identifiable {
    let id: String
    let title: String
    let locationSummary: String
    let propertyCapacitySummary: String
    let nightlyRateLabel: String
    let ratingLabel: String
    let ratingAccessibilityLabel: String
    let hasReviews: Bool
    let coverPhotoURL: URL?
    let isFavorited: Bool
    let isTogglingFavorite: Bool

    init(
        id: String,
        title: String,
        locationSummary: String,
        propertyCapacitySummary: String,
        nightlyRateLabel: String,
        ratingLabel: String,
        ratingAccessibilityLabel: String,
        hasReviews: Bool,
        coverPhotoURL: URL?,
        isFavorited: Bool = false,
        isTogglingFavorite: Bool = false
    ) {
        self.id = id
        self.title = title
        self.locationSummary = locationSummary
        self.propertyCapacitySummary = propertyCapacitySummary
        self.nightlyRateLabel = nightlyRateLabel
        self.ratingLabel = ratingLabel
        self.ratingAccessibilityLabel = ratingAccessibilityLabel
        self.hasReviews = hasReviews
        self.coverPhotoURL = coverPhotoURL
        self.isFavorited = isFavorited
        self.isTogglingFavorite = isTogglingFavorite
    }
}

struct ExploreSheetFilterValues: Equatable {
    var minPriceInput: String
    var maxPriceInput: String
    var selectedPropertyType: PropertyType?
    var selectedAmenities: Set<ListingAmenity>

    init(
        minPriceInput: String = "",
        maxPriceInput: String = "",
        selectedPropertyType: PropertyType? = nil,
        selectedAmenities: Set<ListingAmenity> = []
    ) {
        self.minPriceInput = minPriceInput
        self.maxPriceInput = maxPriceInput
        self.selectedPropertyType = selectedPropertyType
        self.selectedAmenities = selectedAmenities
    }
}

struct ExploreFilterDraft: Equatable {
    let checkInInput: String
    let checkOutInput: String
    let checkInDisplay: String?
    let checkOutDisplay: String?
    let guestsCount: Int?
    let minPriceInput: String
    let maxPriceInput: String
    let selectedPropertyType: PropertyType?
    let selectedAmenities: Set<ListingAmenity>
    let sort: PublicListingSort
    let sheetFilterCount: Int

    init(
        checkInInput: String = "",
        checkOutInput: String = "",
        checkInDisplay: String? = nil,
        checkOutDisplay: String? = nil,
        guestsCount: Int? = nil,
        minPriceInput: String = "",
        maxPriceInput: String = "",
        selectedPropertyType: PropertyType? = nil,
        selectedAmenities: Set<ListingAmenity> = [],
        sort: PublicListingSort = .newest,
        sheetFilterCount: Int = 0
    ) {
        self.checkInInput = checkInInput
        self.checkOutInput = checkOutInput
        self.checkInDisplay = checkInDisplay
        self.checkOutDisplay = checkOutDisplay
        self.guestsCount = guestsCount
        self.minPriceInput = minPriceInput
        self.maxPriceInput = maxPriceInput
        self.selectedPropertyType = selectedPropertyType
        self.selectedAmenities = selectedAmenities
        self.sort = sort
        self.sheetFilterCount = sheetFilterCount
    }

    var sheetValues: ExploreSheetFilterValues {
        ExploreSheetFilterValues(
            minPriceInput: minPriceInput,
            maxPriceInput: maxPriceInput,
            selectedPropertyType: selectedPropertyType,
            selectedAmenities: selectedAmenities
        )
    }

    var hasDates: Bool {
        !checkInInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !checkOutInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

struct ExploreScreenState: Equatable {
    let items: [ExploreListingCardItem]
    let draft: ExploreFilterDraft
    let appliedFilterCount: Int
    let canClearFilters: Bool
    let isLoading: Bool
    let hasLoaded: Bool
    let validationError: String?
    let bannerError: String?
    let isNetworkError: Bool
    let canRetry: Bool
    let favoriteBannerError: String?
    let isFavoriteNetworkError: Bool
    let canRetryFavorite: Bool
    let isFavoriteBusy: Bool

    init(
        items: [ExploreListingCardItem],
        draft: ExploreFilterDraft = ExploreFilterDraft(),
        appliedFilterCount: Int = 0,
        canClearFilters: Bool = false,
        isLoading: Bool = false,
        hasLoaded: Bool = true,
        validationError: String? = nil,
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        canRetry: Bool = false,
        favoriteBannerError: String? = nil,
        isFavoriteNetworkError: Bool = false,
        canRetryFavorite: Bool = false,
        isFavoriteBusy: Bool = false
    ) {
        self.items = items
        self.draft = draft
        self.appliedFilterCount = appliedFilterCount
        self.canClearFilters = canClearFilters
        self.isLoading = isLoading
        self.hasLoaded = hasLoaded
        self.validationError = validationError
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.canRetry = canRetry
        self.favoriteBannerError = favoriteBannerError
        self.isFavoriteNetworkError = isFavoriteNetworkError
        self.canRetryFavorite = canRetryFavorite
        self.isFavoriteBusy = isFavoriteBusy
    }
}

struct ExploreScreen<Header: View, Footer: View>: View {
    let state: ExploreScreenState
    @Binding var queryText: String
    let onCheckInChange: (String) -> Void
    let onCheckOutChange: (String) -> Void
    let onClearDates: () -> Void
    let onGuestsChange: (Int?) -> Void
    let onSortChange: (PublicListingSort) -> Void
    let onApplyFilters: (ExploreSheetFilterValues) -> Void
    let onSearch: () -> Void
    let onClearFilters: () -> Void
    let onRetry: () -> Void
    let onSelectListing: (String) -> Void
    let onToggleFavorite: (String) -> Void
    let onRetryFavorite: () -> Void
    @ViewBuilder let header: () -> Header
    @ViewBuilder let footer: () -> Footer

    @State private var activeSheet: ExploreActiveSheet?

    init(
        state: ExploreScreenState,
        queryText: Binding<String>,
        onCheckInChange: @escaping (String) -> Void,
        onCheckOutChange: @escaping (String) -> Void,
        onClearDates: @escaping () -> Void,
        onGuestsChange: @escaping (Int?) -> Void,
        onSortChange: @escaping (PublicListingSort) -> Void,
        onApplyFilters: @escaping (ExploreSheetFilterValues) -> Void,
        onSearch: @escaping () -> Void,
        onClearFilters: @escaping () -> Void,
        onRetry: @escaping () -> Void,
        onSelectListing: @escaping (String) -> Void,
        onToggleFavorite: @escaping (String) -> Void = { _ in },
        onRetryFavorite: @escaping () -> Void = {},
        @ViewBuilder header: @escaping () -> Header,
        @ViewBuilder footer: @escaping () -> Footer
    ) {
        self.state = state
        _queryText = queryText
        self.onCheckInChange = onCheckInChange
        self.onCheckOutChange = onCheckOutChange
        self.onClearDates = onClearDates
        self.onGuestsChange = onGuestsChange
        self.onSortChange = onSortChange
        self.onApplyFilters = onApplyFilters
        self.onSearch = onSearch
        self.onClearFilters = onClearFilters
        self.onRetry = onRetry
        self.onSelectListing = onSelectListing
        self.onToggleFavorite = onToggleFavorite
        self.onRetryFavorite = onRetryFavorite
        self.header = header
        self.footer = footer
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header()
                ExploreSearchCard(
                    queryText: $queryText,
                    draft: state.draft,
                    isLoading: state.isLoading,
                    onOpenCheckInPicker: { activeSheet = .datePicker(.checkIn) },
                    onOpenCheckOutPicker: { activeSheet = .datePicker(.checkOut) },
                    onClearDates: onClearDates,
                    onGuestsChange: onGuestsChange,
                    onOpenFilters: { activeSheet = .filters(state.draft.sheetValues) },
                    onSortChange: onSortChange,
                    onSearch: onSearch
                )
                feedbackSection
                resultsSummaryBar
                listingsContent
                footer()
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(AppTheme.Colors.background)
        .navigationTitle("Explore")
        .navigationBarTitleDisplayMode(.large)
        .sheet(item: $activeSheet) { sheet in
            sheetContent(for: sheet)
        }
    }

    @ViewBuilder
    private var feedbackSection: some View {
        if let validationError = state.validationError {
            ExploreValidationBanner(message: validationError)
        }

        if let bannerError = state.bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: state.isNetworkError,
                showRetry: state.isNetworkError || state.canRetry,
                isRetrying: state.isLoading,
                onRetry: onRetry
            )
        }

        if let favoriteBannerError = state.favoriteBannerError,
            favoriteBannerError != state.bannerError
        {
            AuthErrorBanner(
                message: favoriteBannerError,
                isNetworkError: state.isFavoriteNetworkError,
                showRetry: state.isFavoriteNetworkError || state.canRetryFavorite,
                isRetrying: state.isFavoriteBusy,
                onRetry: onRetryFavorite
            )
        }
    }

    @ViewBuilder
    private var resultsSummaryBar: some View {
        if state.hasLoaded || state.canClearFilters {
            ExploreResultsSummaryRow(
                itemCount: state.items.count,
                appliedFilterCount: state.appliedFilterCount,
                hasLoaded: state.hasLoaded,
                canClearFilters: state.canClearFilters,
                isLoading: state.isLoading,
                onClearFilters: onClearFilters
            )
        }
    }

    @ViewBuilder
    private var listingsContent: some View {
        if state.isLoading, !state.hasLoaded, state.items.isEmpty {
            ExploreLoadingCard()
        } else if !state.hasLoaded, state.items.isEmpty {
            EmptyView()
        } else if state.items.isEmpty {
            ExploreEmptyCard(
                canClearFilters: state.canClearFilters,
                isLoading: state.isLoading,
                onClearFilters: onClearFilters,
                onRefresh: onSearch
            )
        } else {
            LazyVStack(alignment: .leading, spacing: 12) {
                ForEach(state.items) { item in
                    ExploreListingCard(
                        item: item,
                        onSelect: onSelectListing,
                        onToggleFavorite: onToggleFavorite
                    )
                }
            }
        }
    }

    @ViewBuilder
    private func sheetContent(for sheet: ExploreActiveSheet) -> some View {
        switch sheet {
        case .filters(let initialValues):
            ExploreFiltersSheet(
                initialValues: initialValues,
                onApply: { updatedValues in
                    activeSheet = nil
                    onApplyFilters(updatedValues)
                },
                onClearAll: {
                    activeSheet = nil
                    onClearFilters()
                },
                onCancel: {
                    activeSheet = nil
                }
            )
        case .datePicker(let field):
            ExploreDatePickerSheet(
                field: field,
                currentIsoDate: field == .checkIn
                    ? state.draft.checkInInput : state.draft.checkOutInput,
                fallbackAfterIsoDate: field == .checkOut ? state.draft.checkInInput : nil,
                onConfirm: { isoDate in
                    activeSheet = nil
                    switch field {
                    case .checkIn:
                        onCheckInChange(isoDate)
                    case .checkOut:
                        onCheckOutChange(isoDate)
                    }
                },
                onClear: {
                    activeSheet = nil
                    switch field {
                    case .checkIn:
                        onCheckInChange("")
                    case .checkOut:
                        onCheckOutChange("")
                    }
                },
                onCancel: {
                    activeSheet = nil
                }
            )
        }
    }
}

extension ExploreScreen where Header == EmptyView, Footer == EmptyView {
    init(
        state: ExploreScreenState,
        queryText: Binding<String>,
        onCheckInChange: @escaping (String) -> Void,
        onCheckOutChange: @escaping (String) -> Void,
        onClearDates: @escaping () -> Void,
        onGuestsChange: @escaping (Int?) -> Void,
        onSortChange: @escaping (PublicListingSort) -> Void,
        onApplyFilters: @escaping (ExploreSheetFilterValues) -> Void,
        onSearch: @escaping () -> Void,
        onClearFilters: @escaping () -> Void,
        onRetry: @escaping () -> Void,
        onSelectListing: @escaping (String) -> Void,
        onToggleFavorite: @escaping (String) -> Void = { _ in },
        onRetryFavorite: @escaping () -> Void = {}
    ) {
        self.init(
            state: state,
            queryText: queryText,
            onCheckInChange: onCheckInChange,
            onCheckOutChange: onCheckOutChange,
            onClearDates: onClearDates,
            onGuestsChange: onGuestsChange,
            onSortChange: onSortChange,
            onApplyFilters: onApplyFilters,
            onSearch: onSearch,
            onClearFilters: onClearFilters,
            onRetry: onRetry,
            onSelectListing: onSelectListing,
            onToggleFavorite: onToggleFavorite,
            onRetryFavorite: onRetryFavorite,
            header: { EmptyView() },
            footer: { EmptyView() }
        )
    }
}

// MARK: - Sheets & Date Helpers

private enum ExploreDateField: String, Equatable {
    case checkIn
    case checkOut

    var title: LocalizedStringKey {
        switch self {
        case .checkIn:
            return "Check-in date"
        case .checkOut:
            return "Check-out date"
        }
    }
}

private enum ExploreActiveSheet: Identifiable {
    case filters(ExploreSheetFilterValues)
    case datePicker(ExploreDateField)

    var id: String {
        switch self {
        case .filters:
            return "filters"
        case .datePicker(let field):
            return "date-\(field.rawValue)"
        }
    }
}

private enum ExploreUtcDateBridge {
    static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }

    static func todayUtc() -> Date {
        let nowComponents = calendar.dateComponents([.year, .month, .day], from: Date())
        return makeNoonDate(
            year: nowComponents.year ?? 2_026,
            month: nowComponents.month ?? 1,
            day: nowComponents.day ?? 1
        ) ?? Date()
    }

    static func date(from isoDate: String) -> Date? {
        let trimmed = isoDate.trimmingCharacters(in: .whitespacesAndNewlines)
        guard CalendarMonthMath.isValidIsoDate(trimmed) else {
            return nil
        }
        let parts = trimmed.split(separator: "-")
        guard parts.count == 3,
            let year = Int(parts[0]),
            let month = Int(parts[1]),
            let day = Int(parts[2])
        else {
            return nil
        }
        return makeNoonDate(year: year, month: month, day: day)
    }

    static func nextDay(after isoDate: String) -> Date? {
        guard let base = date(from: isoDate) else {
            return nil
        }
        return calendar.date(byAdding: .day, value: 1, to: base)
    }

    static func isoString(from date: Date) -> String {
        let components = calendar.dateComponents([.year, .month, .day], from: date)
        let year = components.year ?? 2_026
        let month = components.month ?? 1
        let day = components.day ?? 1
        return "\(pad(year, width: 4))-\(pad(month, width: 2))-\(pad(day, width: 2))"
    }

    private static func makeNoonDate(year: Int, month: Int, day: Int) -> Date? {
        var components = DateComponents()
        components.calendar = calendar
        components.timeZone = .gmt
        components.year = year
        components.month = month
        components.day = day
        // Anchor at 12:00 UTC to prevent boundary rollovers in date pickers.
        components.hour = 12
        return calendar.date(from: components)
    }

    private static func pad(_ value: Int, width: Int) -> String {
        let raw = String(value)
        if raw.count >= width {
            return raw
        }
        return String(repeating: "0", count: width - raw.count) + raw
    }
}

// MARK: - Search & Filter Controls

private struct ExploreSearchCard: View {
    @Binding var queryText: String
    let draft: ExploreFilterDraft
    let isLoading: Bool
    let onOpenCheckInPicker: () -> Void
    let onOpenCheckOutPicker: () -> Void
    let onClearDates: () -> Void
    let onGuestsChange: (Int?) -> Void
    let onOpenFilters: () -> Void
    let onSortChange: (PublicListingSort) -> Void
    let onSearch: () -> Void

    var body: some View {
        AuthCard {
            ExploreQueryField(
                queryText: $queryText,
                onSubmit: onSearch
            )

            ExploreDateRangeRow(
                checkInDisplay: draft.checkInDisplay,
                checkOutDisplay: draft.checkOutDisplay,
                hasDates: draft.hasDates,
                onOpenCheckInPicker: onOpenCheckInPicker,
                onOpenCheckOutPicker: onOpenCheckOutPicker,
                onClearDates: onClearDates
            )

            ExploreGuestsStepperRow(
                guestsCount: draft.guestsCount,
                onGuestsChange: onGuestsChange
            )

            AuthPrimaryButton(
                title: "Search",
                loadingTitle: "Searching...",
                isLoading: isLoading,
                action: onSearch
            )

            ExploreFilterAndSortBar(
                sheetFilterCount: draft.sheetFilterCount,
                selectedSort: draft.sort,
                isLoading: isLoading,
                onOpenFilters: onOpenFilters,
                onSortChange: onSortChange
            )
        }
    }
}

private struct ExploreQueryField: View {
    @Binding var queryText: String
    let onSubmit: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Where")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.primaryText)

            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .accessibilityHidden(true)

                TextField("City, neighborhood, or stay title", text: $queryText)
                    .font(AppTheme.Fonts.subheadline)
                    .textInputAutocapitalization(.words)
                    .autocorrectionDisabled()
                    .submitLabel(.search)
                    .onSubmit(onSubmit)

                if !queryText.isEmpty {
                    Button {
                        queryText = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(AppTheme.Colors.secondaryText)
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Clear search text")
                }
            }
            .padding(.leading, 12)
            .padding(.trailing, queryText.isEmpty ? 12 : 2)
            .frame(minHeight: 44)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        }
    }
}

private struct ExploreDateRangeRow: View {
    let checkInDisplay: String?
    let checkOutDisplay: String?
    let hasDates: Bool
    let onOpenCheckInPicker: () -> Void
    let onOpenCheckOutPicker: () -> Void
    let onClearDates: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    checkInButton
                    checkOutButton
                }

                VStack(spacing: 8) {
                    checkInButton
                    checkOutButton
                }
            }

            if hasDates {
                Button(action: onClearDates) {
                    Text("Clear dates")
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.accent)
                        .frame(minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var checkInButton: some View {
        ExploreDatePickerButton(
            label: "Check-in",
            formattedDate: checkInDisplay,
            action: onOpenCheckInPicker
        )
    }

    private var checkOutButton: some View {
        ExploreDatePickerButton(
            label: "Check-out",
            formattedDate: checkOutDisplay,
            action: onOpenCheckOutPicker
        )
    }
}

private struct ExploreDatePickerButton: View {
    let label: LocalizedStringKey
    let formattedDate: String?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 2) {
                Text(label)
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)

                HStack(spacing: 6) {
                    Image(systemName: "calendar")
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.accent)
                        .accessibilityHidden(true)

                    Text(formattedDate ?? "Add date")
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(
                            formattedDate == nil
                                ? AppTheme.Colors.secondaryText : AppTheme.Colors.primaryText
                        )
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
            .contentShape(AppTheme.Shapes.subtlePanel)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
    }
}

private struct ExploreGuestsStepperRow: View {
    let guestsCount: Int?
    let onGuestsChange: (Int?) -> Void

    private var guestsLabel: String {
        guard let guestsCount else {
            return "Any"
        }
        return guestsCount == 1 ? "1 guest" : "\(guestsCount) guests"
    }

    var body: some View {
        Stepper(
            onIncrement: incrementGuests,
            onDecrement: decrementGuests
        ) {
            HStack {
                Text("Guests")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                Spacer(minLength: 8)
                Text(guestsLabel)
                    .font(AppTheme.Fonts.metricValue)
                    .foregroundStyle(
                        guestsCount == nil
                            ? AppTheme.Colors.secondaryText : AppTheme.Colors.primaryText
                    )
            }
        }
        .frame(minHeight: 44)
        .accessibilityLabel("Guests")
        .accessibilityValue(guestsLabel)
    }

    private func incrementGuests() {
        guard let current = guestsCount else {
            onGuestsChange(StayQuoteCalculator.minGuests)
            return
        }
        if current < StayQuoteCalculator.maxGuests {
            onGuestsChange(current + 1)
        }
    }

    private func decrementGuests() {
        guard let current = guestsCount else {
            return
        }
        if current <= StayQuoteCalculator.minGuests {
            onGuestsChange(nil)
        } else {
            onGuestsChange(current - 1)
        }
    }
}

private struct ExploreFilterAndSortBar: View {
    let sheetFilterCount: Int
    let selectedSort: PublicListingSort
    let isLoading: Bool
    let onOpenFilters: () -> Void
    let onSortChange: (PublicListingSort) -> Void

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) {
                filtersButton
                sortMenu
            }

            VStack(spacing: 8) {
                filtersButton
                sortMenu
            }
        }
    }

    private var filtersButton: some View {
        Button(action: onOpenFilters) {
            Label {
                if sheetFilterCount > 0 {
                    Text("Filters (\(sheetFilterCount))")
                        .font(AppTheme.Fonts.buttonLabel)
                        .lineLimit(1)
                } else {
                    Text("Filters")
                        .font(AppTheme.Fonts.buttonLabel)
                        .lineLimit(1)
                }
            } icon: {
                Image(systemName: "slider.horizontal.3")
                    .accessibilityHidden(true)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.accent)
        .disabled(isLoading)
    }

    private var sortMenu: some View {
        Menu {
            ForEach(PublicListingSort.allCases) { option in
                Button {
                    onSortChange(option)
                } label: {
                    if option == selectedSort {
                        Label(option.displayLabel, systemImage: "checkmark")
                    } else {
                        Text(option.displayLabel)
                    }
                }
            }
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "arrow.up.arrow.down")
                    .accessibilityHidden(true)
                Text(selectedSort.displayLabel)
                    .font(AppTheme.Fonts.buttonLabel)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
            .padding(.horizontal, 12)
            .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
            .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        }
        .tint(AppTheme.Colors.primaryText)
        .disabled(isLoading)
        .accessibilityLabel("Sort stays")
        .accessibilityValue(selectedSort.displayLabel)
    }
}

// MARK: - Feedback & Results Header

private struct ExploreValidationBanner: View {
    let message: String

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.circle.fill")
                .foregroundStyle(AppTheme.Colors.dangerForeground)
                .accessibilityHidden(true)

            Text(message)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.dangerForeground)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(AppTheme.Colors.dangerBackground, in: AppTheme.Shapes.subtlePanel)
        .accessibilityElement(children: .combine)
    }
}

private struct ExploreResultsSummaryRow: View {
    let itemCount: Int
    let appliedFilterCount: Int
    let hasLoaded: Bool
    let canClearFilters: Bool
    let isLoading: Bool
    let onClearFilters: () -> Void

    private var summaryText: String? {
        if isLoading {
            return "Updating stays..."
        }
        guard hasLoaded else {
            return nil
        }
        let countText = itemCount == 1 ? "1 stay available" : "\(itemCount) stays available"
        if appliedFilterCount > 0 {
            let filterUnit = appliedFilterCount == 1 ? "filter" : "filters"
            return "\(countText) · \(appliedFilterCount) \(filterUnit)"
        }
        return countText
    }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 12) {
                if let summaryText {
                    summaryLabel(summaryText)
                }
                Spacer(minLength: 8)
                if canClearFilters {
                    clearButton
                }
            }

            VStack(alignment: .leading, spacing: 8) {
                if let summaryText {
                    summaryLabel(summaryText)
                }
                if canClearFilters {
                    clearButton
                }
            }
        }
    }

    private func summaryLabel(_ text: String) -> some View {
        Text(text)
            .font(AppTheme.Fonts.metricLabel)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var clearButton: some View {
        Button(action: onClearFilters) {
            Text("Clear filters")
                .font(AppTheme.Fonts.buttonLabel)
                .foregroundStyle(AppTheme.Colors.accent)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isLoading)
    }
}

// MARK: - Results List & States

private struct ExploreLoadingCard: View {
    var body: some View {
        AuthCard {
            HStack(spacing: 12) {
                ProgressView()
                    .accessibilityHidden(true)
                Text("Loading published stays...")
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct ExploreEmptyCard: View {
    let canClearFilters: Bool
    let isLoading: Bool
    let onClearFilters: () -> Void
    let onRefresh: () -> Void

    var body: some View {
        AuthCard {
            Label {
                Text(canClearFilters ? "No stays match your filters" : "No published stays yet")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)
            } icon: {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(AppTheme.Colors.accent)
                    .accessibilityHidden(true)
            }

            Text(
                canClearFilters
                    ? "Try adjusting your dates, guest count, price range, or amenities to see more places."
                    : "Published stays from hosts will appear here as soon as they are available."
            )
            .font(AppTheme.Fonts.subheadline)
            .foregroundStyle(AppTheme.Colors.secondaryText)
            .fixedSize(horizontal: false, vertical: true)

            if canClearFilters {
                Button(action: onClearFilters) {
                    Text("Clear filters")
                        .font(AppTheme.Fonts.buttonLabel)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.borderedProminent)
                .tint(AppTheme.Colors.accent)
                .disabled(isLoading)
            } else {
                Button(action: onRefresh) {
                    Text("Refresh")
                        .font(AppTheme.Fonts.buttonLabel)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.bordered)
                .tint(AppTheme.Colors.accent)
                .disabled(isLoading)
            }
        }
    }
}

private struct ExploreListingCard: View {
    let item: ExploreListingCardItem
    let onSelect: (String) -> Void
    let onToggleFavorite: (String) -> Void

    var body: some View {
        // Place the heart toggle as a sibling overlay so VoiceOver and taps avoid nested Buttons.
        ZStack(alignment: .topTrailing) {
            Button {
                onSelect(item.id)
            } label: {
                VStack(alignment: .leading, spacing: 12) {
                    ExploreCoverPhotoView(url: item.coverPhotoURL)

                    ViewThatFits(in: .horizontal) {
                        HStack(alignment: .top, spacing: 8) {
                            titleAndLocationBlock
                            Spacer(minLength: 8)
                            ratingBadge
                        }

                        VStack(alignment: .leading, spacing: 6) {
                            titleAndLocationBlock
                            ratingBadge
                        }
                    }

                    Text(item.propertyCapacitySummary)
                        .font(AppTheme.Fonts.metricLabel)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                        .lineLimit(2)

                    HStack(alignment: .center, spacing: 8) {
                        Text(item.nightlyRateLabel)
                            .font(AppTheme.Fonts.metricValue)
                            .foregroundStyle(AppTheme.Colors.primaryText)

                        Spacer(minLength: 8)

                        Image(systemName: "chevron.right")
                            .font(AppTheme.Fonts.metricLabel)
                            .foregroundStyle(AppTheme.Colors.secondaryText)
                            .accessibilityHidden(true)
                    }
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .padding(16)
                .background(AppTheme.Colors.cardSurface, in: AppTheme.Shapes.card)
                .overlay(AppTheme.Shapes.card.stroke(AppTheme.Colors.border, lineWidth: 0.5))
                .contentShape(AppTheme.Shapes.card)
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .combine)
            .accessibilityHint("Opens stay details for \(item.title)")

            FavoriteHeartButton(
                isFavorited: item.isFavorited,
                isToggling: item.isTogglingFavorite,
                style: .iconOnly,
                onToggle: { onToggleFavorite(item.id) }
            )
            .padding(26)
        }
    }

    private var titleAndLocationBlock: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(item.title)
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .multilineTextAlignment(.leading)
                .lineLimit(2)

            Text(item.locationSummary)
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .multilineTextAlignment(.leading)
                .lineLimit(2)
        }
    }

    private var ratingBadge: some View {
        HStack(spacing: 4) {
            Image(systemName: item.hasReviews ? "star.fill" : "sparkles")
                .font(AppTheme.Fonts.badge)
                .foregroundStyle(
                    item.hasReviews ? AppTheme.Colors.warningForeground : AppTheme.Colors.accent
                )
                .accessibilityHidden(true)

            Text(item.ratingLabel)
                .font(AppTheme.Fonts.badge)
                .foregroundStyle(AppTheme.Colors.primaryText)
                .lineLimit(1)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.badge)
        .accessibilityLabel(item.ratingAccessibilityLabel)
    }
}

private struct ExploreCoverPhotoView: View {
    let url: URL?

    var body: some View {
        ZStack {
            AppTheme.Colors.subtleSurface

            if let url {
                AsyncImage(url: url) { phase in
                    switch phase {
                    case .empty:
                        ProgressView()
                    case .success(let image):
                        image
                            .resizable()
                            .scaledToFill()
                    case .failure:
                        placeholderContent
                    @unknown default:
                        placeholderContent
                    }
                }
            } else {
                placeholderContent
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: 184)
        .clipShape(AppTheme.Shapes.subtlePanel)
        .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
        .accessibilityHidden(true)
    }

    private var placeholderContent: some View {
        VStack(spacing: 6) {
            Image(systemName: "photo")
                .font(.title2)
                .foregroundStyle(AppTheme.Colors.secondaryText)
            Text("No cover photo")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
        }
    }
}

// MARK: - Filters Sheet

private enum FiltersFormField: Hashable {
    case minPrice
    case maxPrice
}

private struct ExploreFiltersSheet: View {
    let onApply: (ExploreSheetFilterValues) -> Void
    let onClearAll: () -> Void
    let onCancel: () -> Void

    @State private var draft: ExploreSheetFilterValues
    @FocusState private var focusedField: FiltersFormField?

    init(
        initialValues: ExploreSheetFilterValues,
        onApply: @escaping (ExploreSheetFilterValues) -> Void,
        onClearAll: @escaping () -> Void,
        onCancel: @escaping () -> Void
    ) {
        self.onApply = onApply
        self.onClearAll = onClearAll
        self.onCancel = onCancel
        _draft = State(initialValue: initialValues)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    priceRangeCard
                    propertyTypeCard
                    amenitiesCard
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(AppTheme.Colors.background)
            .navigationTitle("Filters")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", action: onCancel)
                }
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Done") {
                        focusedField = nil
                    }
                }
            }
            .safeAreaInset(edge: .bottom) {
                filtersFooterBar
            }
        }
        .presentationDragIndicator(.visible)
    }

    private var priceRangeCard: some View {
        AuthCard {
            Text("Nightly price (USD)")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)

            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) {
                    minPriceField
                    maxPriceField
                }

                VStack(spacing: 12) {
                    minPriceField
                    maxPriceField
                }
            }
        }
    }

    private var minPriceField: some View {
        AuthFieldBlock(label: "Min price ($)", errorMessage: nil) {
            TextField("e.g. 80", text: $draft.minPriceInput)
                .keyboardType(.decimalPad)
                .focused($focusedField, equals: .minPrice)
        }
    }

    private var maxPriceField: some View {
        AuthFieldBlock(label: "Max price ($)", errorMessage: nil) {
            TextField("e.g. 250", text: $draft.maxPriceInput)
                .keyboardType(.decimalPad)
                .focused($focusedField, equals: .maxPrice)
        }
    }

    private var propertyTypeCard: some View {
        AuthCard {
            Text("Property type")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)

            Picker("Property type", selection: $draft.selectedPropertyType) {
                Text("Any type").tag(PropertyType?.none)
                ForEach(PropertyType.allCases) { type in
                    Text(type.displayLabel).tag(PropertyType?.some(type))
                }
            }
            .pickerStyle(.menu)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        }
    }

    private var amenitiesCard: some View {
        let columns = [GridItem(.adaptive(minimum: 140), spacing: 8)]

        return AuthCard {
            VStack(alignment: .leading, spacing: 4) {
                Text("Amenities")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Text("Show stays that include all selected amenities.")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }

            LazyVGrid(columns: columns, alignment: .leading, spacing: 8) {
                ForEach(ListingAmenity.allCases) { amenity in
                    let isSelected = draft.selectedAmenities.contains(amenity)
                    ExploreAmenityToggleButton(
                        title: amenity.displayLabel,
                        isSelected: isSelected,
                        onTap: { toggleAmenity(amenity) }
                    )
                }
            }
        }
    }

    private var filtersFooterBar: some View {
        VStack(spacing: 0) {
            Divider()
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    clearFiltersButton
                    applyFiltersButton
                }

                VStack(spacing: 8) {
                    applyFiltersButton
                    clearFiltersButton
                }
            }
            .padding(16)
        }
        .background(AppTheme.Colors.cardSurface)
    }

    private var clearFiltersButton: some View {
        Button(action: onClearAll) {
            Text("Clear filters")
                .font(AppTheme.Fonts.buttonLabel)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.accent)
    }

    private var applyFiltersButton: some View {
        Button {
            focusedField = nil
            onApply(draft)
        } label: {
            Text("Apply filters")
                .font(AppTheme.Fonts.buttonLabel)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .tint(AppTheme.Colors.accent)
    }

    private func toggleAmenity(_ amenity: ListingAmenity) {
        if draft.selectedAmenities.contains(amenity) {
            draft.selectedAmenities.remove(amenity)
        } else {
            draft.selectedAmenities.insert(amenity)
        }
    }
}

private struct ExploreAmenityToggleButton: View {
    let title: String
    let isSelected: Bool
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            HStack(spacing: 8) {
                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(
                        isSelected ? AppTheme.Colors.accent : AppTheme.Colors.secondaryText
                    )
                    .accessibilityHidden(true)

                Text(title)
                    .font(AppTheme.Fonts.subheadline)
                    .foregroundStyle(AppTheme.Colors.primaryText)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)

                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .background(
                isSelected ? AppTheme.Colors.successBackground : AppTheme.Colors.subtleSurface,
                in: AppTheme.Shapes.subtlePanel
            )
            .overlay(
                AppTheme.Shapes.subtlePanel.stroke(
                    isSelected ? AppTheme.Colors.accent : AppTheme.Colors.border,
                    lineWidth: isSelected ? 1 : 0.5
                )
            )
            .contentShape(AppTheme.Shapes.subtlePanel)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityValue(isSelected ? "Selected" : "Not selected")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

// MARK: - Date Picker Sheet

private struct ExploreDatePickerSheet: View {
    let field: ExploreDateField
    let hasExistingValue: Bool
    let onConfirm: (String) -> Void
    let onClear: () -> Void
    let onCancel: () -> Void

    @State private var selectedDate: Date

    init(
        field: ExploreDateField,
        currentIsoDate: String,
        fallbackAfterIsoDate: String?,
        onConfirm: @escaping (String) -> Void,
        onClear: @escaping () -> Void,
        onCancel: @escaping () -> Void
    ) {
        self.field = field
        self.hasExistingValue = !currentIsoDate.trimmingCharacters(in: .whitespacesAndNewlines)
            .isEmpty
        self.onConfirm = onConfirm
        self.onClear = onClear
        self.onCancel = onCancel

        let initialDate =
            ExploreUtcDateBridge.date(from: currentIsoDate)
            ?? fallbackAfterIsoDate.flatMap(ExploreUtcDateBridge.nextDay(after:))
            ?? ExploreUtcDateBridge.todayUtc()
        _selectedDate = State(initialValue: initialDate)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    AuthCard {
                        DatePicker(
                            field.title,
                            selection: $selectedDate,
                            displayedComponents: .date
                        )
                        .datePickerStyle(.graphical)
                        .environment(\.calendar, ExploreUtcDateBridge.calendar)
                        .environment(\.timeZone, .gmt)
                        .tint(AppTheme.Colors.accent)
                    }
                }
                .padding(16)
            }
            .background(AppTheme.Colors.background)
            .navigationTitle(field.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", action: onCancel)
                }
            }
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 0) {
                    Divider()
                    HStack(spacing: 10) {
                        if hasExistingValue {
                            Button(action: onClear) {
                                Text("Clear")
                                    .font(AppTheme.Fonts.buttonLabel)
                                    .frame(maxWidth: .infinity, minHeight: 44)
                            }
                            .buttonStyle(.bordered)
                            .tint(AppTheme.Colors.accent)
                        }

                        Button {
                            onConfirm(ExploreUtcDateBridge.isoString(from: selectedDate))
                        } label: {
                            Text("Select date")
                                .font(AppTheme.Fonts.buttonLabel)
                                .frame(maxWidth: .infinity, minHeight: 44)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(AppTheme.Colors.accent)
                    }
                    .padding(16)
                }
                .background(AppTheme.Colors.cardSurface)
            }
        }
        .presentationDragIndicator(.visible)
    }
}

// MARK: - Previews

#Preview("Explore Stays - Light") {
    NavigationStack {
        ExploreScreen(
            state: ExploreScreenState(
                items: [
                    ExploreListingCardItem(
                        id: "lst-1",
                        title: "Sunlit Loft in Pearl District",
                        locationSummary: "Pearl District, Portland",
                        propertyCapacitySummary: "Apartment · Up to 4 guests",
                        nightlyRateLabel: formatNightlyRate(14_500),
                        ratingLabel: "4.8 (12)",
                        ratingAccessibilityLabel: "Rated 4.8 out of 5 from 12 reviews",
                        hasReviews: true,
                        coverPhotoURL: nil,
                        isFavorited: true
                    ),
                    ExploreListingCardItem(
                        id: "lst-2",
                        title: "Cedar Creek Mountain Cabin",
                        locationSummary: "West Hills, Portland",
                        propertyCapacitySummary: "House · Up to 6 guests",
                        nightlyRateLabel: formatNightlyRate(22_000),
                        ratingLabel: "New",
                        ratingAccessibilityLabel: "New stay, no reviews yet",
                        hasReviews: false,
                        coverPhotoURL: nil
                    ),
                ],
                draft: ExploreFilterDraft(
                    checkInInput: "2026-07-10",
                    checkOutInput: "2026-07-13",
                    checkInDisplay: formatIsoDate("2026-07-10"),
                    checkOutDisplay: formatIsoDate("2026-07-13"),
                    guestsCount: 2,
                    minPriceInput: "100",
                    maxPriceInput: "250",
                    selectedPropertyType: .apartment,
                    selectedAmenities: [.wifi, .kitchen],
                    sort: .priceAsc,
                    sheetFilterCount: 4
                ),
                appliedFilterCount: 7,
                canClearFilters: true
            ),
            queryText: .constant("Portland"),
            onCheckInChange: { _ in },
            onCheckOutChange: { _ in },
            onClearDates: {},
            onGuestsChange: { _ in },
            onSortChange: { _ in },
            onApplyFilters: { _ in },
            onSearch: {},
            onClearFilters: {},
            onRetry: {},
            onSelectListing: { _ in }
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Explore Error & Empty - Dark") {
    NavigationStack {
        ExploreScreen(
            state: ExploreScreenState(
                items: [],
                draft: ExploreFilterDraft(sort: .newest),
                isLoading: false,
                hasLoaded: false,
                bannerError:
                    "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry.",
                isNetworkError: true,
                canRetry: true
            ),
            queryText: .constant(""),
            onCheckInChange: { _ in },
            onCheckOutChange: { _ in },
            onClearDates: {},
            onGuestsChange: { _ in },
            onSortChange: { _ in },
            onApplyFilters: { _ in },
            onSearch: {},
            onClearFilters: {},
            onRetry: {},
            onSelectListing: { _ in }
        )
    }
    .preferredColorScheme(.dark)
}
