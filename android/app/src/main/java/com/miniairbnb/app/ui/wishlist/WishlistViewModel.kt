package com.miniairbnb.app.ui.wishlist

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.FavoriteRepository
import com.miniairbnb.app.domain.DEFAULT_FAVORITE_NETWORK_ERROR_MESSAGE
import com.miniairbnb.app.domain.FavoriteItem
import com.miniairbnb.app.domain.FavoriteResult
import com.miniairbnb.app.domain.PublicListingSummary
import java.time.Instant
import java.time.OffsetDateTime
import java.time.format.DateTimeParseException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class WishlistViewModel(
    private val repository: FavoriteRepository,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    private sealed interface RetryAction {
        data object Load : RetryAction

        data class SetFavorite(val listingId: String, val targetFavorited: Boolean) : RetryAction
    }

    private val _uiState = MutableStateFlow(WishlistUiState())
    val uiState: StateFlow<WishlistUiState> = _uiState.asStateFlow()

    private var loadJob: Job? = null
    private var latestLoadRequestId = 0L
    private var latestForegroundLoadId = 0L
    private var lastRetryAction: RetryAction? = null

    fun resolveMediaUrl(path: String?): String? = repository.resolveMediaUrl(path)

    fun isFavorited(listingId: String): Boolean = listingId in _uiState.value.favoriteIds

    fun isToggling(listingId: String): Boolean = listingId in _uiState.value.togglingListingIds

    fun clearError() {
        val current = _uiState.value
        if (current.isLoading || current.togglingListingIds.isNotEmpty()) {
            return
        }
        lastRetryAction = null
        _uiState.update { state ->
            state.copy(
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun loadInitialIfNeeded() {
        val current = _uiState.value
        if (current.hasLoaded || current.isLoading || current.togglingListingIds.isNotEmpty()) {
            return
        }
        fetchFavorites()
    }

    fun refresh() {
        if (_uiState.value.togglingListingIds.isNotEmpty()) {
            return
        }
        fetchFavorites()
    }

    fun syncKnownStates(listings: List<PublicListingSummary>) {
        if (listings.isEmpty()) {
            return
        }
        _uiState.update { state ->
            val updatedIds = state.favoriteIds.toMutableSet()
            val updatedFavorites = state.favorites.toMutableList()
            var changed = false

            for (listing in listings) {
                // Avoid clobbering an in-flight toggle with an older listing payload.
                if (listing.id in state.togglingListingIds) {
                    continue
                }
                if (listing.isFavorited) {
                    if (updatedIds.add(listing.id)) {
                        changed = true
                    }
                    val existingIndex = updatedFavorites.indexOfFirst { it.listing.id == listing.id }
                    if (existingIndex >= 0) {
                        val existing = updatedFavorites[existingIndex]
                        val updatedItem = FavoriteItem(
                            listing = listing.copy(isFavorited = true),
                            favoritedAt = existing.favoritedAt
                        )
                        if (existing != updatedItem) {
                            updatedFavorites[existingIndex] = updatedItem
                            changed = true
                        }
                    }
                } else {
                    if (updatedIds.remove(listing.id)) {
                        changed = true
                    }
                    if (updatedFavorites.removeAll { it.listing.id == listing.id }) {
                        changed = true
                    }
                }
            }

            if (!changed) {
                state
            } else {
                state.copy(
                    favorites = updatedFavorites,
                    favoriteIds = updatedIds
                )
            }
        }
    }

    fun syncKnownState(listingId: String, isFavorited: Boolean) {
        val trimmedId = listingId.trim()
        if (trimmedId.isEmpty()) {
            return
        }
        _uiState.update { state ->
            // Avoid clobbering an in-flight toggle with an older listing payload.
            if (trimmedId in state.togglingListingIds) {
                return@update state
            }
            if (isFavorited) {
                if (trimmedId in state.favoriteIds) {
                    state
                } else {
                    state.copy(favoriteIds = state.favoriteIds + trimmedId)
                }
            } else {
                val nextIds = state.favoriteIds - trimmedId
                val nextFavorites = state.favorites.filterNot { it.listing.id == trimmedId }
                if (nextIds.size == state.favoriteIds.size && nextFavorites.size == state.favorites.size) {
                    state
                } else {
                    state.copy(
                        favorites = nextFavorites,
                        favoriteIds = nextIds
                    )
                }
            }
        }
    }

    fun toggleFavorite(listingId: String) {
        val trimmedId = listingId.trim()
        if (trimmedId.isEmpty()) {
            return
        }
        val current = _uiState.value
        if (trimmedId in current.togglingListingIds) {
            return
        }
        val targetFavorited = trimmedId !in current.favoriteIds
        executeSetFavorite(listingId = trimmedId, targetFavorited = targetFavorited)
    }

    fun retry() {
        val current = _uiState.value
        if (!current.canRetry || current.isLoading || current.togglingListingIds.isNotEmpty()) {
            return
        }
        when (val action = lastRetryAction) {
            RetryAction.Load -> fetchFavorites()
            is RetryAction.SetFavorite -> executeSetFavorite(
                listingId = action.listingId,
                targetFavorited = action.targetFavorited
            )

            null -> return
        }
    }

    private fun fetchFavorites() {
        loadJob?.cancel()
        val requestId = ++latestLoadRequestId
        val foregroundLoadId = ++latestForegroundLoadId
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = true,
                isUnauthorized = false,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        loadJob = viewModelScope.launch(dispatcher) {
            try {
                val result = repository.fetchFavorites()
                if (requestId != latestLoadRequestId) {
                    return@launch
                }
                when (result) {
                    is FavoriteResult.Success -> {
                        val sorted = sortFavorites(result.data)
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                favorites = sorted,
                                favoriteIds = sorted.map { it.listing.id }.toSet(),
                                isLoading = false,
                                hasLoaded = true,
                                isUnauthorized = false,
                                bannerError = null,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    FavoriteResult.Unauthorized,
                    is FavoriteResult.NetworkError,
                    is FavoriteResult.ApiError -> {
                        applyError(
                            result = result,
                            retryAction = RetryAction.Load,
                            completedListingId = null
                        )
                    }
                }
            } finally {
                if (foregroundLoadId == latestForegroundLoadId) {
                    _uiState.update { state ->
                        if (state.isLoading) state.copy(isLoading = false) else state
                    }
                }
            }
        }
    }

    private fun executeSetFavorite(listingId: String, targetFavorited: Boolean) {
        if (listingId in _uiState.value.togglingListingIds) {
            return
        }

        // Invalidate older in-flight list fetches so stale wishlist payloads cannot overwrite this mutation.
        loadJob?.cancel()
        latestLoadRequestId += 1
        latestForegroundLoadId += 1
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                togglingListingIds = state.togglingListingIds + listingId,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        viewModelScope.launch(dispatcher) {
            try {
                if (targetFavorited) {
                    when (val result = repository.addFavorite(listingId)) {
                        is FavoriteResult.Success -> {
                            latestLoadRequestId += 1
                            lastRetryAction = null
                            val savedItem = result.data
                            _uiState.update { state ->
                                state.copy(
                                    favorites = upsertFavorite(state.favorites, savedItem),
                                    favoriteIds = state.favoriteIds + savedItem.listing.id,
                                    togglingListingIds = state.togglingListingIds - listingId,
                                    isUnauthorized = false,
                                    bannerError = null,
                                    isNetworkError = false,
                                    canRetry = false
                                )
                            }
                        }

                        FavoriteResult.Unauthorized,
                        is FavoriteResult.NetworkError,
                        is FavoriteResult.ApiError -> {
                            applyError(
                                result = result,
                                retryAction = RetryAction.SetFavorite(listingId, targetFavorited = true),
                                completedListingId = listingId
                            )
                        }
                    }
                } else {
                    when (val result = repository.removeFavorite(listingId)) {
                        is FavoriteResult.Success -> {
                            latestLoadRequestId += 1
                            lastRetryAction = null
                            val removedId = result.data
                            _uiState.update { state ->
                                state.copy(
                                    favorites = state.favorites.filterNot {
                                        it.listing.id == removedId || it.listing.id == listingId
                                    },
                                    favoriteIds = state.favoriteIds - removedId - listingId,
                                    togglingListingIds = state.togglingListingIds - listingId,
                                    isUnauthorized = false,
                                    bannerError = null,
                                    isNetworkError = false,
                                    canRetry = false
                                )
                            }
                        }

                        FavoriteResult.Unauthorized,
                        is FavoriteResult.NetworkError,
                        is FavoriteResult.ApiError -> {
                            applyError(
                                result = result,
                                retryAction = RetryAction.SetFavorite(listingId, targetFavorited = false),
                                completedListingId = listingId
                            )
                        }
                    }
                }
            } finally {
                _uiState.update { state ->
                    if (listingId in state.togglingListingIds) {
                        state.copy(togglingListingIds = state.togglingListingIds - listingId)
                    } else {
                        state
                    }
                }
            }
        }
    }

    private fun applyError(result: FavoriteResult<*>, retryAction: RetryAction, completedListingId: String?) {
        when (result) {
            is FavoriteResult.Success -> Unit

            FavoriteResult.Unauthorized -> {
                lastRetryAction = null
                _uiState.update { state ->
                    state.copy(
                        favorites = emptyList(),
                        favoriteIds = emptySet(),
                        togglingListingIds = completedListingId?.let { state.togglingListingIds - it }
                            ?: state.togglingListingIds,
                        isLoading = false,
                        bannerError = UNAUTHORIZED_MESSAGE,
                        isNetworkError = false,
                        canRetry = false,
                        isUnauthorized = true
                    )
                }
            }

            is FavoriteResult.NetworkError -> {
                lastRetryAction = retryAction
                _uiState.update { state ->
                    state.copy(
                        togglingListingIds = completedListingId?.let { state.togglingListingIds - it }
                            ?: state.togglingListingIds,
                        isLoading = false,
                        bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                        isNetworkError = true,
                        canRetry = true
                    )
                }
            }

            is FavoriteResult.ApiError -> {
                val retryable = !result.isForbidden &&
                    !result.isNotFound &&
                    !result.isConflict &&
                    result.statusCode !in HTTP_CLIENT_ERROR_RANGE
                val message = result.message.ifBlank {
                    when {
                        result.isForbidden -> FORBIDDEN_MESSAGE
                        result.isNotFound -> NOT_FOUND_MESSAGE
                        retryable -> UNEXPECTED_RESPONSE_MESSAGE
                        else -> UNEXPECTED_CLIENT_ERROR_MESSAGE
                    }
                }
                lastRetryAction = if (retryable) retryAction else null
                _uiState.update { state ->
                    val shouldEvictNotFound = result.isNotFound && completedListingId != null
                    state.copy(
                        favorites = if (shouldEvictNotFound) {
                            state.favorites.filterNot { it.listing.id == completedListingId }
                        } else {
                            state.favorites
                        },
                        favoriteIds = if (shouldEvictNotFound) {
                            state.favoriteIds - completedListingId
                        } else {
                            state.favoriteIds
                        },
                        togglingListingIds = completedListingId?.let { state.togglingListingIds - it }
                            ?: state.togglingListingIds,
                        isLoading = false,
                        bannerError = message,
                        isNetworkError = false,
                        canRetry = retryable
                    )
                }
            }
        }
    }

    private fun upsertFavorite(existing: List<FavoriteItem>, saved: FavoriteItem): List<FavoriteItem> {
        val merged = existing.filterNot { it.listing.id == saved.listing.id } + saved
        return sortFavorites(merged)
    }

    // Match backend ordering: favorites.created_at DESC, listings.id DESC.
    private fun sortFavorites(items: List<FavoriteItem>): List<FavoriteItem> {
        val uniqueByListingId = LinkedHashMap<String, FavoriteItem>(items.size)
        for (item in items) {
            uniqueByListingId[item.listing.id] = item
        }
        return uniqueByListingId.values.sortedWith { lhs, rhs ->
            val createdOrder = compareIsoTimestampsAscending(rhs.favoritedAt, lhs.favoritedAt)
            if (createdOrder != 0) {
                return@sortedWith createdOrder
            }
            rhs.listing.id.compareTo(lhs.listing.id)
        }
    }

    companion object {
        private val HTTP_CLIENT_ERROR_RANGE = 400..499

        const val NETWORK_ERROR_MESSAGE = DEFAULT_FAVORITE_NETWORK_ERROR_MESSAGE
        const val UNAUTHORIZED_MESSAGE = "Your session has expired. Please sign in again."
        const val FORBIDDEN_MESSAGE = "You do not have permission to update this saved stay."
        const val NOT_FOUND_MESSAGE = "This stay is no longer available to save."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "Unable to update your wishlist right now."

        fun factory(repository: FavoriteRepository): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                WishlistViewModel(repository = repository)
            }
        }
    }
}

private fun compareIsoTimestampsAscending(lhs: String, rhs: String): Int {
    val lhsInstant = parseIsoTimestampOrNull(lhs)
    val rhsInstant = parseIsoTimestampOrNull(rhs)
    if (lhsInstant != null && rhsInstant != null) {
        return lhsInstant.compareTo(rhsInstant)
    }
    return lhs.compareTo(rhs)
}

private fun parseIsoTimestampOrNull(raw: String): Instant? {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) {
        return null
    }
    return try {
        Instant.parse(trimmed)
    } catch (_: DateTimeParseException) {
        try {
            OffsetDateTime.parse(trimmed).toInstant()
        } catch (_: DateTimeParseException) {
            null
        }
    }
}
