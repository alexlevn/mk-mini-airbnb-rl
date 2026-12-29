import Foundation
import Observation

@MainActor
@Observable
public final class ListingEditorViewModel {
    private enum RetryableAction {
        case loadListing(id: String)
        case saveListing
        case uploadPhoto(ListingPhotoUploadData)
        case reorderPhotos(photoIDs: [String])
        case setCoverPhoto(photoID: String)
        case deletePhoto(photoID: String)
        case changeStatus(HostMutableListingStatus)
    }

    private static let photoUploadErrorCodes: Set<String> = [
        "MISSING_FILE",
        "INVALID_FILE_TYPE",
        "FILE_TOO_LARGE",
        "PHOTO_LIMIT_EXCEEDED",
    ]

    public var title: String
    public var description: String
    public var propertyType: PropertyType
    public var city: String
    public var neighborhood: String
    public var fullAddress: String
    public var checkInInstructions: String
    public var houseRules: String
    public var maxGuests: Int
    public var bedrooms: Int
    public var beds: Int
    public var bathrooms: Double
    public var amenities: [ListingAmenity]
    public var nightlyPriceInput: String
    public var cleaningFeeInput: String
    public var minNights: Int
    public var cancellationPolicy: CancellationPolicy

    public private(set) var listing: HostListing?
    public private(set) var isLoading = false
    public private(set) var isSaving = false
    public private(set) var isUploadingPhoto = false
    public private(set) var isUpdatingPhotos = false
    public private(set) var isUpdatingStatus = false
    public private(set) var fieldErrors: [String: String] = [:]
    public private(set) var missingPublishFields: [String] = []
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false
    public private(set) var infoMessage: String?

    public var isEditingExisting: Bool { listing != nil }

    public var isBusy: Bool {
        isLoading || isSaving || isUploadingPhoto || isUpdatingPhotos || isUpdatingStatus
    }

    public var photos: [ListingPhoto] { listing?.sortedPhotos ?? [] }

    public var remainingPhotoSlots: Int {
        max(0, ListingValidation.maxListingPhotos - photos.count)
    }

    public var canUploadMorePhotos: Bool {
        listing != nil && photos.count < ListingValidation.maxListingPhotos
    }

    public var status: ListingStatus { listing?.status ?? .draft }

    private let repository: any ListingRepository
    private let onListingSaved: (@MainActor (HostListing) -> Void)?
    private var lastAction: RetryableAction?
    // Monotonic token prevents stale responses from overwriting newer edits or status changes.
    private var latestRequestID = 0
    private var latestMutationID = 0

    public init(
        repository: any ListingRepository,
        initialListing: HostListing? = nil,
        onListingSaved: (@MainActor (HostListing) -> Void)? = nil
    ) {
        self.repository = repository
        self.onListingSaved = onListingSaved
        self.listing = initialListing

        if let initialListing {
            self.title = initialListing.title
            self.description = initialListing.description
            self.propertyType = initialListing.propertyType
            self.city = initialListing.city
            self.neighborhood = initialListing.neighborhood
            self.fullAddress = initialListing.fullAddress
            self.checkInInstructions = initialListing.checkInInstructions ?? ""
            self.houseRules = initialListing.houseRules ?? ""
            self.maxGuests = initialListing.maxGuests
            self.bedrooms = initialListing.bedrooms
            self.beds = initialListing.beds
            self.bathrooms = initialListing.bathrooms
            self.amenities = initialListing.amenities
            self.nightlyPriceInput = ListingValidation.formatCentsForInput(
                initialListing.nightlyPriceCents
            )
            self.cleaningFeeInput = ListingValidation.formatCentsForInput(
                initialListing.cleaningFeeCents
            )
            self.minNights = initialListing.minNights
            self.cancellationPolicy = initialListing.cancellationPolicy
        } else {
            self.title = ""
            self.description = ""
            self.propertyType = .apartment
            self.city = ""
            self.neighborhood = ""
            self.fullAddress = ""
            self.checkInInstructions = ""
            self.houseRules = ""
            self.maxGuests = 2
            self.bedrooms = 1
            self.beds = 1
            self.bathrooms = 1.0
            self.amenities = []
            self.nightlyPriceInput = ""
            self.cleaningFeeInput = "0"
            self.minNights = 1
            self.cancellationPolicy = .flexible
        }
    }

    public func resolvePhotoURL(path: String) -> URL? {
        repository.resolvePhotoURL(path: path)
    }

    public func toggleAmenity(_ amenity: ListingAmenity) {
        if let existingIndex = amenities.firstIndex(of: amenity) {
            amenities.remove(at: existingIndex)
        } else {
            amenities.append(amenity)
        }
    }

    public func stepBathrooms(by delta: Double) {
        let currentHalfSteps = Int((bathrooms * 2).rounded())
        let deltaHalfSteps = Int((delta * 2).rounded())
        let clampedHalfSteps = min(100, max(1, currentHalfSteps + deltaHalfSteps))
        bathrooms = Double(clampedHalfSteps) / 2.0
    }

    public func clearFieldError(for field: String) {
        fieldErrors.removeValue(forKey: field)
    }

    public func clearBannerError() {
        bannerError = nil
        isNetworkError = false
    }

    public func loadListing(id: String) async {
        guard !isBusy else {
            return
        }

        clearFeedback()
        latestRequestID += 1
        let requestID = latestRequestID
        latestMutationID += 1
        let mutationID = latestMutationID
        isLoading = true
        lastAction = .loadListing(id: id)

        defer {
            if latestMutationID == mutationID {
                isLoading = false
            }
        }

        do {
            let fetched = try await repository.fetchHostListing(id: id)
            guard latestRequestID == requestID else {
                return
            }
            applyFetchedListing(fetched)
            onListingSaved?(fetched)
            clearFeedback()
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as ListingError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(error, allowedFields: [])
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = ListingError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    @discardableResult
    public func saveListing() async -> HostListing? {
        guard !isBusy else {
            return nil
        }

        clearFeedback()
        let validationErrors = ListingValidation.validateDraft(
            title: title,
            description: description,
            city: city,
            neighborhood: neighborhood,
            fullAddress: fullAddress,
            checkInInstructions: checkInInstructions,
            houseRules: houseRules,
            maxGuests: maxGuests,
            bedrooms: bedrooms,
            beds: beds,
            bathrooms: bathrooms,
            nightlyPriceInput: nightlyPriceInput,
            cleaningFeeInput: cleaningFeeInput,
            minNights: minNights
        )
        if !validationErrors.isEmpty {
            latestRequestID += 1
            lastAction = nil
            fieldErrors = validationErrors
            return nil
        }

        guard let nightlyPriceCents = ListingValidation.parseUsdDollarsToCents(nightlyPriceInput)
        else {
            latestRequestID += 1
            lastAction = nil
            fieldErrors = [
                ListingFieldKey.nightlyPriceCents:
                    "Enter a valid USD amount (e.g. 120 or 120.50)."
            ]
            return nil
        }

        let trimmedCleaning = cleaningFeeInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleaningFeeCents: Int
        if trimmedCleaning.isEmpty {
            cleaningFeeCents = 0
        } else if let parsedCleaning = ListingValidation.parseUsdDollarsToCents(trimmedCleaning) {
            cleaningFeeCents = parsedCleaning
        } else {
            latestRequestID += 1
            lastAction = nil
            fieldErrors = [
                ListingFieldKey.cleaningFeeCents: "Enter a valid USD amount (e.g. 0 or 35.50)."
            ]
            return nil
        }

        latestRequestID += 1
        let requestID = latestRequestID
        latestMutationID += 1
        let mutationID = latestMutationID
        isSaving = true
        lastAction = .saveListing

        defer {
            if latestMutationID == mutationID {
                isSaving = false
            }
        }

        let normalizedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedDescription = description.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedCity = city.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedNeighborhood = neighborhood.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedAddress = fullAddress.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedCheckIn = ListingValidation.normalizeOptionalText(checkInInstructions)
        let normalizedRules = ListingValidation.normalizeOptionalText(houseRules)
        let normalizedAmenities = ListingValidation.deduplicateAmenities(amenities)

        do {
            let saved: HostListing
            if let existing = listing {
                let payload = UpdateHostListingPayload(
                    title: normalizedTitle,
                    description: normalizedDescription,
                    propertyType: propertyType,
                    city: normalizedCity,
                    neighborhood: normalizedNeighborhood,
                    fullAddress: normalizedAddress,
                    checkInInstructions: normalizedCheckIn,
                    houseRules: normalizedRules,
                    maxGuests: maxGuests,
                    bedrooms: bedrooms,
                    beds: beds,
                    bathrooms: bathrooms,
                    amenities: normalizedAmenities,
                    nightlyPriceCents: nightlyPriceCents,
                    cleaningFeeCents: cleaningFeeCents,
                    minNights: minNights,
                    cancellationPolicy: cancellationPolicy
                )
                saved = try await repository.updateHostListing(id: existing.id, payload: payload)
            } else {
                let payload = CreateHostListingPayload(
                    title: normalizedTitle,
                    description: normalizedDescription,
                    propertyType: propertyType,
                    city: normalizedCity,
                    neighborhood: normalizedNeighborhood,
                    fullAddress: normalizedAddress,
                    checkInInstructions: normalizedCheckIn,
                    houseRules: normalizedRules,
                    maxGuests: maxGuests,
                    bedrooms: bedrooms,
                    beds: beds,
                    bathrooms: bathrooms,
                    amenities: normalizedAmenities,
                    nightlyPriceCents: nightlyPriceCents,
                    cleaningFeeCents: cleaningFeeCents,
                    minNights: minNights,
                    cancellationPolicy: cancellationPolicy
                )
                saved = try await repository.createHostListing(payload)
            }

            guard latestRequestID == requestID else {
                return nil
            }
            let wasNew = listing == nil
            applyFetchedListing(saved)
            onListingSaved?(saved)
            clearFeedback()
            infoMessage =
                wasNew
                ? "Draft listing created. Add photos and publish when ready."
                : "Listing changes saved."
            lastAction = nil
            return saved
        } catch is CancellationError {
            return nil
        } catch let error as ListingError {
            guard latestRequestID == requestID else {
                return nil
            }
            applyError(error, allowedFields: ListingFieldKey.allFormFields)
            return nil
        } catch {
            guard latestRequestID == requestID else {
                return nil
            }
            bannerError = ListingError.invalidResponse.userMessage
            isNetworkError = false
            return nil
        }
    }

    public func uploadPhoto(_ photo: ListingPhotoUploadData) async {
        guard !isBusy else {
            return
        }

        clearFeedback()
        guard let currentListing = listing else {
            bannerError = "Save the listing draft before uploading photos."
            return
        }

        if let validationError = ListingValidation.validatePhoto(
            photo,
            currentPhotoCount: currentListing.photos.count
        ) {
            latestRequestID += 1
            lastAction = nil
            fieldErrors = [ListingFieldKey.photo: validationError]
            return
        }

        latestRequestID += 1
        let requestID = latestRequestID
        latestMutationID += 1
        let mutationID = latestMutationID
        isUploadingPhoto = true
        lastAction = .uploadPhoto(photo)

        defer {
            if latestMutationID == mutationID {
                isUploadingPhoto = false
            }
        }

        do {
            let response = try await repository.uploadListingPhoto(
                listingID: currentListing.id,
                photo: photo
            )
            guard latestRequestID == requestID else {
                return
            }
            listing = response.listing
            onListingSaved?(response.listing)
            clearFeedback()
            infoMessage = "Photo uploaded."
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as ListingError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(
                error,
                allowedFields: [ListingFieldKey.photo, ListingFieldKey.photos],
                mapPhotoUploadErrorCodes: true
            )
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = ListingError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    public func movePhoto(id photoID: String, direction: PhotoMoveDirection) async {
        guard !isBusy, let currentListing = listing else {
            return
        }

        var orderedPhotos = currentListing.sortedPhotos
        guard let currentIndex = orderedPhotos.firstIndex(where: { $0.id == photoID }) else {
            return
        }

        let targetIndex: Int
        switch direction {
        case .up:
            targetIndex = currentIndex - 1
        case .down:
            targetIndex = currentIndex + 1
        }

        guard orderedPhotos.indices.contains(targetIndex) else {
            return
        }

        orderedPhotos.swapAt(currentIndex, targetIndex)
        let photoIDs = orderedPhotos.map(\.id)
        await reorderPhotos(photoIDs: photoIDs)
    }

    public func setCoverPhoto(id photoID: String) async {
        guard !isBusy, let currentListing = listing else {
            return
        }
        guard currentListing.photos.contains(where: { $0.id == photoID }),
            currentListing.coverPhoto?.id != photoID
        else {
            return
        }

        clearFeedback()
        latestRequestID += 1
        let requestID = latestRequestID
        latestMutationID += 1
        let mutationID = latestMutationID
        isUpdatingPhotos = true
        lastAction = .setCoverPhoto(photoID: photoID)

        defer {
            if latestMutationID == mutationID {
                isUpdatingPhotos = false
            }
        }

        do {
            let updated = try await repository.setListingCoverPhoto(
                listingID: currentListing.id,
                photoID: photoID
            )
            guard latestRequestID == requestID else {
                return
            }
            listing = updated
            onListingSaved?(updated)
            clearFeedback()
            infoMessage = "Cover photo updated."
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as ListingError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(error, allowedFields: [])
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = ListingError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    public func deletePhoto(id photoID: String) async {
        guard !isBusy, let currentListing = listing else {
            return
        }
        guard currentListing.photos.contains(where: { $0.id == photoID }) else {
            return
        }

        clearFeedback()
        latestRequestID += 1
        let requestID = latestRequestID
        latestMutationID += 1
        let mutationID = latestMutationID
        isUpdatingPhotos = true
        lastAction = .deletePhoto(photoID: photoID)

        defer {
            if latestMutationID == mutationID {
                isUpdatingPhotos = false
            }
        }

        do {
            let updated = try await repository.deleteListingPhoto(
                listingID: currentListing.id,
                photoID: photoID
            )
            guard latestRequestID == requestID else {
                return
            }
            listing = updated
            onListingSaved?(updated)
            clearFeedback()
            infoMessage = "Photo deleted."
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as ListingError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(error, allowedFields: [])
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = ListingError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    public func changeStatus(to targetStatus: HostMutableListingStatus) async {
        guard !isBusy else {
            return
        }

        clearFeedback()
        guard let currentListing = listing else {
            bannerError = "Save the listing draft before changing its status."
            return
        }

        guard currentListing.status != targetStatus.listingStatus else {
            return
        }

        if targetStatus == .published {
            let missing = ListingValidation.evaluatePublishRequirements(listing: currentListing)
            if !missing.isEmpty {
                latestRequestID += 1
                lastAction = nil
                missingPublishFields = missing
                bannerError =
                    "Complete all required fields and upload at least one photo before publishing."
                return
            }
        }

        latestRequestID += 1
        let requestID = latestRequestID
        latestMutationID += 1
        let mutationID = latestMutationID
        isUpdatingStatus = true
        lastAction = .changeStatus(targetStatus)

        defer {
            if latestMutationID == mutationID {
                isUpdatingStatus = false
            }
        }

        do {
            let updated = try await repository.updateHostListingStatus(
                id: currentListing.id,
                status: targetStatus
            )
            guard latestRequestID == requestID else {
                return
            }
            listing = updated
            onListingSaved?(updated)
            clearFeedback()
            infoMessage = Self.statusUpdatedMessage(for: updated.status)
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as ListingError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(error, allowedFields: ListingFieldKey.allFormFields)
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = ListingError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    public func retryLastAction() async {
        guard !isBusy, let action = lastAction else {
            return
        }

        switch action {
        case .loadListing(let id):
            await loadListing(id: id)
        case .saveListing:
            _ = await saveListing()
        case .uploadPhoto(let photo):
            await uploadPhoto(photo)
        case .reorderPhotos(let photoIDs):
            await reorderPhotos(photoIDs: photoIDs)
        case .setCoverPhoto(let photoID):
            await setCoverPhoto(id: photoID)
        case .deletePhoto(let photoID):
            await deletePhoto(id: photoID)
        case .changeStatus(let targetStatus):
            await changeStatus(to: targetStatus)
        }
    }

    private func reorderPhotos(photoIDs: [String]) async {
        guard !isBusy, let currentListing = listing else {
            return
        }

        clearFeedback()
        latestRequestID += 1
        let requestID = latestRequestID
        latestMutationID += 1
        let mutationID = latestMutationID
        isUpdatingPhotos = true
        lastAction = .reorderPhotos(photoIDs: photoIDs)

        defer {
            if latestMutationID == mutationID {
                isUpdatingPhotos = false
            }
        }

        do {
            let updated = try await repository.reorderListingPhotos(
                listingID: currentListing.id,
                photoIDs: photoIDs
            )
            guard latestRequestID == requestID else {
                return
            }
            listing = updated
            onListingSaved?(updated)
            clearFeedback()
            infoMessage = "Photo order updated."
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as ListingError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(error, allowedFields: [])
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = ListingError.invalidResponse.userMessage
            isNetworkError = false
        }
    }

    private func applyFetchedListing(_ fetched: HostListing) {
        listing = fetched
        title = fetched.title
        description = fetched.description
        propertyType = fetched.propertyType
        city = fetched.city
        neighborhood = fetched.neighborhood
        fullAddress = fetched.fullAddress
        checkInInstructions = fetched.checkInInstructions ?? ""
        houseRules = fetched.houseRules ?? ""
        maxGuests = fetched.maxGuests
        bedrooms = fetched.bedrooms
        beds = fetched.beds
        bathrooms = fetched.bathrooms
        amenities = fetched.amenities
        nightlyPriceInput = ListingValidation.formatCentsForInput(fetched.nightlyPriceCents)
        cleaningFeeInput = ListingValidation.formatCentsForInput(fetched.cleaningFeeCents)
        minNights = fetched.minNights
        cancellationPolicy = fetched.cancellationPolicy
    }

    private func clearFeedback() {
        fieldErrors = [:]
        missingPublishFields = []
        bannerError = nil
        isNetworkError = false
        infoMessage = nil
    }

    private func applyError(
        _ error: ListingError,
        allowedFields: Set<String>,
        mapPhotoUploadErrorCodes: Bool = false
    ) {
        switch error {
        case .networkUnavailable:
            fieldErrors = [:]
            missingPublishFields = []
            bannerError = error.userMessage
            isNetworkError = true
        case .serverError(
            let statusCode,
            let code,
            let message,
            let rawFieldErrors,
            let rawMissingFields
        ):
            isNetworkError = false
            // Do not retain payloads for non-retryable client errors.
            if statusCode < 500 {
                lastAction = nil
            }
            var visibleFieldErrors = rawFieldErrors.filter { allowedFields.contains($0.key) }
            if mapPhotoUploadErrorCodes,
                visibleFieldErrors[ListingFieldKey.photo] == nil,
                Self.photoUploadErrorCodes.contains(code)
            {
                visibleFieldErrors[ListingFieldKey.photo] = message
            }
            fieldErrors = visibleFieldErrors
            missingPublishFields = rawMissingFields
            if !rawMissingFields.isEmpty || code == "PUBLISH_REQUIREMENTS_NOT_MET" {
                bannerError = message
            } else {
                bannerError = visibleFieldErrors.isEmpty ? message : nil
            }
        case .invalidResponse:
            fieldErrors = [:]
            missingPublishFields = []
            bannerError = error.userMessage
            isNetworkError = false
        }
    }

    private static func statusUpdatedMessage(for status: ListingStatus) -> String {
        switch status {
        case .published:
            return "Listing published."
        case .unlisted:
            return "Listing unlisted."
        case .draft:
            return "Listing moved to draft."
        case .suspended:
            return "Listing status updated."
        }
    }
}
