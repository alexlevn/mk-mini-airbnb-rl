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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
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
import com.miniairbnb.app.domain.CALENDAR_WEEKDAY_LABELS
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingQuote
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.MAX_GUEST_NOTE_LENGTH
import com.miniairbnb.app.domain.MAX_SEARCH_GUESTS
import com.miniairbnb.app.domain.MIN_SEARCH_GUESTS
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicCalendarDay
import com.miniairbnb.app.domain.PublicListingDetail
import com.miniairbnb.app.domain.PublicListingHost
import com.miniairbnb.app.domain.QuoteReasonCode
import com.miniairbnb.app.domain.QuoteValidationReason
import com.miniairbnb.app.domain.calendarDayNumber
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.domain.formatNightlyRate
import com.miniairbnb.app.domain.formatUsdCents
import com.miniairbnb.app.domain.shiftCalendarMonth
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import com.miniairbnb.app.ui.trips.BookingRequestUiState
import java.util.Locale

@Composable
fun ListingDetailScreen(
    uiState: ListingDetailUiState,
    bookingUiState: BookingRequestUiState,
    currentUserId: String,
    resolvePhotoUrl: (String?) -> String?,
    resolveHostAvatarUrl: () -> String?,
    onNavigateBack: () -> Unit,
    onPreviousMonth: () -> Unit,
    onNextMonth: () -> Unit,
    onRetryDetail: () -> Unit,
    onCheckInChange: (String) -> Unit,
    onCheckOutChange: (String) -> Unit,
    onGuestsChange: (Int) -> Unit,
    onCheckPrice: () -> Unit,
    onRetryQuote: () -> Unit,
    onGuestNoteChange: (String) -> Unit,
    onRequestBooking: () -> Unit,
    onRetryBooking: () -> Unit,
    modifier: Modifier = Modifier,
    isOpeningConversation: Boolean = false,
    messageHostError: String? = null,
    isMessageHostNetworkError: Boolean = false,
    canRetryMessageHost: Boolean = false,
    onMessageHost: () -> Unit = {},
    headerAction: @Composable () -> Unit = {},
    headerBanner: @Composable () -> Unit = {},
    reviewsSection: @Composable () -> Unit = {}
) {
    val focusManager = LocalFocusManager.current
    val listing = uiState.listing
    val sortedPhotos = remember(listing?.photos) { listing?.sortedPhotos.orEmpty() }
    val monthHeading = remember(uiState.currentMonth) { uiState.monthHeading }
    val canGoToPreviousMonth = remember(uiState.currentMonth) {
        shiftCalendarMonth(uiState.currentMonth, deltaMonths = -1L) != null
    }
    val canGoToNextMonth = remember(uiState.currentMonth) {
        shiftCalendarMonth(uiState.currentMonth, deltaMonths = 1L) != null
    }
    val calendarWeeks = remember(uiState.currentMonth, uiState.unavailableDates, uiState.hasLoadedDetail) {
        uiState.calendarGridCells.chunked(7)
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .imePadding(),
        contentAlignment = Alignment.TopCenter
    ) {
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .widthIn(max = 600.dp),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            item(key = "top_bar", contentType = "top_bar") {
                ListingDetailTopBar(
                    onNavigateBack = onNavigateBack,
                    headerAction = headerAction,
                    headerBanner = headerBanner
                )
            }

            if (uiState.isNotFound) {
                item(key = "not_found", contentType = "not_found") {
                    ListingDetailNotFoundCard(
                        message = uiState.detailError
                            ?: uiState.quoteError
                            ?: stringResource(R.string.listing_detail_not_found_fallback),
                        onNavigateBack = onNavigateBack
                    )
                }
            } else if (listing != null) {
                item(key = "photo_gallery", contentType = "photo_gallery") {
                    ListingPhotoGalleryCard(
                        listingTitle = listing.title,
                        photos = sortedPhotos,
                        resolvePhotoUrl = resolvePhotoUrl
                    )
                }

                item(key = "summary", contentType = "summary") {
                    ListingSummaryCard(listing = listing)
                }

                item(key = "host", contentType = "host") {
                    ListingHostCard(
                        host = listing.host,
                        avatarUrl = resolveHostAvatarUrl(),
                        showMessageHost = currentUserId != listing.host.id,
                        isOpeningConversation = isOpeningConversation,
                        isMessageHostDisabled = bookingUiState.isSubmitting,
                        messageHostError = messageHostError,
                        isMessageHostNetworkError = isMessageHostNetworkError,
                        canRetryMessageHost = canRetryMessageHost,
                        onMessageHost = {
                            focusManager.clearFocus()
                            onMessageHost()
                        }
                    )
                }

                item(key = "details", contentType = "details") {
                    ListingDetailsCard(listing = listing)
                }

                item(key = "calendar", contentType = "calendar") {
                    PublicAvailabilityCalendarCard(
                        monthHeading = monthHeading,
                        canGoToPreviousMonth = canGoToPreviousMonth,
                        canGoToNextMonth = canGoToNextMonth,
                        weeks = calendarWeeks,
                        isLoadingMonth = uiState.isLoadingMonth,
                        detailError = uiState.detailError,
                        isDetailNetworkError = uiState.isDetailNetworkError,
                        canRetryDetail = uiState.canRetryDetail,
                        onPreviousMonth = onPreviousMonth,
                        onNextMonth = onNextMonth,
                        onRetryDetail = onRetryDetail
                    )
                }

                item(key = "quote", contentType = "quote") {
                    ListingPriceCalculatorCard(
                        listing = listing,
                        currentUserId = currentUserId,
                        checkInInput = uiState.checkInInput,
                        checkOutInput = uiState.checkOutInput,
                        guestsCount = uiState.guestsCount,
                        quote = uiState.quote,
                        isLoadingQuote = uiState.isLoadingQuote,
                        quoteValidationError = uiState.quoteValidationError,
                        quoteError = uiState.quoteError,
                        isQuoteNetworkError = uiState.isQuoteNetworkError,
                        canRetryQuote = uiState.canRetryQuote,
                        bookingUiState = bookingUiState,
                        onCheckInChange = onCheckInChange,
                        onCheckOutChange = onCheckOutChange,
                        onGuestsChange = onGuestsChange,
                        onCheckPrice = {
                            focusManager.clearFocus()
                            onCheckPrice()
                        },
                        onRetryQuote = {
                            focusManager.clearFocus()
                            onRetryQuote()
                        },
                        onGuestNoteChange = onGuestNoteChange,
                        onRequestBooking = {
                            focusManager.clearFocus()
                            onRequestBooking()
                        },
                        onRetryBooking = {
                            focusManager.clearFocus()
                            onRetryBooking()
                        }
                    )
                }

                item(key = "reviews", contentType = "reviews") {
                    reviewsSection()
                }
            } else if (uiState.isLoadingDetail) {
                item(key = "loading", contentType = "loading") {
                    ListingDetailLoadingCard()
                }
            } else if (uiState.detailError != null) {
                item(key = "detail_error", contentType = "detail_error") {
                    ListingDetailErrorBanner(
                        message = uiState.detailError,
                        isNetworkError = uiState.isDetailNetworkError,
                        showRetry = uiState.canRetryDetail || uiState.isDetailNetworkError,
                        isRetrying = uiState.isLoadingDetail,
                        onRetry = onRetryDetail
                    )
                }
            } else {
                item(key = "loading_fallback", contentType = "loading") {
                    ListingDetailLoadingCard()
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ListingDetailTopBar(
    onNavigateBack: () -> Unit,
    headerAction: @Composable () -> Unit = {},
    headerBanner: @Composable () -> Unit = {}
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalArrangement = Arrangement.spacedBy(8.dp)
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
                Text(
                    text = stringResource(R.string.listing_detail_action_back),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            headerAction()
        }

        Text(
            text = stringResource(R.string.listing_detail_title),
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        headerBanner()
    }
}

@Composable
private fun ListingDetailLoadingCard() {
    DetailCard {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp)
                .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            CircularProgressIndicator(
                modifier = Modifier.size(24.dp),
                strokeWidth = 2.5.dp,
                color = MaterialTheme.colorScheme.primary
            )
            Text(
                text = stringResource(R.string.listing_detail_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun ListingDetailNotFoundCard(message: String, onNavigateBack: () -> Unit) {
    DetailCard {
        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                text = stringResource(R.string.listing_detail_not_found_title),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        OutlinedButton(
            onClick = onNavigateBack,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(text = stringResource(R.string.listing_detail_action_back))
        }
    }
}

@Composable
private fun ListingPhotoGalleryCard(
    listingTitle: String,
    photos: List<ListingPhoto>,
    resolvePhotoUrl: (String?) -> String?
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        if (photos.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(220.dp)
                    .background(MaterialTheme.colorScheme.surfaceVariant),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    modifier = Modifier.semantics(mergeDescendants = true) {},
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Outlined.Home,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(32.dp)
                    )
                    Text(
                        text = stringResource(R.string.listing_detail_no_photos),
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        } else {
            val pagerState = rememberPagerState(pageCount = { photos.size })
            val currentIndex = pagerState.currentPage.coerceIn(0, photos.lastIndex)
            val counterText = stringResource(
                R.string.listing_detail_photo_counter,
                currentIndex + 1,
                photos.size
            )

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(240.dp)
                    .background(MaterialTheme.colorScheme.surfaceVariant)
            ) {
                HorizontalPager(
                    state = pagerState,
                    key = { index -> photos.getOrNull(index)?.id ?: index },
                    modifier = Modifier.fillMaxSize()
                ) { pageIndex ->
                    val photo = photos[pageIndex]
                    val resolvedUrl = remember(photo.url, resolvePhotoUrl) { resolvePhotoUrl(photo.url) }
                    val photoDescription = stringResource(
                        R.string.listing_detail_photo_content_desc,
                        listingTitle,
                        pageIndex + 1,
                        photos.size
                    )
                    GalleryPhotoSlide(
                        photoUrl = resolvedUrl,
                        description = photoDescription
                    )
                }

                // Keep counter pill at top-end so it stays clear of bottom page dots on narrow screens.
                Surface(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(12.dp),
                    shape = MaterialTheme.shapes.small,
                    color = MaterialTheme.colorScheme.surface,
                    contentColor = MaterialTheme.colorScheme.onSurface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
                ) {
                    Text(
                        text = counterText,
                        style = MaterialTheme.typography.labelMedium,
                        maxLines = 1,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }

                if (photos.size > 1) {
                    Row(
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .padding(bottom = 10.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        photos.indices.forEach { dotIndex ->
                            val isActive = dotIndex == currentIndex
                            Box(
                                modifier = Modifier
                                    .size(if (isActive) 8.dp else 6.dp)
                                    .clip(CircleShape)
                                    .background(
                                        if (isActive) {
                                            MaterialTheme.colorScheme.primary
                                        } else {
                                            MaterialTheme.colorScheme.surface
                                        }
                                    )
                                    .border(
                                        width = 1.dp,
                                        color = MaterialTheme.colorScheme.outline,
                                        shape = CircleShape
                                    )
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun GalleryPhotoSlide(photoUrl: String?, description: String) {
    var imageState by remember(photoUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .semantics { contentDescription = description },
        contentAlignment = Alignment.Center
    ) {
        if (photoUrl == null || imageState !is AsyncImagePainter.State.Success) {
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
                    text = stringResource(R.string.listing_detail_photo_unavailable),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        if (photoUrl != null) {
            AsyncImage(
                model = photoUrl,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onState = { imageState = it },
                modifier = Modifier.fillMaxSize()
            )
        }

        if (photoUrl != null && imageState is AsyncImagePainter.State.Loading) {
            CircularProgressIndicator(
                modifier = Modifier.size(24.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@Composable
private fun ListingSummaryCard(listing: PublicListingDetail) {
    val nightlyRateText = remember(listing.nightlyPriceCents) {
        formatNightlyRate(listing.nightlyPriceCents)
    }
    val cleaningFeeText = if (listing.cleaningFeeCents > 0L) {
        val formattedFee = remember(listing.cleaningFeeCents) {
            formatUsdCents(listing.cleaningFeeCents)
        }
        stringResource(R.string.listing_detail_cleaning_fee_summary, formattedFee)
    } else {
        stringResource(R.string.listing_detail_cleaning_fee_none)
    }
    val formattedRating = remember(listing.avgRating) {
        listing.avgRating?.let { String.format(Locale.US, "%.1f", it) }
    }
    val ratingText = if (formattedRating != null && listing.reviewCount > 0) {
        stringResource(R.string.explore_rating_with_count, formattedRating, listing.reviewCount)
    } else {
        stringResource(R.string.listing_detail_rating_new)
    }

    DetailCard {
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
                    text = stringResource(detailPropertyTypeLabelRes(listing.propertyType)),
                    style = MaterialTheme.typography.labelMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                )
            }

            Row(
                modifier = Modifier.semantics(mergeDescendants = true) {},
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

        Column(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = listing.title,
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onSurface
            )

            Text(
                text = stringResource(
                    R.string.explore_listing_location,
                    listing.neighborhood,
                    listing.city
                ),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = nightlyRateText,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.primary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )

            Text(
                text = cleaningFeeText,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        val unlockedAddress = remember(listing.fullAddress) {
            listing.fullAddress?.trim()?.takeIf { it.isNotEmpty() }
        }

        if (listing.hasUnlockedAddress && unlockedAddress != null) {
            ListingUnlockedAddressCard(
                fullAddress = unlockedAddress,
                checkInInstructions = listing.checkInInstructions
            )
        } else {
            ListingLockedAddressNotice()
        }
    }
}

@Composable
private fun ListingLockedAddressNotice() {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surfaceVariant,
        contentColor = MaterialTheme.colorScheme.onSurfaceVariant,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp)
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.Top
        ) {
            Icon(
                imageVector = Icons.Outlined.Lock,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(18.dp)
            )
            Text(
                text = stringResource(R.string.listing_detail_privacy_notice),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun ListingUnlockedAddressCard(fullAddress: String, checkInInstructions: String?) {
    val normalizedInstructions = remember(checkInInstructions) {
        checkInInstructions?.trim()?.takeIf { it.isNotEmpty() }
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.secondary)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics(mergeDescendants = true) {},
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Outlined.LocationOn,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSecondaryContainer,
                    modifier = Modifier.size(18.dp)
                )
                Text(
                    text = stringResource(R.string.trips_detail_address_unlocked_title),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSecondaryContainer
                )
            }

            SelectionContainer {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Column(
                        modifier = Modifier.semantics(mergeDescendants = true) {},
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.trips_detail_address_label),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                        Text(
                            text = fullAddress,
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                    }

                    HorizontalDivider(color = MaterialTheme.colorScheme.outline)

                    Column(
                        modifier = Modifier.semantics(mergeDescendants = true) {},
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.trips_detail_checkin_instructions_label),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                        Text(
                            text = normalizedInstructions
                                ?: stringResource(R.string.trips_detail_checkin_instructions_empty),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ListingHostCard(
    host: PublicListingHost,
    avatarUrl: String?,
    showMessageHost: Boolean,
    isOpeningConversation: Boolean,
    isMessageHostDisabled: Boolean,
    messageHostError: String?,
    isMessageHostNetworkError: Boolean,
    canRetryMessageHost: Boolean,
    onMessageHost: () -> Unit
) {
    DetailCard {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            HostAvatar(
                fullName = host.fullName,
                avatarUrl = avatarUrl
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(
                    text = stringResource(R.string.listing_detail_hosted_by),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    text = host.fullName,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }

        if (showMessageHost) {
            OutlinedButton(
                onClick = onMessageHost,
                enabled = !isOpeningConversation && !isMessageHostDisabled,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
            ) {
                if (isOpeningConversation) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp
                    )
                } else {
                    Icon(
                        imageVector = Icons.Outlined.Email,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                }
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = stringResource(
                        if (isOpeningConversation) {
                            R.string.listing_detail_opening_conversation
                        } else {
                            R.string.listing_detail_action_message_host
                        }
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            messageHostError?.let { error ->
                ListingDetailErrorBanner(
                    message = error,
                    isNetworkError = isMessageHostNetworkError,
                    showRetry = canRetryMessageHost || isMessageHostNetworkError,
                    isRetrying = isOpeningConversation,
                    onRetry = onMessageHost
                )
            }
        }
    }
}

@Composable
private fun HostAvatar(fullName: String, avatarUrl: String?) {
    val initials = remember(fullName) { hostAvatarInitials(fullName) }
    val avatarDescription = stringResource(R.string.listing_detail_host_avatar_desc, fullName)
    var imageState by remember(avatarUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .size(48.dp)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
            .semantics { contentDescription = avatarDescription },
        contentAlignment = Alignment.Center
    ) {
        if (avatarUrl == null || imageState !is AsyncImagePainter.State.Success) {
            Text(
                text = initials,
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        if (avatarUrl != null) {
            AsyncImage(
                model = avatarUrl,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onState = { imageState = it },
                modifier = Modifier.fillMaxSize()
            )
        }

        if (avatarUrl != null && imageState is AsyncImagePainter.State.Loading) {
            CircularProgressIndicator(
                modifier = Modifier.size(18.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ListingDetailsCard(listing: PublicListingDetail) {
    val guestsSpec = pluralStringResource(
        id = R.plurals.listing_detail_up_to_guests,
        count = listing.maxGuests,
        listing.maxGuests
    )
    val bedroomsSpec = pluralStringResource(
        id = R.plurals.host_listings_bedrooms_count,
        count = listing.bedrooms,
        listing.bedrooms
    )
    val bedsSpec = pluralStringResource(
        id = R.plurals.explore_beds_count,
        count = listing.beds,
        listing.beds
    )
    val formattedBathrooms = remember(listing.bathrooms) { formatBathroomsCount(listing.bathrooms) }
    val bathroomsSpec = pluralStringResource(
        id = R.plurals.listing_detail_bathrooms_count,
        count = if (listing.bathrooms == 1.0) 1 else 2,
        formattedBathrooms
    )
    val minNightsSpec = pluralStringResource(
        id = R.plurals.explore_min_nights_badge,
        count = listing.minNights,
        listing.minNights
    )
    val specs = listOf(guestsSpec, bedroomsSpec, bedsSpec, bathroomsSpec, minNightsSpec)

    DetailCard {
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            specs.forEach { specLabel ->
                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    contentColor = MaterialTheme.colorScheme.onSurfaceVariant
                ) {
                    Text(
                        text = specLabel,
                        style = MaterialTheme.typography.labelMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                    )
                }
            }
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                text = stringResource(R.string.listing_detail_section_about),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = listing.description,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = stringResource(R.string.listing_detail_section_amenities),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )

            if (listing.amenities.isEmpty()) {
                Text(
                    text = stringResource(R.string.listing_detail_amenities_empty),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            } else {
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    listing.amenities.forEach { amenity ->
                        Surface(
                            shape = MaterialTheme.shapes.small,
                            color = MaterialTheme.colorScheme.secondaryContainer,
                            contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                        ) {
                            Row(
                                modifier = Modifier
                                    .padding(horizontal = 10.dp, vertical = 6.dp)
                                    .semantics(mergeDescendants = true) {},
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Check,
                                    contentDescription = null,
                                    modifier = Modifier.size(14.dp)
                                )
                                Text(
                                    text = stringResource(detailAmenityLabelRes(amenity)),
                                    style = MaterialTheme.typography.labelMedium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                }
            }
        }

        val trimmedRules = listing.houseRules?.trim()?.takeIf { it.isNotEmpty() }
        if (trimmedRules != null) {
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = stringResource(R.string.listing_detail_section_house_rules),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = trimmedRules,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = stringResource(R.string.listing_detail_section_cancellation),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    contentColor = MaterialTheme.colorScheme.onSurface
                ) {
                    Text(
                        text = stringResource(detailPolicyLabelRes(listing.cancellationPolicy)),
                        style = MaterialTheme.typography.labelMedium,
                        maxLines = 1,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }

            Text(
                text = stringResource(detailPolicyDescriptionRes(listing.cancellationPolicy)),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PublicAvailabilityCalendarCard(
    monthHeading: String,
    canGoToPreviousMonth: Boolean,
    canGoToNextMonth: Boolean,
    weeks: List<List<PublicCalendarDay?>>,
    isLoadingMonth: Boolean,
    detailError: String?,
    isDetailNetworkError: Boolean,
    canRetryDetail: Boolean,
    onPreviousMonth: () -> Unit,
    onNextMonth: () -> Unit,
    onRetryDetail: () -> Unit
) {
    DetailCard {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = stringResource(R.string.listing_detail_section_calendar),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = stringResource(R.string.listing_detail_calendar_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedButton(
                onClick = onPreviousMonth,
                enabled = canGoToPreviousMonth && !isLoadingMonth,
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text(
                    text = stringResource(R.string.host_calendar_action_previous),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Text(
                text = monthHeading,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )

            OutlinedButton(
                onClick = onNextMonth,
                enabled = canGoToNextMonth && !isLoadingMonth,
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text(
                    text = stringResource(R.string.host_calendar_action_next),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }

        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            PublicCalendarLegendItem(isUnavailable = false)
            PublicCalendarLegendItem(isUnavailable = true)
        }

        if (detailError != null) {
            ListingDetailErrorBanner(
                message = detailError,
                isNetworkError = isDetailNetworkError,
                showRetry = canRetryDetail || isDetailNetworkError,
                isRetrying = isLoadingMonth,
                onRetry = onRetryDetail
            )
        }

        if (isLoadingMonth) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                CircularProgressIndicator(
                    modifier = Modifier.size(16.dp),
                    strokeWidth = 2.dp,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = stringResource(R.string.host_calendar_loading_month),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        if (weeks.isEmpty()) {
            Text(
                text = stringResource(R.string.listing_detail_calendar_empty),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                CALENDAR_WEEKDAY_LABELS.forEach { label ->
                    Text(
                        text = label,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                        maxLines = 1,
                        overflow = TextOverflow.Clip,
                        modifier = Modifier.weight(1f)
                    )
                }
            }

            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                weeks.forEach { week ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        week.forEach { day ->
                            if (day == null) {
                                Spacer(
                                    modifier = Modifier
                                        .weight(1f)
                                        .heightIn(min = 44.dp)
                                )
                            } else {
                                PublicCalendarDayCell(
                                    day = day,
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PublicCalendarLegendItem(isUnavailable: Boolean) {
    val containerColor = if (isUnavailable) {
        MaterialTheme.colorScheme.errorContainer
    } else {
        MaterialTheme.colorScheme.secondaryContainer
    }
    val contentColor = if (isUnavailable) {
        MaterialTheme.colorScheme.onErrorContainer
    } else {
        MaterialTheme.colorScheme.onSecondaryContainer
    }
    val borderColor = if (isUnavailable) {
        MaterialTheme.colorScheme.error
    } else {
        MaterialTheme.colorScheme.secondary
    }
    val badgeText = stringResource(
        if (isUnavailable) {
            R.string.listing_detail_calendar_badge_unavailable
        } else {
            R.string.listing_detail_calendar_badge_available
        }
    )
    val labelText = stringResource(
        if (isUnavailable) {
            R.string.listing_detail_calendar_status_unavailable
        } else {
            R.string.listing_detail_calendar_status_available
        }
    )

    Row(
        modifier = Modifier.semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Surface(
            shape = MaterialTheme.shapes.small,
            color = containerColor,
            contentColor = contentColor,
            border = BorderStroke(1.dp, borderColor)
        ) {
            Text(
                text = badgeText,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
            )
        }
        Text(
            text = labelText,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun PublicCalendarDayCell(day: PublicCalendarDay, modifier: Modifier = Modifier) {
    val dayNumber = remember(day.date) { calendarDayNumber(day.date)?.toString() ?: day.date }
    val formattedDate = remember(day.date) { formatIsoDate(day.date) ?: day.date }
    val statusLabel = stringResource(
        if (day.isUnavailable) {
            R.string.listing_detail_calendar_status_unavailable
        } else {
            R.string.listing_detail_calendar_status_available
        }
    )
    val statusBadge = stringResource(
        if (day.isUnavailable) {
            R.string.listing_detail_calendar_badge_unavailable
        } else {
            R.string.listing_detail_calendar_badge_available
        }
    )
    val cellDescription = stringResource(
        R.string.listing_detail_calendar_day_desc,
        formattedDate,
        statusLabel
    )
    val containerColor = if (day.isUnavailable) {
        MaterialTheme.colorScheme.errorContainer
    } else {
        MaterialTheme.colorScheme.secondaryContainer
    }
    val contentColor = if (day.isUnavailable) {
        MaterialTheme.colorScheme.onErrorContainer
    } else {
        MaterialTheme.colorScheme.onSecondaryContainer
    }
    val borderColor = if (day.isUnavailable) {
        MaterialTheme.colorScheme.error
    } else {
        MaterialTheme.colorScheme.secondary
    }

    Surface(
        shape = MaterialTheme.shapes.small,
        color = containerColor,
        contentColor = contentColor,
        border = BorderStroke(1.dp, borderColor),
        modifier = modifier
            .heightIn(min = 44.dp)
            .semantics(mergeDescendants = true) {
                contentDescription = cellDescription
            }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 2.dp, vertical = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(
                text = dayNumber,
                style = MaterialTheme.typography.labelLarge,
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Clip
            )
            Text(
                text = statusBadge,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Clip
            )
        }
    }
}

@Composable
private fun ListingPriceCalculatorCard(
    listing: PublicListingDetail,
    currentUserId: String,
    checkInInput: String,
    checkOutInput: String,
    guestsCount: Int,
    quote: ListingQuote?,
    isLoadingQuote: Boolean,
    quoteValidationError: String?,
    quoteError: String?,
    isQuoteNetworkError: Boolean,
    canRetryQuote: Boolean,
    bookingUiState: BookingRequestUiState,
    onCheckInChange: (String) -> Unit,
    onCheckOutChange: (String) -> Unit,
    onGuestsChange: (Int) -> Unit,
    onCheckPrice: () -> Unit,
    onRetryQuote: () -> Unit,
    onGuestNoteChange: (String) -> Unit,
    onRequestBooking: () -> Unit,
    onRetryBooking: () -> Unit
) {
    val nightlyRateText = remember(listing.nightlyPriceCents) {
        formatNightlyRate(listing.nightlyPriceCents)
    }
    val areQuoteControlsEnabled = !isLoadingQuote && !bookingUiState.isSubmitting
    val isOwnListing = currentUserId == listing.host.id

    DetailCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = stringResource(R.string.listing_detail_section_quote),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = nightlyRateText,
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.primary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedTextField(
                    value = checkInInput,
                    onValueChange = onCheckInChange,
                    modifier = Modifier.weight(1f),
                    enabled = areQuoteControlsEnabled,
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
                    value = checkOutInput,
                    onValueChange = onCheckOutChange,
                    modifier = Modifier.weight(1f),
                    enabled = areQuoteControlsEnabled,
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
                        onDone = {
                            if (areQuoteControlsEnabled) {
                                onCheckPrice()
                            }
                        }
                    )
                )
            }

            Text(
                text = stringResource(R.string.listing_detail_quote_dates_helper),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        QuoteGuestsStepperRow(
            guestsCount = guestsCount,
            maxListingGuests = listing.maxGuests,
            enabled = areQuoteControlsEnabled,
            onGuestsChange = onGuestsChange
        )

        quoteValidationError?.let { validationMessage ->
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.small,
                color = MaterialTheme.colorScheme.errorContainer,
                contentColor = MaterialTheme.colorScheme.onErrorContainer
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp)
                        .semantics(mergeDescendants = true) {},
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = stringResource(R.string.listing_detail_quote_validation_title),
                        style = MaterialTheme.typography.labelLarge
                    )
                    Text(
                        text = validationMessage,
                        style = MaterialTheme.typography.bodyMedium
                    )
                }
            }
        }

        Button(
            onClick = onCheckPrice,
            enabled = areQuoteControlsEnabled,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            if (isLoadingQuote) {
                CircularProgressIndicator(
                    modifier = Modifier.size(16.dp),
                    strokeWidth = 2.dp
                )
                Spacer(modifier = Modifier.width(8.dp))
            }
            Text(
                text = stringResource(
                    if (isLoadingQuote) {
                        R.string.listing_detail_action_checking_price
                    } else {
                        R.string.listing_detail_action_check_price
                    }
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        quoteError?.let { error ->
            ListingDetailErrorBanner(
                message = error,
                isNetworkError = isQuoteNetworkError,
                showRetry = (canRetryQuote || isQuoteNetworkError) && !bookingUiState.isSubmitting,
                isRetrying = isLoadingQuote,
                onRetry = onRetryQuote
            )
        }

        quote?.let { activeQuote ->
            QuoteBreakdownSection(quote = activeQuote)
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        if (isOwnListing) {
            BookingOwnListingNotice()
        } else {
            BookingRequestSection(
                checkInInput = checkInInput,
                checkOutInput = checkOutInput,
                guestsCount = guestsCount,
                quote = quote,
                isLoadingQuote = isLoadingQuote,
                bookingUiState = bookingUiState,
                onGuestNoteChange = onGuestNoteChange,
                onRequestBooking = onRequestBooking,
                onRetryBooking = onRetryBooking
            )
        }
    }
}

@Composable
private fun BookingOwnListingNotice() {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surfaceVariant,
        contentColor = MaterialTheme.colorScheme.onSurfaceVariant
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp)
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.Top
        ) {
            Icon(
                imageVector = Icons.Outlined.Info,
                contentDescription = null,
                modifier = Modifier.size(18.dp)
            )
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = stringResource(R.string.booking_request_own_listing_title),
                    style = MaterialTheme.typography.labelLarge
                )
                Text(
                    text = stringResource(R.string.booking_request_own_listing_notice),
                    style = MaterialTheme.typography.bodyMedium
                )
            }
        }
    }
}

@Composable
private fun BookingRequestSection(
    checkInInput: String,
    checkOutInput: String,
    guestsCount: Int,
    quote: ListingQuote?,
    isLoadingQuote: Boolean,
    bookingUiState: BookingRequestUiState,
    onGuestNoteChange: (String) -> Unit,
    onRequestBooking: () -> Unit,
    onRetryBooking: () -> Unit
) {
    val trimmedCheckIn = checkInInput.trim()
    val trimmedCheckOut = checkOutInput.trim()
    val hasMatchingQuote = quote != null &&
        quote.checkIn == trimmedCheckIn &&
        quote.checkOut == trimmedCheckOut &&
        quote.guests == guestsCount
    val isQuoteStale = quote != null && !hasMatchingQuote
    val noteCharCount = remember(bookingUiState.guestNote) {
        bookingUiState.guestNote.trim().length
    }
    val hasInvalidNoteChars = remember(bookingUiState.guestNote) {
        bookingUiState.guestNote.contains('\u0000')
    }
    val isNoteOverLimit = noteCharCount > MAX_GUEST_NOTE_LENGTH
    val inlineNoteError = bookingUiState.validationError
        ?: when {
            hasInvalidNoteChars -> stringResource(R.string.booking_request_note_invalid_chars)
            isNoteOverLimit -> pluralStringResource(
                id = R.plurals.booking_request_note_too_long,
                count = MAX_GUEST_NOTE_LENGTH,
                MAX_GUEST_NOTE_LENGTH
            )
            else -> null
        }
    val canSubmitBooking = hasMatchingQuote &&
        quote?.available == true &&
        !isLoadingQuote &&
        !bookingUiState.isSubmitting &&
        inlineNoteError == null
    val counterText = stringResource(
        R.string.booking_request_note_counter,
        noteCharCount,
        MAX_GUEST_NOTE_LENGTH
    )
    val counterDesc = pluralStringResource(
        id = R.plurals.booking_request_note_counter_desc,
        count = MAX_GUEST_NOTE_LENGTH,
        noteCharCount,
        MAX_GUEST_NOTE_LENGTH
    )
    val helperMessage = when {
        quote == null -> stringResource(R.string.booking_request_helper_check_price)
        isQuoteStale -> stringResource(R.string.booking_request_helper_refresh_quote)
        !quote.available -> stringResource(R.string.booking_request_helper_unavailable)
        else -> stringResource(R.string.booking_request_helper_pending)
    }

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        OutlinedTextField(
            value = bookingUiState.guestNote,
            onValueChange = onGuestNoteChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !bookingUiState.isSubmitting,
            singleLine = false,
            minLines = 3,
            maxLines = 5,
            isError = inlineNoteError != null,
            label = {
                Text(text = stringResource(R.string.booking_request_note_label))
            },
            placeholder = {
                Text(text = stringResource(R.string.booking_request_note_placeholder))
            },
            supportingText = {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.Top
                ) {
                    Text(
                        text = inlineNoteError ?: stringResource(R.string.booking_request_note_helper),
                        color = if (inlineNoteError != null) {
                            MaterialTheme.colorScheme.error
                        } else {
                            MaterialTheme.colorScheme.onSurfaceVariant
                        },
                        modifier = Modifier.weight(1f)
                    )
                    Text(
                        text = counterText,
                        color = if (isNoteOverLimit) {
                            MaterialTheme.colorScheme.error
                        } else {
                            MaterialTheme.colorScheme.onSurfaceVariant
                        },
                        maxLines = 1,
                        modifier = Modifier.semantics { contentDescription = counterDesc }
                    )
                }
            },
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences,
                autoCorrectEnabled = true,
                keyboardType = KeyboardType.Text
            )
        )

        bookingUiState.submitError?.let { submitError ->
            ListingDetailErrorBanner(
                message = submitError,
                isNetworkError = bookingUiState.isNetworkError,
                showRetry = bookingUiState.canRetry,
                isRetrying = bookingUiState.isSubmitting,
                onRetry = onRetryBooking,
                nonNetworkTitleRes = R.string.booking_request_error_title,
                unavailableDates = bookingUiState.unavailableDates
            )
        }

        Button(
            onClick = onRequestBooking,
            enabled = canSubmitBooking,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            if (bookingUiState.isSubmitting) {
                CircularProgressIndicator(
                    modifier = Modifier.size(16.dp),
                    strokeWidth = 2.dp
                )
                Spacer(modifier = Modifier.width(8.dp))
            }
            Text(
                text = stringResource(
                    if (bookingUiState.isSubmitting) {
                        R.string.booking_request_action_submitting
                    } else {
                        R.string.booking_request_action_submit
                    }
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        Text(
            text = helperMessage,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun QuoteGuestsStepperRow(
    guestsCount: Int,
    maxListingGuests: Int,
    enabled: Boolean,
    onGuestsChange: (Int) -> Unit
) {
    val decreaseDesc = stringResource(R.string.explore_content_desc_decrease_guests)
    val increaseDesc = stringResource(R.string.explore_content_desc_increase_guests)
    val selectedGuestsDesc = pluralStringResource(
        id = R.plurals.explore_guests_selected,
        count = guestsCount,
        guestsCount
    )
    val guestsPlural = pluralStringResource(
        id = R.plurals.host_listings_guests_count,
        count = maxListingGuests,
        maxListingGuests
    )
    val maxGuestsHint = stringResource(R.string.listing_detail_quote_max_guests_hint, guestsPlural)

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
                text = maxGuestsHint,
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
                    if (guestsCount > MIN_SEARCH_GUESTS) {
                        onGuestsChange(guestsCount - 1)
                    }
                },
                enabled = enabled && guestsCount > MIN_SEARCH_GUESTS,
                contentPadding = PaddingValues(0.dp),
                modifier = Modifier
                    .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                    .semantics { contentDescription = decreaseDesc }
            ) {
                Text(text = stringResource(R.string.listing_editor_stepper_minus))
            }

            Text(
                text = guestsCount.toString(),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .widthIn(min = 32.dp)
                    .semantics { contentDescription = selectedGuestsDesc }
            )

            OutlinedButton(
                onClick = {
                    if (guestsCount < MAX_SEARCH_GUESTS) {
                        onGuestsChange(guestsCount + 1)
                    }
                },
                enabled = enabled && guestsCount < MAX_SEARCH_GUESTS,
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

@Composable
private fun QuoteBreakdownSection(quote: ListingQuote) {
    val checkInLabel = remember(quote.checkIn) { formatIsoDate(quote.checkIn) ?: quote.checkIn }
    val checkOutLabel = remember(quote.checkOut) { formatIsoDate(quote.checkOut) ?: quote.checkOut }
    val dateRangeSummary = stringResource(
        R.string.listing_detail_quote_dates_summary,
        checkInLabel,
        checkOutLabel
    )
    val guestsSummary = pluralStringResource(
        id = R.plurals.explore_guests_selected,
        count = quote.guests,
        quote.guests
    )
    val nightsLabel = pluralStringResource(
        id = R.plurals.listing_detail_nights_count,
        count = quote.nights,
        quote.nights
    )
    val nightlyPriceFormatted = remember(quote.nightlyPriceCents) {
        formatUsdCents(quote.nightlyPriceCents)
    }
    val nightsFormulaLine = stringResource(
        R.string.listing_detail_quote_nights_line,
        nightlyPriceFormatted,
        nightsLabel
    )
    val subtotalFormatted = remember(quote.subtotalCents) { formatUsdCents(quote.subtotalCents) }
    val cleaningFeeFormatted = remember(quote.cleaningFeeCents) { formatUsdCents(quote.cleaningFeeCents) }
    val totalFormatted = remember(quote.totalPriceCents) { formatUsdCents(quote.totalPriceCents) }

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = dateRangeSummary,
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = guestsSummary,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        QuoteLineItem(label = nightsFormulaLine, amount = subtotalFormatted)
        QuoteLineItem(
            label = stringResource(R.string.listing_detail_quote_cleaning_fee),
            amount = cleaningFeeFormatted
        )

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = stringResource(R.string.listing_detail_quote_total),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = totalFormatted,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.primary
            )
        }

        if (quote.available) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.small,
                color = MaterialTheme.colorScheme.secondaryContainer,
                contentColor = MaterialTheme.colorScheme.onSecondaryContainer
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp)
                        .semantics(mergeDescendants = true) {},
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.Top
                ) {
                    Icon(
                        imageVector = Icons.Filled.Check,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = stringResource(R.string.listing_detail_quote_available_title),
                            style = MaterialTheme.typography.labelLarge
                        )
                        Text(
                            text = stringResource(R.string.listing_detail_quote_available_body),
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                }
            }
        } else {
            val formattedUnavailableDates = remember(quote.unavailableDates) {
                quote.unavailableDates
                    .map { iso -> formatIsoDate(iso) ?: iso }
                    .joinToString(separator = ", ")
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
                        .padding(12.dp)
                        .semantics(mergeDescendants = true) {},
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = stringResource(R.string.listing_detail_quote_unavailable_title),
                        style = MaterialTheme.typography.labelLarge
                    )
                    quote.reasons.forEach { reason ->
                        Text(
                            text = stringResource(
                                R.string.listing_detail_quote_reason_item,
                                reason.message
                            ),
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                    if (formattedUnavailableDates.isNotEmpty()) {
                        Text(
                            text = stringResource(
                                R.string.listing_detail_quote_unavailable_dates,
                                formattedUnavailableDates
                            ),
                            style = MaterialTheme.typography.labelMedium
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun QuoteLineItem(label: String, amount: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {},
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f)
        )
        Spacer(modifier = Modifier.width(8.dp))
        Text(
            text = amount,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
internal fun ListingDetailErrorBanner(
    message: String,
    isNetworkError: Boolean,
    showRetry: Boolean,
    isRetrying: Boolean,
    onRetry: () -> Unit,
    @StringRes nonNetworkTitleRes: Int = R.string.auth_banner_error_title,
    unavailableDates: List<String> = emptyList()
) {
    val titleRes = if (isNetworkError) {
        R.string.auth_banner_network_title
    } else {
        nonNetworkTitleRes
    }
    val formattedUnavailableDates = remember(unavailableDates) {
        unavailableDates
            .map { iso -> formatIsoDate(iso) ?: iso }
            .joinToString(separator = ", ")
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
            verticalArrangement = Arrangement.spacedBy(12.dp)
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
                if (formattedUnavailableDates.isNotEmpty()) {
                    Text(
                        text = stringResource(
                            R.string.booking_request_unavailable_dates,
                            formattedUnavailableDates
                        ),
                        style = MaterialTheme.typography.labelMedium
                    )
                }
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
private fun DetailCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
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
private fun detailPropertyTypeLabelRes(type: PropertyType): Int = when (type) {
    PropertyType.APARTMENT -> R.string.listing_property_type_apartment
    PropertyType.HOUSE -> R.string.listing_property_type_house
    PropertyType.VILLA -> R.string.listing_property_type_villa
    PropertyType.STUDIO -> R.string.listing_property_type_studio
    PropertyType.PRIVATE_ROOM -> R.string.listing_property_type_private_room
}

@StringRes
private fun detailAmenityLabelRes(amenity: ListingAmenity): Int = when (amenity) {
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

@StringRes
private fun detailPolicyLabelRes(policy: CancellationPolicy): Int = when (policy) {
    CancellationPolicy.FLEXIBLE -> R.string.listing_policy_flexible
    CancellationPolicy.MODERATE -> R.string.listing_policy_moderate
    CancellationPolicy.STRICT -> R.string.listing_policy_strict
}

@StringRes
private fun detailPolicyDescriptionRes(policy: CancellationPolicy): Int = when (policy) {
    CancellationPolicy.FLEXIBLE -> R.string.listing_detail_policy_flexible_desc
    CancellationPolicy.MODERATE -> R.string.listing_detail_policy_moderate_desc
    CancellationPolicy.STRICT -> R.string.listing_detail_policy_strict_desc
}

private fun formatBathroomsCount(bathrooms: Double): String {
    val whole = bathrooms.toInt()
    return if (bathrooms == whole.toDouble()) {
        whole.toString()
    } else {
        String.format(Locale.US, "%.1f", bathrooms)
    }
}

private fun hostAvatarInitials(fullName: String): String {
    val parts = fullName.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
    return when {
        parts.isEmpty() -> "?"
        parts.size == 1 -> parts.first().take(2).uppercase(Locale.US)
        else -> "${parts.first().first()}${parts.last().first()}".uppercase(Locale.US)
    }
}

private fun sampleDetailListing(): PublicListingDetail = PublicListingDetail(
    id = "lst-1",
    hostId = "usr-host-1",
    title = "Sunlit Loft Near South Congress",
    description = "Bright apartment with floor-to-ceiling windows, dedicated workspace, " +
        "and easy access to neighborhood cafes.",
    propertyType = PropertyType.APARTMENT,
    city = "Austin",
    neighborhood = "South Congress",
    houseRules = "Quiet hours after 10 PM. No smoking indoors.",
    maxGuests = 4,
    bedrooms = 2,
    beds = 2,
    bathrooms = 1.5,
    amenities = listOf(
        ListingAmenity.WIFI,
        ListingAmenity.KITCHEN,
        ListingAmenity.AC,
        ListingAmenity.WORKSPACE,
        ListingAmenity.SELF_CHECKIN
    ),
    nightlyPriceCents = 14_500L,
    cleaningFeeCents = 3_500L,
    minNights = 2,
    cancellationPolicy = CancellationPolicy.MODERATE,
    status = ListingStatus.PUBLISHED,
    avgRating = 4.9,
    reviewCount = 18,
    photos = listOf(
        ListingPhoto(
            id = "ph-1",
            listingId = "lst-1",
            url = "/uploads/listings/sample-1.jpg",
            sortOrder = 0,
            createdAt = "2026-12-29T12:00:00.000Z"
        ),
        ListingPhoto(
            id = "ph-2",
            listingId = "lst-1",
            url = "/uploads/listings/sample-2.jpg",
            sortOrder = 1,
            createdAt = "2026-12-29T12:01:00.000Z"
        )
    ),
    createdAt = "2026-12-29T12:00:00.000Z",
    updatedAt = "2026-12-29T12:30:00.000Z",
    host = PublicListingHost(
        id = "usr-host-1",
        fullName = "Jordan Rivera",
        avatarUrl = null
    )
)

@Preview(showBackground = true)
@Composable
private fun ListingDetailScreenLightPreview() {
    MiniAirbnbTheme {
        ListingDetailScreen(
            uiState = ListingDetailUiState(
                listingId = "lst-1",
                listing = sampleDetailListing(),
                currentMonth = "2027-02",
                unavailableDates = listOf("2027-02-05", "2027-02-06", "2027-02-14"),
                hasLoadedDetail = true,
                checkInInput = "2027-02-10",
                checkOutInput = "2027-02-13",
                guestsCount = 2,
                quote = ListingQuote(
                    listingId = "lst-1",
                    checkIn = "2027-02-10",
                    checkOut = "2027-02-13",
                    guests = 2,
                    nights = 3,
                    nightlyPriceCents = 14_500L,
                    subtotalCents = 43_500L,
                    cleaningFeeCents = 3_500L,
                    totalPriceCents = 47_000L,
                    available = true,
                    unavailableDates = emptyList(),
                    reasons = emptyList()
                )
            ),
            bookingUiState = BookingRequestUiState(
                guestNote = "Arriving around 3 PM and excited to stay."
            ),
            currentUserId = "usr-guest-1",
            resolvePhotoUrl = { null },
            resolveHostAvatarUrl = { null },
            onNavigateBack = {},
            onPreviousMonth = {},
            onNextMonth = {},
            onRetryDetail = {},
            onCheckInChange = {},
            onCheckOutChange = {},
            onGuestsChange = {},
            onCheckPrice = {},
            onRetryQuote = {},
            onGuestNoteChange = {},
            onRequestBooking = {},
            onRetryBooking = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun ListingDetailScreenDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        ListingDetailScreen(
            uiState = ListingDetailUiState(
                listingId = "lst-1",
                listing = sampleDetailListing(),
                currentMonth = "2027-02",
                unavailableDates = listOf("2027-02-05", "2027-02-06"),
                hasLoadedDetail = true,
                checkInInput = "2027-02-05",
                checkOutInput = "2027-02-06",
                guestsCount = 6,
                quote = ListingQuote(
                    listingId = "lst-1",
                    checkIn = "2027-02-05",
                    checkOut = "2027-02-06",
                    guests = 6,
                    nights = 1,
                    nightlyPriceCents = 14_500L,
                    subtotalCents = 14_500L,
                    cleaningFeeCents = 3_500L,
                    totalPriceCents = 18_000L,
                    available = false,
                    unavailableDates = listOf("2027-02-05"),
                    reasons = listOf(
                        QuoteValidationReason(
                            code = QuoteReasonCode.DATES_UNAVAILABLE,
                            message = "One or more selected dates are unavailable."
                        ),
                        QuoteValidationReason(
                            code = QuoteReasonCode.BELOW_MIN_NIGHTS,
                            message = "Minimum stay is 2 nights."
                        ),
                        QuoteValidationReason(
                            code = QuoteReasonCode.EXCEEDS_MAX_GUESTS,
                            message = "Maximum capacity is 4 guests."
                        )
                    )
                )
            ),
            bookingUiState = BookingRequestUiState(
                submitError = "Selected dates are no longer available.",
                unavailableDates = listOf("2027-02-05")
            ),
            currentUserId = "usr-guest-1",
            resolvePhotoUrl = { null },
            resolveHostAvatarUrl = { null },
            onNavigateBack = {},
            onPreviousMonth = {},
            onNextMonth = {},
            onRetryDetail = {},
            onCheckInChange = {},
            onCheckOutChange = {},
            onGuestsChange = {},
            onCheckPrice = {},
            onRetryQuote = {},
            onGuestNoteChange = {},
            onRequestBooking = {},
            onRetryBooking = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun ListingDetailScreenUnlockedAddressPreview() {
    MiniAirbnbTheme {
        ListingDetailScreen(
            uiState = ListingDetailUiState(
                listingId = "lst-1",
                listing = sampleDetailListing().copy(
                    fullAddress = "1420 South Congress Ave, Unit 4B, Austin, TX 78704",
                    checkInInstructions = "Keypad code 4829# at the side gate. Check-in starts at 3:00 PM."
                ),
                currentMonth = "2027-02",
                unavailableDates = listOf("2027-02-05", "2027-02-06"),
                hasLoadedDetail = true
            ),
            bookingUiState = BookingRequestUiState(),
            currentUserId = "usr-guest-1",
            resolvePhotoUrl = { null },
            resolveHostAvatarUrl = { null },
            onNavigateBack = {},
            onPreviousMonth = {},
            onNextMonth = {},
            onRetryDetail = {},
            onCheckInChange = {},
            onCheckOutChange = {},
            onGuestsChange = {},
            onCheckPrice = {},
            onRetryQuote = {},
            onGuestNoteChange = {},
            onRequestBooking = {},
            onRetryBooking = {}
        )
    }
}
