package com.miniairbnb.app.ui.wishlist

import com.miniairbnb.app.domain.FavoriteItem

data class WishlistUiState(
    val favorites: List<FavoriteItem> = emptyList(),
    val favoriteIds: Set<String> = emptySet(),
    val togglingListingIds: Set<String> = emptySet(),
    val isLoading: Boolean = false,
    val hasLoaded: Boolean = false,
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false,
    val isUnauthorized: Boolean = false
) {
    fun isFavorited(listingId: String): Boolean = listingId in favoriteIds

    fun isToggling(listingId: String): Boolean = listingId in togglingListingIds
}
