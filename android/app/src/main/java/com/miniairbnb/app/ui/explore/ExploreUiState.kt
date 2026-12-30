package com.miniairbnb.app.ui.explore

import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingSearchQuery
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingSort
import com.miniairbnb.app.domain.PublicListingSummary

data class ExploreUiState(
    val queryText: String = "",
    val checkInInput: String = "",
    val checkOutInput: String = "",
    val guestsCount: Int? = null,
    val minPriceInput: String = "",
    val maxPriceInput: String = "",
    val selectedPropertyType: PropertyType? = null,
    val selectedAmenities: Set<ListingAmenity> = emptySet(),
    val sort: PublicListingSort = PublicListingSort.NEWEST,
    val listings: List<PublicListingSummary> = emptyList(),
    val appliedQuery: ListingSearchQuery = ListingSearchQuery(),
    val isLoading: Boolean = false,
    val hasLoaded: Boolean = false,
    val validationError: String? = null,
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false
) {
    val orderedSelectedAmenities: List<ListingAmenity>
        get() = ListingAmenity.entries.filter { it in selectedAmenities }

    val activeFilterCount: Int
        get() {
            var count = 0
            if (queryText.isNotBlank()) {
                count += 1
            }
            if (checkInInput.isNotBlank() || checkOutInput.isNotBlank()) {
                count += 1
            }
            if (guestsCount != null) {
                count += 1
            }
            if (minPriceInput.isNotBlank() || maxPriceInput.isNotBlank()) {
                count += 1
            }
            if (selectedPropertyType != null) {
                count += 1
            }
            count += selectedAmenities.size
            return count
        }

    val hasActiveFilters: Boolean
        get() = activeFilterCount > 0

    val canClearFilters: Boolean
        get() = hasActiveFilters || sort != PublicListingSort.NEWEST
}
