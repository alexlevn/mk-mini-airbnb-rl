import Foundation
import MiniAirbnbCore
import SwiftUI

struct ListingEditorRoute: View {
    @State private var viewModel: ListingEditorViewModel
    @State private var pendingAction: PendingListingEditorAction?
    @State private var nextActionID = 0

    private let listingID: String?

    init(
        repository: any ListingRepository,
        initialListing: HostListing?,
        listingID: String?,
        onListingSaved: @escaping @MainActor (HostListing) -> Void
    ) {
        _viewModel = State(
            initialValue: ListingEditorViewModel(
                repository: repository,
                initialListing: initialListing,
                onListingSaved: onListingSaved
            )
        )
        self.listingID = listingID
    }

    var body: some View {
        ListingEditorScreen(
            state: screenState,
            onFieldChange: clearFeedbackForField,
            onSave: { draft in
                enqueue(.saveListing(draft))
            },
            onUploadPhotos: { photos in
                enqueue(.uploadPhotos(photos))
            },
            onMovePhoto: { photoID, direction in
                enqueue(.movePhoto(id: photoID, direction: direction))
            },
            onSetCoverPhoto: { photoID in
                enqueue(.setCoverPhoto(id: photoID))
            },
            onDeletePhoto: { photoID in
                enqueue(.deletePhoto(id: photoID))
            },
            onChangeStatus: { targetStatus, draft, hasUnsavedChanges in
                enqueue(
                    .changeStatus(
                        status: targetStatus,
                        draft: draft,
                        saveFirst: hasUnsavedChanges
                    )
                )
            },
            onRetry: {
                enqueue(.retryLastAction)
            }
        )
        .task(id: listingID) {
            guard let listingID else {
                return
            }
            await viewModel.loadListing(id: listingID)
        }
        .task(id: pendingAction) {
            guard let action = pendingAction else {
                return
            }
            await perform(action.kind)
        }
    }

    private var screenState: ListingEditorScreenState {
        let photoItems = viewModel.photos.enumerated().map { index, photo in
            ListingPhotoCardItem(
                id: photo.id,
                url: viewModel.resolvePhotoURL(path: photo.url),
                sortOrder: photo.sortOrder,
                position: index + 1,
                totalCount: viewModel.photos.count,
                isCover: photo.sortOrder == 0
            )
        }

        return ListingEditorScreenState(
            listing: viewModel.listing,
            photos: photoItems,
            status: viewModel.status,
            isEditingExisting: viewModel.isEditingExisting,
            remainingPhotoSlots: viewModel.remainingPhotoSlots,
            canUploadMorePhotos: viewModel.canUploadMorePhotos,
            isLoading: viewModel.isLoading,
            isSaving: viewModel.isSaving,
            isUploadingPhoto: viewModel.isUploadingPhoto,
            isUpdatingPhotos: viewModel.isUpdatingPhotos,
            isUpdatingStatus: viewModel.isUpdatingStatus,
            fieldErrors: viewModel.fieldErrors,
            missingPublishFields: viewModel.missingPublishFields,
            bannerError: viewModel.bannerError,
            isNetworkError: viewModel.isNetworkError,
            infoMessage: viewModel.infoMessage
        )
    }

    private func clearFeedbackForField(_ field: String) {
        viewModel.clearFieldError(for: field)
        viewModel.clearBannerError()
    }

    private func enqueue(_ kind: PendingListingEditorAction.Kind) {
        guard !viewModel.isBusy else {
            return
        }
        nextActionID += 1
        pendingAction = PendingListingEditorAction(id: nextActionID, kind: kind)
    }

    private func applyDraftToViewModel(_ draft: ListingEditorDraftValues) {
        viewModel.title = draft.title
        viewModel.description = draft.description
        viewModel.propertyType = draft.propertyType
        viewModel.city = draft.city
        viewModel.neighborhood = draft.neighborhood
        viewModel.fullAddress = draft.fullAddress
        viewModel.checkInInstructions = draft.checkInInstructions
        viewModel.houseRules = draft.houseRules
        viewModel.maxGuests = draft.maxGuests
        viewModel.bedrooms = draft.bedrooms
        viewModel.beds = draft.beds
        viewModel.bathrooms = draft.bathrooms
        viewModel.amenities = draft.amenities
        viewModel.nightlyPriceInput = draft.nightlyPriceInput
        viewModel.cleaningFeeInput = draft.cleaningFeeInput
        viewModel.minNights = draft.minNights
        viewModel.cancellationPolicy = draft.cancellationPolicy
    }

    private func perform(_ kind: PendingListingEditorAction.Kind) async {
        switch kind {
        case .saveListing(let draft):
            applyDraftToViewModel(draft)
            _ = await viewModel.saveListing()
        case .uploadPhotos(let photos):
            for photo in photos {
                guard !Task.isCancelled, viewModel.canUploadMorePhotos else {
                    break
                }
                await viewModel.uploadPhoto(photo)
                if viewModel.bannerError != nil
                    || viewModel.fieldErrors[ListingFieldKey.photo] != nil
                {
                    break
                }
            }
        case .movePhoto(let photoID, let direction):
            await viewModel.movePhoto(id: photoID, direction: direction)
        case .setCoverPhoto(let photoID):
            await viewModel.setCoverPhoto(id: photoID)
        case .deletePhoto(let photoID):
            await viewModel.deletePhoto(id: photoID)
        case .changeStatus(let targetStatus, let draft, let saveFirst):
            if saveFirst {
                applyDraftToViewModel(draft)
                guard await viewModel.saveListing() != nil else {
                    return
                }
            }
            await viewModel.changeStatus(to: targetStatus)
        case .retryLastAction:
            await viewModel.retryLastAction()
        }
    }
}

private struct PendingListingEditorAction: Equatable {
    enum Kind: Equatable {
        case saveListing(ListingEditorDraftValues)
        case uploadPhotos([ListingPhotoUploadData])
        case movePhoto(id: String, direction: PhotoMoveDirection)
        case setCoverPhoto(id: String)
        case deletePhoto(id: String)
        case changeStatus(
            status: HostMutableListingStatus,
            draft: ListingEditorDraftValues,
            saveFirst: Bool
        )
        case retryLastAction
    }

    let id: Int
    let kind: Kind
}
