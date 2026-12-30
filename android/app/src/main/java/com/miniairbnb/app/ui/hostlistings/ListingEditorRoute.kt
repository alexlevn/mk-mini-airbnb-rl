package com.miniairbnb.app.ui.hostlistings

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.miniairbnb.app.R
import com.miniairbnb.app.data.ListingRepository
import com.miniairbnb.app.domain.HostListing
import com.miniairbnb.app.domain.HostMutableListingStatus
import com.miniairbnb.app.domain.ListingFieldKey
import com.miniairbnb.app.domain.ListingPhotoUploadPayload
import com.miniairbnb.app.domain.MAX_LISTING_PHOTO_BYTES
import com.miniairbnb.app.ui.components.LocalImageReadResult
import com.miniairbnb.app.ui.components.readLocalImageFromUri
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun ListingEditorRoute(
    editorKey: String,
    listingRepository: ListingRepository,
    initialListing: HostListing?,
    editingListingId: String?,
    onListingSaved: (HostListing) -> Unit,
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier,
    ioDispatcher: CoroutineDispatcher = Dispatchers.IO
) {
    val viewModel: ListingEditorViewModel = viewModel(
        key = editorKey,
        factory = ListingEditorViewModel.factory(
            repository = listingRepository,
            initialListing = initialListing,
            onListingSaved = onListingSaved
        )
    )
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var hasRequestedInitialLoad by rememberSaveable(editorKey) { mutableStateOf(false) }
    var isPreparingPhoto by remember(editorKey) { mutableStateOf(false) }
    var localPhotoError by remember(editorKey) { mutableStateOf<String?>(null) }
    var pendingStatusTarget by remember(editorKey) { mutableStateOf<HostMutableListingStatus?>(null) }

    LaunchedEffect(editorKey, editingListingId) {
        if (editingListingId != null && uiState.listing == null && !hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadListing(editingListingId)
        }
    }

    LaunchedEffect(uiState.isSaving, uiState.isUpdatingStatus) {
        if (!uiState.isSaving && !uiState.isUpdatingStatus && !uiState.canRetry) {
            pendingStatusTarget = null
        }
    }

    val isAnyBusy = uiState.isBusy || isPreparingPhoto
    BackHandler(enabled = true) {
        if (!isAnyBusy) {
            onNavigateBack()
        }
    }

    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { selectedUri ->
        if (selectedUri == null) {
            return@rememberLauncherForActivityResult
        }

        val appContext = context.applicationContext
        val capturedListingId = viewModel.uiState.value.listing?.id ?: return@rememberLauncherForActivityResult
        isPreparingPhoto = true
        localPhotoError = null

        scope.launch {
            try {
                val readResult = withContext(ioDispatcher) {
                    readLocalImageFromUri(
                        context = appContext,
                        uri = selectedUri,
                        defaultBaseName = "listing-photo",
                        maxBytes = MAX_LISTING_PHOTO_BYTES
                    )
                }
                // Discard the result if the editor switched listings while reading the selected photo.
                if (viewModel.uiState.value.listing?.id != capturedListingId) {
                    return@launch
                }

                when (readResult) {
                    is LocalImageReadResult.Ready -> {
                        if (viewModel.uiState.value.isBusy) {
                            localPhotoError = appContext.getString(R.string.listing_photo_busy_error)
                        } else {
                            val payload = readResult.payload
                            viewModel.uploadPhoto(
                                ListingPhotoUploadPayload(
                                    bytes = payload.bytes,
                                    filename = payload.filename,
                                    mimeType = payload.mimeType
                                )
                            )
                        }
                    }

                    LocalImageReadResult.TooLarge -> {
                        localPhotoError = appContext.getString(R.string.profile_avatar_too_large_error)
                    }

                    LocalImageReadResult.UnsupportedType -> {
                        localPhotoError = appContext.getString(R.string.profile_avatar_unsupported_type_error)
                    }

                    LocalImageReadResult.ReadError -> {
                        localPhotoError = appContext.getString(R.string.listing_photo_read_error)
                    }
                }
            } finally {
                isPreparingPhoto = false
            }
        }
    }

    ListingEditorScreen(
        uiState = uiState,
        isEditMode = editingListingId != null || uiState.isEditingExisting,
        isPreparingPhoto = isPreparingPhoto,
        updatingStatusTarget = if (uiState.isUpdatingStatus) pendingStatusTarget else null,
        localPhotoError = localPhotoError,
        resolvePhotoUrl = viewModel::resolvePhotoUrl,
        onNavigateBack = {
            if (!isAnyBusy) {
                onNavigateBack()
            }
        },
        onTitleChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onTitleChanged(value)
        },
        onDescriptionChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onDescriptionChanged(value)
        },
        onPropertyTypeChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onPropertyTypeChanged(value)
        },
        onCityChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onCityChanged(value)
        },
        onNeighborhoodChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onNeighborhoodChanged(value)
        },
        onFullAddressChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onFullAddressChanged(value)
        },
        onCheckInInstructionsChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onCheckInInstructionsChanged(value)
        },
        onHouseRulesChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onHouseRulesChanged(value)
        },
        onMaxGuestsChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onMaxGuestsChanged(value)
        },
        onBedroomsChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onBedroomsChanged(value)
        },
        onBedsChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onBedsChanged(value)
        },
        onStepBathrooms = { delta ->
            viewModel.clearInfoMessage()
            viewModel.stepBathrooms(delta)
        },
        onToggleAmenity = { amenity ->
            viewModel.clearInfoMessage()
            viewModel.toggleAmenity(amenity)
        },
        onNightlyPriceChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onNightlyPriceChanged(value)
        },
        onCleaningFeeChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onCleaningFeeChanged(value)
        },
        onMinNightsChange = { value ->
            viewModel.clearInfoMessage()
            viewModel.onMinNightsChanged(value)
        },
        onCancellationPolicyChange = { policy ->
            viewModel.clearInfoMessage()
            viewModel.onCancellationPolicyChanged(policy)
        },
        onPickPhoto = {
            if (!isAnyBusy && uiState.canUploadMorePhotos) {
                localPhotoError = null
                viewModel.clearFieldError(ListingFieldKey.PHOTO)
                viewModel.clearFieldError(ListingFieldKey.PHOTOS)
                viewModel.clearBannerError()
                photoPickerLauncher.launch(
                    PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                )
            }
        },
        onSetCoverPhoto = { photoId ->
            localPhotoError = null
            viewModel.setCoverPhoto(photoId)
        },
        onMovePhotoUp = { photoId ->
            localPhotoError = null
            viewModel.movePhotoUp(photoId)
        },
        onMovePhotoDown = { photoId ->
            localPhotoError = null
            viewModel.movePhotoDown(photoId)
        },
        onDeletePhoto = { photoId ->
            localPhotoError = null
            viewModel.deletePhoto(photoId)
        },
        onSaveListing = {
            localPhotoError = null
            pendingStatusTarget = null
            viewModel.saveListing()
        },
        onChangeStatus = { targetStatus ->
            localPhotoError = null
            pendingStatusTarget = targetStatus
            viewModel.changeStatus(targetStatus)
        },
        onRetry = {
            localPhotoError = null
            viewModel.retryLastAction()
        },
        modifier = modifier
    )
}
