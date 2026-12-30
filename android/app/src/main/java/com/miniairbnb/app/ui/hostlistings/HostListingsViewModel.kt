package com.miniairbnb.app.ui.hostlistings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.ListingRepository
import com.miniairbnb.app.domain.HostListing
import com.miniairbnb.app.domain.HostMutableListingStatus
import com.miniairbnb.app.domain.ListingResult
import com.miniairbnb.app.domain.ListingStatus
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class HostListingsViewModel(
    private val repository: ListingRepository,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    private sealed interface RetryableAction {
        data object LoadListings : RetryableAction

        data class UpdateStatus(
            val listingId: String,
            val targetStatus: HostMutableListingStatus
        ) : RetryableAction
    }

    private val _uiState = MutableStateFlow(HostListingsUiState())
    val uiState: StateFlow<HostListingsUiState> = _uiState.asStateFlow()

    private var listJob: Job? = null
    private val statusJobs = mutableMapOf<String, Job>()

    // Monotonic tokens keep stale list fetches from reverting newer per-listing edits.
    private var latestListRequestId = 0L
    private val latestListingVersionById = mutableMapOf<String, Long>()
    private var lastAction: RetryableAction? = null

    fun resolvePhotoUrl(path: String?): String? = repository.resolvePhotoUrl(path)

    fun resolveCoverUrl(listing: HostListing): String? = repository.resolvePhotoUrl(listing.coverPhoto?.url)

    fun clearBannerError() {
        val current = _uiState.value
        if (current.isLoading || current.updatingListingIds.isNotEmpty()) {
            return
        }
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

    fun loadListings() {
        val current = _uiState.value
        if (current.isLoading || current.hasLoaded) {
            return
        }
        fetchListings()
    }

    fun refreshListings() {
        if (_uiState.value.isLoading) {
            return
        }
        fetchListings()
    }

    fun upsertListing(listing: HostListing) {
        // Invalidate any in-flight list fetch or older status mutation for this listing.
        listJob?.cancel()
        statusJobs.remove(listing.id)?.cancel()
        latestListRequestId += 1
        latestListingVersionById[listing.id] = (latestListingVersionById[listing.id] ?: 0L) + 1L
        _uiState.update { state ->
            state.copy(
                listings = mergeListing(state.listings, listing),
                isLoading = false,
                hasLoaded = true,
                updatingListingIds = state.updatingListingIds - listing.id
            )
        }
    }

    fun updateStatus(listingId: String, targetStatus: HostMutableListingStatus) {
        val current = _uiState.value
        if (listingId in current.updatingListingIds) {
            return
        }

        val existing = current.listings.firstOrNull { it.id == listingId }
        if (existing != null && existing.status == targetStatus.listingStatus) {
            return
        }

        // Cancel any in-flight list refresh so it cannot strand isLoading or overwrite this mutation.
        listJob?.cancel()
        latestListRequestId += 1
        val listingVersion = (latestListingVersionById[listingId] ?: 0L) + 1L
        latestListingVersionById[listingId] = listingVersion
        lastAction = RetryableAction.UpdateStatus(listingId = listingId, targetStatus = targetStatus)

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                updatingListingIds = state.updatingListingIds + listingId,
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                missingPublishFields = emptyList(),
                infoMessage = null
            )
        }

        statusJobs[listingId]?.cancel()
        statusJobs[listingId] = viewModelScope.launch(dispatcher) {
            val result = repository.updateHostListingStatus(id = listingId, status = targetStatus)
            if (latestListingVersionById[listingId] != listingVersion) {
                _uiState.update { state ->
                    state.copy(updatingListingIds = state.updatingListingIds - listingId)
                }
                return@launch
            }

            when (result) {
                is ListingResult.Success -> {
                    latestListRequestId += 1
                    lastAction = null
                    _uiState.update { state ->
                        state.copy(
                            listings = mergeListing(state.listings, result.data),
                            hasLoaded = true,
                            updatingListingIds = state.updatingListingIds - listingId,
                            bannerError = null,
                            isNetworkError = false,
                            canRetry = false,
                            missingPublishFields = emptyList(),
                            infoMessage = statusUpdatedMessage(result.data.status)
                        )
                    }
                }

                ListingResult.NetworkError -> applyNetworkError(clearingListingId = listingId)
                is ListingResult.ApiError -> applyApiError(error = result, clearingListingId = listingId)
            }
        }
    }

    fun retryLastAction() {
        val current = _uiState.value
        if (current.isLoading || current.updatingListingIds.isNotEmpty()) {
            return
        }

        when (val action = lastAction ?: return) {
            RetryableAction.LoadListings -> fetchListings()
            is RetryableAction.UpdateStatus -> updateStatus(
                listingId = action.listingId,
                targetStatus = action.targetStatus
            )
        }
    }

    private fun fetchListings() {
        listJob?.cancel()
        val requestId = ++latestListRequestId
        lastAction = RetryableAction.LoadListings

        _uiState.update { state ->
            state.copy(
                isLoading = true,
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                missingPublishFields = emptyList()
            )
        }

        listJob = viewModelScope.launch(dispatcher) {
            val result = repository.fetchHostListings()
            if (requestId != latestListRequestId) {
                return@launch
            }

            when (result) {
                is ListingResult.Success -> {
                    lastAction = null
                    _uiState.update { state ->
                        state.copy(
                            listings = result.data,
                            isLoading = false,
                            hasLoaded = true,
                            bannerError = null,
                            isNetworkError = false,
                            canRetry = false,
                            missingPublishFields = emptyList()
                        )
                    }
                }

                ListingResult.NetworkError -> applyNetworkError(clearingListingId = null)
                is ListingResult.ApiError -> applyApiError(error = result, clearingListingId = null)
            }
        }
    }

    private fun applyNetworkError(clearingListingId: String?) {
        _uiState.update { state ->
            state.copy(
                isLoading = if (clearingListingId == null) false else state.isLoading,
                updatingListingIds = if (clearingListingId != null) {
                    state.updatingListingIds - clearingListingId
                } else {
                    state.updatingListingIds
                },
                bannerError = NETWORK_ERROR_MESSAGE,
                isNetworkError = true,
                canRetry = lastAction != null,
                missingPublishFields = emptyList()
            )
        }
    }

    private fun applyApiError(error: ListingResult.ApiError, clearingListingId: String?) {
        // Do not retain non-retryable client errors.
        if (error.statusCode in CLIENT_ERROR_MIN..CLIENT_ERROR_MAX) {
            lastAction = null
        }

        val canRetryNow = lastAction != null
        val banner = when {
            error.message.isNotBlank() -> error.message
            canRetryNow -> UNEXPECTED_RESPONSE_MESSAGE
            else -> UNEXPECTED_CLIENT_ERROR_MESSAGE
        }

        _uiState.update { state ->
            state.copy(
                isLoading = if (clearingListingId == null) false else state.isLoading,
                updatingListingIds = if (clearingListingId != null) {
                    state.updatingListingIds - clearingListingId
                } else {
                    state.updatingListingIds
                },
                bannerError = banner,
                isNetworkError = false,
                canRetry = canRetryNow,
                missingPublishFields = error.missingFields
            )
        }
    }

    private fun mergeListing(existingListings: List<HostListing>, updated: HostListing): List<HostListing> {
        val index = existingListings.indexOfFirst { it.id == updated.id }
        if (index == -1) {
            return listOf(updated) + existingListings
        }

        val current = existingListings[index]
        return if (updated.updatedAt > current.updatedAt) {
            listOf(updated) + existingListings.filterIndexed { i, _ -> i != index }
        } else {
            existingListings.toMutableList().apply { set(index, updated) }
        }
    }

    private fun statusUpdatedMessage(status: ListingStatus): String = when (status) {
        ListingStatus.PUBLISHED -> LISTING_PUBLISHED_MESSAGE
        ListingStatus.UNLISTED -> LISTING_UNLISTED_MESSAGE
        ListingStatus.DRAFT -> LISTING_DRAFT_MESSAGE
        ListingStatus.SUSPENDED -> LISTING_STATUS_UPDATED_MESSAGE
    }

    companion object {
        const val NETWORK_ERROR_MESSAGE =
            "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "The API returned an unexpected response. Please check your input and try again."
        const val LISTING_PUBLISHED_MESSAGE = "Listing published."
        const val LISTING_UNLISTED_MESSAGE = "Listing unlisted."
        const val LISTING_DRAFT_MESSAGE = "Listing moved to draft."
        const val LISTING_STATUS_UPDATED_MESSAGE = "Listing status updated."

        private const val CLIENT_ERROR_MIN = 400
        private const val CLIENT_ERROR_MAX = 499

        fun factory(repository: ListingRepository): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                HostListingsViewModel(repository = repository)
            }
        }
    }
}
