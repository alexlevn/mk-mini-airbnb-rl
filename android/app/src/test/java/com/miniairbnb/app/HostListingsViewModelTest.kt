package com.miniairbnb.app

import com.miniairbnb.app.data.ListingRepository
import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.HostListing
import com.miniairbnb.app.domain.HostListingInput
import com.miniairbnb.app.domain.HostMutableListingStatus
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingFieldKey
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingPhotoUploadPayload
import com.miniairbnb.app.domain.ListingResult
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.MAX_LISTING_PHOTOS
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingSummary
import com.miniairbnb.app.domain.UploadedListingPhoto
import com.miniairbnb.app.domain.resolveMediaUrl
import com.miniairbnb.app.ui.hostlistings.HostListingsViewModel
import com.miniairbnb.app.ui.hostlistings.ListingEditorViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class HostListingsViewModelTest {
    private val apiBaseUrl = "http://10.0.2.2:23313"

    private val photo1 = ListingPhoto(
        id = "p-1",
        listingId = "listing-1",
        url = "/uploads/listings/p-1.jpg",
        sortOrder = 0,
        createdAt = "2026-12-30T10:00:00.000Z"
    )

    private val photo2 = ListingPhoto(
        id = "p-2",
        listingId = "listing-1",
        url = "/uploads/listings/p-2.png",
        sortOrder = 1,
        createdAt = "2026-12-30T10:01:00.000Z"
    )

    private val completeDraft = HostListing(
        id = "listing-1",
        hostId = "host-1",
        title = "Sunny Marina Loft",
        description = "Bright loft overlooking the water.",
        propertyType = PropertyType.APARTMENT,
        city = "San Francisco",
        neighborhood = "Marina",
        fullAddress = "123 Bay St, Apt 4B",
        checkInInstructions = "Keypad 4412",
        houseRules = "No smoking.",
        maxGuests = 4,
        bedrooms = 2,
        beds = 2,
        bathrooms = 1.5,
        amenities = listOf(ListingAmenity.WIFI, ListingAmenity.KITCHEN),
        nightlyPriceCents = 18500L,
        cleaningFeeCents = 4500L,
        minNights = 2,
        cancellationPolicy = CancellationPolicy.MODERATE,
        status = ListingStatus.DRAFT,
        avgRating = null,
        reviewCount = 0,
        photos = listOf(photo1, photo2),
        createdAt = "2026-12-30T09:00:00.000Z",
        updatedAt = "2026-12-30T10:05:00.000Z"
    )

    private val olderListing = completeDraft.copy(
        id = "listing-2",
        title = "Quiet Mission Studio",
        status = ListingStatus.PUBLISHED,
        updatedAt = "2026-12-29T10:00:00.000Z"
    )

    @Test
    fun `host listings view model loads, refreshes, upserts cleanly, and retries after offline failure`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeListingRepository(
            apiBaseUrl = apiBaseUrl,
            fetchHostListingsResponses = ArrayDeque(
                listOf(
                    ListingResult.NetworkError,
                    ListingResult.Success(listOf(completeDraft, olderListing)),
                    ListingResult.Success(listOf(olderListing))
                )
            )
        )
        val viewModel = HostListingsViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.loadListings()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertFalse(viewModel.uiState.value.hasLoaded)

        viewModel.retryLastAction()
        advanceUntilIdle()
        assertEquals(listOf(completeDraft, olderListing), viewModel.uiState.value.listings)
        assertTrue(viewModel.uiState.value.hasLoaded)
        assertFalse(viewModel.uiState.value.isNetworkError)
        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/p-1.jpg",
            viewModel.resolveCoverUrl(completeDraft)
        )

        // Calling loadListings after hasLoaded is a no-op; refreshListings reloads explicitly.
        viewModel.loadListings()
        advanceUntilIdle()
        assertEquals(2, repository.fetchHostListingsCallCount)

        // Upsert with equal updatedAt updates in place without jumping list order.
        val sameTimestampEdit = olderListing.copy(title = "Updated Studio Title")
        viewModel.upsertListing(sameTimestampEdit)
        assertEquals(listOf("listing-1", "listing-2"), viewModel.uiState.value.listings.map { it.id })
        assertEquals("Updated Studio Title", viewModel.uiState.value.listings[1].title)

        // Upsert with newer updatedAt promotes listing to the top.
        val newerEdit = sameTimestampEdit.copy(updatedAt = "2026-12-30T12:00:00.000Z")
        viewModel.upsertListing(newerEdit)
        assertEquals(listOf("listing-2", "listing-1"), viewModel.uiState.value.listings.map { it.id })

        viewModel.refreshListings()
        advanceUntilIdle()
        assertEquals(3, repository.fetchHostListingsCallCount)
        assertEquals(listOf(olderListing), viewModel.uiState.value.listings)
    }

    @Test
    fun `host listings view model handles status publish, missing fields, and 403 forbidden`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val published = completeDraft.copy(
            status = ListingStatus.PUBLISHED,
            updatedAt = "2026-12-30T11:00:00.000Z"
        )
        val repository = FakeListingRepository(
            apiBaseUrl = apiBaseUrl,
            fetchHostListingsResponses = ArrayDeque(listOf(ListingResult.Success(listOf(completeDraft)))),
            updateStatusResponses = ArrayDeque(
                listOf(
                    ListingResult.ApiError(
                        statusCode = 400,
                        code = "PUBLISH_REQUIREMENTS_NOT_MET",
                        message = "Complete required fields before publishing.",
                        missingFields = listOf(ListingFieldKey.PHOTOS, ListingFieldKey.FULL_ADDRESS)
                    ),
                    ListingResult.ApiError(
                        statusCode = 403,
                        code = "FORBIDDEN",
                        message = "You do not own this listing."
                    ),
                    ListingResult.Success(published)
                )
            )
        )
        val viewModel = HostListingsViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadListings()
        advanceUntilIdle()

        viewModel.updateStatus(completeDraft.id, HostMutableListingStatus.PUBLISHED)
        advanceUntilIdle()
        assertEquals(
            listOf(ListingFieldKey.PHOTOS, ListingFieldKey.FULL_ADDRESS),
            viewModel.uiState.value.missingPublishFields
        )
        assertFalse(viewModel.uiState.value.canRetry)

        viewModel.updateStatus(completeDraft.id, HostMutableListingStatus.PUBLISHED)
        advanceUntilIdle()
        assertEquals("You do not own this listing.", viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)

        viewModel.updateStatus(completeDraft.id, HostMutableListingStatus.PUBLISHED)
        advanceUntilIdle()
        assertEquals(ListingStatus.PUBLISHED, viewModel.uiState.value.listings.single().status)
        assertEquals(HostListingsViewModel.LISTING_PUBLISHED_MESSAGE, viewModel.uiState.value.infoMessage)
    }

    @Test
    fun `editor creates draft with validated integer cents and notifies parent on save only`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val createdDraft = completeDraft.copy(
            checkInInstructions = null,
            houseRules = null,
            photos = emptyList()
        )
        val repository = FakeListingRepository(
            apiBaseUrl = apiBaseUrl,
            createResponses = ArrayDeque(listOf(ListingResult.Success(createdDraft))),
            fetchHostListingResponses = ArrayDeque(listOf(ListingResult.Success(completeDraft)))
        )
        val savedListings = mutableListOf<HostListing>()
        val viewModel = ListingEditorViewModel(
            repository = repository,
            dispatcher = dispatcher,
            onListingSaved = { savedListings.add(it) }
        )

        // Local validation blocks empty draft before hitting the API.
        viewModel.saveListing()
        advanceUntilIdle()
        assertEquals(0, repository.createCallCount)
        assertTrue(viewModel.uiState.value.fieldErrors.containsKey(ListingFieldKey.TITLE))
        assertTrue(viewModel.uiState.value.fieldErrors.containsKey(ListingFieldKey.NIGHTLY_PRICE_CENTS))

        viewModel.onTitleChanged("Sunny Marina Loft")
        viewModel.onDescriptionChanged("Bright loft overlooking the water.")
        viewModel.onPropertyTypeChanged(PropertyType.APARTMENT)
        viewModel.onCityChanged("San Francisco")
        viewModel.onNeighborhoodChanged("Marina")
        viewModel.onFullAddressChanged("123 Bay St, Apt 4B")
        viewModel.onMaxGuestsChanged(4)
        viewModel.onBedroomsChanged(2)
        viewModel.onBedsChanged(2)
        viewModel.stepBathrooms(0.5)
        viewModel.toggleAmenity(ListingAmenity.WIFI)
        viewModel.toggleAmenity(ListingAmenity.KITCHEN)
        viewModel.onNightlyPriceChanged("185.00")
        viewModel.onCleaningFeeChanged("45")
        viewModel.onMinNightsChanged(2)
        viewModel.onCancellationPolicyChanged(CancellationPolicy.MODERATE)

        viewModel.saveListing()
        advanceUntilIdle()

        assertEquals(1, repository.createCallCount)
        assertEquals(18500L, repository.lastCreateInput?.nightlyPriceCents)
        assertEquals(4500L, repository.lastCreateInput?.cleaningFeeCents)
        assertEquals(1.5, repository.lastCreateInput?.bathrooms)
        assertEquals(createdDraft, viewModel.uiState.value.listing)
        assertEquals(ListingEditorViewModel.DRAFT_CREATED_MESSAGE, viewModel.uiState.value.infoMessage)
        assertEquals(listOf(createdDraft), savedListings)

        // loadListing refreshes editor fields without firing onListingSaved.
        viewModel.loadListing(completeDraft.id)
        advanceUntilIdle()
        assertEquals(completeDraft, viewModel.uiState.value.listing)
        assertEquals(1, savedListings.size)
    }

    @Test
    fun `editor blocks publish locally when incomplete and maps server PUBLISH_REQUIREMENTS_NOT_MET`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val incompleteDraft = completeDraft.copy(
            description = "",
            fullAddress = "",
            nightlyPriceCents = 0L,
            photos = emptyList()
        )
        val repository = FakeListingRepository(
            apiBaseUrl = apiBaseUrl,
            updateStatusResponses = ArrayDeque(
                listOf(
                    ListingResult.ApiError(
                        statusCode = 400,
                        code = "PUBLISH_REQUIREMENTS_NOT_MET",
                        message = "Server rejected publish.",
                        missingFields = listOf(ListingFieldKey.PHOTOS)
                    )
                )
            )
        )

        val incompleteVm = ListingEditorViewModel(
            repository = repository,
            initialListing = incompleteDraft,
            dispatcher = dispatcher
        )
        incompleteVm.changeStatus(HostMutableListingStatus.PUBLISHED)
        advanceUntilIdle()
        assertEquals(0, repository.updateStatusCallCount)
        assertEquals(
            listOf(
                ListingFieldKey.DESCRIPTION,
                ListingFieldKey.FULL_ADDRESS,
                ListingFieldKey.NIGHTLY_PRICE_CENTS,
                ListingFieldKey.PHOTOS
            ),
            incompleteVm.uiState.value.missingPublishFields
        )
        assertEquals(ListingEditorViewModel.PUBLISH_REQUIREMENTS_MESSAGE, incompleteVm.uiState.value.bannerError)

        // Server-authoritative 400 PUBLISH_REQUIREMENTS_NOT_MET still populates missingPublishFields.
        val readyVm = ListingEditorViewModel(
            repository = repository,
            initialListing = completeDraft,
            dispatcher = dispatcher
        )
        readyVm.changeStatus(HostMutableListingStatus.PUBLISHED)
        advanceUntilIdle()
        assertEquals(1, repository.updateStatusCallCount)
        assertEquals(listOf(ListingFieldKey.PHOTOS), readyVm.uiState.value.missingPublishFields)
        assertEquals("Server rejected publish.", readyVm.uiState.value.bannerError)
        assertFalse(readyVm.uiState.value.canRetry)
    }

    @Test
    fun `editor manages photo upload, 16th-photo block, cover promotion, reorder, delete, and last-photo error`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val uploadedPhoto = ListingPhoto(
                id = "p-3",
                listingId = completeDraft.id,
                url = "/uploads/listings/p-3.webp",
                sortOrder = 2,
                createdAt = "2026-12-30T10:02:00.000Z"
            )
            val withThreePhotos = completeDraft.copy(photos = listOf(photo1, photo2, uploadedPhoto))
            val coverPromoted = completeDraft.copy(
                photos = listOf(
                    photo2.copy(sortOrder = 0),
                    photo1.copy(sortOrder = 1),
                    uploadedPhoto.copy(sortOrder = 2)
                )
            )
            val reorderedDown = completeDraft.copy(
                photos = listOf(
                    photo1.copy(sortOrder = 0),
                    photo2.copy(sortOrder = 1),
                    uploadedPhoto.copy(sortOrder = 2)
                )
            )
            val afterDelete = completeDraft.copy(photos = listOf(photo1.copy(sortOrder = 0)))

            val repository = FakeListingRepository(
                apiBaseUrl = apiBaseUrl,
                uploadPhotoResponses = ArrayDeque(
                    listOf(
                        ListingResult.Success(UploadedListingPhoto(listing = withThreePhotos, photo = uploadedPhoto)),
                        ListingResult.ApiError(
                            statusCode = 400,
                            code = "PHOTO_LIMIT_EXCEEDED",
                            message = "A listing can have at most 15 photos."
                        )
                    )
                ),
                setCoverResponses = ArrayDeque(listOf(ListingResult.Success(coverPromoted))),
                reorderResponses = ArrayDeque(listOf(ListingResult.Success(reorderedDown))),
                deletePhotoResponses = ArrayDeque(
                    listOf(
                        ListingResult.Success(afterDelete),
                        ListingResult.ApiError(
                            statusCode = 400,
                            code = "CANNOT_DELETE_LAST_PHOTO",
                            message = "Published listings must keep at least one photo."
                        )
                    )
                )
            )
            val viewModel = ListingEditorViewModel(
                repository = repository,
                initialListing = completeDraft,
                dispatcher = dispatcher
            )

            val payload = ListingPhotoUploadPayload(
                bytes = byteArrayOf(0x52, 0x49, 0x46, 0x46),
                filename = "balcony.webp",
                mimeType = "image/webp"
            )
            viewModel.uploadPhoto(payload)
            advanceUntilIdle()
            assertEquals(3, viewModel.uiState.value.photos.size)
            assertEquals(ListingEditorViewModel.PHOTO_UPLOADED_MESSAGE, viewModel.uiState.value.infoMessage)

            // Server-side 400 PHOTO_LIMIT_EXCEEDED maps to the photo field error.
            viewModel.uploadPhoto(payload)
            advanceUntilIdle()
            assertEquals(
                "A listing can have at most 15 photos.",
                viewModel.uiState.value.fieldErrors[ListingFieldKey.PHOTO]
            )
            assertFalse(viewModel.uiState.value.canRetry)

            // Promote photo2 to cover (sortOrder == 0).
            viewModel.setCoverPhoto("p-2")
            advanceUntilIdle()
            assertEquals("p-2", viewModel.uiState.value.listing?.coverPhoto?.id)
            assertEquals(0, viewModel.uiState.value.photos.first().sortOrder)

            // Move cover photo down swaps p-2 and p-1.
            viewModel.movePhotoDown("p-2")
            advanceUntilIdle()
            assertEquals(listOf("p-1", "p-2", "p-3"), repository.lastReorderPhotoIds)
            assertEquals("p-1", viewModel.uiState.value.listing?.coverPhoto?.id)

            // Delete photo succeeds, then deleting last photo surfaces CANNOT_DELETE_LAST_PHOTO.
            viewModel.deletePhoto("p-3")
            advanceUntilIdle()
            assertEquals(1, viewModel.uiState.value.photos.size)

            viewModel.deletePhoto("p-1")
            advanceUntilIdle()
            assertEquals(
                "Published listings must keep at least one photo.",
                viewModel.uiState.value.bannerError
            )
            assertFalse(viewModel.uiState.value.canRetry)

            // Local cap blocks uploading a 16th photo without hitting the API.
            val fullPhotos = (0 until MAX_LISTING_PHOTOS).map { index ->
                ListingPhoto(
                    id = "photo-$index",
                    listingId = completeDraft.id,
                    url = "/uploads/listings/photo-$index.jpg",
                    sortOrder = index,
                    createdAt = "2026-12-30T10:00:00.000Z"
                )
            }
            val fullVm = ListingEditorViewModel(
                repository = repository,
                initialListing = completeDraft.copy(photos = fullPhotos),
                dispatcher = dispatcher
            )
            val uploadsBefore = repository.uploadPhotoCallCount
            fullVm.uploadPhoto(payload)
            advanceUntilIdle()
            assertEquals(uploadsBefore, repository.uploadPhotoCallCount)
            assertEquals(
                "Listings can have at most 15 photos.",
                fullVm.uiState.value.fieldErrors[ListingFieldKey.PHOTO]
            )
            assertFalse(fullVm.uiState.value.canUploadMorePhotos)
        }

    @Test
    fun `editor handles publish to unlisted transition, 403 forbidden, and offline retry`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val published = completeDraft.copy(status = ListingStatus.PUBLISHED)
        val unlisted = completeDraft.copy(status = ListingStatus.UNLISTED)
        val repository = FakeListingRepository(
            apiBaseUrl = apiBaseUrl,
            updateStatusResponses = ArrayDeque(
                listOf(
                    ListingResult.NetworkError,
                    ListingResult.Success(published),
                    ListingResult.ApiError(
                        statusCode = 403,
                        code = "FORBIDDEN",
                        message = "You do not have permission to modify this listing."
                    ),
                    ListingResult.Success(unlisted)
                )
            )
        )
        val viewModel = ListingEditorViewModel(
            repository = repository,
            initialListing = completeDraft,
            dispatcher = dispatcher
        )

        viewModel.changeStatus(HostMutableListingStatus.PUBLISHED)
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)

        viewModel.retryLastAction()
        advanceUntilIdle()
        assertEquals(ListingStatus.PUBLISHED, viewModel.uiState.value.status)
        assertEquals(HostListingsViewModel.LISTING_PUBLISHED_MESSAGE, viewModel.uiState.value.infoMessage)

        viewModel.changeStatus(HostMutableListingStatus.UNLISTED)
        advanceUntilIdle()
        assertEquals(
            "You do not have permission to modify this listing.",
            viewModel.uiState.value.bannerError
        )
        assertFalse(viewModel.uiState.value.canRetry)

        viewModel.changeStatus(HostMutableListingStatus.UNLISTED)
        advanceUntilIdle()
        assertEquals(ListingStatus.UNLISTED, viewModel.uiState.value.status)
        assertEquals(HostListingsViewModel.LISTING_UNLISTED_MESSAGE, viewModel.uiState.value.infoMessage)
    }

    @Test
    fun `updateStatus during in-flight refresh clears isLoading and ignores stale list response`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val pendingRefresh = CompletableDeferred<ListingResult<List<HostListing>>>()
        val published = completeDraft.copy(
            status = ListingStatus.PUBLISHED,
            updatedAt = "2026-12-30T11:30:00.000Z"
        )
        val repository = object : ListingRepository {
            private var fetchCount = 0

            override suspend fun fetchHostListings(): ListingResult<List<HostListing>> {
                fetchCount += 1
                return if (fetchCount == 1) {
                    ListingResult.Success(listOf(completeDraft))
                } else {
                    pendingRefresh.await()
                }
            }

            override suspend fun fetchHostListing(id: String): ListingResult<HostListing> =
                throw AssertionError("Unexpected fetchHostListing")

            override suspend fun createHostListing(input: HostListingInput): ListingResult<HostListing> =
                throw AssertionError("Unexpected createHostListing")

            override suspend fun updateHostListing(id: String, input: HostListingInput): ListingResult<HostListing> =
                throw AssertionError("Unexpected updateHostListing")

            override suspend fun updateHostListingStatus(
                id: String,
                status: HostMutableListingStatus
            ): ListingResult<HostListing> = ListingResult.Success(published)

            override suspend fun uploadListingPhoto(
                listingId: String,
                payload: ListingPhotoUploadPayload
            ): ListingResult<UploadedListingPhoto> = throw AssertionError("Unexpected uploadListingPhoto")

            override suspend fun reorderListingPhotos(
                listingId: String,
                photoIds: List<String>
            ): ListingResult<HostListing> = throw AssertionError("Unexpected reorderListingPhotos")

            override suspend fun setListingCoverPhoto(listingId: String, photoId: String): ListingResult<HostListing> =
                throw AssertionError("Unexpected setListingCoverPhoto")

            override suspend fun deleteListingPhoto(listingId: String, photoId: String): ListingResult<HostListing> =
                throw AssertionError("Unexpected deleteListingPhoto")

            override suspend fun fetchPublicListings(): ListingResult<List<PublicListingSummary>> =
                throw AssertionError("Unexpected fetchPublicListings")

            override fun resolvePhotoUrl(path: String?): String? =
                path?.let { resolveMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }
        }
        val viewModel = HostListingsViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadListings()
        advanceUntilIdle()

        viewModel.refreshListings()
        assertTrue(viewModel.uiState.value.isLoading)

        viewModel.updateStatus(completeDraft.id, HostMutableListingStatus.PUBLISHED)
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.isLoading)
        assertEquals(ListingStatus.PUBLISHED, viewModel.uiState.value.listings.single().status)

        // Late refresh completion must not revert the newer published state.
        pendingRefresh.complete(ListingResult.Success(listOf(completeDraft)))
        advanceUntilIdle()
        assertEquals(ListingStatus.PUBLISHED, viewModel.uiState.value.listings.single().status)
    }

    @Test
    fun `editor saves unsaved changes before publishing and syncs saved draft even if photos are missing`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val incompleteNoPhotoDraft = completeDraft.copy(
            description = "",
            fullAddress = "",
            nightlyPriceCents = 0L,
            photos = emptyList()
        )
        val savedStillNoPhoto = incompleteNoPhotoDraft.copy(
            description = "Bright loft overlooking the water.",
            fullAddress = "123 Bay St, Apt 4B",
            nightlyPriceCents = 18500L,
            updatedAt = "2026-12-30T11:00:00.000Z"
        )
        val repository = FakeListingRepository(
            apiBaseUrl = apiBaseUrl,
            updateResponses = ArrayDeque(listOf(ListingResult.Success(savedStillNoPhoto)))
        )
        val synced = mutableListOf<HostListing>()
        val viewModel = ListingEditorViewModel(
            repository = repository,
            initialListing = incompleteNoPhotoDraft,
            dispatcher = dispatcher,
            onListingSaved = { synced.add(it) }
        )

        viewModel.onDescriptionChanged("Bright loft overlooking the water.")
        viewModel.onFullAddressChanged("123 Bay St, Apt 4B")
        viewModel.onNightlyPriceChanged("185")
        assertTrue(viewModel.uiState.value.hasUnsavedChanges)

        viewModel.changeStatus(HostMutableListingStatus.PUBLISHED)
        advanceUntilIdle()

        assertEquals(listOf(savedStillNoPhoto), synced)
        assertFalse(viewModel.uiState.value.hasUnsavedChanges)
        assertEquals(0, repository.updateStatusCallCount)
        assertEquals(listOf(ListingFieldKey.PHOTOS), viewModel.uiState.value.missingPublishFields)
        assertEquals(ListingEditorViewModel.PUBLISH_REQUIREMENTS_MESSAGE, viewModel.uiState.value.bannerError)
    }

    private class FakeListingRepository(
        private val apiBaseUrl: String,
        private val fetchHostListingsResponses: ArrayDeque<ListingResult<List<HostListing>>> = ArrayDeque(),
        private val fetchHostListingResponses: ArrayDeque<ListingResult<HostListing>> = ArrayDeque(),
        private val createResponses: ArrayDeque<ListingResult<HostListing>> = ArrayDeque(),
        private val updateResponses: ArrayDeque<ListingResult<HostListing>> = ArrayDeque(),
        private val updateStatusResponses: ArrayDeque<ListingResult<HostListing>> = ArrayDeque(),
        private val uploadPhotoResponses: ArrayDeque<ListingResult<UploadedListingPhoto>> = ArrayDeque(),
        private val reorderResponses: ArrayDeque<ListingResult<HostListing>> = ArrayDeque(),
        private val setCoverResponses: ArrayDeque<ListingResult<HostListing>> = ArrayDeque(),
        private val deletePhotoResponses: ArrayDeque<ListingResult<HostListing>> = ArrayDeque()
    ) : ListingRepository {
        var fetchHostListingsCallCount: Int = 0
            private set
        var createCallCount: Int = 0
            private set
        var updateStatusCallCount: Int = 0
            private set
        var uploadPhotoCallCount: Int = 0
            private set
        var lastCreateInput: HostListingInput? = null
            private set
        var lastReorderPhotoIds: List<String>? = null
            private set

        override suspend fun fetchHostListings(): ListingResult<List<HostListing>> {
            fetchHostListingsCallCount += 1
            return fetchHostListingsResponses.removeFirst()
        }

        override suspend fun fetchHostListing(id: String): ListingResult<HostListing> =
            fetchHostListingResponses.removeFirst()

        override suspend fun createHostListing(input: HostListingInput): ListingResult<HostListing> {
            createCallCount += 1
            lastCreateInput = input
            return createResponses.removeFirst()
        }

        override suspend fun updateHostListing(id: String, input: HostListingInput): ListingResult<HostListing> =
            updateResponses.removeFirst()

        override suspend fun updateHostListingStatus(
            id: String,
            status: HostMutableListingStatus
        ): ListingResult<HostListing> {
            updateStatusCallCount += 1
            return updateStatusResponses.removeFirst()
        }

        override suspend fun uploadListingPhoto(
            listingId: String,
            payload: ListingPhotoUploadPayload
        ): ListingResult<UploadedListingPhoto> {
            uploadPhotoCallCount += 1
            return uploadPhotoResponses.removeFirst()
        }

        override suspend fun reorderListingPhotos(
            listingId: String,
            photoIds: List<String>
        ): ListingResult<HostListing> {
            lastReorderPhotoIds = photoIds
            return reorderResponses.removeFirst()
        }

        override suspend fun setListingCoverPhoto(listingId: String, photoId: String): ListingResult<HostListing> =
            setCoverResponses.removeFirst()

        override suspend fun deleteListingPhoto(listingId: String, photoId: String): ListingResult<HostListing> =
            deletePhotoResponses.removeFirst()

        override suspend fun fetchPublicListings(): ListingResult<List<PublicListingSummary>> =
            throw AssertionError("Unexpected fetchPublicListings call")

        override fun resolvePhotoUrl(path: String?): String? =
            path?.let { resolveMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }
    }
}
