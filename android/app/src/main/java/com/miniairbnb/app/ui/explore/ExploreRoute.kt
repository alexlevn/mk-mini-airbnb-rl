package com.miniairbnb.app.ui.explore

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.miniairbnb.app.R
import com.miniairbnb.app.data.ExploreRepository
import com.miniairbnb.app.domain.PublicListingSummary
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.domain.formatNightlyRate
import java.util.UUID

@Composable
fun ExploreRoute(
    userId: String,
    viewModel: SearchViewModel,
    exploreRepository: ExploreRepository,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier,
    detailContent: (
        @Composable (
            detailKey: String,
            listingId: String,
            exploreRepository: ExploreRepository,
            initialCheckIn: String?,
            initialCheckOut: String?,
            initialGuests: Int?,
            onNavigateBack: () -> Unit
        ) -> Unit
    )? = null
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    var hasRequestedInitialLoad by rememberSaveable(userId) { mutableStateOf(false) }
    var detailSessionKey by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedListingId by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedListingTitle by rememberSaveable(userId) { mutableStateOf("") }
    var selectedCheckIn by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedCheckOut by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedGuests by rememberSaveable(userId) { mutableStateOf<Int?>(null) }

    // Fetch once per signed-in user so configuration changes keep active filters, errors, and retry state intact.
    LaunchedEffect(userId) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadInitialIfNeeded()
        }
    }

    val clearSelection = {
        detailSessionKey = null
        selectedListingId = null
        selectedListingTitle = ""
        selectedCheckIn = null
        selectedCheckOut = null
        selectedGuests = null
    }

    val activeDetailKey = detailSessionKey
    val activeListingId = selectedListingId
    BackHandler(enabled = activeDetailKey != null && activeListingId != null) {
        clearSelection()
    }

    if (activeDetailKey != null && activeListingId != null) {
        if (detailContent != null) {
            detailContent(
                activeDetailKey,
                activeListingId,
                exploreRepository,
                selectedCheckIn,
                selectedCheckOut,
                selectedGuests,
                clearSelection
            )
        } else {
            val selectedListing = uiState.listings.firstOrNull { it.id == activeListingId }
            val resolvedTitle = selectedListing?.title ?: selectedListingTitle
            // Replace this temporary summary view with ListingDetailRoute using the same session key and context.
            ExploreListingDetailSummaryView(
                listing = selectedListing,
                fallbackTitle = resolvedTitle,
                initialCheckIn = selectedCheckIn,
                initialCheckOut = selectedCheckOut,
                initialGuests = selectedGuests,
                onNavigateBack = clearSelection,
                modifier = modifier
            )
        }
    } else {
        ExploreScreen(
            uiState = uiState,
            resolveCoverUrl = viewModel::resolveCoverUrl,
            onQueryChange = viewModel::onQueryChanged,
            onCheckInChange = viewModel::onCheckInChanged,
            onCheckOutChange = viewModel::onCheckOutChanged,
            onGuestsChange = viewModel::onGuestsChanged,
            onMinPriceChange = viewModel::onMinPriceChanged,
            onMaxPriceChange = viewModel::onMaxPriceChanged,
            onPropertyTypeSelect = viewModel::onPropertyTypeSelected,
            onToggleAmenity = viewModel::toggleAmenity,
            onSortSelect = { sort ->
                viewModel.onSortSelected(sort)
                viewModel.applySearch()
            },
            onApplySearch = viewModel::applySearch,
            onClearFilters = viewModel::clearFilters,
            onRetry = viewModel::retryLastAction,
            onSelectListing = { listing ->
                val applied = uiState.appliedQuery
                selectedListingId = listing.id
                selectedListingTitle = listing.title
                selectedCheckIn = applied.checkIn
                selectedCheckOut = applied.checkOut
                selectedGuests = applied.guests
                // Use a fresh UUID so reopening a stay never collides with a previous detail ViewModel instance.
                detailSessionKey = "$userId:detail:${listing.id}:${UUID.randomUUID()}"
            },
            onOpenHealthStatus = onOpenHealthStatus,
            modifier = modifier
        )
    }
}

@Composable
private fun ExploreListingDetailSummaryView(
    listing: PublicListingSummary?,
    fallbackTitle: String,
    initialCheckIn: String?,
    initialCheckOut: String?,
    initialGuests: Int?,
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier
) {
    val heading = listing?.title?.ifBlank { null }
        ?: fallbackTitle.ifBlank { null }
        ?: stringResource(R.string.explore_detail_fallback_title)

    Box(
        modifier = modifier.fillMaxSize(),
        contentAlignment = Alignment.TopCenter
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .widthIn(max = 600.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            TextButton(
                onClick = onNavigateBack,
                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 8.dp),
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text(text = stringResource(R.string.explore_detail_action_back))
            }

            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Text(
                        text = heading,
                        style = MaterialTheme.typography.headlineMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )

                    if (listing != null) {
                        val nightlyRateText = remember(listing.nightlyPriceCents) {
                            formatNightlyRate(listing.nightlyPriceCents)
                        }
                        Text(
                            text = stringResource(
                                R.string.explore_listing_location,
                                listing.neighborhood,
                                listing.city
                            ),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text(
                            text = nightlyRateText,
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }

                    if (!initialCheckIn.isNullOrBlank() && !initialCheckOut.isNullOrBlank()) {
                        val checkInLabel = remember(initialCheckIn) {
                            formatIsoDate(initialCheckIn) ?: initialCheckIn
                        }
                        val checkOutLabel = remember(initialCheckOut) {
                            formatIsoDate(initialCheckOut) ?: initialCheckOut
                        }
                        Text(
                            text = stringResource(
                                R.string.explore_detail_selected_dates,
                                checkInLabel,
                                checkOutLabel
                            ),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }

                    if (initialGuests != null) {
                        val guestsLabel = pluralStringResource(
                            id = R.plurals.explore_guests_selected,
                            count = initialGuests,
                            initialGuests
                        )
                        Text(
                            text = stringResource(R.string.explore_detail_selected_guests, guestsLabel),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }

                    Text(
                        text = stringResource(R.string.explore_detail_summary_hint),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
    }
}
