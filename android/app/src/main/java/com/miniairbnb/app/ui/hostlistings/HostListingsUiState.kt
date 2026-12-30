package com.miniairbnb.app.ui.hostlistings

import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.HostListing
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.MAX_LISTING_PHOTOS
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.deduplicateListingAmenities
import com.miniairbnb.app.domain.formatCentsForInput
import com.miniairbnb.app.domain.normalizeOptionalListingText
import com.miniairbnb.app.domain.parseUsdDollarsToCents

data class HostListingsUiState(
    val listings: List<HostListing> = emptyList(),
    val isLoading: Boolean = false,
    val hasLoaded: Boolean = false,
    val updatingListingIds: Set<String> = emptySet(),
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false,
    val missingPublishFields: List<String> = emptyList(),
    val infoMessage: String? = null
)

data class ListingEditorUiState(
    val listing: HostListing? = null,
    val title: String = "",
    val description: String = "",
    val propertyType: PropertyType = PropertyType.APARTMENT,
    val city: String = "",
    val neighborhood: String = "",
    val fullAddress: String = "",
    val checkInInstructions: String = "",
    val houseRules: String = "",
    val maxGuests: Int = 2,
    val bedrooms: Int = 1,
    val beds: Int = 1,
    val bathrooms: Double = 1.0,
    val amenities: List<ListingAmenity> = emptyList(),
    val nightlyPriceInput: String = "",
    val cleaningFeeInput: String = "0",
    val minNights: Int = 1,
    val cancellationPolicy: CancellationPolicy = CancellationPolicy.FLEXIBLE,
    val isLoading: Boolean = false,
    val isSaving: Boolean = false,
    val isUploadingPhoto: Boolean = false,
    val isUpdatingPhotos: Boolean = false,
    val isUpdatingStatus: Boolean = false,
    val fieldErrors: Map<String, String> = emptyMap(),
    val missingPublishFields: List<String> = emptyList(),
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false,
    val infoMessage: String? = null
) {
    val isEditingExisting: Boolean
        get() = listing != null

    val isBusy: Boolean
        get() = isLoading || isSaving || isUploadingPhoto || isUpdatingPhotos || isUpdatingStatus

    val photos: List<ListingPhoto>
        get() = listing?.sortedPhotos.orEmpty()

    val remainingPhotoSlots: Int
        get() = (MAX_LISTING_PHOTOS - photos.size).coerceAtLeast(0)

    val canUploadMorePhotos: Boolean
        get() = listing != null && photos.size < MAX_LISTING_PHOTOS

    val status: ListingStatus
        get() = listing?.status ?: ListingStatus.DRAFT

    val hasUnsavedChanges: Boolean
        get() {
            val saved = listing ?: return true
            val parsedNightly = parseUsdDollarsToCents(nightlyPriceInput)
            val trimmedCleaning = cleaningFeeInput.trim()
            val parsedCleaning = if (trimmedCleaning.isEmpty()) 0L else parseUsdDollarsToCents(trimmedCleaning)

            return title.trim() != saved.title ||
                description.trim() != saved.description ||
                propertyType != saved.propertyType ||
                city.trim() != saved.city ||
                neighborhood.trim() != saved.neighborhood ||
                fullAddress.trim() != saved.fullAddress ||
                normalizeOptionalListingText(checkInInstructions) != saved.checkInInstructions ||
                normalizeOptionalListingText(houseRules) != saved.houseRules ||
                maxGuests != saved.maxGuests ||
                bedrooms != saved.bedrooms ||
                beds != saved.beds ||
                bathrooms != saved.bathrooms ||
                deduplicateListingAmenities(amenities) != saved.amenities ||
                parsedNightly != saved.nightlyPriceCents ||
                parsedCleaning != saved.cleaningFeeCents ||
                minNights != saved.minNights ||
                cancellationPolicy != saved.cancellationPolicy
        }

    companion object {
        fun fromListing(listing: HostListing?): ListingEditorUiState {
            if (listing == null) {
                return ListingEditorUiState()
            }
            return ListingEditorUiState(
                listing = listing,
                title = listing.title,
                description = listing.description,
                propertyType = listing.propertyType,
                city = listing.city,
                neighborhood = listing.neighborhood,
                fullAddress = listing.fullAddress,
                checkInInstructions = listing.checkInInstructions.orEmpty(),
                houseRules = listing.houseRules.orEmpty(),
                maxGuests = listing.maxGuests,
                bedrooms = listing.bedrooms,
                beds = listing.beds,
                bathrooms = listing.bathrooms,
                amenities = listing.amenities,
                nightlyPriceInput = formatCentsForInput(listing.nightlyPriceCents),
                cleaningFeeInput = formatCentsForInput(listing.cleaningFeeCents),
                minNights = listing.minNights,
                cancellationPolicy = listing.cancellationPolicy
            )
        }
    }
}
