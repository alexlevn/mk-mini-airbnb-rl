import Foundation
import MiniAirbnbCore
import PhotosUI
import SwiftUI
import UIKit

struct ListingPhotoCardItem: Equatable, Identifiable {
    let id: String
    let url: URL?
    let sortOrder: Int
    let position: Int
    let totalCount: Int
    let isCover: Bool
}

struct ListingEditorDraftValues: Equatable {
    var title: String
    var description: String
    var propertyType: PropertyType
    var city: String
    var neighborhood: String
    var fullAddress: String
    var checkInInstructions: String
    var houseRules: String
    var maxGuests: Int
    var bedrooms: Int
    var beds: Int
    var bathrooms: Double
    var amenities: [ListingAmenity]
    var nightlyPriceInput: String
    var cleaningFeeInput: String
    var minNights: Int
    var cancellationPolicy: CancellationPolicy

    init(listing: HostListing?) {
        if let listing {
            title = listing.title
            description = listing.description
            propertyType = listing.propertyType
            city = listing.city
            neighborhood = listing.neighborhood
            fullAddress = listing.fullAddress
            checkInInstructions = listing.checkInInstructions ?? ""
            houseRules = listing.houseRules ?? ""
            maxGuests = listing.maxGuests
            bedrooms = listing.bedrooms
            beds = listing.beds
            bathrooms = listing.bathrooms
            amenities = listing.amenities
            nightlyPriceInput = ListingValidation.formatCentsForInput(listing.nightlyPriceCents)
            cleaningFeeInput = ListingValidation.formatCentsForInput(listing.cleaningFeeCents)
            minNights = listing.minNights
            cancellationPolicy = listing.cancellationPolicy
        } else {
            title = ""
            description = ""
            propertyType = .apartment
            city = ""
            neighborhood = ""
            fullAddress = ""
            checkInInstructions = ""
            houseRules = ""
            maxGuests = 2
            bedrooms = 1
            beds = 1
            bathrooms = 1.0
            amenities = []
            nightlyPriceInput = ""
            cleaningFeeInput = "0"
            minNights = 1
            cancellationPolicy = .flexible
        }
    }

    mutating func toggleAmenity(_ amenity: ListingAmenity) {
        if let existingIndex = amenities.firstIndex(of: amenity) {
            amenities.remove(at: existingIndex)
        } else {
            amenities.append(amenity)
        }
    }

    mutating func stepBathrooms(by delta: Double) {
        let currentHalfSteps = Int((bathrooms * 2).rounded())
        let deltaHalfSteps = Int((delta * 2).rounded())
        let clampedHalfSteps = min(100, max(1, currentHalfSteps + deltaHalfSteps))
        bathrooms = Double(clampedHalfSteps) / 2.0
    }
}

struct ListingEditorScreenState: Equatable {
    let listing: HostListing?
    let photos: [ListingPhotoCardItem]
    let status: ListingStatus
    let isEditingExisting: Bool
    let remainingPhotoSlots: Int
    let canUploadMorePhotos: Bool
    let isLoading: Bool
    let isSaving: Bool
    let isUploadingPhoto: Bool
    let isUpdatingPhotos: Bool
    let isUpdatingStatus: Bool
    let fieldErrors: [String: String]
    let missingPublishFields: [String]
    let bannerError: String?
    let isNetworkError: Bool
    let infoMessage: String?

    init(
        listing: HostListing? = nil,
        photos: [ListingPhotoCardItem] = [],
        status: ListingStatus = .draft,
        isEditingExisting: Bool = false,
        remainingPhotoSlots: Int = ListingValidation.maxListingPhotos,
        canUploadMorePhotos: Bool = false,
        isLoading: Bool = false,
        isSaving: Bool = false,
        isUploadingPhoto: Bool = false,
        isUpdatingPhotos: Bool = false,
        isUpdatingStatus: Bool = false,
        fieldErrors: [String: String] = [:],
        missingPublishFields: [String] = [],
        bannerError: String? = nil,
        isNetworkError: Bool = false,
        infoMessage: String? = nil
    ) {
        self.listing = listing
        self.photos = photos
        self.status = status
        self.isEditingExisting = isEditingExisting
        self.remainingPhotoSlots = remainingPhotoSlots
        self.canUploadMorePhotos = canUploadMorePhotos
        self.isLoading = isLoading
        self.isSaving = isSaving
        self.isUploadingPhoto = isUploadingPhoto
        self.isUpdatingPhotos = isUpdatingPhotos
        self.isUpdatingStatus = isUpdatingStatus
        self.fieldErrors = fieldErrors
        self.missingPublishFields = missingPublishFields
        self.bannerError = bannerError
        self.isNetworkError = isNetworkError
        self.infoMessage = infoMessage
    }

    var isBusy: Bool {
        isLoading || isSaving || isUploadingPhoto || isUpdatingPhotos || isUpdatingStatus
    }

    func fieldError(for key: String) -> String? { fieldErrors[key] }
}

private enum ListingFormField: Hashable {
    case title
    case description
    case city
    case neighborhood
    case fullAddress
    case checkInInstructions
    case houseRules
    case nightlyPrice
    case cleaningFee
}

struct ListingEditorScreen: View {
    let state: ListingEditorScreenState
    let onFieldChange: (String) -> Void
    let onSave: (ListingEditorDraftValues) -> Void
    let onUploadPhotos: ([ListingPhotoUploadData]) -> Void
    let onMovePhoto: (String, PhotoMoveDirection) -> Void
    let onSetCoverPhoto: (String) -> Void
    let onDeletePhoto: (String) -> Void
    let onChangeStatus: (HostMutableListingStatus, ListingEditorDraftValues, Bool) -> Void
    let onRetry: () -> Void

    @State private var draft: ListingEditorDraftValues
    @State private var lastSyncedListing: HostListing?
    @State private var pendingTargetStatus: HostMutableListingStatus?
    @State private var selectedPhotoItems: [PhotosPickerItem] = []
    @State private var isPreparingPhotos = false
    @State private var localPhotoError: String?
    @FocusState private var focusedField: ListingFormField?

    init(
        state: ListingEditorScreenState,
        onFieldChange: @escaping (String) -> Void,
        onSave: @escaping (ListingEditorDraftValues) -> Void,
        onUploadPhotos: @escaping ([ListingPhotoUploadData]) -> Void,
        onMovePhoto: @escaping (String, PhotoMoveDirection) -> Void,
        onSetCoverPhoto: @escaping (String) -> Void,
        onDeletePhoto: @escaping (String) -> Void,
        onChangeStatus:
            @escaping (
                HostMutableListingStatus,
                ListingEditorDraftValues,
                Bool
            ) -> Void,
        onRetry: @escaping () -> Void
    ) {
        self.state = state
        self.onFieldChange = onFieldChange
        self.onSave = onSave
        self.onUploadPhotos = onUploadPhotos
        self.onMovePhoto = onMovePhoto
        self.onSetCoverPhoto = onSetCoverPhoto
        self.onDeletePhoto = onDeletePhoto
        self.onChangeStatus = onChangeStatus
        self.onRetry = onRetry
        _draft = State(initialValue: ListingEditorDraftValues(listing: state.listing))
        _lastSyncedListing = State(initialValue: state.listing)
    }

    private var isDisabled: Bool { state.isBusy || isPreparingPhotos }

    private var hasUnsavedChanges: Bool {
        draft != ListingEditorDraftValues(listing: lastSyncedListing)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                bannersSection
                ListingBasicsSectionCard(
                    draft: $draft,
                    focusedField: $focusedField,
                    fieldErrors: state.fieldErrors,
                    isDisabled: isDisabled,
                    onFieldChange: onFieldChange
                )
                ListingLocationSectionCard(
                    draft: $draft,
                    focusedField: $focusedField,
                    fieldErrors: state.fieldErrors,
                    isDisabled: isDisabled,
                    onFieldChange: onFieldChange
                )
                ListingCapacitySectionCard(
                    draft: $draft,
                    fieldErrors: state.fieldErrors,
                    isDisabled: isDisabled,
                    onFieldChange: onFieldChange
                )
                ListingAmenitiesSectionCard(
                    selectedAmenities: draft.amenities,
                    isDisabled: isDisabled,
                    onToggleAmenity: { amenity in
                        draft.toggleAmenity(amenity)
                        onFieldChange(ListingFieldKey.amenities)
                    }
                )
                ListingPricingSectionCard(
                    draft: $draft,
                    focusedField: $focusedField,
                    fieldErrors: state.fieldErrors,
                    isDisabled: isDisabled,
                    onFieldChange: onFieldChange
                )
                ListingPhotosSectionCard(
                    isEditingExisting: state.isEditingExisting,
                    status: state.status,
                    photos: state.photos,
                    remainingPhotoSlots: state.remainingPhotoSlots,
                    canUploadMorePhotos: state.canUploadMorePhotos,
                    selectedPhotoItems: $selectedPhotoItems,
                    isPreparingPhotos: isPreparingPhotos,
                    isUploadingPhoto: state.isUploadingPhoto,
                    isUpdatingPhotos: state.isUpdatingPhotos,
                    isDisabled: isDisabled,
                    photoError: localPhotoError
                        ?? state.fieldError(for: ListingFieldKey.photo)
                        ?? state.fieldError(for: ListingFieldKey.photos),
                    onMovePhoto: onMovePhoto,
                    onSetCoverPhoto: onSetCoverPhoto,
                    onDeletePhoto: onDeletePhoto
                )
                ListingStatusActionsCard(
                    status: state.status,
                    isEditingExisting: state.isEditingExisting,
                    hasUnsavedChanges: hasUnsavedChanges,
                    isSaving: state.isSaving,
                    isUpdatingStatus: state.isUpdatingStatus,
                    pendingTargetStatus: pendingTargetStatus,
                    isDisabled: isDisabled,
                    onSave: submitSave,
                    onChangeStatus: submitStatusChange
                )
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(AppTheme.Colors.background)
        .navigationTitle(state.isEditingExisting ? "Edit listing" : "New listing")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") {
                    focusedField = nil
                }
            }
        }
        .onChange(of: state.listing) { oldListing, newListing in
            syncDraftFields(from: oldListing, to: newListing)
        }
        .onChange(of: state.isSaving) { wasSaving, isSaving in
            // Sync whenever a save produced a new server listing, even if a follow-up publish check failed.
            if wasSaving, !isSaving, let savedListing = state.listing,
                savedListing != lastSyncedListing
            {
                applyServerListing(savedListing)
            }
            if !isSaving, !state.isUpdatingStatus {
                pendingTargetStatus = nil
            }
        }
        .onChange(of: state.isUpdatingStatus) { _, isUpdating in
            if !isUpdating, !state.isSaving {
                pendingTargetStatus = nil
            }
        }
        .task(id: selectedPhotoItems) {
            let items = selectedPhotoItems
            guard !items.isEmpty else {
                return
            }
            isPreparingPhotos = true
            localPhotoError = nil
            onFieldChange(ListingFieldKey.photo)
            defer {
                isPreparingPhotos = false
                if selectedPhotoItems == items {
                    selectedPhotoItems = []
                }
            }
            await prepareAndUploadSelectedPhotos(items)
        }
    }

    @ViewBuilder
    private var bannersSection: some View {
        if state.isLoading {
            AuthCard {
                HStack(spacing: 12) {
                    ProgressView()
                        .accessibilityHidden(true)
                    Text("Loading listing details...")
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                }
                .accessibilityElement(children: .combine)
            }
        }

        if let infoMessage = state.infoMessage {
            AuthInfoBanner(message: infoMessage)
        }

        if let bannerError = state.bannerError {
            AuthErrorBanner(
                message: bannerError,
                isNetworkError: state.isNetworkError,
                isRetrying: state.isBusy,
                onRetry: onRetry
            )
        }

        if !state.missingPublishFields.isEmpty {
            MissingPublishRequirementsBox(missingFields: state.missingPublishFields)
        }
    }

    private func submitSave() {
        guard !isDisabled else {
            return
        }
        focusedField = nil
        onSave(draft)
    }

    private func submitStatusChange(_ targetStatus: HostMutableListingStatus) {
        guard !isDisabled else {
            return
        }
        focusedField = nil
        pendingTargetStatus = targetStatus
        onChangeStatus(targetStatus, draft, hasUnsavedChanges)
    }

    private func syncDraftFields(from oldListing: HostListing?, to newListing: HostListing?) {
        guard let newListing else {
            return
        }
        let serverDraft = ListingEditorDraftValues(listing: newListing)
        if !hasUnsavedChanges || draft == serverDraft {
            applyServerListing(newListing)
        } else if let oldListing,
            ListingEditorDraftValues(listing: oldListing) == serverDraft
        {
            // Keep unsaved form edits intact while tracking non-form updates (photos, status).
            lastSyncedListing = newListing
        }
    }

    private func applyServerListing(_ listing: HostListing) {
        draft = ListingEditorDraftValues(listing: listing)
        lastSyncedListing = listing
    }

    private func prepareAndUploadSelectedPhotos(_ items: [PhotosPickerItem]) async {
        var prepared: [ListingPhotoUploadData] = []
        var firstError: String?

        for (index, item) in items.enumerated() {
            guard !Task.isCancelled else {
                return
            }
            do {
                guard let rawData = try await item.loadTransferable(type: Data.self) else {
                    if firstError == nil {
                        firstError =
                            "Unable to read a selected photo. Please choose JPEG, PNG, or WebP images."
                    }
                    continue
                }
                guard !Task.isCancelled else {
                    return
                }
                switch await ListingPhotoPreparer.prepare(from: rawData, index: index + 1) {
                case .ready(let uploadData):
                    prepared.append(uploadData)
                case .invalid(let message):
                    if firstError == nil {
                        firstError = message
                    }
                }
            } catch is CancellationError {
                return
            } catch {
                if firstError == nil {
                    firstError =
                        "Unable to read a selected photo. Please choose JPEG, PNG, or WebP images."
                }
            }
        }

        guard !Task.isCancelled else {
            return
        }

        if let firstError {
            localPhotoError = firstError
        }

        if !prepared.isEmpty {
            guard !state.isBusy else {
                localPhotoError =
                    "Another update is in progress. Please choose your photos again."
                return
            }
            onUploadPhotos(prepared)
        }
    }
}

// MARK: - Form Section Cards

private struct ListingBasicsSectionCard: View {
    @Binding var draft: ListingEditorDraftValues
    var focusedField: FocusState<ListingFormField?>.Binding
    let fieldErrors: [String: String]
    let isDisabled: Bool
    let onFieldChange: (String) -> Void

    var body: some View {
        AuthCard {
            Text("Listing details")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)

            AuthFieldBlock(
                label: "Title",
                helperText: "5–120 characters.",
                errorMessage: fieldErrors[ListingFieldKey.title]
            ) {
                TextField("e.g. Sunlit loft near downtown", text: $draft.title)
                    .textInputAutocapitalization(.sentences)
                    .submitLabel(.next)
                    .focused(focusedField, equals: .title)
                    .disabled(isDisabled)
                    .onChange(of: draft.title) { _, _ in
                        onFieldChange(ListingFieldKey.title)
                    }
            }

            AuthFieldBlock(
                label: "Description",
                helperText: "Required before publishing (up to 4,000 characters).",
                errorMessage: fieldErrors[ListingFieldKey.description]
            ) {
                TextField(
                    "Describe the space, layout, and neighborhood highlights",
                    text: $draft.description,
                    axis: .vertical
                )
                .lineLimit(4...8)
                .focused(focusedField, equals: .description)
                .disabled(isDisabled)
                .onChange(of: draft.description) { _, _ in
                    onFieldChange(ListingFieldKey.description)
                }
            }

            AuthFieldBlock(
                label: "Property type",
                errorMessage: fieldErrors[ListingFieldKey.propertyType]
            ) {
                Picker("Property type", selection: $draft.propertyType) {
                    ForEach(PropertyType.allCases) { type in
                        Text(type.displayLabel).tag(type)
                    }
                }
                .labelsHidden()
                .pickerStyle(.menu)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityLabel("Property type")
                .disabled(isDisabled)
                .onChange(of: draft.propertyType) { _, _ in
                    onFieldChange(ListingFieldKey.propertyType)
                }
            }
        }
    }
}

private struct ListingLocationSectionCard: View {
    @Binding var draft: ListingEditorDraftValues
    var focusedField: FocusState<ListingFormField?>.Binding
    let fieldErrors: [String: String]
    let isDisabled: Bool
    let onFieldChange: (String) -> Void

    var body: some View {
        AuthCard {
            Text("Location & guest notes")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)

            AuthFieldBlock(
                label: "City",
                errorMessage: fieldErrors[ListingFieldKey.city]
            ) {
                TextField("e.g. Portland", text: $draft.city)
                    .textInputAutocapitalization(.words)
                    .focused(focusedField, equals: .city)
                    .disabled(isDisabled)
                    .onChange(of: draft.city) { _, _ in
                        onFieldChange(ListingFieldKey.city)
                    }
            }

            AuthFieldBlock(
                label: "Neighborhood",
                errorMessage: fieldErrors[ListingFieldKey.neighborhood]
            ) {
                TextField("e.g. Pearl District", text: $draft.neighborhood)
                    .textInputAutocapitalization(.words)
                    .focused(focusedField, equals: .neighborhood)
                    .disabled(isDisabled)
                    .onChange(of: draft.neighborhood) { _, _ in
                        onFieldChange(ListingFieldKey.neighborhood)
                    }
            }

            AuthFieldBlock(
                label: "Full street address",
                helperText:
                    "Private: hidden from public listings and revealed to guests only after a booking is confirmed.",
                errorMessage: fieldErrors[ListingFieldKey.fullAddress]
            ) {
                TextField("e.g. 420 NW 11th Ave, Apt 4B", text: $draft.fullAddress)
                    .textInputAutocapitalization(.words)
                    .focused(focusedField, equals: .fullAddress)
                    .disabled(isDisabled)
                    .onChange(of: draft.fullAddress) { _, _ in
                        onFieldChange(ListingFieldKey.fullAddress)
                    }
            }

            AuthFieldBlock(
                label: "Check-in instructions (optional)",
                helperText:
                    "Private: shared with guests only after a booking is confirmed.",
                errorMessage: fieldErrors[ListingFieldKey.checkInInstructions]
            ) {
                TextField(
                    "Keypad code, arrival details, or parking notes",
                    text: $draft.checkInInstructions,
                    axis: .vertical
                )
                .lineLimit(3...6)
                .focused(focusedField, equals: .checkInInstructions)
                .disabled(isDisabled)
                .onChange(of: draft.checkInInstructions) { _, _ in
                    onFieldChange(ListingFieldKey.checkInInstructions)
                }
            }

            AuthFieldBlock(
                label: "House rules (optional)",
                errorMessage: fieldErrors[ListingFieldKey.houseRules]
            ) {
                TextField(
                    "e.g. No smoking, quiet hours after 10 PM",
                    text: $draft.houseRules,
                    axis: .vertical
                )
                .lineLimit(3...6)
                .focused(focusedField, equals: .houseRules)
                .disabled(isDisabled)
                .onChange(of: draft.houseRules) { _, _ in
                    onFieldChange(ListingFieldKey.houseRules)
                }
            }
        }
    }
}

private struct ListingCapacitySectionCard: View {
    @Binding var draft: ListingEditorDraftValues
    let fieldErrors: [String: String]
    let isDisabled: Bool
    let onFieldChange: (String) -> Void

    var body: some View {
        AuthCard {
            Text("Space & capacity")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)

            IntStepperRow(
                label: "Max guests",
                value: $draft.maxGuests,
                range: 1...50,
                isDisabled: isDisabled,
                errorMessage: fieldErrors[ListingFieldKey.maxGuests],
                onChanged: { onFieldChange(ListingFieldKey.maxGuests) }
            )

            IntStepperRow(
                label: "Bedrooms",
                value: $draft.bedrooms,
                range: 0...50,
                isDisabled: isDisabled,
                errorMessage: fieldErrors[ListingFieldKey.bedrooms],
                onChanged: { onFieldChange(ListingFieldKey.bedrooms) }
            )

            IntStepperRow(
                label: "Beds",
                value: $draft.beds,
                range: 1...100,
                isDisabled: isDisabled,
                errorMessage: fieldErrors[ListingFieldKey.beds],
                onChanged: { onFieldChange(ListingFieldKey.beds) }
            )

            BathroomsStepperRow(
                bathrooms: draft.bathrooms,
                isDisabled: isDisabled,
                errorMessage: fieldErrors[ListingFieldKey.bathrooms],
                onStep: { delta in
                    draft.stepBathrooms(by: delta)
                    onFieldChange(ListingFieldKey.bathrooms)
                }
            )
        }
    }
}

private struct IntStepperRow: View {
    let label: LocalizedStringKey
    @Binding var value: Int
    let range: ClosedRange<Int>
    let isDisabled: Bool
    let errorMessage: String?
    let onChanged: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Stepper(value: $value, in: range) {
                HStack {
                    Text(label)
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.primaryText)
                    Spacer(minLength: 8)
                    Text("\(value)")
                        .font(AppTheme.Fonts.metricValue)
                        .foregroundStyle(AppTheme.Colors.primaryText)
                }
            }
            .frame(minHeight: 44)
            .disabled(isDisabled)
            .onChange(of: value) { _, _ in
                onChanged()
            }

            if let errorMessage {
                InlineFieldErrorLabel(message: errorMessage)
            }
        }
    }
}

private struct BathroomsStepperRow: View {
    let bathrooms: Double
    let isDisabled: Bool
    let errorMessage: String?
    let onStep: (Double) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Stepper(
                onIncrement: { onStep(0.5) },
                onDecrement: { onStep(-0.5) }
            ) {
                HStack {
                    Text("Bathrooms")
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.primaryText)
                    Spacer(minLength: 8)
                    Text(formatBathroomCount(bathrooms))
                        .font(AppTheme.Fonts.metricValue)
                        .foregroundStyle(AppTheme.Colors.primaryText)
                }
            }
            .frame(minHeight: 44)
            .disabled(isDisabled)

            if let errorMessage {
                InlineFieldErrorLabel(message: errorMessage)
            }
        }
    }
}

private struct ListingAmenitiesSectionCard: View {
    let selectedAmenities: [ListingAmenity]
    let isDisabled: Bool
    let onToggleAmenity: (ListingAmenity) -> Void

    private let columns = [
        GridItem(.adaptive(minimum: 140), spacing: 8)
    ]

    var body: some View {
        AuthCard {
            VStack(alignment: .leading, spacing: 4) {
                Text("Amenities")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Text("Select all features available at your stay.")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }

            LazyVGrid(columns: columns, alignment: .leading, spacing: 8) {
                ForEach(ListingAmenity.allCases) { amenity in
                    let isSelected = selectedAmenities.contains(amenity)
                    AmenityToggleButton(
                        title: amenity.displayLabel,
                        isSelected: isSelected,
                        isDisabled: isDisabled,
                        onTap: { onToggleAmenity(amenity) }
                    )
                }
            }
        }
    }
}

private struct AmenityToggleButton: View {
    let title: String
    let isSelected: Bool
    let isDisabled: Bool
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
        .disabled(isDisabled)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .accessibilityValue(isSelected ? "Selected" : "Not selected")
    }
}

private struct ListingPricingSectionCard: View {
    @Binding var draft: ListingEditorDraftValues
    var focusedField: FocusState<ListingFormField?>.Binding
    let fieldErrors: [String: String]
    let isDisabled: Bool
    let onFieldChange: (String) -> Void

    var body: some View {
        AuthCard {
            Text("Pricing & booking policy")
                .font(AppTheme.Fonts.cardTitle)
                .foregroundStyle(AppTheme.Colors.primaryText)

            AuthFieldBlock(
                label: "Nightly price (USD)",
                helperText: "Must be greater than $0 before publishing.",
                errorMessage: fieldErrors[ListingFieldKey.nightlyPriceCents]
            ) {
                TextField("e.g. 120 or 120.50", text: $draft.nightlyPriceInput)
                    .keyboardType(.decimalPad)
                    .focused(focusedField, equals: .nightlyPrice)
                    .disabled(isDisabled)
                    .onChange(of: draft.nightlyPriceInput) { _, _ in
                        onFieldChange(ListingFieldKey.nightlyPriceCents)
                    }
            }

            AuthFieldBlock(
                label: "Cleaning fee (USD)",
                helperText: "Optional one-time cleaning fee (enter 0 for none).",
                errorMessage: fieldErrors[ListingFieldKey.cleaningFeeCents]
            ) {
                TextField("0", text: $draft.cleaningFeeInput)
                    .keyboardType(.decimalPad)
                    .focused(focusedField, equals: .cleaningFee)
                    .disabled(isDisabled)
                    .onChange(of: draft.cleaningFeeInput) { _, _ in
                        onFieldChange(ListingFieldKey.cleaningFeeCents)
                    }
            }

            IntStepperRow(
                label: "Minimum nights",
                value: $draft.minNights,
                range: 1...365,
                isDisabled: isDisabled,
                errorMessage: fieldErrors[ListingFieldKey.minNights],
                onChanged: { onFieldChange(ListingFieldKey.minNights) }
            )

            AuthFieldBlock(
                label: "Cancellation policy",
                errorMessage: fieldErrors[ListingFieldKey.cancellationPolicy]
            ) {
                Picker("Cancellation policy", selection: $draft.cancellationPolicy) {
                    ForEach(CancellationPolicy.allCases) { policy in
                        Text(policy.displayLabel).tag(policy)
                    }
                }
                .labelsHidden()
                .pickerStyle(.menu)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityLabel("Cancellation policy")
                .disabled(isDisabled)
                .onChange(of: draft.cancellationPolicy) { _, _ in
                    onFieldChange(ListingFieldKey.cancellationPolicy)
                }
            }
        }
    }
}

// MARK: - Photos Section

private struct ListingPhotosSectionCard: View {
    let isEditingExisting: Bool
    let status: ListingStatus
    let photos: [ListingPhotoCardItem]
    let remainingPhotoSlots: Int
    let canUploadMorePhotos: Bool
    @Binding var selectedPhotoItems: [PhotosPickerItem]
    let isPreparingPhotos: Bool
    let isUploadingPhoto: Bool
    let isUpdatingPhotos: Bool
    let isDisabled: Bool
    let photoError: String?
    let onMovePhoto: (String, PhotoMoveDirection) -> Void
    let onSetCoverPhoto: (String) -> Void
    let onDeletePhoto: (String) -> Void

    var body: some View {
        AuthCard {
            HStack(alignment: .center, spacing: 8) {
                Text("Photos (\(photos.count) / \(ListingValidation.maxListingPhotos))")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Spacer(minLength: 8)

                if isUpdatingPhotos {
                    ProgressView()
                        .controlSize(.small)
                        .accessibilityHidden(true)
                }
            }

            if !isEditingExisting {
                Text(
                    "Save your listing draft first to upload up to 15 photos, pick a cover image, and reorder your gallery."
                )
                .font(AppTheme.Fonts.subheadline)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
            } else {
                Text(
                    "JPEG, PNG, or WebP up to 5 MB each. Photo 1 is displayed as your listing cover."
                )
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.secondaryText)
                .fixedSize(horizontal: false, vertical: true)

                PhotosPicker(
                    selection: $selectedPhotoItems,
                    maxSelectionCount: max(1, remainingPhotoSlots),
                    matching: .images,
                    photoLibrary: .shared()
                ) {
                    ListingPhotoPickerButtonLabel(
                        isPreparingPhotos: isPreparingPhotos,
                        isUploadingPhoto: isUploadingPhoto,
                        remainingPhotoSlots: remainingPhotoSlots
                    )
                }
                .buttonStyle(.bordered)
                .tint(AppTheme.Colors.accent)
                .disabled(isDisabled || !canUploadMorePhotos)

                if let photoError {
                    InlineFieldErrorLabel(message: photoError)
                }

                if photos.isEmpty {
                    Text("No photos yet. Upload at least 1 photo before publishing.")
                        .font(AppTheme.Fonts.subheadline)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .background(
                            AppTheme.Colors.subtleSurface,
                            in: AppTheme.Shapes.subtlePanel
                        )
                } else {
                    LazyVStack(alignment: .leading, spacing: 12) {
                        ForEach(photos) { photo in
                            ListingPhotoManageCard(
                                photo: photo,
                                isLastPublishedPhoto: status == .published && photos.count <= 1,
                                isDisabled: isDisabled,
                                onMoveUp: { onMovePhoto(photo.id, .up) },
                                onMoveDown: { onMovePhoto(photo.id, .down) },
                                onSetCover: { onSetCoverPhoto(photo.id) },
                                onDelete: { onDeletePhoto(photo.id) }
                            )
                        }
                    }
                }
            }
        }
    }
}

private struct ListingPhotoPickerButtonLabel: View {
    let isPreparingPhotos: Bool
    let isUploadingPhoto: Bool
    let remainingPhotoSlots: Int

    var body: some View {
        HStack(spacing: 8) {
            if isPreparingPhotos || isUploadingPhoto {
                ProgressView()
                    .accessibilityHidden(true)
            } else {
                Image(systemName: "photo.badge.plus")
                    .accessibilityHidden(true)
            }
            Text(buttonTitle)
                .font(AppTheme.Fonts.buttonLabel)
        }
        .frame(maxWidth: .infinity, minHeight: 44)
        .contentShape(Rectangle())
    }

    private var buttonTitle: LocalizedStringKey {
        if isPreparingPhotos {
            return "Preparing photos..."
        }
        if isUploadingPhoto {
            return "Uploading photo..."
        }
        if remainingPhotoSlots == 0 {
            return "Maximum 15 photos reached"
        }
        return "Add photos (\(remainingPhotoSlots) left)"
    }
}

private struct ListingPhotoManageCard: View {
    let photo: ListingPhotoCardItem
    let isLastPublishedPhoto: Bool
    let isDisabled: Bool
    let onMoveUp: () -> Void
    let onMoveDown: () -> Void
    let onSetCover: () -> Void
    let onDelete: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ZStack {
                AppTheme.Colors.subtleSurface

                if let url = photo.url {
                    AsyncImage(url: url) { phase in
                        switch phase {
                        case .empty:
                            ProgressView()
                        case .success(let image):
                            image
                                .resizable()
                                .scaledToFill()
                        case .failure:
                            Image(systemName: "photo")
                                .font(.title2)
                                .foregroundStyle(AppTheme.Colors.secondaryText)
                        @unknown default:
                            Image(systemName: "photo")
                                .font(.title2)
                                .foregroundStyle(AppTheme.Colors.secondaryText)
                        }
                    }
                } else {
                    Image(systemName: "photo")
                        .font(.title2)
                        .foregroundStyle(AppTheme.Colors.secondaryText)
                }
            }
            .frame(maxWidth: .infinity)
            .frame(height: 176)
            .clipShape(AppTheme.Shapes.subtlePanel)
            .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
            .accessibilityHidden(true)

            HStack(alignment: .center, spacing: 8) {
                Text("Photo \(photo.position) of \(photo.totalCount)")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)

                Spacer(minLength: 8)

                if photo.isCover {
                    Label {
                        Text("Cover")
                            .font(AppTheme.Fonts.badge)
                    } icon: {
                        Image(systemName: "star.fill")
                            .accessibilityHidden(true)
                    }
                    .foregroundStyle(AppTheme.Colors.successForeground)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(AppTheme.Colors.successBackground, in: AppTheme.Shapes.badge)
                    .accessibilityElement(children: .combine)
                }
            }

            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) {
                    if !photo.isCover {
                        setCoverButton
                    }
                    photoOrderAndDeleteButtons
                }

                VStack(alignment: .leading, spacing: 8) {
                    if !photo.isCover {
                        setCoverButton
                    }
                    photoOrderAndDeleteButtons
                }
            }

            if isLastPublishedPhoto {
                Text("Published listings require at least 1 photo.")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
            }
        }
        .padding(12)
        .background(AppTheme.Colors.subtleSurface, in: AppTheme.Shapes.subtlePanel)
        .overlay(AppTheme.Shapes.subtlePanel.stroke(AppTheme.Colors.border, lineWidth: 0.5))
    }

    private var setCoverButton: some View {
        Button(action: onSetCover) {
            Text("Set cover")
                .font(AppTheme.Fonts.buttonLabel)
                .lineLimit(1)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.accent)
        .disabled(isDisabled)
    }

    private var photoOrderAndDeleteButtons: some View {
        HStack(spacing: 8) {
            Button(action: onMoveUp) {
                Image(systemName: "arrow.up")
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
            .disabled(isDisabled || photo.position <= 1)
            .accessibilityLabel("Move photo \(photo.position) up")

            Button(action: onMoveDown) {
                Image(systemName: "arrow.down")
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.accent)
            .disabled(isDisabled || photo.position >= photo.totalCount)
            .accessibilityLabel("Move photo \(photo.position) down")

            Button(role: .destructive, action: onDelete) {
                Image(systemName: "trash")
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.bordered)
            .tint(AppTheme.Colors.dangerForeground)
            .disabled(isDisabled || isLastPublishedPhoto)
            .accessibilityLabel("Delete photo \(photo.position)")
        }
    }
}

// MARK: - Status & Save Actions

private struct ListingStatusActionsCard: View {
    let status: ListingStatus
    let isEditingExisting: Bool
    let hasUnsavedChanges: Bool
    let isSaving: Bool
    let isUpdatingStatus: Bool
    let pendingTargetStatus: HostMutableListingStatus?
    let isDisabled: Bool
    let onSave: () -> Void
    let onChangeStatus: (HostMutableListingStatus) -> Void

    var body: some View {
        AuthCard {
            HStack(alignment: .center, spacing: 8) {
                Text("Status & publishing")
                    .font(AppTheme.Fonts.cardTitle)
                    .foregroundStyle(AppTheme.Colors.primaryText)

                Spacer(minLength: 8)

                ListingStatusBadge(status: status)
            }

            if isEditingExisting, hasUnsavedChanges {
                Text("Unsaved form changes will be saved automatically when you change status.")
                    .font(AppTheme.Fonts.metricLabel)
                    .foregroundStyle(AppTheme.Colors.secondaryText)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Button(action: onSave) {
                HStack(spacing: 8) {
                    if isSaving {
                        ProgressView()
                            .accessibilityHidden(true)
                    }
                    Text(
                        isSaving
                            ? "Saving..."
                            : (isEditingExisting ? "Save changes" : "Save draft")
                    )
                    .font(AppTheme.Fonts.buttonLabel)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .tint(AppTheme.Colors.accent)
            .disabled(isDisabled)

            if isEditingExisting {
                statusButtons
            }
        }
    }

    private func isLoadingTarget(_ target: HostMutableListingStatus) -> Bool {
        isUpdatingStatus && pendingTargetStatus == target
    }

    @ViewBuilder
    private var statusButtons: some View {
        switch status {
        case .draft:
            StatusTransitionButton(
                title: "Publish",
                loadingTitle: "Publishing...",
                symbolName: "checkmark.seal.fill",
                isLoading: isLoadingTarget(.published),
                isDisabled: isDisabled,
                action: { onChangeStatus(.published) }
            )
            StatusTransitionButton(
                title: "Unlist",
                loadingTitle: "Unlisting...",
                symbolName: "eye.slash",
                isLoading: isLoadingTarget(.unlisted),
                isDisabled: isDisabled,
                action: { onChangeStatus(.unlisted) }
            )
        case .published:
            StatusTransitionButton(
                title: "Unlist",
                loadingTitle: "Unlisting...",
                symbolName: "eye.slash",
                isLoading: isLoadingTarget(.unlisted),
                isDisabled: isDisabled,
                action: { onChangeStatus(.unlisted) }
            )
            StatusTransitionButton(
                title: "Move to draft",
                loadingTitle: "Moving to draft...",
                symbolName: "doc.text",
                isLoading: isLoadingTarget(.draft),
                isDisabled: isDisabled,
                action: { onChangeStatus(.draft) }
            )
        case .unlisted:
            StatusTransitionButton(
                title: "Publish",
                loadingTitle: "Publishing...",
                symbolName: "checkmark.seal.fill",
                isLoading: isLoadingTarget(.published),
                isDisabled: isDisabled,
                action: { onChangeStatus(.published) }
            )
            StatusTransitionButton(
                title: "Move to draft",
                loadingTitle: "Moving to draft...",
                symbolName: "doc.text",
                isLoading: isLoadingTarget(.draft),
                isDisabled: isDisabled,
                action: { onChangeStatus(.draft) }
            )
        case .suspended:
            Text("This listing is suspended and cannot change status.")
                .font(AppTheme.Fonts.metricLabel)
                .foregroundStyle(AppTheme.Colors.dangerForeground)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct StatusTransitionButton: View {
    let title: LocalizedStringKey
    let loadingTitle: LocalizedStringKey
    let symbolName: String
    let isLoading: Bool
    let isDisabled: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if isLoading {
                    ProgressView()
                        .accessibilityHidden(true)
                } else {
                    Image(systemName: symbolName)
                        .accessibilityHidden(true)
                }
                Text(isLoading ? loadingTitle : title)
                    .font(AppTheme.Fonts.buttonLabel)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .tint(AppTheme.Colors.accent)
        .disabled(isDisabled)
    }
}

private struct InlineFieldErrorLabel: View {
    let message: String

    var body: some View {
        Label {
            Text(message)
                .font(AppTheme.Fonts.metricLabel)
                .fixedSize(horizontal: false, vertical: true)
        } icon: {
            Image(systemName: "exclamationmark.circle.fill")
                .accessibilityHidden(true)
        }
        .foregroundStyle(AppTheme.Colors.dangerForeground)
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Image Preparation & Formatting

private enum ListingPhotoPreparationResult: Sendable {
    case ready(ListingPhotoUploadData)
    case invalid(String)
}

private enum ListingPhotoPreparer {
    private struct DetectedFormat {
        let ext: String
        let mimeType: String
    }

    @concurrent
    nonisolated static func prepare(
        from rawData: Data,
        index: Int
    ) async -> ListingPhotoPreparationResult {
        guard !rawData.isEmpty else {
            return .invalid(
                "Unable to read a selected photo. Please choose JPEG, PNG, or WebP images."
            )
        }

        if let detected = detectSupportedFormat(in: rawData) {
            guard rawData.count <= ListingValidation.maxPhotoBytes else {
                return .invalid("Image file must be at most 5 MB.")
            }
            return .ready(
                ListingPhotoUploadData(
                    data: rawData,
                    filename: "listing-\(index).\(detected.ext)",
                    mimeType: detected.mimeType
                )
            )
        }

        // Convert iOS-native formats like HEIC to JPEG so the API magic-byte check accepts them.
        guard let image = UIImage(data: rawData),
            let jpegData = image.jpegData(compressionQuality: 0.85),
            !jpegData.isEmpty
        else {
            return .invalid(
                "Unable to convert a selected photo. Please choose JPEG, PNG, or WebP images."
            )
        }

        guard jpegData.count <= ListingValidation.maxPhotoBytes else {
            return .invalid("Image file must be at most 5 MB.")
        }

        return .ready(
            ListingPhotoUploadData(
                data: jpegData,
                filename: "listing-\(index).jpg",
                mimeType: "image/jpeg"
            )
        )
    }

    nonisolated private static func detectSupportedFormat(in data: Data) -> DetectedFormat? {
        let header = Array(data.prefix(12))

        if header.count >= 3,
            header[0] == 0xFF,
            header[1] == 0xD8,
            header[2] == 0xFF
        {
            return DetectedFormat(ext: "jpg", mimeType: "image/jpeg")
        }

        if header.count >= 8,
            header[0] == 0x89,
            header[1] == 0x50,
            header[2] == 0x4E,
            header[3] == 0x47,
            header[4] == 0x0D,
            header[5] == 0x0A,
            header[6] == 0x1A,
            header[7] == 0x0A
        {
            return DetectedFormat(ext: "png", mimeType: "image/png")
        }

        if header.count >= 12,
            header[0] == 0x52,
            header[1] == 0x49,
            header[2] == 0x46,
            header[3] == 0x46,
            header[8] == 0x57,
            header[9] == 0x45,
            header[10] == 0x42,
            header[11] == 0x50
        {
            return DetectedFormat(ext: "webp", mimeType: "image/webp")
        }

        return nil
    }
}

private func formatBathroomCount(_ bathrooms: Double) -> String {
    let halfSteps = Int((bathrooms * 2).rounded())
    if halfSteps.isMultiple(of: 2) {
        return "\(halfSteps / 2)"
    }
    return "\(halfSteps / 2).5"
}

// MARK: - Previews

#Preview("New Listing - Light") {
    NavigationStack {
        ListingEditorScreen(
            state: ListingEditorScreenState(),
            onFieldChange: { _ in },
            onSave: { _ in },
            onUploadPhotos: { _ in },
            onMovePhoto: { _, _ in },
            onSetCoverPhoto: { _ in },
            onDeletePhoto: { _ in },
            onChangeStatus: { _, _, _ in },
            onRetry: {}
        )
    }
    .preferredColorScheme(.light)
}

#Preview("Edit Listing - Dark") {
    let sampleListing = HostListing(
        id: "lst-1",
        hostID: "usr-2",
        title: "Sunlit Loft in Pearl District",
        description: "Quiet corner loft with high ceilings, full kitchen, and fast Wi-Fi.",
        propertyType: .apartment,
        city: "Portland",
        neighborhood: "Pearl District",
        fullAddress: "420 NW 11th Ave, Apt 4B",
        checkInInstructions: "Use keypad code 4821 on the front lobby door.",
        houseRules: "No smoking indoors.",
        maxGuests: 4,
        bedrooms: 2,
        beds: 2,
        bathrooms: 1.5,
        amenities: [.wifi, .kitchen, .workspace, .selfCheckin],
        nightlyPriceCents: 14_500,
        cleaningFeeCents: 3_500,
        minNights: 2,
        cancellationPolicy: .moderate,
        status: .draft,
        avgRating: nil,
        reviewCount: 0,
        photos: [
            ListingPhoto(
                id: "ph-1",
                listingID: "lst-1",
                url: "/uploads/listings/ph-1.jpg",
                sortOrder: 0,
                createdAt: "2026-12-30T00:00:00.000Z"
            ),
            ListingPhoto(
                id: "ph-2",
                listingID: "lst-1",
                url: "/uploads/listings/ph-2.jpg",
                sortOrder: 1,
                createdAt: "2026-12-30T00:01:00.000Z"
            ),
        ],
        createdAt: "2026-12-30T00:00:00.000Z",
        updatedAt: "2026-12-30T00:02:00.000Z"
    )

    NavigationStack {
        ListingEditorScreen(
            state: ListingEditorScreenState(
                listing: sampleListing,
                photos: [
                    ListingPhotoCardItem(
                        id: "ph-1",
                        url: nil,
                        sortOrder: 0,
                        position: 1,
                        totalCount: 2,
                        isCover: true
                    ),
                    ListingPhotoCardItem(
                        id: "ph-2",
                        url: nil,
                        sortOrder: 1,
                        position: 2,
                        totalCount: 2,
                        isCover: false
                    ),
                ],
                status: .draft,
                isEditingExisting: true,
                remainingPhotoSlots: 13,
                canUploadMorePhotos: true,
                missingPublishFields: [ListingFieldKey.description, ListingFieldKey.photos],
                bannerError: "Complete all required fields before publishing."
            ),
            onFieldChange: { _ in },
            onSave: { _ in },
            onUploadPhotos: { _ in },
            onMovePhoto: { _, _ in },
            onSetCoverPhoto: { _ in },
            onDeletePhoto: { _ in },
            onChangeStatus: { _, _, _ in },
            onRetry: {}
        )
    }
    .preferredColorScheme(.dark)
}
