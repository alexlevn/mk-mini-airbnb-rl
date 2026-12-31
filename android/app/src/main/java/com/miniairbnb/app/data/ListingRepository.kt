package com.miniairbnb.app.data

import com.miniairbnb.app.domain.CancellationPolicy
import com.miniairbnb.app.domain.HostListing
import com.miniairbnb.app.domain.HostListingInput
import com.miniairbnb.app.domain.HostMutableListingStatus
import com.miniairbnb.app.domain.ListingAmenity
import com.miniairbnb.app.domain.ListingPhoto
import com.miniairbnb.app.domain.ListingPhotoUploadPayload
import com.miniairbnb.app.domain.ListingResult
import com.miniairbnb.app.domain.ListingStatus
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.PublicListingSummary
import com.miniairbnb.app.domain.UploadedListingPhoto
import com.miniairbnb.app.domain.deduplicateListingAmenities
import com.miniairbnb.app.domain.normalizeOptionalListingText
import com.miniairbnb.app.domain.resolveMediaUrl
import java.io.IOException
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Response

interface ListingRepository {
    suspend fun fetchHostListings(): ListingResult<List<HostListing>>

    suspend fun fetchHostListing(id: String): ListingResult<HostListing>

    suspend fun createHostListing(input: HostListingInput): ListingResult<HostListing>

    suspend fun updateHostListing(id: String, input: HostListingInput): ListingResult<HostListing>

    suspend fun updateHostListingStatus(id: String, status: HostMutableListingStatus): ListingResult<HostListing>

    suspend fun uploadListingPhoto(
        listingId: String,
        payload: ListingPhotoUploadPayload
    ): ListingResult<UploadedListingPhoto>

    suspend fun reorderListingPhotos(listingId: String, photoIds: List<String>): ListingResult<HostListing>

    suspend fun setListingCoverPhoto(listingId: String, photoId: String): ListingResult<HostListing>

    suspend fun deleteListingPhoto(listingId: String, photoId: String): ListingResult<HostListing>

    suspend fun fetchPublicListings(): ListingResult<List<PublicListingSummary>>

    fun resolvePhotoUrl(path: String?): String?
}

class RemoteListingRepository(
    private val api: ListingApi,
    private val tokenStore: TokenStore,
    private val json: Json,
    private val apiBaseUrl: String
) : ListingRepository {
    override suspend fun fetchHostListings(): ListingResult<List<HostListing>> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()

        return when (val call = executeRequest { api.listHostListings(bearerHeader(token)) }) {
            RawCallResult.NetworkFailure -> ListingResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleHostListingsResponse(call.response)
        }
    }

    override suspend fun fetchHostListing(id: String): ListingResult<HostListing> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()

        return when (val call = executeRequest { api.getHostListing(bearerHeader(token), id) }) {
            RawCallResult.NetworkFailure -> ListingResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleHostListingResponse(call.response, expectedStatus = HTTP_OK)
        }
    }

    override suspend fun createHostListing(input: HostListingInput): ListingResult<HostListing> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()
        val body = CreateHostListingRequestDto(
            title = input.title.trim(),
            description = input.description.trim(),
            propertyType = input.propertyType.wireValue,
            city = input.city.trim(),
            neighborhood = input.neighborhood.trim(),
            fullAddress = input.fullAddress.trim(),
            checkInInstructions = normalizeOptionalListingText(input.checkInInstructions),
            houseRules = normalizeOptionalListingText(input.houseRules),
            maxGuests = input.maxGuests,
            bedrooms = input.bedrooms,
            beds = input.beds,
            bathrooms = input.bathrooms,
            amenities = deduplicateListingAmenities(input.amenities).map { it.wireValue },
            nightlyPriceCents = input.nightlyPriceCents,
            cleaningFeeCents = input.cleaningFeeCents,
            minNights = input.minNights,
            cancellationPolicy = input.cancellationPolicy.wireValue
        )

        return when (val call = executeRequest { api.createHostListing(bearerHeader(token), body) }) {
            RawCallResult.NetworkFailure -> ListingResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_CREATED)
            is RawCallResult.Http -> handleHostListingResponse(call.response, expectedStatus = HTTP_CREATED)
        }
    }

    override suspend fun updateHostListing(id: String, input: HostListingInput): ListingResult<HostListing> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()
        val body = UpdateHostListingRequestDto(
            title = input.title.trim(),
            description = input.description.trim(),
            propertyType = input.propertyType.wireValue,
            city = input.city.trim(),
            neighborhood = input.neighborhood.trim(),
            fullAddress = input.fullAddress.trim(),
            checkInInstructions = normalizeOptionalListingText(input.checkInInstructions),
            houseRules = normalizeOptionalListingText(input.houseRules),
            maxGuests = input.maxGuests,
            bedrooms = input.bedrooms,
            beds = input.beds,
            bathrooms = input.bathrooms,
            amenities = deduplicateListingAmenities(input.amenities).map { it.wireValue },
            nightlyPriceCents = input.nightlyPriceCents,
            cleaningFeeCents = input.cleaningFeeCents,
            minNights = input.minNights,
            cancellationPolicy = input.cancellationPolicy.wireValue
        )

        return when (val call = executeRequest { api.updateHostListing(bearerHeader(token), id, body) }) {
            RawCallResult.NetworkFailure -> ListingResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleHostListingResponse(call.response, expectedStatus = HTTP_OK)
        }
    }

    override suspend fun updateHostListingStatus(
        id: String,
        status: HostMutableListingStatus
    ): ListingResult<HostListing> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()
        val body = UpdateListingStatusRequestDto(status = status.wireValue)

        return when (val call = executeRequest { api.updateHostListingStatus(bearerHeader(token), id, body) }) {
            RawCallResult.NetworkFailure -> ListingResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleHostListingResponse(call.response, expectedStatus = HTTP_OK)
        }
    }

    override suspend fun uploadListingPhoto(
        listingId: String,
        payload: ListingPhotoUploadPayload
    ): ListingResult<UploadedListingPhoto> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()
        val normalizedMime = payload.mimeType.trim().lowercase(Locale.US)
        val mediaType = normalizedMime.toMediaTypeOrNull() ?: OCTET_STREAM_MEDIA_TYPE.toMediaType()
        val safeFilename = sanitizeFilename(payload.filename, normalizedMime)
        val requestBody = payload.bytes.toRequestBody(mediaType)
        val part = MultipartBody.Part.createFormData(PHOTO_PART_NAME, safeFilename, requestBody)

        return when (val call = executeRequest { api.uploadListingPhoto(bearerHeader(token), listingId, part) }) {
            RawCallResult.NetworkFailure -> ListingResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_CREATED)
            is RawCallResult.Http -> handlePhotoCreatedResponse(call.response)
        }
    }

    override suspend fun reorderListingPhotos(listingId: String, photoIds: List<String>): ListingResult<HostListing> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()
        val body = ReorderListingPhotosRequestDto(photoIds = photoIds)

        return when (val call = executeRequest { api.reorderListingPhotos(bearerHeader(token), listingId, body) }) {
            RawCallResult.NetworkFailure -> ListingResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleHostListingResponse(call.response, expectedStatus = HTTP_OK)
        }
    }

    override suspend fun setListingCoverPhoto(listingId: String, photoId: String): ListingResult<HostListing> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()

        return when (
            val call = executeRequest { api.setListingCoverPhoto(bearerHeader(token), listingId, photoId) }
        ) {
            RawCallResult.NetworkFailure -> ListingResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleHostListingResponse(call.response, expectedStatus = HTTP_OK)
        }
    }

    override suspend fun deleteListingPhoto(listingId: String, photoId: String): ListingResult<HostListing> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()

        return when (
            val call = executeRequest { api.deleteListingPhoto(bearerHeader(token), listingId, photoId) }
        ) {
            RawCallResult.NetworkFailure -> ListingResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleHostListingResponse(call.response, expectedStatus = HTTP_OK)
        }
    }

    override suspend fun fetchPublicListings(): ListingResult<List<PublicListingSummary>> =
        when (val call = executeRequest { api.listPublicListings() }) {
            RawCallResult.NetworkFailure -> ListingResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handlePublicListingsResponse(call.response)
        }

    override fun resolvePhotoUrl(path: String?): String? =
        path?.let { resolveMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

    private fun handleHostListingsResponse(
        response: Response<HostListingsResponseDto>
    ): ListingResult<List<HostListing>> {
        if (response.code() == HTTP_OK) {
            val dtoList = response.body()?.listings ?: return invalidResponseError(response.code())
            val mapped = dtoList.map { dto -> dto.toDomainOrNull() ?: return invalidResponseError(response.code()) }
            return ListingResult.Success(mapped)
        }
        return parseErrorEnvelope(statusCode = response.code(), rawBody = readRawErrorBody(response))
    }

    private fun handleHostListingResponse(
        response: Response<HostListingResponseDto>,
        expectedStatus: Int
    ): ListingResult<HostListing> {
        if (response.code() == expectedStatus) {
            val mapped = response.body()?.listing?.toDomainOrNull()
                ?: return invalidResponseError(response.code())
            return ListingResult.Success(mapped)
        }
        return parseErrorEnvelope(statusCode = response.code(), rawBody = readRawErrorBody(response))
    }

    private fun handlePhotoCreatedResponse(
        response: Response<ListingPhotoCreatedResponseDto>
    ): ListingResult<UploadedListingPhoto> {
        if (response.code() == HTTP_CREATED) {
            val body = response.body() ?: return invalidResponseError(response.code())
            val listing = body.listing.toDomainOrNull() ?: return invalidResponseError(response.code())
            val photo = body.photo.toDomainOrNull() ?: return invalidResponseError(response.code())
            return ListingResult.Success(UploadedListingPhoto(listing = listing, photo = photo))
        }
        return parseErrorEnvelope(statusCode = response.code(), rawBody = readRawErrorBody(response))
    }

    private fun handlePublicListingsResponse(
        response: Response<PublicListingsResponseDto>
    ): ListingResult<List<PublicListingSummary>> {
        if (response.code() == HTTP_OK) {
            val dtoList = response.body()?.listings ?: return invalidResponseError(response.code())
            val mapped = dtoList.map { dto -> dto.toDomainOrNull() ?: return invalidResponseError(response.code()) }
            return ListingResult.Success(mapped)
        }
        return parseErrorEnvelope(statusCode = response.code(), rawBody = readRawErrorBody(response))
    }

    private suspend fun readValidTokenOrClear(): String? {
        val rawToken = tokenStore.readToken() ?: return null
        val trimmed = rawToken.trim()
        if (trimmed.isEmpty() || !isSafeHeaderToken(trimmed)) {
            tokenStore.clearToken()
            return null
        }
        return trimmed
    }

    private suspend fun <T> executeRequest(call: suspend () -> Response<T>): RawCallResult<T> = try {
        RawCallResult.Http(call())
    } catch (e: CancellationException) {
        throw e
    } catch (_: IOException) {
        RawCallResult.NetworkFailure
    } catch (_: SerializationException) {
        RawCallResult.InvalidPayload
    } catch (_: IllegalArgumentException) {
        RawCallResult.InvalidPayload
    }

    private fun readRawErrorBody(response: Response<*>): String? = try {
        response.errorBody()?.use { it.string() }
    } catch (_: IOException) {
        null
    }

    private fun parseErrorEnvelope(statusCode: Int, rawBody: String?): ListingResult.ApiError {
        if (!rawBody.isNullOrBlank()) {
            val decoded = try {
                json.decodeFromString<ErrorResponseDto>(rawBody)
            } catch (_: SerializationException) {
                null
            } catch (_: IllegalArgumentException) {
                null
            }

            if (decoded != null && decoded.error.code.isNotBlank() && decoded.error.message.isNotBlank()) {
                val details = decoded.error.details
                return ListingResult.ApiError(
                    statusCode = statusCode,
                    code = decoded.error.code,
                    message = decoded.error.message,
                    fieldErrors = extractFieldErrors(details = details, fallbackMessage = decoded.error.message),
                    missingFields = extractMissingFields(details = details)
                )
            }
        }

        return ListingResult.ApiError(
            statusCode = statusCode,
            code = "HTTP_$statusCode",
            message = ""
        )
    }

    private fun extractFieldErrors(details: JsonObject?, fallbackMessage: String): Map<String, String> {
        if (details == null) {
            return emptyMap()
        }

        val errors = linkedMapOf<String, String>()
        val issues = details["issues"] as? JsonArray
        if (issues != null) {
            for (element in issues) {
                val issueObj = element as? JsonObject ?: continue
                val path = (issueObj["path"] as? JsonPrimitive)?.contentOrNull?.trim()
                val issueMessage = (issueObj["message"] as? JsonPrimitive)?.contentOrNull?.trim()
                if (!path.isNullOrEmpty() && !issueMessage.isNullOrEmpty() && !errors.containsKey(path)) {
                    errors[path] = issueMessage
                }
            }
        }

        val field = (details["field"] as? JsonPrimitive)?.contentOrNull?.trim()
        if (!field.isNullOrEmpty() && !errors.containsKey(field)) {
            errors[field] = fallbackMessage
        }

        return errors
    }

    private fun extractMissingFields(details: JsonObject?): List<String> {
        val rawArray = details?.get("missing_fields") as? JsonArray ?: return emptyList()
        val unique = linkedSetOf<String>()
        for (element in rawArray) {
            val value = (element as? JsonPrimitive)?.contentOrNull?.trim()
            if (!value.isNullOrEmpty()) {
                unique.add(value)
            }
        }
        return unique.toList()
    }

    private fun ListingPhotoDto.toDomainOrNull(): ListingPhoto? {
        if (id.isBlank() || listingId.isBlank() || url.isBlank() || sortOrder < 0 || createdAt.isBlank()) {
            return null
        }
        return ListingPhoto(
            id = id,
            listingId = listingId,
            url = url,
            sortOrder = sortOrder,
            createdAt = createdAt
        )
    }

    private fun HostListingDto.toDomainOrNull(): HostListing? {
        val parsedPropertyType = PropertyType.fromWireValue(propertyType) ?: return null
        val parsedPolicy = CancellationPolicy.fromWireValue(cancellationPolicy) ?: return null
        val parsedStatus = ListingStatus.fromWireValue(status) ?: return null
        val parsedAmenities = amenities.map { raw -> ListingAmenity.fromWireValue(raw) ?: return null }
        val parsedPhotos = photos.map { dto -> dto.toDomainOrNull() ?: return null }

        if (
            id.isBlank() ||
            hostId.isBlank() ||
            title.isBlank() ||
            createdAt.isBlank() ||
            updatedAt.isBlank() ||
            !bathrooms.isFinite() ||
            nightlyPriceCents < 0L ||
            cleaningFeeCents < 0L ||
            reviewCount < 0 ||
            (avgRating != null && !avgRating.isFinite())
        ) {
            return null
        }

        return HostListing(
            id = id,
            hostId = hostId,
            title = title,
            description = description,
            propertyType = parsedPropertyType,
            city = city,
            neighborhood = neighborhood,
            fullAddress = fullAddress,
            checkInInstructions = checkInInstructions,
            houseRules = houseRules,
            maxGuests = maxGuests,
            bedrooms = bedrooms,
            beds = beds,
            bathrooms = bathrooms,
            amenities = deduplicateListingAmenities(parsedAmenities),
            nightlyPriceCents = nightlyPriceCents,
            cleaningFeeCents = cleaningFeeCents,
            minNights = minNights,
            cancellationPolicy = parsedPolicy,
            status = parsedStatus,
            avgRating = avgRating,
            reviewCount = reviewCount,
            photos = parsedPhotos,
            createdAt = createdAt,
            updatedAt = updatedAt
        )
    }

    private fun PublicListingSummaryDto.toDomainOrNull(): PublicListingSummary? {
        val parsedPropertyType = PropertyType.fromWireValue(propertyType) ?: return null
        val parsedPolicy = CancellationPolicy.fromWireValue(cancellationPolicy) ?: return null
        val parsedStatus = ListingStatus.fromWireValue(status) ?: return null
        val parsedAmenities = amenities.map { raw -> ListingAmenity.fromWireValue(raw) ?: return null }
        val parsedPhotos = photos.map { dto -> dto.toDomainOrNull() ?: return null }

        if (
            id.isBlank() ||
            hostId.isBlank() ||
            title.isBlank() ||
            createdAt.isBlank() ||
            updatedAt.isBlank() ||
            !bathrooms.isFinite() ||
            nightlyPriceCents < 0L ||
            cleaningFeeCents < 0L ||
            reviewCount < 0 ||
            (avgRating != null && !avgRating.isFinite())
        ) {
            return null
        }

        return PublicListingSummary(
            id = id,
            hostId = hostId,
            title = title,
            description = description,
            propertyType = parsedPropertyType,
            city = city,
            neighborhood = neighborhood,
            houseRules = houseRules,
            maxGuests = maxGuests,
            bedrooms = bedrooms,
            beds = beds,
            bathrooms = bathrooms,
            amenities = deduplicateListingAmenities(parsedAmenities),
            nightlyPriceCents = nightlyPriceCents,
            cleaningFeeCents = cleaningFeeCents,
            minNights = minNights,
            cancellationPolicy = parsedPolicy,
            status = parsedStatus,
            avgRating = avgRating,
            reviewCount = reviewCount,
            photos = parsedPhotos,
            createdAt = createdAt,
            updatedAt = updatedAt,
            isFavorited = isFavorited
        )
    }

    // Strip characters that can break or inject into multipart Content-Disposition headers.
    private fun sanitizeFilename(rawFilename: String, normalizedMime: String): String {
        val cleaned = rawFilename
            .replace('\r', '_')
            .replace('\n', '_')
            .replace('"', '_')
            .replace('/', '_')
            .replace('\\', '_')
            .replace('\u0000', '_')
            .trim()
        if (cleaned.isNotEmpty()) {
            return cleaned
        }

        return when (normalizedMime) {
            "image/png" -> "photo.png"
            "image/webp" -> "photo.webp"
            else -> "photo.jpg"
        }
    }

    private fun bearerHeader(token: String): String = "Bearer $token"

    private fun isSafeHeaderToken(token: String): Boolean = token.none { it == '\r' || it == '\n' || it == '\u0000' }

    private fun unauthorizedError(): ListingResult.ApiError = ListingResult.ApiError(
        statusCode = HTTP_UNAUTHORIZED,
        code = UNAUTHORIZED_CODE,
        message = UNAUTHORIZED_MESSAGE
    )

    private fun invalidResponseError(statusCode: Int): ListingResult.ApiError = ListingResult.ApiError(
        statusCode = statusCode,
        code = INVALID_RESPONSE_CODE,
        message = ""
    )

    private sealed interface RawCallResult<out T> {
        data class Http<T>(val response: Response<T>) : RawCallResult<T>

        data object NetworkFailure : RawCallResult<Nothing>

        data object InvalidPayload : RawCallResult<Nothing>
    }

    private companion object {
        const val HTTP_OK = 200
        const val HTTP_CREATED = 201
        const val HTTP_UNAUTHORIZED = 401
        const val PHOTO_PART_NAME = "photo"
        const val OCTET_STREAM_MEDIA_TYPE = "application/octet-stream"
        const val UNAUTHORIZED_CODE = "UNAUTHORIZED"
        const val UNAUTHORIZED_MESSAGE = "Authentication is required."
        const val INVALID_RESPONSE_CODE = "INVALID_RESPONSE"
    }
}
