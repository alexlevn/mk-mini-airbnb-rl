package com.miniairbnb.app.ui.explore

import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.pluralStringResource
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
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.MAX_SEARCH_GUESTS
import com.miniairbnb.app.domain.MIN_SEARCH_GUESTS
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingSort
import com.miniairbnb.app.domain.PublicListingSummary
import com.miniairbnb.app.domain.formatNightlyRate
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import com.miniairbnb.app.ui.wishlist.FavoriteHeartButton
import com.miniairbnb.app.ui.wishlist.FavoriteHeartButtonStyle
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ExploreScreen(
    uiState: ExploreUiState,
    resolveCoverUrl: (PublicListingSummary) -> String?,
    onQueryChange: (String) -> Unit,
    onCheckInChange: (String) -> Unit,
    onCheckOutChange: (String) -> Unit,
    onGuestsChange: (Int?) -> Unit,
    onMinPriceChange: (String) -> Unit,
    onMaxPriceChange: (String) -> Unit,
    onPropertyTypeSelect: (PropertyType?) -> Unit,
    onToggleAmenity: (ListingAmenity) -> Unit,
    onSortSelect: (PublicListingSort) -> Unit,
    onApplySearch: () -> Unit,
    onClearFilters: () -> Unit,
    onRetry: () -> Unit,
    onSelectListing: (PublicListingSummary) -> Unit,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier,
    favoriteIds: Set<String> = emptySet(),
    togglingFavoriteListingIds: Set<String> = emptySet(),
    favoriteBannerError: String? = null,
    isFavoriteNetworkError: Boolean = false,
    canRetryFavorite: Boolean = false,
    isFavoriteRetrying: Boolean = false,
    onToggleFavorite: (String) -> Unit = {},
    onRetryFavorite: () -> Unit = {}
) {
    val focusManager = LocalFocusManager.current
    var isFiltersSheetVisible by rememberSaveable { mutableStateOf(false) }

    val sheetFilterCount = remember(
        uiState.minPriceInput,
        uiState.maxPriceInput,
        uiState.selectedPropertyType,
        uiState.selectedAmenities
    ) {
        var count = 0
        if (uiState.minPriceInput.isNotBlank() || uiState.maxPriceInput.isNotBlank()) {
            count += 1
        }
        if (uiState.selectedPropertyType != null) {
            count += 1
        }
        count + uiState.selectedAmenities.size
    }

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
                ExploreHeader()
            }

            item(key = "search_form", contentType = "search_form") {
                ExploreSearchCard(
                    uiState = uiState,
                    sheetFilterCount = sheetFilterCount,
                    onQueryChange = onQueryChange,
                    onCheckInChange = onCheckInChange,
                    onCheckOutChange = onCheckOutChange,
                    onGuestsChange = onGuestsChange,
                    onApplySearch = {
                        focusManager.clearFocus()
                        onApplySearch()
                    },
                    onOpenFilters = {
                        focusManager.clearFocus()
                        isFiltersSheetVisible = true
                    }
                )
            }

            item(key = "controls_bar", contentType = "controls_bar") {
                ExploreResultsControlsBar(
                    uiState = uiState,
                    onSortSelect = { sort ->
                        focusManager.clearFocus()
                        onSortSelect(sort)
                    },
                    onClearFilters = {
                        focusManager.clearFocus()
                        onClearFilters()
                    }
                )
            }

            uiState.bannerError?.let { error ->
                item(key = "error_banner", contentType = "error_banner") {
                    ExploreErrorBanner(
                        message = error,
                        isNetworkError = uiState.isNetworkError,
                        showRetry = uiState.canRetry,
                        isRetrying = uiState.isLoading,
                        onRetry = onRetry
                    )
                }
            }

            val showFavoriteBanner = favoriteBannerError != null &&
                favoriteBannerError != uiState.bannerError &&
                !(isFavoriteNetworkError && uiState.isNetworkError && uiState.bannerError != null)
            if (showFavoriteBanner) {
                item(key = "favorite_error_banner", contentType = "error_banner") {
                    ExploreErrorBanner(
                        message = favoriteBannerError,
                        isNetworkError = isFavoriteNetworkError,
                        showRetry = canRetryFavorite,
                        isRetrying = isFavoriteRetrying,
                        onRetry = onRetryFavorite
                    )
                }
            }

            if (uiState.isLoading && uiState.listings.isEmpty()) {
                item(key = "loading", contentType = "loading") {
                    ExploreLoadingCard()
                }
            } else if (
                uiState.hasLoaded &&
                !uiState.isLoading &&
                uiState.listings.isEmpty() &&
                uiState.bannerError == null &&
                uiState.validationError == null
            ) {
                item(key = "empty", contentType = "empty") {
                    ExploreEmptyCard(
                        canClearFilters = uiState.canClearFilters,
                        onClearFilters = {
                            focusManager.clearFocus()
                            onClearFilters()
                        }
                    )
                }
            } else {
                items(
                    items = uiState.listings,
                    key = { it.id },
                    contentType = { "listing" }
                ) { listing ->
                    ExploreListingCard(
                        listing = listing,
                        coverUrl = resolveCoverUrl(listing),
                        isFavorited = listing.id in favoriteIds,
                        isTogglingFavorite = listing.id in togglingFavoriteListingIds,
                        onToggleFavorite = { onToggleFavorite(listing.id) },
                        onClick = { onSelectListing(listing) }
                    )
                }
            }

            item(key = "local_api_status", contentType = "footer") {
                ExploreCard {
                    OutlinedButton(
                        onClick = onOpenHealthStatus,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                    ) {
                        Text(text = stringResource(R.string.auth_action_local_api_status))
                    }
                }
            }
        }
    }

    if (isFiltersSheetVisible) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { isFiltersSheetVisible = false },
            sheetState = sheetState,
            containerColor = MaterialTheme.colorScheme.surface
        ) {
            ExploreFiltersSheetContent(
                uiState = uiState,
                onMinPriceChange = onMinPriceChange,
                onMaxPriceChange = onMaxPriceChange,
                onPropertyTypeSelect = onPropertyTypeSelect,
                onToggleAmenity = onToggleAmenity,
                onClearFilters = {
                    focusManager.clearFocus()
                    isFiltersSheetVisible = false
                    onClearFilters()
                },
                onApplyFilters = {
                    focusManager.clearFocus()
                    isFiltersSheetVisible = false
                    onApplySearch()
                }
            )
        }
    }
}

@Composable
private fun ExploreHeader() {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            text = stringResource(R.string.explore_heading),
            style = MaterialTheme.typography.headlineMedium,
            color = MaterialTheme.colorScheme.onBackground
        )
        Text(
            text = stringResource(R.string.explore_subtitle),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun ExploreSearchCard(
    uiState: ExploreUiState,
    sheetFilterCount: Int,
    onQueryChange: (String) -> Unit,
    onCheckInChange: (String) -> Unit,
    onCheckOutChange: (String) -> Unit,
    onGuestsChange: (Int?) -> Unit,
    onApplySearch: () -> Unit,
    onOpenFilters: () -> Unit
) {
    ExploreCard {
        OutlinedTextField(
            value = uiState.queryText,
            onValueChange = onQueryChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !uiState.isLoading,
            singleLine = true,
            label = {
                Text(
                    text = stringResource(R.string.explore_label_query),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            },
            placeholder = {
                Text(
                    text = stringResource(R.string.explore_placeholder_query),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            },
            leadingIcon = {
                Icon(
                    imageVector = Icons.Outlined.Search,
                    contentDescription = null
                )
            },
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Words,
                imeAction = ImeAction.Search
            ),
            keyboardActions = KeyboardActions(
                onSearch = { onApplySearch() }
            )
        )

        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedTextField(
                    value = uiState.checkInInput,
                    onValueChange = onCheckInChange,
                    modifier = Modifier.weight(1f),
                    enabled = !uiState.isLoading,
                    singleLine = true,
                    label = {
                        Text(
                            text = stringResource(R.string.explore_label_check_in),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    },
                    placeholder = {
                        Text(
                            text = stringResource(R.string.explore_placeholder_date),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Ascii,
                        autoCorrectEnabled = false,
                        imeAction = ImeAction.Next
                    )
                )

                OutlinedTextField(
                    value = uiState.checkOutInput,
                    onValueChange = onCheckOutChange,
                    modifier = Modifier.weight(1f),
                    enabled = !uiState.isLoading,
                    singleLine = true,
                    label = {
                        Text(
                            text = stringResource(R.string.explore_label_check_out),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    },
                    placeholder = {
                        Text(
                            text = stringResource(R.string.explore_placeholder_date),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Ascii,
                        autoCorrectEnabled = false,
                        imeAction = ImeAction.Done
                    ),
                    keyboardActions = KeyboardActions(
                        onDone = { onApplySearch() }
                    )
                )
            }

            Text(
                text = stringResource(R.string.explore_helper_dates),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        ExploreGuestsStepperRow(
            guestsCount = uiState.guestsCount,
            enabled = !uiState.isLoading,
            onGuestsChange = onGuestsChange
        )

        uiState.validationError?.let { validationMessage ->
            ExploreValidationErrorBanner(message = validationMessage)
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Button(
                onClick = onApplySearch,
                enabled = !uiState.isLoading,
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = 48.dp)
            ) {
                if (uiState.isLoading) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                }
                Text(
                    text = stringResource(
                        if (uiState.isLoading) R.string.explore_action_searching else R.string.explore_action_search
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            val filtersLabel = if (sheetFilterCount > 0) {
                stringResource(R.string.explore_action_filters_count, sheetFilterCount)
            } else {
                stringResource(R.string.explore_action_filters)
            }

            OutlinedButton(
                onClick = onOpenFilters,
                enabled = !uiState.isLoading,
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text(
                    text = filtersLabel,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun ExploreGuestsStepperRow(guestsCount: Int?, enabled: Boolean, onGuestsChange: (Int?) -> Unit) {
    val decreaseDesc = stringResource(R.string.explore_content_desc_decrease_guests)
    val increaseDesc = stringResource(R.string.explore_content_desc_increase_guests)
    val summaryText = if (guestsCount == null) {
        stringResource(R.string.explore_guests_any_summary)
    } else {
        pluralStringResource(R.plurals.explore_guests_selected, guestsCount, guestsCount)
    }
    val valueText = guestsCount?.toString() ?: stringResource(R.string.explore_guests_any)

    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .padding(end = 12.dp)
                .semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(
                text = stringResource(R.string.explore_label_guests),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = summaryText,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedButton(
                onClick = {
                    if (guestsCount != null) {
                        val next = if (guestsCount <= MIN_SEARCH_GUESTS) null else guestsCount - 1
                        onGuestsChange(next)
                    }
                },
                enabled = enabled && guestsCount != null,
                contentPadding = PaddingValues(0.dp),
                modifier = Modifier
                    .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                    .semantics { contentDescription = decreaseDesc }
            ) {
                Text(text = stringResource(R.string.listing_editor_stepper_minus))
            }

            Text(
                text = valueText,
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface,
                textAlign = TextAlign.Center,
                modifier = Modifier.defaultMinSize(minWidth = 36.dp)
            )

            OutlinedButton(
                onClick = {
                    val next = if (guestsCount == null) {
                        MIN_SEARCH_GUESTS
                    } else {
                        (guestsCount + 1).coerceAtMost(MAX_SEARCH_GUESTS)
                    }
                    onGuestsChange(next)
                },
                enabled = enabled && (guestsCount ?: 0) < MAX_SEARCH_GUESTS,
                contentPadding = PaddingValues(0.dp),
                modifier = Modifier
                    .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                    .semantics { contentDescription = increaseDesc }
            ) {
                Text(text = stringResource(R.string.listing_editor_stepper_plus))
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ExploreResultsControlsBar(
    uiState: ExploreUiState,
    onSortSelect: (PublicListingSort) -> Unit,
    onClearFilters: () -> Unit
) {
    var isSortMenuExpanded by remember { mutableStateOf(false) }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (uiState.hasLoaded) {
                val resultsText = if (uiState.isLoading) {
                    stringResource(R.string.explore_updating)
                } else {
                    pluralStringResource(
                        id = R.plurals.explore_results_count,
                        count = uiState.listings.size,
                        uiState.listings.size
                    )
                }
                Text(
                    text = resultsText,
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onBackground,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.align(Alignment.CenterVertically)
                )
            }

            Box(modifier = Modifier.align(Alignment.CenterVertically)) {
                val currentSortLabel = stringResource(publicListingSortLabelRes(uiState.sort))
                OutlinedButton(
                    onClick = { isSortMenuExpanded = true },
                    enabled = !uiState.isLoading,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text(
                        text = stringResource(R.string.explore_sort_label, currentSortLabel),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Icon(
                        imageVector = Icons.Filled.ArrowDropDown,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                }

                DropdownMenu(
                    expanded = isSortMenuExpanded,
                    onDismissRequest = { isSortMenuExpanded = false }
                ) {
                    PublicListingSort.entries.forEach { option ->
                        val isSelected = option == uiState.sort
                        DropdownMenuItem(
                            text = {
                                Text(
                                    text = stringResource(publicListingSortLabelRes(option)),
                                    style = if (isSelected) {
                                        MaterialTheme.typography.labelLarge
                                    } else {
                                        MaterialTheme.typography.bodyMedium
                                    },
                                    color = if (isSelected) {
                                        MaterialTheme.colorScheme.primary
                                    } else {
                                        MaterialTheme.colorScheme.onSurface
                                    }
                                )
                            },
                            leadingIcon = if (isSelected) {
                                {
                                    Icon(
                                        imageVector = Icons.Filled.Check,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            } else {
                                null
                            },
                            onClick = {
                                isSortMenuExpanded = false
                                onSortSelect(option)
                            }
                        )
                    }
                }
            }

            if (uiState.canClearFilters) {
                TextButton(
                    onClick = onClearFilters,
                    enabled = !uiState.isLoading,
                    modifier = Modifier
                        .align(Alignment.CenterVertically)
                        .heightIn(min = 48.dp)
                ) {
                    Text(
                        text = stringResource(R.string.explore_action_clear_filters),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ExploreFiltersSheetContent(
    uiState: ExploreUiState,
    onMinPriceChange: (String) -> Unit,
    onMaxPriceChange: (String) -> Unit,
    onPropertyTypeSelect: (PropertyType?) -> Unit,
    onToggleAmenity: (ListingAmenity) -> Unit,
    onClearFilters: () -> Unit,
    onApplyFilters: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .imePadding()
            .navigationBarsPadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = stringResource(R.string.explore_filters_sheet_title),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = stringResource(R.string.explore_filters_price_heading),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedTextField(
                    value = uiState.minPriceInput,
                    onValueChange = onMinPriceChange,
                    modifier = Modifier.weight(1f),
                    enabled = !uiState.isLoading,
                    singleLine = true,
                    label = {
                        Text(
                            text = stringResource(R.string.explore_label_min_price),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    },
                    placeholder = {
                        Text(text = stringResource(R.string.explore_placeholder_min_price))
                    },
                    prefix = {
                        Text(text = stringResource(R.string.listing_editor_currency_prefix))
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Decimal,
                        imeAction = ImeAction.Next
                    )
                )

                OutlinedTextField(
                    value = uiState.maxPriceInput,
                    onValueChange = onMaxPriceChange,
                    modifier = Modifier.weight(1f),
                    enabled = !uiState.isLoading,
                    singleLine = true,
                    label = {
                        Text(
                            text = stringResource(R.string.explore_label_max_price),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    },
                    placeholder = {
                        Text(text = stringResource(R.string.explore_placeholder_max_price))
                    },
                    prefix = {
                        Text(text = stringResource(R.string.listing_editor_currency_prefix))
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Decimal,
                        imeAction = ImeAction.Done
                    ),
                    keyboardActions = KeyboardActions(
                        onDone = { onApplyFilters() }
                    )
                )
            }
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = stringResource(R.string.explore_filters_property_type_heading),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface
            )

            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                val isAnySelected = uiState.selectedPropertyType == null
                FilterChip(
                    selected = isAnySelected,
                    onClick = { onPropertyTypeSelect(null) },
                    enabled = !uiState.isLoading,
                    leadingIcon = if (isAnySelected) {
                        {
                            Icon(
                                imageVector = Icons.Filled.Check,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    } else {
                        null
                    },
                    label = {
                        Text(text = stringResource(R.string.explore_filters_property_type_any))
                    },
                    modifier = Modifier.heightIn(min = 48.dp)
                )

                PropertyType.entries.forEach { propertyType ->
                    val isSelected = uiState.selectedPropertyType == propertyType
                    FilterChip(
                        selected = isSelected,
                        onClick = {
                            onPropertyTypeSelect(if (isSelected) null else propertyType)
                        },
                        enabled = !uiState.isLoading,
                        leadingIcon = if (isSelected) {
                            {
                                Icon(
                                    imageVector = Icons.Filled.Check,
                                    contentDescription = null,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        } else {
                            null
                        },
                        label = {
                            Text(text = stringResource(explorePropertyTypeLabelRes(propertyType)))
                        },
                        modifier = Modifier.heightIn(min = 48.dp)
                    )
                }
            }
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = stringResource(R.string.explore_filters_amenities_heading),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface
            )

            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                ListingAmenity.entries.forEach { amenity ->
                    val isSelected = amenity in uiState.selectedAmenities
                    FilterChip(
                        selected = isSelected,
                        onClick = { onToggleAmenity(amenity) },
                        enabled = !uiState.isLoading,
                        leadingIcon = if (isSelected) {
                            {
                                Icon(
                                    imageVector = Icons.Filled.Check,
                                    contentDescription = null,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        } else {
                            null
                        },
                        label = {
                            Text(text = stringResource(exploreAmenityLabelRes(amenity)))
                        },
                        modifier = Modifier.heightIn(min = 48.dp)
                    )
                }
            }
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            OutlinedButton(
                onClick = onClearFilters,
                enabled = !uiState.isLoading && uiState.canClearFilters,
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = 48.dp)
            ) {
                Text(
                    text = stringResource(R.string.explore_action_clear_filters),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Button(
                onClick = onApplyFilters,
                enabled = !uiState.isLoading,
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = 48.dp)
            ) {
                Text(
                    text = stringResource(R.string.explore_action_apply_filters),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun ExploreValidationErrorBanner(message: String) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp)
                .semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = stringResource(R.string.explore_validation_title),
                style = MaterialTheme.typography.labelLarge
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium
            )
        }
    }
}

@Composable
private fun ExploreErrorBanner(
    message: String,
    isNetworkError: Boolean,
    showRetry: Boolean,
    isRetrying: Boolean,
    onRetry: () -> Unit
) {
    val titleRes = if (isNetworkError) {
        R.string.auth_banner_network_title
    } else {
        R.string.auth_banner_error_title
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Column(
                modifier = Modifier.semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = stringResource(titleRes),
                    style = MaterialTheme.typography.labelLarge
                )
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium
                )
            }

            if (showRetry) {
                val borderColor = if (isRetrying) {
                    MaterialTheme.colorScheme.outline
                } else {
                    MaterialTheme.colorScheme.onErrorContainer
                }
                OutlinedButton(
                    onClick = onRetry,
                    enabled = !isRetrying,
                    border = BorderStroke(1.dp, borderColor),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = MaterialTheme.colorScheme.onErrorContainer
                    ),
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text(
                        text = stringResource(
                            if (isRetrying) R.string.auth_action_retrying else R.string.auth_action_retry
                        )
                    )
                }
            }
        }
    }
}

@Composable
private fun ExploreLoadingCard() {
    ExploreCard {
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
                text = stringResource(R.string.explore_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun ExploreEmptyCard(canClearFilters: Boolean, onClearFilters: () -> Unit) {
    val titleRes = if (canClearFilters) {
        R.string.explore_empty_filtered_title
    } else {
        R.string.explore_empty_default_title
    }
    val descriptionRes = if (canClearFilters) {
        R.string.explore_empty_filtered_description
    } else {
        R.string.explore_empty_default_description
    }

    ExploreCard {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                text = stringResource(titleRes),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = stringResource(descriptionRes),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        if (canClearFilters) {
            Button(
                onClick = onClearFilters,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
            ) {
                Text(text = stringResource(R.string.explore_action_clear_filters))
            }
        }
    }
}

@Composable
private fun ExploreListingCard(
    listing: PublicListingSummary,
    coverUrl: String?,
    isFavorited: Boolean,
    isTogglingFavorite: Boolean,
    onToggleFavorite: () -> Unit,
    onClick: () -> Unit
) {
    val guestsText = pluralStringResource(
        id = R.plurals.host_listings_guests_count,
        count = listing.maxGuests,
        listing.maxGuests
    )
    val bedroomsText = pluralStringResource(
        id = R.plurals.host_listings_bedrooms_count,
        count = listing.bedrooms,
        listing.bedrooms
    )
    val bedsText = pluralStringResource(
        id = R.plurals.explore_beds_count,
        count = listing.beds,
        listing.beds
    )
    val capacitySummary = stringResource(
        R.string.explore_capacity_summary,
        guestsText,
        bedroomsText,
        bedsText
    )
    val formattedRating = remember(listing.avgRating) {
        listing.avgRating?.let { String.format(Locale.US, "%.1f", it) }
    }
    val ratingText = if (formattedRating != null && listing.reviewCount > 0) {
        stringResource(R.string.explore_rating_with_count, formattedRating, listing.reviewCount)
    } else {
        stringResource(R.string.explore_rating_new)
    }
    val nightlyRateText = remember(listing.nightlyPriceCents) {
        formatNightlyRate(listing.nightlyPriceCents)
    }

    // Keep the heart toggle as a sibling overlay so TalkBack and taps avoid nested clickables.
    Box(modifier = Modifier.fillMaxWidth()) {
        Card(
            onClick = onClick,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp),
            shape = MaterialTheme.shapes.medium,
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                ExploreListingCover(
                    title = listing.title,
                    coverUrl = coverUrl
                )

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .semantics(mergeDescendants = true) {},
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Surface(
                            shape = MaterialTheme.shapes.small,
                            color = MaterialTheme.colorScheme.secondaryContainer,
                            contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                        ) {
                            Text(
                                text = stringResource(explorePropertyTypeLabelRes(listing.propertyType)),
                                style = MaterialTheme.typography.labelMedium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                            )
                        }

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Star,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = ratingText,
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }

                    Text(
                        text = listing.title,
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )

                    Text(
                        text = stringResource(R.string.explore_listing_location, listing.neighborhood, listing.city),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )

                    Text(
                        text = capacitySummary,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = nightlyRateText,
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )

                        if (listing.minNights > 1) {
                            Text(
                                text = pluralStringResource(
                                    id = R.plurals.explore_min_nights_badge,
                                    count = listing.minNights,
                                    listing.minNights
                                ),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }

        FavoriteHeartButton(
            isFavorited = isFavorited,
            isToggling = isTogglingFavorite,
            onToggle = onToggleFavorite,
            style = FavoriteHeartButtonStyle.ICON_ONLY,
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(24.dp)
        )
    }
}

@Composable
private fun ExploreListingCover(title: String, coverUrl: String?) {
    val coverDescription = stringResource(R.string.explore_content_desc_cover, title)
    var imageState by remember(coverUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(188.dp)
            .clip(MaterialTheme.shapes.small)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(1.dp, MaterialTheme.colorScheme.outline, MaterialTheme.shapes.small)
            .semantics { contentDescription = coverDescription },
        contentAlignment = Alignment.Center
    ) {
        if (coverUrl == null || imageState !is AsyncImagePainter.State.Success) {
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
                    text = stringResource(R.string.explore_no_photo_placeholder),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        if (coverUrl != null) {
            AsyncImage(
                model = coverUrl,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onState = { imageState = it },
                modifier = Modifier.fillMaxSize()
            )
        }

        if (coverUrl != null && imageState is AsyncImagePainter.State.Loading) {
            CircularProgressIndicator(
                modifier = Modifier.size(24.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@Composable
private fun ExploreCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            content = content
        )
    }
}

@StringRes
private fun publicListingSortLabelRes(sort: PublicListingSort): Int = when (sort) {
    PublicListingSort.NEWEST -> R.string.explore_sort_newest
    PublicListingSort.PRICE_ASC -> R.string.explore_sort_price_asc
    PublicListingSort.PRICE_DESC -> R.string.explore_sort_price_desc
    PublicListingSort.RATING_DESC -> R.string.explore_sort_rating_desc
}

@StringRes
private fun explorePropertyTypeLabelRes(type: PropertyType): Int = when (type) {
    PropertyType.APARTMENT -> R.string.listing_property_type_apartment
    PropertyType.HOUSE -> R.string.listing_property_type_house
    PropertyType.VILLA -> R.string.listing_property_type_villa
    PropertyType.STUDIO -> R.string.listing_property_type_studio
    PropertyType.PRIVATE_ROOM -> R.string.listing_property_type_private_room
}

@StringRes
private fun exploreAmenityLabelRes(amenity: ListingAmenity): Int = when (amenity) {
    ListingAmenity.WIFI -> R.string.listing_amenity_wifi
    ListingAmenity.KITCHEN -> R.string.listing_amenity_kitchen
    ListingAmenity.AC -> R.string.listing_amenity_ac
    ListingAmenity.WASHER -> R.string.listing_amenity_washer
    ListingAmenity.PARKING -> R.string.listing_amenity_parking
    ListingAmenity.POOL -> R.string.listing_amenity_pool
    ListingAmenity.WORKSPACE -> R.string.listing_amenity_workspace
    ListingAmenity.TV -> R.string.listing_amenity_tv
    ListingAmenity.PET_FRIENDLY -> R.string.listing_amenity_pet_friendly
    ListingAmenity.SELF_CHECKIN -> R.string.listing_amenity_self_checkin
}

private fun sampleExploreListings(): List<PublicListingSummary> = listOf(
    PublicListingSummary(
        id = "lst-1",
        hostId = "usr-host-1",
        title = "Sunlit Loft Near South Congress",
        description = "Bright apartment close to neighborhood coffee shops and trails.",
        propertyType = PropertyType.APARTMENT,
        city = "Austin",
        neighborhood = "South Congress",
        houseRules = "Quiet hours after 10 PM.",
        maxGuests = 4,
        bedrooms = 2,
        beds = 2,
        bathrooms = 1.5,
        amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN, ListingAmenity.AC),
        nightlyPriceCents = 14_500L,
        cleaningFeeCents = 3_500L,
        minNights = 2,
        cancellationPolicy = CancellationPolicy.MODERATE,
        status = ListingStatus.PUBLISHED,
        avgRating = 4.8,
        reviewCount = 12,
        photos = listOf(
            ListingPhoto(
                id = "ph-1",
                listingId = "lst-1",
                url = "/uploads/listings/sample-1.jpg",
                sortOrder = 0,
                createdAt = "2026-12-29T12:00:00.000Z"
            )
        ),
        createdAt = "2026-12-29T12:00:00.000Z",
        updatedAt = "2026-12-29T12:30:00.000Z"
    ),
    PublicListingSummary(
        id = "lst-2",
        hostId = "usr-host-2",
        title = "Quiet Garden Studio",
        description = "Private courtyard studio ideal for solo work trips.",
        propertyType = PropertyType.STUDIO,
        city = "Portland",
        neighborhood = "Hawthorne",
        houseRules = null,
        maxGuests = 2,
        bedrooms = 0,
        beds = 1,
        bathrooms = 1.0,
        amenities = listOf(ListingAmenity.WIFI, ListingAmenity.WORKSPACE),
        nightlyPriceCents = 9_500L,
        cleaningFeeCents = 0L,
        minNights = 1,
        cancellationPolicy = CancellationPolicy.FLEXIBLE,
        status = ListingStatus.PUBLISHED,
        avgRating = null,
        reviewCount = 0,
        photos = emptyList(),
        createdAt = "2026-12-28T10:00:00.000Z",
        updatedAt = "2026-12-28T10:00:00.000Z"
    )
)

@Preview(showBackground = true)
@Composable
private fun ExploreScreenLightPreview() {
    MiniAirbnbTheme {
        ExploreScreen(
            uiState = ExploreUiState(
                queryText = "Austin",
                checkInInput = "2027-02-10",
                checkOutInput = "2027-02-13",
                guestsCount = 2,
                selectedAmenities = setOf(ListingAmenity.WIFI),
                listings = sampleExploreListings(),
                hasLoaded = true
            ),
            resolveCoverUrl = { null },
            onQueryChange = {},
            onCheckInChange = {},
            onCheckOutChange = {},
            onGuestsChange = {},
            onMinPriceChange = {},
            onMaxPriceChange = {},
            onPropertyTypeSelect = {},
            onToggleAmenity = {},
            onSortSelect = {},
            onApplySearch = {},
            onClearFilters = {},
            onRetry = {},
            onSelectListing = {},
            onOpenHealthStatus = {},
            favoriteIds = setOf("lst-1")
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun ExploreScreenDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        ExploreScreen(
            uiState = ExploreUiState(
                queryText = "Seattle",
                bannerError = SearchViewModel.NETWORK_ERROR_MESSAGE,
                isNetworkError = true,
                canRetry = true,
                hasLoaded = false
            ),
            resolveCoverUrl = { null },
            onQueryChange = {},
            onCheckInChange = {},
            onCheckOutChange = {},
            onGuestsChange = {},
            onMinPriceChange = {},
            onMaxPriceChange = {},
            onPropertyTypeSelect = {},
            onToggleAmenity = {},
            onSortSelect = {},
            onApplySearch = {},
            onClearFilters = {},
            onRetry = {},
            onSelectListing = {},
            onOpenHealthStatus = {},
            favoriteIds = setOf("lst-1")
        )
    }
}
