package com.miniairbnb.app.data

import com.miniairbnb.app.domain.FavoriteItem
import com.miniairbnb.app.domain.FavoriteResult
import com.miniairbnb.app.domain.resolveMediaUrl as resolveDomainMediaUrl
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import retrofit2.Response

interface FavoriteRepository {
    suspend fun fetchFavorites(): FavoriteResult<List<FavoriteItem>>

    suspend fun addFavorite(listingId: String): FavoriteResult<FavoriteItem>

    suspend fun removeFavorite(listingId: String): FavoriteResult<String>

    fun resolveMediaUrl(path: String?): String?
}

class RemoteFavoriteRepository(
    private val api: FavoriteApi,
    private val tokenStore: TokenStore,
    private val json: Json,
    private val apiBaseUrl: String
) : FavoriteRepository {
    override suspend fun fetchFavorites(): FavoriteResult<List<FavoriteItem>> {
        val token = readValidFavoriteOrReviewToken(tokenStore) ?: return FavoriteResult.Unauthorized

        return when (
            val call = executeFavoriteRequest {
                api.listFavorites(authorization = favoriteOrReviewBearerHeader(token))
            }
        ) {
            FavoriteRawCallResult.NetworkFailure -> FavoriteResult.NetworkError()
            FavoriteRawCallResult.InvalidPayload -> invalidFavoriteResponseError()
            is FavoriteRawCallResult.Http -> handleListFavoritesResponse(call.response)
        }
    }

    override suspend fun addFavorite(listingId: String): FavoriteResult<FavoriteItem> {
        val token = readValidFavoriteOrReviewToken(tokenStore) ?: return FavoriteResult.Unauthorized
        val trimmedId = sanitizeFavoriteOrReviewPathId(listingId) ?: return invalidFavoriteListingIdError()

        return when (
            val call = executeFavoriteRequest {
                api.addFavorite(
                    authorization = favoriteOrReviewBearerHeader(token),
                    listingId = trimmedId
                )
            }
        ) {
            FavoriteRawCallResult.NetworkFailure -> FavoriteResult.NetworkError()
            FavoriteRawCallResult.InvalidPayload -> invalidFavoriteResponseError()
            is FavoriteRawCallResult.Http -> handleAddFavoriteResponse(call.response)
        }
    }

    override suspend fun removeFavorite(listingId: String): FavoriteResult<String> {
        val token = readValidFavoriteOrReviewToken(tokenStore) ?: return FavoriteResult.Unauthorized
        val trimmedId = sanitizeFavoriteOrReviewPathId(listingId) ?: return invalidFavoriteListingIdError()

        return when (
            val call = executeFavoriteRequest {
                api.removeFavorite(
                    authorization = favoriteOrReviewBearerHeader(token),
                    listingId = trimmedId
                )
            }
        ) {
            FavoriteRawCallResult.NetworkFailure -> FavoriteResult.NetworkError()
            FavoriteRawCallResult.InvalidPayload -> invalidFavoriteResponseError()
            is FavoriteRawCallResult.Http -> handleRemoveFavoriteResponse(call.response)
        }
    }

    override fun resolveMediaUrl(path: String?): String? =
        path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

    private fun handleListFavoritesResponse(
        response: Response<FavoritesListResponseDto>
    ): FavoriteResult<List<FavoriteItem>> {
        if (response.code() == FAVORITE_HTTP_OK) {
            val payload = response.body()
                ?: return invalidFavoriteResponseError(statusCode = response.code())
            val items = payload.favorites.map { dto ->
                dto.toDomainOrNull() ?: return invalidFavoriteResponseError(statusCode = response.code())
            }
            return FavoriteResult.Success(items)
        }
        return mapFavoriteHttpError(response = response, json = json)
    }

    private fun handleAddFavoriteResponse(response: Response<AddFavoriteResponseDto>): FavoriteResult<FavoriteItem> {
        if (response.code() == FAVORITE_HTTP_OK) {
            val payload = response.body()
                ?: return invalidFavoriteResponseError(statusCode = response.code())
            if (!payload.isFavorited) {
                return invalidFavoriteResponseError(statusCode = response.code())
            }
            val item = payload.favorite.toDomainOrNull()
                ?: return invalidFavoriteResponseError(statusCode = response.code())
            return FavoriteResult.Success(item)
        }
        return mapFavoriteHttpError(response = response, json = json)
    }

    private fun handleRemoveFavoriteResponse(response: Response<RemoveFavoriteResponseDto>): FavoriteResult<String> {
        if (response.code() == FAVORITE_HTTP_OK) {
            val payload = response.body()
                ?: return invalidFavoriteResponseError(statusCode = response.code())
            if (payload.isFavorited || payload.listingId.isBlank()) {
                return invalidFavoriteResponseError(statusCode = response.code())
            }
            return FavoriteResult.Success(payload.listingId)
        }
        return mapFavoriteHttpError(response = response, json = json)
    }
}

private const val FAVORITE_HTTP_OK = 200
private const val FAVORITE_HTTP_BAD_REQUEST = 400
private const val FAVORITE_HTTP_UNAUTHORIZED = 401
private const val FAVORITE_VALIDATION_ERROR_CODE = "VALIDATION_ERROR"
private const val FAVORITE_INVALID_RESPONSE_CODE = "INVALID_RESPONSE"

private sealed interface FavoriteRawCallResult<out T> {
    data class Http<T>(val response: Response<T>) : FavoriteRawCallResult<T>

    data object NetworkFailure : FavoriteRawCallResult<Nothing>

    data object InvalidPayload : FavoriteRawCallResult<Nothing>
}

// Preserve code and message even if a server error returns a non-object details field.
@Serializable
private data class MinimalErrorDetailDto(
    @SerialName("code")
    val code: String,
    @SerialName("message")
    val message: String
)

@Serializable
private data class MinimalErrorEnvelopeDto(
    @SerialName("error")
    val error: MinimalErrorDetailDto
)

internal data class ParsedHttpErrorEnvelope(
    val statusCode: Int,
    val code: String,
    val message: String,
    val fieldErrors: Map<String, String>
)

private suspend fun <T> executeFavoriteRequest(call: suspend () -> Response<T>): FavoriteRawCallResult<T> = try {
    FavoriteRawCallResult.Http(call())
} catch (e: CancellationException) {
    throw e
} catch (_: IOException) {
    FavoriteRawCallResult.NetworkFailure
} catch (_: SerializationException) {
    FavoriteRawCallResult.InvalidPayload
} catch (_: IllegalArgumentException) {
    FavoriteRawCallResult.InvalidPayload
}

internal suspend fun readValidFavoriteOrReviewToken(tokenStore: TokenStore): String? {
    val rawToken = tokenStore.readToken() ?: return null
    val trimmed = rawToken.trim()
    if (trimmed.isEmpty() || !isSafeFavoriteOrReviewHeaderToken(trimmed)) {
        return null
    }
    return trimmed
}

internal fun favoriteOrReviewBearerHeader(token: String): String = "Bearer $token"

private fun isSafeFavoriteOrReviewHeaderToken(token: String): Boolean =
    token.none { it == '\r' || it == '\n' || it == '\u0000' }

private fun mapFavoriteHttpError(response: Response<*>, json: Json): FavoriteResult<Nothing> {
    val statusCode = response.code()
    // Never clear tokenStore on 401 here; auth session lifecycle owns token invalidation.
    if (statusCode == FAVORITE_HTTP_UNAUTHORIZED) {
        return FavoriteResult.Unauthorized
    }

    val parsed = parseFavoriteOrReviewHttpError(response = response, json = json)
    return FavoriteResult.ApiError(
        statusCode = parsed.statusCode,
        code = parsed.code,
        message = parsed.message,
        fieldErrors = parsed.fieldErrors
    )
}

internal fun parseFavoriteOrReviewHttpError(response: Response<*>, json: Json): ParsedHttpErrorEnvelope {
    val statusCode = response.code()
    val rawBody = readRawFavoriteOrReviewErrorBody(response)
    val decoded = decodeFavoriteOrReviewErrorEnvelope(rawBody = rawBody, json = json)
    val fallback = if (decoded == null) {
        decodeMinimalFavoriteOrReviewErrorEnvelope(rawBody = rawBody, json = json)
    } else {
        null
    }
    val rawCode = decoded?.error?.code ?: fallback?.error?.code
    val rawMessage = decoded?.error?.message ?: fallback?.error?.message
    val code = rawCode?.trim()?.takeIf { it.isNotEmpty() } ?: "HTTP_$statusCode"
    val message = rawMessage?.trim().orEmpty()
    val fieldErrors = extractFavoriteOrReviewFieldErrors(details = decoded?.error?.details, fallbackMessage = message)

    return ParsedHttpErrorEnvelope(
        statusCode = statusCode,
        code = code,
        message = message,
        fieldErrors = fieldErrors
    )
}

private fun decodeFavoriteOrReviewErrorEnvelope(rawBody: String?, json: Json): ErrorResponseDto? {
    if (rawBody.isNullOrBlank()) {
        return null
    }
    return try {
        json.decodeFromString<ErrorResponseDto>(rawBody)
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }
}

private fun decodeMinimalFavoriteOrReviewErrorEnvelope(rawBody: String?, json: Json): MinimalErrorEnvelopeDto? {
    if (rawBody.isNullOrBlank()) {
        return null
    }
    return try {
        json.decodeFromString<MinimalErrorEnvelopeDto>(rawBody)
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }
}

private fun extractFavoriteOrReviewFieldErrors(details: JsonObject?, fallbackMessage: String): Map<String, String> {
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
    if (!field.isNullOrEmpty() && fallbackMessage.isNotEmpty() && !errors.containsKey(field)) {
        errors[field] = fallbackMessage
    }

    return errors
}

private fun readRawFavoriteOrReviewErrorBody(response: Response<*>): String? = try {
    response.errorBody()?.use { it.string() }
} catch (_: IOException) {
    null
}

private fun FavoriteItemDto.toDomainOrNull(): FavoriteItem? {
    if (favoritedAt.isBlank()) {
        return null
    }
    val mappedListing = listing.toPublicListingSummaryDomainOrNull() ?: return null
    return FavoriteItem(
        listing = mappedListing.copy(isFavorited = true),
        favoritedAt = favoritedAt
    )
}

// Reject path traversal or delimiter characters before interpolating into URL path segments.
internal fun sanitizeFavoriteOrReviewPathId(rawId: String): String? {
    val trimmed = rawId.trim()
    if (
        trimmed.isEmpty() ||
        trimmed == "." ||
        trimmed == ".." ||
        trimmed.any { ch ->
            ch == '/' || ch == '\\' || ch == '?' || ch == '#' || ch == '\r' || ch == '\n' || ch == '\u0000'
        }
    ) {
        return null
    }
    return trimmed
}

private fun invalidFavoriteListingIdError(): FavoriteResult.ApiError = FavoriteResult.ApiError(
    statusCode = FAVORITE_HTTP_BAD_REQUEST,
    code = FAVORITE_VALIDATION_ERROR_CODE,
    message = "Listing ID is invalid."
)

private fun invalidFavoriteResponseError(statusCode: Int = 0): FavoriteResult.ApiError = FavoriteResult.ApiError(
    statusCode = statusCode,
    code = FAVORITE_INVALID_RESPONSE_CODE,
    message = ""
)
