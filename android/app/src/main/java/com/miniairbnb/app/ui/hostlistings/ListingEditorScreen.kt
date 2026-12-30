package com.miniairbnb.app.ui.hostlistings

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.compose.AsyncImagePainter
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.HostListing
import com.miniairbnb.app.domain.HostMutableListingStatus
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingFieldKey
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.MAX_LISTING_PHOTOS
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import kotlin.math.roundToInt

private const val MIN_GUESTS = 1
private const val MAX_GUESTS = 50
private const val MIN_BEDROOMS = 0
private const val MAX_BEDROOMS = 50
private const val MIN_BEDS = 1
private const val MAX_BEDS = 100
private const val MIN_BATHROOMS = 0.5
private const val MAX_BATHROOMS = 50.0
private const val BATHROOM_STEP = 0.5
private const val MIN_NIGHTS = 1
private const val MAX_NIGHTS = 365

@Composable
fun ListingEditorScreen(
    uiState: ListingEditorUiState,
    isEditMode: Boolean,
    isPreparingPhoto: Boolean,
    updatingStatusTarget: HostMutableListingStatus?,
    localPhotoError: String?,
    resolvePhotoUrl: (String?) -> String?,
    onNavigateBack: () -> Unit,
    onTitleChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onPropertyTypeChange: (PropertyType) -> Unit,
    onCityChange: (String) -> Unit,
    onNeighborhoodChange: (String) -> Unit,
    onFullAddressChange: (String) -> Unit,
    onCheckInInstructionsChange: (String) -> Unit,
    onHouseRulesChange: (String) -> Unit,
    onMaxGuestsChange: (Int) -> Unit,
    onBedroomsChange: (Int) -> Unit,
    onBedsChange: (Int) -> Unit,
    onStepBathrooms: (Double) -> Unit,
    onToggleAmenity: (ListingAmenity) -> Unit,
    onNightlyPriceChange: (String) -> Unit,
    onCleaningFeeChange: (String) -> Unit,
    onMinNightsChange: (Int) -> Unit,
    onCancellationPolicyChange: (CancellationPolicy) -> Unit,
    onPickPhoto: () -> Unit,
    onSetCoverPhoto: (String) -> Unit,
    onMovePhotoUp: (String) -> Unit,
    onMovePhotoDown: (String) -> Unit,
    onDeletePhoto: (String) -> Unit,
    onSaveListing: () -> Unit,
    onChangeStatus: (HostMutableListingStatus) -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier
) {
    val focusManager = LocalFocusManager.current
    val isDisabled = uiState.isBusy || isPreparingPhoto
    val photoError = localPhotoError
        ?: uiState.fieldErrors[ListingFieldKey.PHOTO]
        ?: uiState.fieldErrors[ListingFieldKey.PHOTOS]

    Box(
        modifier = modifier.fillMaxSize(),
        contentAlignment = Alignment.TopCenter
    ) {
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .widthIn(max = 600.dp),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            item(key = "header", contentType = "header") {
                EditorHeader(
                    isEditMode = isEditMode,
                    status = uiState.status,
                    isDisabled = isDisabled,
                    onNavigateBack = onNavigateBack
                )
            }

            uiState.infoMessage?.let { info ->
                item(key = "info_banner", contentType = "info_banner") {
                    ListingInfoBanner(message = info)
                }
            }

            uiState.bannerError?.let { error ->
                item(key = "error_banner", contentType = "error_banner") {
                    ListingErrorBanner(
                        message = error,
                        isNetworkError = uiState.isNetworkError,
                        showRetry = uiState.canRetry,
                        isRetrying = uiState.isBusy,
                        missingPublishFields = uiState.missingPublishFields,
                        onRetry = onRetry
                    )
                }
            }

            if (isEditMode && !uiState.isEditingExisting) {
                if (uiState.isLoading) {
                    item(key = "loading", contentType = "loading") {
                        EditorLoadingCard()
                    }
                }
            } else {
                item(key = "basics", contentType = "section") {
                    BasicsSectionCard(
                        uiState = uiState,
                        isDisabled = isDisabled,
                        onTitleChange = onTitleChange,
                        onDescriptionChange = onDescriptionChange,
                        onPropertyTypeChange = onPropertyTypeChange
                    )
                }

                item(key = "location", contentType = "section") {
                    LocationSectionCard(
                        uiState = uiState,
                        isDisabled = isDisabled,
                        onCityChange = onCityChange,
                        onNeighborhoodChange = onNeighborhoodChange,
                        onFullAddressChange = onFullAddressChange,
                        onCheckInInstructionsChange = onCheckInInstructionsChange,
                        onHouseRulesChange = onHouseRulesChange
                    )
                }

                item(key = "capacity", contentType = "section") {
                    CapacitySectionCard(
                        uiState = uiState,
                        isDisabled = isDisabled,
                        onMaxGuestsChange = onMaxGuestsChange,
                        onBedroomsChange = onBedroomsChange,
                        onBedsChange = onBedsChange,
                        onStepBathrooms = onStepBathrooms,
                        onMinNightsChange = onMinNightsChange
                    )
                }

                item(key = "amenities", contentType = "section") {
                    AmenitiesSectionCard(
                        selectedAmenities = uiState.amenities,
                        amenitiesError = uiState.fieldErrors[ListingFieldKey.AMENITIES],
                        isDisabled = isDisabled,
                        onToggleAmenity = onToggleAmenity
                    )
                }

                item(key = "pricing", contentType = "section") {
                    PricingSectionCard(
                        uiState = uiState,
                        isDisabled = isDisabled,
                        onNightlyPriceChange = onNightlyPriceChange,
                        onCleaningFeeChange = onCleaningFeeChange,
                        onCancellationPolicyChange = onCancellationPolicyChange
                    )
                }

                item(key = "photos_header", contentType = "photos_header") {
                    PhotosHeaderCard(
                        isEditingExisting = uiState.isEditingExisting,
                        photoCount = uiState.photos.size,
                        canUploadMorePhotos = uiState.canUploadMorePhotos,
                        isPreparingPhoto = isPreparingPhoto,
                        isUploadingPhoto = uiState.isUploadingPhoto,
                        isUpdatingPhotos = uiState.isUpdatingPhotos,
                        isDisabled = isDisabled,
                        photoError = photoError,
                        onPickPhoto = onPickPhoto
                    )
                }

                if (uiState.isEditingExisting) {
                    itemsIndexed(
                        items = uiState.photos,
                        key = { _, photo -> photo.id },
                        contentType = { _, _ -> "photo_item" }
                    ) { index, photo ->
                        val isLastPublishedPhoto =
                            uiState.status == ListingStatus.PUBLISHED && uiState.photos.size <= 1
                        ListingPhotoItemCard(
                            photo = photo,
                            index = index,
                            totalCount = uiState.photos.size,
                            resolvedUrl = resolvePhotoUrl(photo.url),
                            isDisabled = isDisabled,
                            isLastPublishedPhoto = isLastPublishedPhoto,
                            onSetCover = { onSetCoverPhoto(photo.id) },
                            onMoveUp = { onMovePhotoUp(photo.id) },
                            onMoveDown = { onMovePhotoDown(photo.id) },
                            onDelete = { onDeletePhoto(photo.id) }
                        )
                    }
                }

                item(key = "status_actions", contentType = "status_actions") {
                    SaveAndStatusSectionCard(
                        uiState = uiState,
                        updatingStatusTarget = updatingStatusTarget,
                        isDisabled = isDisabled,
                        onSaveListing = {
                            focusManager.clearFocus()
                            onSaveListing()
                        },
                        onChangeStatus = { targetStatus ->
                            focusManager.clearFocus()
                            onChangeStatus(targetStatus)
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun EditorHeader(isEditMode: Boolean, status: ListingStatus, isDisabled: Boolean, onNavigateBack: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        TextButton(
            onClick = onNavigateBack,
            enabled = !isDisabled,
            contentPadding = PaddingValues(horizontal = 4.dp, vertical = 8.dp),
            modifier = Modifier.heightIn(min = 48.dp)
        ) {
            Icon(
                imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                contentDescription = null,
                modifier = Modifier.size(18.dp)
            )
            Spacer(modifier = Modifier.width(6.dp))
            Text(text = stringResource(R.string.listing_editor_action_back))
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = stringResource(
                    if (isEditMode) {
                        R.string.listing_editor_title_edit
                    } else {
                        R.string.listing_editor_title_new
                    }
                ),
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onBackground,
                modifier = Modifier.weight(1f),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(modifier = Modifier.width(12.dp))
            ListingStatusBadge(status = status)
        }

        Text(
            text = stringResource(
                if (isEditMode) {
                    R.string.listing_editor_subtitle_edit
                } else {
                    R.string.listing_editor_subtitle_new
                }
            ),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun EditorLoadingCard() {
    ListingCard {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp)
                .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            CircularProgressIndicator(
                modifier = Modifier.size(24.dp),
                strokeWidth = 2.5.dp,
                color = MaterialTheme.colorScheme.primary
            )
            Text(
                text = stringResource(R.string.listing_editor_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BasicsSectionCard(
    uiState: ListingEditorUiState,
    isDisabled: Boolean,
    onTitleChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onPropertyTypeChange: (PropertyType) -> Unit
) {
    val propertyTypeError = uiState.fieldErrors[ListingFieldKey.PROPERTY_TYPE]

    ListingCard {
        Text(
            text = stringResource(R.string.listing_editor_section_basics),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        OutlinedTextField(
            value = uiState.title,
            onValueChange = onTitleChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            singleLine = true,
            label = { Text(text = stringResource(R.string.listing_editor_label_title)) },
            placeholder = { Text(text = stringResource(R.string.listing_editor_placeholder_title)) },
            isError = uiState.fieldErrors.containsKey(ListingFieldKey.TITLE),
            supportingText = editorSupportingText(
                errorMessage = uiState.fieldErrors[ListingFieldKey.TITLE],
                helperText = stringResource(R.string.listing_editor_helper_title)
            ),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences,
                autoCorrectEnabled = true,
                imeAction = ImeAction.Next
            )
        )

        OutlinedTextField(
            value = uiState.description,
            onValueChange = onDescriptionChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            minLines = 4,
            maxLines = 8,
            label = { Text(text = stringResource(R.string.listing_editor_label_description)) },
            placeholder = { Text(text = stringResource(R.string.listing_editor_placeholder_description)) },
            isError = uiState.fieldErrors.containsKey(ListingFieldKey.DESCRIPTION),
            supportingText = editorSupportingText(
                errorMessage = uiState.fieldErrors[ListingFieldKey.DESCRIPTION],
                helperText = stringResource(R.string.listing_editor_helper_description)
            ),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences,
                autoCorrectEnabled = true,
                imeAction = ImeAction.Default
            )
        )

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = stringResource(R.string.listing_editor_label_property_type),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface
            )
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                PropertyType.entries.forEach { type ->
                    FilterChip(
                        selected = uiState.propertyType == type,
                        onClick = { onPropertyTypeChange(type) },
                        enabled = !isDisabled,
                        modifier = Modifier.heightIn(min = 48.dp),
                        label = { Text(text = stringResource(propertyTypeLabelRes(type))) }
                    )
                }
            }
            if (propertyTypeError != null) {
                Text(
                    text = propertyTypeError,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.error
                )
            }
        }
    }
}

@Composable
private fun LocationSectionCard(
    uiState: ListingEditorUiState,
    isDisabled: Boolean,
    onCityChange: (String) -> Unit,
    onNeighborhoodChange: (String) -> Unit,
    onFullAddressChange: (String) -> Unit,
    onCheckInInstructionsChange: (String) -> Unit,
    onHouseRulesChange: (String) -> Unit
) {
    ListingCard {
        Text(
            text = stringResource(R.string.listing_editor_section_location),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        OutlinedTextField(
            value = uiState.city,
            onValueChange = onCityChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            singleLine = true,
            label = { Text(text = stringResource(R.string.listing_editor_label_city)) },
            placeholder = { Text(text = stringResource(R.string.listing_editor_placeholder_city)) },
            isError = uiState.fieldErrors.containsKey(ListingFieldKey.CITY),
            supportingText = editorSupportingText(
                errorMessage = uiState.fieldErrors[ListingFieldKey.CITY],
                helperText = null
            ),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Words,
                autoCorrectEnabled = false,
                imeAction = ImeAction.Next
            )
        )

        OutlinedTextField(
            value = uiState.neighborhood,
            onValueChange = onNeighborhoodChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            singleLine = true,
            label = { Text(text = stringResource(R.string.listing_editor_label_neighborhood)) },
            placeholder = { Text(text = stringResource(R.string.listing_editor_placeholder_neighborhood)) },
            isError = uiState.fieldErrors.containsKey(ListingFieldKey.NEIGHBORHOOD),
            supportingText = editorSupportingText(
                errorMessage = uiState.fieldErrors[ListingFieldKey.NEIGHBORHOOD],
                helperText = null
            ),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Words,
                autoCorrectEnabled = false,
                imeAction = ImeAction.Next
            )
        )

        OutlinedTextField(
            value = uiState.fullAddress,
            onValueChange = onFullAddressChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            minLines = 2,
            maxLines = 3,
            label = { Text(text = stringResource(R.string.listing_editor_label_full_address)) },
            placeholder = { Text(text = stringResource(R.string.listing_editor_placeholder_full_address)) },
            isError = uiState.fieldErrors.containsKey(ListingFieldKey.FULL_ADDRESS),
            supportingText = editorSupportingText(
                errorMessage = uiState.fieldErrors[ListingFieldKey.FULL_ADDRESS],
                helperText = stringResource(R.string.listing_editor_helper_full_address)
            ),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Words,
                autoCorrectEnabled = false,
                imeAction = ImeAction.Next
            )
        )

        OutlinedTextField(
            value = uiState.checkInInstructions,
            onValueChange = onCheckInInstructionsChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            minLines = 2,
            maxLines = 5,
            label = { Text(text = stringResource(R.string.listing_editor_label_check_in_instructions)) },
            placeholder = { Text(text = stringResource(R.string.listing_editor_placeholder_check_in_instructions)) },
            isError = uiState.fieldErrors.containsKey(ListingFieldKey.CHECK_IN_INSTRUCTIONS),
            supportingText = editorSupportingText(
                errorMessage = uiState.fieldErrors[ListingFieldKey.CHECK_IN_INSTRUCTIONS],
                helperText = stringResource(R.string.listing_editor_helper_check_in_instructions)
            ),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences,
                autoCorrectEnabled = true,
                imeAction = ImeAction.Default
            )
        )

        OutlinedTextField(
            value = uiState.houseRules,
            onValueChange = onHouseRulesChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            minLines = 2,
            maxLines = 5,
            label = { Text(text = stringResource(R.string.listing_editor_label_house_rules)) },
            placeholder = { Text(text = stringResource(R.string.listing_editor_placeholder_house_rules)) },
            isError = uiState.fieldErrors.containsKey(ListingFieldKey.HOUSE_RULES),
            supportingText = editorSupportingText(
                errorMessage = uiState.fieldErrors[ListingFieldKey.HOUSE_RULES],
                helperText = stringResource(R.string.listing_editor_helper_house_rules)
            ),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences,
                autoCorrectEnabled = true,
                imeAction = ImeAction.Default
            )
        )
    }
}

@Composable
private fun CapacitySectionCard(
    uiState: ListingEditorUiState,
    isDisabled: Boolean,
    onMaxGuestsChange: (Int) -> Unit,
    onBedroomsChange: (Int) -> Unit,
    onBedsChange: (Int) -> Unit,
    onStepBathrooms: (Double) -> Unit,
    onMinNightsChange: (Int) -> Unit
) {
    ListingCard {
        Text(
            text = stringResource(R.string.listing_editor_section_capacity),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        StepperRow(
            label = stringResource(R.string.listing_editor_label_max_guests),
            valueText = uiState.maxGuests.toString(),
            canDecrease = !isDisabled && uiState.maxGuests > MIN_GUESTS,
            canIncrease = !isDisabled && uiState.maxGuests < MAX_GUESTS,
            errorMessage = uiState.fieldErrors[ListingFieldKey.MAX_GUESTS],
            onDecrease = { onMaxGuestsChange(uiState.maxGuests - 1) },
            onIncrease = { onMaxGuestsChange(uiState.maxGuests + 1) }
        )

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        StepperRow(
            label = stringResource(R.string.listing_editor_label_bedrooms),
            valueText = uiState.bedrooms.toString(),
            canDecrease = !isDisabled && uiState.bedrooms > MIN_BEDROOMS,
            canIncrease = !isDisabled && uiState.bedrooms < MAX_BEDROOMS,
            errorMessage = uiState.fieldErrors[ListingFieldKey.BEDROOMS],
            onDecrease = { onBedroomsChange(uiState.bedrooms - 1) },
            onIncrease = { onBedroomsChange(uiState.bedrooms + 1) }
        )

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        StepperRow(
            label = stringResource(R.string.listing_editor_label_beds),
            valueText = uiState.beds.toString(),
            canDecrease = !isDisabled && uiState.beds > MIN_BEDS,
            canIncrease = !isDisabled && uiState.beds < MAX_BEDS,
            errorMessage = uiState.fieldErrors[ListingFieldKey.BEDS],
            onDecrease = { onBedsChange(uiState.beds - 1) },
            onIncrease = { onBedsChange(uiState.beds + 1) }
        )

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        StepperRow(
            label = stringResource(R.string.listing_editor_label_bathrooms),
            valueText = formatBathroomCount(uiState.bathrooms),
            canDecrease = !isDisabled && uiState.bathrooms > MIN_BATHROOMS,
            canIncrease = !isDisabled && uiState.bathrooms < MAX_BATHROOMS,
            errorMessage = uiState.fieldErrors[ListingFieldKey.BATHROOMS],
            onDecrease = { onStepBathrooms(-BATHROOM_STEP) },
            onIncrease = { onStepBathrooms(BATHROOM_STEP) }
        )

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        StepperRow(
            label = stringResource(R.string.listing_editor_label_min_nights),
            valueText = uiState.minNights.toString(),
            canDecrease = !isDisabled && uiState.minNights > MIN_NIGHTS,
            canIncrease = !isDisabled && uiState.minNights < MAX_NIGHTS,
            errorMessage = uiState.fieldErrors[ListingFieldKey.MIN_NIGHTS],
            onDecrease = { onMinNightsChange(uiState.minNights - 1) },
            onIncrease = { onMinNightsChange(uiState.minNights + 1) }
        )
    }
}

@Composable
private fun StepperRow(
    label: String,
    valueText: String,
    canDecrease: Boolean,
    canIncrease: Boolean,
    errorMessage: String?,
    onDecrease: () -> Unit,
    onIncrease: () -> Unit
) {
    val decreaseDesc = stringResource(R.string.listing_editor_content_desc_decrease, label)
    val increaseDesc = stringResource(R.string.listing_editor_content_desc_increase, label)

    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.weight(1f),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    onClick = onDecrease,
                    enabled = canDecrease,
                    contentPadding = PaddingValues(0.dp),
                    modifier = Modifier
                        .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                        .semantics { contentDescription = decreaseDesc }
                ) {
                    Text(
                        text = stringResource(R.string.listing_editor_stepper_minus),
                        style = MaterialTheme.typography.titleMedium
                    )
                }

                Text(
                    text = valueText,
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.widthIn(min = 36.dp)
                )

                OutlinedButton(
                    onClick = onIncrease,
                    enabled = canIncrease,
                    contentPadding = PaddingValues(0.dp),
                    modifier = Modifier
                        .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                        .semantics { contentDescription = increaseDesc }
                ) {
                    Text(
                        text = stringResource(R.string.listing_editor_stepper_plus),
                        style = MaterialTheme.typography.titleMedium
                    )
                }
            }
        }

        if (errorMessage != null) {
            Text(
                text = errorMessage,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.error
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AmenitiesSectionCard(
    selectedAmenities: List<ListingAmenity>,
    amenitiesError: String?,
    isDisabled: Boolean,
    onToggleAmenity: (ListingAmenity) -> Unit
) {
    ListingCard {
        Text(
            text = stringResource(R.string.listing_editor_section_amenities),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            ListingAmenity.entries.forEach { amenity ->
                FilterChip(
                    selected = amenity in selectedAmenities,
                    onClick = { onToggleAmenity(amenity) },
                    enabled = !isDisabled,
                    modifier = Modifier.heightIn(min = 48.dp),
                    label = { Text(text = stringResource(listingAmenityLabelRes(amenity))) }
                )
            }
        }

        if (amenitiesError != null) {
            Text(
                text = amenitiesError,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.error
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PricingSectionCard(
    uiState: ListingEditorUiState,
    isDisabled: Boolean,
    onNightlyPriceChange: (String) -> Unit,
    onCleaningFeeChange: (String) -> Unit,
    onCancellationPolicyChange: (CancellationPolicy) -> Unit
) {
    val policyError = uiState.fieldErrors[ListingFieldKey.CANCELLATION_POLICY]

    ListingCard {
        Text(
            text = stringResource(R.string.listing_editor_section_pricing),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        OutlinedTextField(
            value = uiState.nightlyPriceInput,
            onValueChange = onNightlyPriceChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            singleLine = true,
            label = { Text(text = stringResource(R.string.listing_editor_label_nightly_price)) },
            placeholder = { Text(text = stringResource(R.string.listing_editor_placeholder_nightly_price)) },
            prefix = { Text(text = stringResource(R.string.listing_editor_currency_prefix)) },
            isError = uiState.fieldErrors.containsKey(ListingFieldKey.NIGHTLY_PRICE_CENTS),
            supportingText = editorSupportingText(
                errorMessage = uiState.fieldErrors[ListingFieldKey.NIGHTLY_PRICE_CENTS],
                helperText = stringResource(R.string.listing_editor_helper_nightly_price)
            ),
            keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Decimal,
                imeAction = ImeAction.Next
            )
        )

        OutlinedTextField(
            value = uiState.cleaningFeeInput,
            onValueChange = onCleaningFeeChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            singleLine = true,
            label = { Text(text = stringResource(R.string.listing_editor_label_cleaning_fee)) },
            placeholder = { Text(text = stringResource(R.string.listing_editor_placeholder_cleaning_fee)) },
            prefix = { Text(text = stringResource(R.string.listing_editor_currency_prefix)) },
            isError = uiState.fieldErrors.containsKey(ListingFieldKey.CLEANING_FEE_CENTS),
            supportingText = editorSupportingText(
                errorMessage = uiState.fieldErrors[ListingFieldKey.CLEANING_FEE_CENTS],
                helperText = stringResource(R.string.listing_editor_helper_cleaning_fee)
            ),
            keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Decimal,
                imeAction = ImeAction.Done
            )
        )

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = stringResource(R.string.listing_editor_label_cancellation_policy),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface
            )
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                CancellationPolicy.entries.forEach { policy ->
                    FilterChip(
                        selected = uiState.cancellationPolicy == policy,
                        onClick = { onCancellationPolicyChange(policy) },
                        enabled = !isDisabled,
                        modifier = Modifier.heightIn(min = 48.dp),
                        label = { Text(text = stringResource(cancellationPolicyLabelRes(policy))) }
                    )
                }
            }
            if (policyError != null) {
                Text(
                    text = policyError,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.error
                )
            }
        }
    }
}

@Composable
private fun PhotosHeaderCard(
    isEditingExisting: Boolean,
    photoCount: Int,
    canUploadMorePhotos: Boolean,
    isPreparingPhoto: Boolean,
    isUploadingPhoto: Boolean,
    isUpdatingPhotos: Boolean,
    isDisabled: Boolean,
    photoError: String?,
    onPickPhoto: () -> Unit
) {
    ListingCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = stringResource(R.string.listing_editor_section_photos, photoCount, MAX_LISTING_PHOTOS),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            if (isUpdatingPhotos) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Text(
                        text = stringResource(R.string.listing_editor_photos_updating),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }

        if (!isEditingExisting) {
            Text(
                text = stringResource(R.string.listing_editor_photos_save_first),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        } else {
            val buttonLabel = when {
                isPreparingPhoto -> stringResource(R.string.listing_editor_action_preparing_photo)
                isUploadingPhoto -> stringResource(R.string.listing_editor_action_uploading_photo)
                else -> stringResource(R.string.listing_editor_action_add_photo)
            }

            OutlinedButton(
                onClick = onPickPhoto,
                enabled = !isDisabled && canUploadMorePhotos,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
            ) {
                if (isPreparingPhoto || isUploadingPhoto) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(18.dp),
                        strokeWidth = 2.dp
                    )
                    Spacer(modifier = Modifier.width(10.dp))
                } else {
                    Icon(
                        imageVector = Icons.Filled.Add,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                }
                Text(text = buttonLabel)
            }

            if (photoError != null) {
                Text(
                    text = photoError,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.error
                )
            } else {
                val helperRes = if (canUploadMorePhotos) {
                    R.string.listing_editor_photos_helper
                } else {
                    R.string.listing_editor_photos_limit_reached
                }
                Text(
                    text = stringResource(helperRes),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            if (photoCount == 0) {
                Text(
                    text = stringResource(R.string.listing_editor_photos_empty),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ListingPhotoItemCard(
    photo: ListingPhoto,
    index: Int,
    totalCount: Int,
    resolvedUrl: String?,
    isDisabled: Boolean,
    isLastPublishedPhoto: Boolean,
    onSetCover: () -> Unit,
    onMoveUp: () -> Unit,
    onMoveDown: () -> Unit,
    onDelete: () -> Unit
) {
    val isCover = photo.sortOrder == 0 || index == 0
    val photoDescription = stringResource(R.string.listing_editor_photo_content_desc, index + 1)
    var imageState by remember(resolvedUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    ListingCard {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = stringResource(R.string.listing_editor_photo_position, index + 1, totalCount),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface
            )

            if (isCover) {
                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = MaterialTheme.colorScheme.secondaryContainer,
                    contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                ) {
                    Text(
                        text = stringResource(R.string.listing_editor_photo_cover_badge),
                        style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(180.dp)
                .clip(MaterialTheme.shapes.small)
                .background(MaterialTheme.colorScheme.surfaceVariant)
                .border(1.dp, MaterialTheme.colorScheme.outline, MaterialTheme.shapes.small)
                .semantics { contentDescription = photoDescription },
            contentAlignment = Alignment.Center
        ) {
            if (resolvedUrl == null || imageState !is AsyncImagePainter.State.Success) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(
                        imageVector = Icons.Outlined.Home,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(28.dp)
                    )
                    Text(
                        text = stringResource(R.string.listing_editor_photo_load_placeholder),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            if (resolvedUrl != null) {
                AsyncImage(
                    model = resolvedUrl,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    onState = { imageState = it },
                    modifier = Modifier.fillMaxSize()
                )
            }

            if (resolvedUrl != null && imageState is AsyncImagePainter.State.Loading) {
                CircularProgressIndicator(
                    modifier = Modifier.size(24.dp),
                    strokeWidth = 2.dp,
                    color = MaterialTheme.colorScheme.primary
                )
            }
        }

        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (!isCover) {
                OutlinedButton(
                    onClick = onSetCover,
                    enabled = !isDisabled,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text(text = stringResource(R.string.listing_editor_action_set_cover))
                }
            }

            OutlinedButton(
                onClick = onMoveUp,
                enabled = !isDisabled && index > 0,
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text(text = stringResource(R.string.listing_editor_action_move_up))
            }

            OutlinedButton(
                onClick = onMoveDown,
                enabled = !isDisabled && index < totalCount - 1,
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text(text = stringResource(R.string.listing_editor_action_move_down))
            }

            val removeEnabled = !isDisabled && !isLastPublishedPhoto
            val removeBorderColor = if (removeEnabled) {
                MaterialTheme.colorScheme.error
            } else {
                MaterialTheme.colorScheme.outline
            }
            OutlinedButton(
                onClick = onDelete,
                enabled = removeEnabled,
                border = BorderStroke(1.dp, removeBorderColor),
                colors = ButtonDefaults.outlinedButtonColors(
                    contentColor = MaterialTheme.colorScheme.error
                ),
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text(text = stringResource(R.string.listing_editor_action_remove_photo))
            }
        }

        if (isLastPublishedPhoto) {
            Text(
                text = stringResource(R.string.listing_editor_photo_last_published_note),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun SaveAndStatusSectionCard(
    uiState: ListingEditorUiState,
    updatingStatusTarget: HostMutableListingStatus?,
    isDisabled: Boolean,
    onSaveListing: () -> Unit,
    onChangeStatus: (HostMutableListingStatus) -> Unit
) {
    ListingCard {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = stringResource(R.string.listing_editor_section_status),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = stringResource(R.string.listing_editor_status_summary),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            ListingStatusBadge(status = uiState.status)
        }

        val saveLabel = when {
            uiState.isSaving -> stringResource(R.string.listing_editor_action_saving)
            uiState.isEditingExisting -> stringResource(R.string.listing_editor_action_save_changes)
            else -> stringResource(R.string.listing_editor_action_save_draft)
        }
        Button(
            onClick = onSaveListing,
            enabled = !isDisabled,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            if (uiState.isSaving) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp
                )
                Spacer(modifier = Modifier.width(10.dp))
            }
            Text(text = saveLabel)
        }

        if (uiState.isEditingExisting) {
            when (uiState.status) {
                ListingStatus.SUSPENDED -> {
                    Text(
                        text = stringResource(R.string.listing_editor_status_suspended_note),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error
                    )
                }

                ListingStatus.DRAFT -> {
                    val isPublishing = uiState.isUpdatingStatus &&
                        (updatingStatusTarget == null || updatingStatusTarget == HostMutableListingStatus.PUBLISHED)
                    val isUnlisting = uiState.isUpdatingStatus &&
                        updatingStatusTarget == HostMutableListingStatus.UNLISTED
                    StatusActionButton(
                        label = stringResource(
                            if (isPublishing) {
                                R.string.listing_editor_action_updating_status
                            } else {
                                R.string.listing_editor_action_publish
                            }
                        ),
                        isPrimary = true,
                        isLoading = isPublishing,
                        isDisabled = isDisabled,
                        onClick = { onChangeStatus(HostMutableListingStatus.PUBLISHED) }
                    )
                    StatusActionButton(
                        label = stringResource(
                            if (isUnlisting) {
                                R.string.listing_editor_action_updating_status
                            } else {
                                R.string.listing_editor_action_unlist
                            }
                        ),
                        isPrimary = false,
                        isLoading = isUnlisting,
                        isDisabled = isDisabled,
                        onClick = { onChangeStatus(HostMutableListingStatus.UNLISTED) }
                    )
                }

                ListingStatus.PUBLISHED -> {
                    val isUnlisting = uiState.isUpdatingStatus &&
                        (updatingStatusTarget == null || updatingStatusTarget == HostMutableListingStatus.UNLISTED)
                    val isMovingToDraft = uiState.isUpdatingStatus &&
                        updatingStatusTarget == HostMutableListingStatus.DRAFT
                    StatusActionButton(
                        label = stringResource(
                            if (isUnlisting) {
                                R.string.listing_editor_action_updating_status
                            } else {
                                R.string.listing_editor_action_unlist
                            }
                        ),
                        isPrimary = false,
                        isLoading = isUnlisting,
                        isDisabled = isDisabled,
                        onClick = { onChangeStatus(HostMutableListingStatus.UNLISTED) }
                    )
                    StatusActionButton(
                        label = stringResource(
                            if (isMovingToDraft) {
                                R.string.listing_editor_action_updating_status
                            } else {
                                R.string.listing_editor_action_move_to_draft
                            }
                        ),
                        isPrimary = false,
                        isLoading = isMovingToDraft,
                        isDisabled = isDisabled,
                        onClick = { onChangeStatus(HostMutableListingStatus.DRAFT) }
                    )
                }

                ListingStatus.UNLISTED -> {
                    val isPublishing = uiState.isUpdatingStatus &&
                        (updatingStatusTarget == null || updatingStatusTarget == HostMutableListingStatus.PUBLISHED)
                    val isMovingToDraft = uiState.isUpdatingStatus &&
                        updatingStatusTarget == HostMutableListingStatus.DRAFT
                    StatusActionButton(
                        label = stringResource(
                            if (isPublishing) {
                                R.string.listing_editor_action_updating_status
                            } else {
                                R.string.listing_editor_action_publish
                            }
                        ),
                        isPrimary = true,
                        isLoading = isPublishing,
                        isDisabled = isDisabled,
                        onClick = { onChangeStatus(HostMutableListingStatus.PUBLISHED) }
                    )
                    StatusActionButton(
                        label = stringResource(
                            if (isMovingToDraft) {
                                R.string.listing_editor_action_updating_status
                            } else {
                                R.string.listing_editor_action_move_to_draft
                            }
                        ),
                        isPrimary = false,
                        isLoading = isMovingToDraft,
                        isDisabled = isDisabled,
                        onClick = { onChangeStatus(HostMutableListingStatus.DRAFT) }
                    )
                }
            }
        }
    }
}

@Composable
private fun StatusActionButton(
    label: String,
    isPrimary: Boolean,
    isLoading: Boolean,
    isDisabled: Boolean,
    onClick: () -> Unit
) {
    if (isPrimary) {
        Button(
            onClick = onClick,
            enabled = !isDisabled,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            if (isLoading) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp
                )
                Spacer(modifier = Modifier.width(10.dp))
            }
            Text(text = label)
        }
    } else {
        OutlinedButton(
            onClick = onClick,
            enabled = !isDisabled,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            if (isLoading) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp
                )
                Spacer(modifier = Modifier.width(10.dp))
            }
            Text(text = label)
        }
    }
}

private fun editorSupportingText(errorMessage: String?, helperText: String?): (@Composable () -> Unit)? = when {
    errorMessage != null -> {
        { Text(text = errorMessage) }
    }

    helperText != null -> {
        { Text(text = helperText) }
    }

    else -> null
}

private fun formatBathroomCount(bathrooms: Double): String {
    val halfSteps = (bathrooms * 2.0).roundToInt()
    val whole = halfSteps / 2
    return if (halfSteps % 2 == 0) {
        whole.toString()
    } else {
        "$whole.5"
    }
}

private fun sampleEditorListing(): HostListing = HostListing(
    id = "lst-1",
    hostId = "usr-1",
    title = "Sunlit Loft Near South Congress",
    description = "Bright loft with high ceilings, fast Wi-Fi, and easy transit access.",
    propertyType = PropertyType.APARTMENT,
    city = "Austin",
    neighborhood = "South Congress",
    fullAddress = "1204 S Congress Ave, Apt 4B",
    checkInInstructions = "Smart lock code will be shared before arrival.",
    houseRules = "Quiet hours after 10 PM.",
    maxGuests = 4,
    bedrooms = 2,
    beds = 2,
    bathrooms = 1.5,
    amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN, ListingAmenity.WORKSPACE),
    nightlyPriceCents = 14_500L,
    cleaningFeeCents = 3_500L,
    minNights = 2,
    cancellationPolicy = CancellationPolicy.MODERATE,
    status = ListingStatus.DRAFT,
    avgRating = null,
    reviewCount = 0,
    photos = listOf(
        ListingPhoto(
            id = "ph-1",
            listingId = "lst-1",
            url = "/uploads/listings/photo-1.jpg",
            sortOrder = 0,
            createdAt = "2026-12-29T12:00:00.000Z"
        ),
        ListingPhoto(
            id = "ph-2",
            listingId = "lst-1",
            url = "/uploads/listings/photo-2.jpg",
            sortOrder = 1,
            createdAt = "2026-12-29T12:01:00.000Z"
        )
    ),
    createdAt = "2026-12-29T12:00:00.000Z",
    updatedAt = "2026-12-29T12:05:00.000Z"
)

@Preview(showBackground = true)
@Composable
private fun ListingEditorScreenLightPreview() {
    MiniAirbnbTheme {
        Surface(color = MaterialTheme.colorScheme.background) {
            ListingEditorScreen(
                uiState = ListingEditorUiState(),
                isEditMode = false,
                isPreparingPhoto = false,
                updatingStatusTarget = null,
                localPhotoError = null,
                resolvePhotoUrl = { null },
                onNavigateBack = {},
                onTitleChange = {},
                onDescriptionChange = {},
                onPropertyTypeChange = {},
                onCityChange = {},
                onNeighborhoodChange = {},
                onFullAddressChange = {},
                onCheckInInstructionsChange = {},
                onHouseRulesChange = {},
                onMaxGuestsChange = {},
                onBedroomsChange = {},
                onBedsChange = {},
                onStepBathrooms = {},
                onToggleAmenity = {},
                onNightlyPriceChange = {},
                onCleaningFeeChange = {},
                onMinNightsChange = {},
                onCancellationPolicyChange = {},
                onPickPhoto = {},
                onSetCoverPhoto = {},
                onMovePhotoUp = {},
                onMovePhotoDown = {},
                onDeletePhoto = {},
                onSaveListing = {},
                onChangeStatus = {},
                onRetry = {}
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun ListingEditorScreenDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        Surface(color = MaterialTheme.colorScheme.background) {
            ListingEditorScreen(
                uiState = ListingEditorUiState.fromListing(sampleEditorListing()).copy(
                    bannerError = ListingEditorViewModel.PUBLISH_REQUIREMENTS_MESSAGE,
                    missingPublishFields = listOf(ListingFieldKey.FULL_ADDRESS, ListingFieldKey.PHOTOS)
                ),
                isEditMode = true,
                isPreparingPhoto = false,
                updatingStatusTarget = null,
                localPhotoError = null,
                resolvePhotoUrl = { null },
                onNavigateBack = {},
                onTitleChange = {},
                onDescriptionChange = {},
                onPropertyTypeChange = {},
                onCityChange = {},
                onNeighborhoodChange = {},
                onFullAddressChange = {},
                onCheckInInstructionsChange = {},
                onHouseRulesChange = {},
                onMaxGuestsChange = {},
                onBedroomsChange = {},
                onBedsChange = {},
                onStepBathrooms = {},
                onToggleAmenity = {},
                onNightlyPriceChange = {},
                onCleaningFeeChange = {},
                onMinNightsChange = {},
                onCancellationPolicyChange = {},
                onPickPhoto = {},
                onSetCoverPhoto = {},
                onMovePhotoUp = {},
                onMovePhotoDown = {},
                onDeletePhoto = {},
                onSaveListing = {},
                onChangeStatus = {},
                onRetry = {}
            )
        }
    }
}
