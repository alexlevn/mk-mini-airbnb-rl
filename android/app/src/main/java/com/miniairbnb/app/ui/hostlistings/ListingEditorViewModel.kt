package com.miniairbnb.app.ui.hostlistings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.ListingRepository
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.HostListing
import com.miniairbnb.app.domain.HostListingInput
import com.miniairbnb.app.domain.HostMutableListingStatus
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingFieldKey
import com.miniairbnb.app.domain.ListingPhotoUploadPayload
import com.miniairbnb.app.domain.ListingResult
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.deduplicateListingAmenities
import com.miniairbnb.app.domain.evaluatePublishRequirements
import com.miniairbnb.app.domain.formatCentsForInput
import com.miniairbnb.app.domain.normalizeOptionalListingText
import com.miniairbnb.app.domain.parseUsdDollarsToCents
import com.miniairbnb.app.domain.validateListingDraft
import com.miniairbnb.app.domain.validateListingPhotoUpload
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class ListingEditorViewModel(
    private val repository: ListingRepository,
    initialListing: HostListing? = null,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val onListingSaved: (HostListing) -> Unit = {}
) : ViewModel() {
    private sealed interface RetryableAction {
        data class LoadListing(val id: String) : RetryableAction

        data object SaveListing : RetryableAction

        data class UploadPhoto(val payload: ListingPhotoUploadPayload) : RetryableAction

        data class ReorderPhotos(val photoIds: List<String>) : RetryableAction

        data class SetCoverPhoto(val photoId: String) : RetryableAction

        data class DeletePhoto(val photoId: String) : RetryableAction

        data class ChangeStatus(val targetStatus: HostMutableListingStatus) : RetryableAction
    }

    private val _uiState = MutableStateFlow(ListingEditorUiState.fromListing(initialListing))
    val uiState: StateFlow<ListingEditorUiState> = _uiState.asStateFlow()

    private var activeJob: Job? = null

    // Monotonic token prevents a cancelled or slow response from overwriting newer editor state.
    private var latestRequestId = 0L
    private var lastAction: RetryableAction? = null

    fun resolvePhotoUrl(path: String?): String? = repository.resolvePhotoUrl(path)

    fun onTitleChanged(value: String) {
        _uiState.update { state ->
            state.copy(title = value, fieldErrors = state.fieldErrors - ListingFieldKey.TITLE)
        }
    }

    fun onDescriptionChanged(value: String) {
        _uiState.update { state ->
            state.copy(description = value, fieldErrors = state.fieldErrors - ListingFieldKey.DESCRIPTION)
        }
    }

    fun onPropertyTypeChanged(value: PropertyType) {
        _uiState.update { state ->
            state.copy(propertyType = value, fieldErrors = state.fieldErrors - ListingFieldKey.PROPERTY_TYPE)
        }
    }

    fun onCityChanged(value: String) {
        _uiState.update { state ->
            state.copy(city = value, fieldErrors = state.fieldErrors - ListingFieldKey.CITY)
        }
    }

    fun onNeighborhoodChanged(value: String) {
        _uiState.update { state ->
            state.copy(neighborhood = value, fieldErrors = state.fieldErrors - ListingFieldKey.NEIGHBORHOOD)
        }
    }

    fun onFullAddressChanged(value: String) {
        _uiState.update { state ->
            state.copy(fullAddress = value, fieldErrors = state.fieldErrors - ListingFieldKey.FULL_ADDRESS)
        }
    }

    fun onCheckInInstructionsChanged(value: String) {
        _uiState.update { state ->
            state.copy(
                checkInInstructions = value,
                fieldErrors = state.fieldErrors - ListingFieldKey.CHECK_IN_INSTRUCTIONS
            )
        }
    }

    fun onHouseRulesChanged(value: String) {
        _uiState.update { state ->
            state.copy(houseRules = value, fieldErrors = state.fieldErrors - ListingFieldKey.HOUSE_RULES)
        }
    }

    fun onMaxGuestsChanged(value: Int) {
        _uiState.update { state ->
            state.copy(
                maxGuests = value.coerceIn(MIN_GUESTS, MAX_GUESTS),
                fieldErrors = state.fieldErrors - ListingFieldKey.MAX_GUESTS
            )
        }
    }

    fun onBedroomsChanged(value: Int) {
        _uiState.update { state ->
            state.copy(
                bedrooms = value.coerceIn(MIN_BEDROOMS, MAX_BEDROOMS),
                fieldErrors = state.fieldErrors - ListingFieldKey.BEDROOMS
            )
        }
    }

    fun onBedsChanged(value: Int) {
        _uiState.update { state ->
            state.copy(
                beds = value.coerceIn(MIN_BEDS, MAX_BEDS),
                fieldErrors = state.fieldErrors - ListingFieldKey.BEDS
            )
        }
    }

    fun stepBathrooms(delta: Double) {
        _uiState.update { state ->
            val currentHalfSteps = (state.bathrooms * 2.0).roundToInt()
            val deltaHalfSteps = (delta * 2.0).roundToInt()
            val clampedHalfSteps = (currentHalfSteps + deltaHalfSteps).coerceIn(
                MIN_BATHROOM_HALF_STEPS,
                MAX_BATHROOM_HALF_STEPS
            )
            state.copy(
                bathrooms = clampedHalfSteps / 2.0,
                fieldErrors = state.fieldErrors - ListingFieldKey.BATHROOMS
            )
        }
    }

    fun onBathroomsChanged(value: Double) {
        _uiState.update { state ->
            state.copy(bathrooms = value, fieldErrors = state.fieldErrors - ListingFieldKey.BATHROOMS)
        }
    }

    fun toggleAmenity(amenity: ListingAmenity) {
        _uiState.update { state ->
            val updated = if (amenity in state.amenities) {
                state.amenities.filterNot { it == amenity }
            } else {
                state.amenities + amenity
            }
            state.copy(amenities = updated, fieldErrors = state.fieldErrors - ListingFieldKey.AMENITIES)
        }
    }

    fun onNightlyPriceChanged(value: String) {
        _uiState.update { state ->
            state.copy(
                nightlyPriceInput = value,
                fieldErrors = state.fieldErrors - ListingFieldKey.NIGHTLY_PRICE_CENTS
            )
        }
    }

    fun onCleaningFeeChanged(value: String) {
        _uiState.update { state ->
            state.copy(
                cleaningFeeInput = value,
                fieldErrors = state.fieldErrors - ListingFieldKey.CLEANING_FEE_CENTS
            )
        }
    }

    fun onMinNightsChanged(value: Int) {
        _uiState.update { state ->
            state.copy(
                minNights = value.coerceIn(MIN_NIGHTS, MAX_NIGHTS),
                fieldErrors = state.fieldErrors - ListingFieldKey.MIN_NIGHTS
            )
        }
    }

    fun onCancellationPolicyChanged(value: CancellationPolicy) {
        _uiState.update { state ->
            state.copy(
                cancellationPolicy = value,
                fieldErrors = state.fieldErrors - ListingFieldKey.CANCELLATION_POLICY
            )
        }
    }

    fun clearFieldError(field: String) {
        _uiState.update { state ->
            if (!state.fieldErrors.containsKey(field)) {
                state
            } else {
                state.copy(fieldErrors = state.fieldErrors - field)
            }
        }
    }

    fun clearBannerError() {
        if (_uiState.value.isBusy) {
            return
        }
        // Drop retained retry payloads (including photo bytes) once the user dismisses the banner.
        lastAction = null
        _uiState.update { state ->
            state.copy(
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                missingPublishFields = emptyList()
            )
        }
    }

    fun clearInfoMessage() {
        _uiState.update { state ->
            if (state.infoMessage == null) state else state.copy(infoMessage = null)
        }
    }

    fun loadListing(id: String) {
        if (_uiState.value.isBusy) {
            return
        }

        lastAction = RetryableAction.LoadListing(id = id)
        val requestId = beginRequest { state ->
            clearFeedback(state).copy(isLoading = true)
        }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.fetchHostListing(id = id)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is ListingResult.Success -> {
                    lastAction = null
                    applyFetchedListing(fetched = result.data, infoMessage = null)
                }

                ListingResult.NetworkError -> applyNetworkError()
                is ListingResult.ApiError -> applyApiError(error = result, allowedFields = emptySet())
            }
        }
    }

    fun saveListing() {
        val current = _uiState.value
        if (current.isBusy) {
            return
        }

        val input = buildValidatedInput(current) ?: return
        val existingId = current.listing?.id
        lastAction = RetryableAction.SaveListing
        val requestId = beginRequest { state ->
            clearFeedback(state).copy(isSaving = true)
        }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = if (existingId != null) {
                repository.updateHostListing(id = existingId, input = input)
            } else {
                repository.createHostListing(input = input)
            }
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is ListingResult.Success -> {
                    lastAction = null
                    val message = if (existingId == null) DRAFT_CREATED_MESSAGE else CHANGES_SAVED_MESSAGE
                    applyFetchedListing(fetched = result.data, infoMessage = message)
                    onListingSaved(result.data)
                }

                ListingResult.NetworkError -> applyNetworkError()
                is ListingResult.ApiError -> applyApiError(
                    error = result,
                    allowedFields = ListingFieldKey.ALL_FORM_FIELDS
                )
            }
        }
    }

    fun uploadPhoto(payload: ListingPhotoUploadPayload) {
        val current = _uiState.value
        if (current.isBusy) {
            return
        }

        val currentListing = current.listing
        if (currentListing == null) {
            applyBannerOnlyError(SAVE_BEFORE_PHOTOS_MESSAGE)
            return
        }

        val photoError = validateListingPhotoUpload(
            bytes = payload.bytes,
            mimeType = payload.mimeType,
            currentPhotoCount = currentListing.photos.size
        )
        if (photoError != null) {
            applyValidationErrors(mapOf(ListingFieldKey.PHOTO to photoError))
            return
        }

        lastAction = RetryableAction.UploadPhoto(payload = payload)
        val requestId = beginRequest { state ->
            clearFeedback(state).copy(isUploadingPhoto = true)
        }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.uploadListingPhoto(listingId = currentListing.id, payload = payload)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is ListingResult.Success -> {
                    lastAction = null
                    applyListingMutation(updatedListing = result.data.listing, infoMessage = PHOTO_UPLOADED_MESSAGE)
                }

                ListingResult.NetworkError -> applyNetworkError()
                is ListingResult.ApiError -> applyApiError(
                    error = result,
                    allowedFields = PHOTO_FIELDS,
                    mapPhotoUploadErrorCodes = true
                )
            }
        }
    }

    fun movePhotoUp(photoId: String) {
        movePhoto(photoId = photoId, delta = -1)
    }

    fun movePhotoDown(photoId: String) {
        movePhoto(photoId = photoId, delta = 1)
    }

    fun setCoverPhoto(photoId: String) {
        val current = _uiState.value
        if (current.isBusy) {
            return
        }

        val currentListing = current.listing ?: return
        if (currentListing.photos.none { it.id == photoId } || currentListing.coverPhoto?.id == photoId) {
            return
        }

        lastAction = RetryableAction.SetCoverPhoto(photoId = photoId)
        val requestId = beginRequest { state ->
            clearFeedback(state).copy(isUpdatingPhotos = true)
        }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.setListingCoverPhoto(listingId = currentListing.id, photoId = photoId)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is ListingResult.Success -> {
                    lastAction = null
                    applyListingMutation(updatedListing = result.data, infoMessage = COVER_UPDATED_MESSAGE)
                }

                ListingResult.NetworkError -> applyNetworkError()
                is ListingResult.ApiError -> applyApiError(error = result, allowedFields = emptySet())
            }
        }
    }

    fun deletePhoto(photoId: String) {
        val current = _uiState.value
        if (current.isBusy) {
            return
        }

        val currentListing = current.listing ?: return
        if (currentListing.photos.none { it.id == photoId }) {
            return
        }

        lastAction = RetryableAction.DeletePhoto(photoId = photoId)
        val requestId = beginRequest { state ->
            clearFeedback(state).copy(isUpdatingPhotos = true)
        }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.deleteListingPhoto(listingId = currentListing.id, photoId = photoId)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is ListingResult.Success -> {
                    lastAction = null
                    applyListingMutation(updatedListing = result.data, infoMessage = PHOTO_DELETED_MESSAGE)
                }

                ListingResult.NetworkError -> applyNetworkError()
                is ListingResult.ApiError -> applyApiError(error = result, allowedFields = emptySet())
            }
        }
    }

    fun changeStatus(targetStatus: HostMutableListingStatus) {
        val current = _uiState.value
        if (current.isBusy) {
            return
        }

        val currentListing = current.listing
        if (currentListing == null) {
            applyBannerOnlyError(SAVE_BEFORE_STATUS_MESSAGE)
            return
        }

        val needsSaveFirst = current.hasUnsavedChanges
        if (!needsSaveFirst && currentListing.status == targetStatus.listingStatus) {
            return
        }

        val pendingInput = if (needsSaveFirst) {
            buildValidatedInput(current) ?: return
        } else {
            null
        }

        if (!needsSaveFirst && targetStatus == HostMutableListingStatus.PUBLISHED) {
            val missing = evaluatePublishRequirements(currentListing)
            if (missing.isNotEmpty()) {
                applyLocalPublishFailure(missing)
                return
            }
        }

        lastAction = RetryableAction.ChangeStatus(targetStatus = targetStatus)
        val requestId = beginRequest { state ->
            clearFeedback(state).copy(
                isSaving = needsSaveFirst,
                isUpdatingStatus = !needsSaveFirst
            )
        }

        activeJob = viewModelScope.launch(dispatcher) {
            var activeListing = currentListing
            if (pendingInput != null) {
                when (val saveResult = repository.updateHostListing(id = currentListing.id, input = pendingInput)) {
                    is ListingResult.Success -> {
                        if (requestId != latestRequestId) {
                            return@launch
                        }
                        activeListing = saveResult.data
                        applyFetchedListing(fetched = activeListing, infoMessage = null)
                        onListingSaved(activeListing)
                    }

                    ListingResult.NetworkError -> {
                        if (requestId == latestRequestId) {
                            applyNetworkError()
                        }
                        return@launch
                    }

                    is ListingResult.ApiError -> {
                        if (requestId == latestRequestId) {
                            applyApiError(error = saveResult, allowedFields = ListingFieldKey.ALL_FORM_FIELDS)
                        }
                        return@launch
                    }
                }

                if (activeListing.status == targetStatus.listingStatus) {
                    lastAction = null
                    _uiState.update { state -> state.copy(infoMessage = CHANGES_SAVED_MESSAGE) }
                    return@launch
                }

                if (targetStatus == HostMutableListingStatus.PUBLISHED) {
                    val missing = evaluatePublishRequirements(activeListing)
                    if (missing.isNotEmpty()) {
                        applyLocalPublishFailure(missing)
                        return@launch
                    }
                }

                _uiState.update { state -> state.copy(isSaving = false, isUpdatingStatus = true) }
            }

            val result = repository.updateHostListingStatus(id = activeListing.id, status = targetStatus)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is ListingResult.Success -> {
                    lastAction = null
                    applyListingMutation(
                        updatedListing = result.data,
                        infoMessage = statusUpdatedMessage(result.data.status)
                    )
                }

                ListingResult.NetworkError -> applyNetworkError()
                is ListingResult.ApiError -> applyApiError(
                    error = result,
                    allowedFields = ListingFieldKey.ALL_FORM_FIELDS
                )
            }
        }
    }

    fun retryLastAction() {
        if (_uiState.value.isBusy) {
            return
        }

        when (val action = lastAction ?: return) {
            is RetryableAction.LoadListing -> loadListing(id = action.id)
            RetryableAction.SaveListing -> saveListing()
            is RetryableAction.UploadPhoto -> uploadPhoto(payload = action.payload)
            is RetryableAction.ReorderPhotos -> reorderPhotos(photoIds = action.photoIds)
            is RetryableAction.SetCoverPhoto -> setCoverPhoto(photoId = action.photoId)
            is RetryableAction.DeletePhoto -> deletePhoto(photoId = action.photoId)
            is RetryableAction.ChangeStatus -> changeStatus(targetStatus = action.targetStatus)
        }
    }

    private fun movePhoto(photoId: String, delta: Int) {
        val current = _uiState.value
        if (current.isBusy) {
            return
        }

        val currentListing = current.listing ?: return
        val orderedPhotos = currentListing.sortedPhotos.toMutableList()
        val currentIndex = orderedPhotos.indexOfFirst { it.id == photoId }
        val targetIndex = currentIndex + delta
        if (currentIndex == -1 || targetIndex !in orderedPhotos.indices) {
            return
        }

        val moved = orderedPhotos[currentIndex]
        orderedPhotos[currentIndex] = orderedPhotos[targetIndex]
        orderedPhotos[targetIndex] = moved
        reorderPhotos(photoIds = orderedPhotos.map { it.id })
    }

    private fun reorderPhotos(photoIds: List<String>) {
        val current = _uiState.value
        if (current.isBusy) {
            return
        }

        val currentListing = current.listing ?: return
        lastAction = RetryableAction.ReorderPhotos(photoIds = photoIds)
        val requestId = beginRequest { state ->
            clearFeedback(state).copy(isUpdatingPhotos = true)
        }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.reorderListingPhotos(listingId = currentListing.id, photoIds = photoIds)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is ListingResult.Success -> {
                    lastAction = null
                    applyListingMutation(updatedListing = result.data, infoMessage = PHOTO_ORDER_UPDATED_MESSAGE)
                }

                ListingResult.NetworkError -> applyNetworkError()
                is ListingResult.ApiError -> applyApiError(error = result, allowedFields = emptySet())
            }
        }
    }

    private fun buildValidatedInput(state: ListingEditorUiState): HostListingInput? {
        val validationErrors = validateListingDraft(
            title = state.title,
            description = state.description,
            city = state.city,
            neighborhood = state.neighborhood,
            fullAddress = state.fullAddress,
            checkInInstructions = state.checkInInstructions,
            houseRules = state.houseRules,
            maxGuests = state.maxGuests,
            bedrooms = state.bedrooms,
            beds = state.beds,
            bathrooms = state.bathrooms,
            nightlyPriceInput = state.nightlyPriceInput,
            cleaningFeeInput = state.cleaningFeeInput,
            minNights = state.minNights
        )
        if (validationErrors.isNotEmpty()) {
            applyValidationErrors(validationErrors)
            return null
        }

        val nightlyPriceCents = parseUsdDollarsToCents(state.nightlyPriceInput)
        if (nightlyPriceCents == null) {
            applyValidationErrors(
                mapOf(ListingFieldKey.NIGHTLY_PRICE_CENTS to "Enter a valid USD amount (e.g. 120 or 120.50).")
            )
            return null
        }

        val trimmedCleaning = state.cleaningFeeInput.trim()
        val cleaningFeeCents = if (trimmedCleaning.isEmpty()) {
            0L
        } else {
            parseUsdDollarsToCents(trimmedCleaning) ?: run {
                applyValidationErrors(
                    mapOf(ListingFieldKey.CLEANING_FEE_CENTS to "Enter a valid USD amount (e.g. 0 or 35.50).")
                )
                return null
            }
        }

        return HostListingInput(
            title = state.title.trim(),
            description = state.description.trim(),
            propertyType = state.propertyType,
            city = state.city.trim(),
            neighborhood = state.neighborhood.trim(),
            fullAddress = state.fullAddress.trim(),
            checkInInstructions = normalizeOptionalListingText(state.checkInInstructions),
            houseRules = normalizeOptionalListingText(state.houseRules),
            maxGuests = state.maxGuests,
            bedrooms = state.bedrooms,
            beds = state.beds,
            bathrooms = state.bathrooms,
            amenities = deduplicateListingAmenities(state.amenities),
            nightlyPriceCents = nightlyPriceCents,
            cleaningFeeCents = cleaningFeeCents,
            minNights = state.minNights,
            cancellationPolicy = state.cancellationPolicy
        )
    }

    private fun beginRequest(transform: (ListingEditorUiState) -> ListingEditorUiState): Long {
        activeJob?.cancel()
        val requestId = ++latestRequestId
        _uiState.update(transform)
        return requestId
    }

    private fun clearFeedback(state: ListingEditorUiState): ListingEditorUiState = state.copy(
        isLoading = false,
        isSaving = false,
        isUploadingPhoto = false,
        isUpdatingPhotos = false,
        isUpdatingStatus = false,
        fieldErrors = emptyMap(),
        missingPublishFields = emptyList(),
        bannerError = null,
        isNetworkError = false,
        canRetry = false,
        infoMessage = null
    )

    private fun applyFetchedListing(fetched: HostListing, infoMessage: String?) {
        _uiState.update { state ->
            clearFeedback(state).copy(
                listing = fetched,
                title = fetched.title,
                description = fetched.description,
                propertyType = fetched.propertyType,
                city = fetched.city,
                neighborhood = fetched.neighborhood,
                fullAddress = fetched.fullAddress,
                checkInInstructions = fetched.checkInInstructions.orEmpty(),
                houseRules = fetched.houseRules.orEmpty(),
                maxGuests = fetched.maxGuests,
                bedrooms = fetched.bedrooms,
                beds = fetched.beds,
                bathrooms = fetched.bathrooms,
                amenities = fetched.amenities,
                nightlyPriceInput = formatCentsForInput(fetched.nightlyPriceCents),
                cleaningFeeInput = formatCentsForInput(fetched.cleaningFeeCents),
                minNights = fetched.minNights,
                cancellationPolicy = fetched.cancellationPolicy,
                infoMessage = infoMessage
            )
        }
    }

    private fun applyListingMutation(updatedListing: HostListing, infoMessage: String) {
        _uiState.update { state ->
            clearFeedback(state).copy(
                listing = updatedListing,
                infoMessage = infoMessage
            )
        }
        onListingSaved(updatedListing)
    }

    private fun applyValidationErrors(validationErrors: Map<String, String>) {
        activeJob?.cancel()
        latestRequestId += 1
        lastAction = null
        _uiState.update { state ->
            clearFeedback(state).copy(fieldErrors = validationErrors)
        }
    }

    private fun applyBannerOnlyError(message: String) {
        activeJob?.cancel()
        latestRequestId += 1
        lastAction = null
        _uiState.update { state ->
            clearFeedback(state).copy(bannerError = message)
        }
    }

    private fun applyLocalPublishFailure(missingFields: List<String>) {
        activeJob?.cancel()
        latestRequestId += 1
        lastAction = null
        _uiState.update { state ->
            clearFeedback(state).copy(
                missingPublishFields = missingFields,
                bannerError = PUBLISH_REQUIREMENTS_MESSAGE
            )
        }
    }

    private fun applyNetworkError() {
        _uiState.update { state ->
            clearFeedback(state).copy(
                bannerError = NETWORK_ERROR_MESSAGE,
                isNetworkError = true,
                canRetry = lastAction != null
            )
        }
    }

    private fun applyApiError(
        error: ListingResult.ApiError,
        allowedFields: Set<String>,
        mapPhotoUploadErrorCodes: Boolean = false
    ) {
        // Do not retain payloads for non-retryable client errors.
        if (error.statusCode in CLIENT_ERROR_MIN..CLIENT_ERROR_MAX) {
            lastAction = null
        }

        val canRetryNow = lastAction != null
        val visibleFieldErrors = error.fieldErrors
            .filterKeys { it in allowedFields }
            .toMutableMap()
        if (
            mapPhotoUploadErrorCodes &&
            !visibleFieldErrors.containsKey(ListingFieldKey.PHOTO) &&
            error.code in PHOTO_UPLOAD_ERROR_CODES &&
            error.message.isNotBlank()
        ) {
            visibleFieldErrors[ListingFieldKey.PHOTO] = error.message
        }

        val fallback = fallbackErrorMessage(error.message, canRetryNow)
        val banner = if (
            error.missingFields.isNotEmpty() ||
            error.code == PUBLISH_REQUIREMENTS_ERROR_CODE ||
            visibleFieldErrors.isEmpty()
        ) {
            fallback
        } else {
            null
        }

        _uiState.update { state ->
            clearFeedback(state).copy(
                fieldErrors = visibleFieldErrors,
                missingPublishFields = error.missingFields,
                bannerError = banner,
                isNetworkError = false,
                canRetry = canRetryNow
            )
        }
    }

    private fun fallbackErrorMessage(rawMessage: String, canRetryNow: Boolean): String {
        if (rawMessage.isNotBlank()) {
            return rawMessage
        }
        return if (canRetryNow) {
            UNEXPECTED_RESPONSE_MESSAGE
        } else {
            UNEXPECTED_CLIENT_ERROR_MESSAGE
        }
    }

    private fun statusUpdatedMessage(status: ListingStatus): String = when (status) {
        ListingStatus.PUBLISHED -> HostListingsViewModel.LISTING_PUBLISHED_MESSAGE
        ListingStatus.UNLISTED -> HostListingsViewModel.LISTING_UNLISTED_MESSAGE
        ListingStatus.DRAFT -> HostListingsViewModel.LISTING_DRAFT_MESSAGE
        ListingStatus.SUSPENDED -> HostListingsViewModel.LISTING_STATUS_UPDATED_MESSAGE
    }

    companion object {
        const val NETWORK_ERROR_MESSAGE =
            "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "The API returned an unexpected response. Please check your input and try again."
        const val DRAFT_CREATED_MESSAGE = "Draft listing created. Add photos and publish when ready."
        const val CHANGES_SAVED_MESSAGE = "Listing changes saved."
        const val PHOTO_UPLOADED_MESSAGE = "Photo uploaded."
        const val PHOTO_ORDER_UPDATED_MESSAGE = "Photo order updated."
        const val COVER_UPDATED_MESSAGE = "Cover photo updated."
        const val PHOTO_DELETED_MESSAGE = "Photo deleted."
        const val SAVE_BEFORE_PHOTOS_MESSAGE = "Save the listing draft before uploading photos."
        const val SAVE_BEFORE_STATUS_MESSAGE = "Save the listing draft before changing its status."
        const val PUBLISH_REQUIREMENTS_MESSAGE =
            "Complete all required fields and upload at least one photo before publishing."

        private const val CLIENT_ERROR_MIN = 400
        private const val CLIENT_ERROR_MAX = 499
        private const val MIN_GUESTS = 1
        private const val MAX_GUESTS = 50
        private const val MIN_BEDROOMS = 0
        private const val MAX_BEDROOMS = 50
        private const val MIN_BEDS = 1
        private const val MAX_BEDS = 100
        private const val MIN_BATHROOM_HALF_STEPS = 1
        private const val MAX_BATHROOM_HALF_STEPS = 100
        private const val MIN_NIGHTS = 1
        private const val MAX_NIGHTS = 365
        private const val PUBLISH_REQUIREMENTS_ERROR_CODE = "PUBLISH_REQUIREMENTS_NOT_MET"

        private val PHOTO_FIELDS = setOf(ListingFieldKey.PHOTO, ListingFieldKey.PHOTOS)
        private val PHOTO_UPLOAD_ERROR_CODES = setOf(
            "MISSING_FILE",
            "INVALID_FILE_TYPE",
            "FILE_TOO_LARGE",
            "PHOTO_LIMIT_EXCEEDED"
        )

        fun factory(
            repository: ListingRepository,
            initialListing: HostListing? = null,
            onListingSaved: (HostListing) -> Unit = {}
        ): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                ListingEditorViewModel(
                    repository = repository,
                    initialListing = initialListing,
                    onListingSaved = onListingSaved
                )
            }
        }
    }
}
