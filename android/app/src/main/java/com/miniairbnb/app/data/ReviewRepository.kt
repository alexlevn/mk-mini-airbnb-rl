package com.miniairbnb.app.data

import com.miniairbnb.app.domain.CreateBookingReviewResultData
import com.miniairbnb.app.domain.HostReviewItem
import com.miniairbnb.app.domain.HostReviewListingSummary
import com.miniairbnb.app.domain.ListingRatingSummary
import com.miniairbnb.app.domain.MAX_REVIEW_RATING
import com.miniairbnb.app.domain.MIN_REVIEW_RATING
import com.miniairbnb.app.domain.ReviewAuthor
import com.miniairbnb.app.domain.ReviewItem
import com.miniairbnb.app.domain.ReviewResult
import com.miniairbnb.app.domain.resolveMediaUrl as resolveDomainMediaUrl
import com.miniairbnb.app.domain.validateHostReplyInput
import com.miniairbnb.app.domain.validateReviewInput
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import retrofit2.Response

interface ReviewRepository {
    suspend fun createBookingReview(
        bookingId: String,
        rating: Int,
        comment: String
    ): ReviewResult<CreateBookingReviewResultData>

    suspend fun replyToReview(reviewId: String, hostReply: String): ReviewResult<ReviewItem>

    suspend fun fetchHostReviews(listingId: String? = null): ReviewResult<List<HostReviewItem>>

    fun resolveMediaUrl(path: String?): String?
}

class RemoteReviewRepository(
    private val api: ReviewApi,
    private val tokenStore: TokenStore,
    private val json: Json,
    private val apiBaseUrl: String
) : ReviewRepository {
    override suspend fun createBookingReview(
        bookingId: String,
        rating: Int,
        comment: String
    ): ReviewResult<CreateBookingReviewResultData> {
        val token = readValidFavoriteOrReviewToken(tokenStore) ?: return ReviewResult.Unauthorized
        val trimmedBookingId = sanitizeFavoriteOrReviewPathId(bookingId)
            ?: return invalidReviewPathIdError("Booking ID is invalid.")
        val validatedPayload = when (val validation = validateReviewInput(rating = rating, comment = comment)) {
            is ReviewResult.Success -> validation.data
            is ReviewResult.ApiError -> return validation
            is ReviewResult.NetworkError -> return validation
            ReviewResult.Unauthorized -> return ReviewResult.Unauthorized
        }

        return when (
            val call = executeReviewRequest {
                api.createBookingReview(
                    authorization = favoriteOrReviewBearerHeader(token),
                    bookingId = trimmedBookingId,
                    body = CreateBookingReviewRequestDto(
                        rating = validatedPayload.rating,
                        comment = validatedPayload.comment
                    )
                )
            }
        ) {
            ReviewRawCallResult.NetworkFailure -> ReviewResult.NetworkError()
            ReviewRawCallResult.InvalidPayload -> invalidReviewResponseError()
            is ReviewRawCallResult.Http -> handleCreateBookingReviewResponse(call.response)
        }
    }

    override suspend fun replyToReview(reviewId: String, hostReply: String): ReviewResult<ReviewItem> {
        val token = readValidFavoriteOrReviewToken(tokenStore) ?: return ReviewResult.Unauthorized
        val trimmedReviewId = sanitizeFavoriteOrReviewPathId(reviewId)
            ?: return invalidReviewPathIdError("Review ID is invalid.")
        val validatedReply = when (val validation = validateHostReplyInput(hostReply = hostReply)) {
            is ReviewResult.Success -> validation.data
            is ReviewResult.ApiError -> return validation
            is ReviewResult.NetworkError -> return validation
            ReviewResult.Unauthorized -> return ReviewResult.Unauthorized
        }

        return when (
            val call = executeReviewRequest {
                api.replyToReview(
                    authorization = favoriteOrReviewBearerHeader(token),
                    reviewId = trimmedReviewId,
                    body = ReplyToReviewRequestDto(hostReply = validatedReply)
                )
            }
        ) {
            ReviewRawCallResult.NetworkFailure -> ReviewResult.NetworkError()
            ReviewRawCallResult.InvalidPayload -> invalidReviewResponseError()
            is ReviewRawCallResult.Http -> handleReplyToReviewResponse(call.response)
        }
    }

    override suspend fun fetchHostReviews(listingId: String?): ReviewResult<List<HostReviewItem>> {
        val token = readValidFavoriteOrReviewToken(tokenStore) ?: return ReviewResult.Unauthorized
        val normalizedListingId = if (listingId == null || listingId.isBlank()) {
            null
        } else {
            sanitizeFavoriteOrReviewPathId(listingId) ?: return invalidReviewPathIdError("Listing ID is invalid.")
        }

        return when (
            val call = executeReviewRequest {
                api.listHostReviews(
                    authorization = favoriteOrReviewBearerHeader(token),
                    listingId = normalizedListingId
                )
            }
        ) {
            ReviewRawCallResult.NetworkFailure -> ReviewResult.NetworkError()
            ReviewRawCallResult.InvalidPayload -> invalidReviewResponseError()
            is ReviewRawCallResult.Http -> handleHostReviewsResponse(call.response)
        }
    }

    override fun resolveMediaUrl(path: String?): String? =
        path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

    private fun handleCreateBookingReviewResponse(
        response: Response<CreateBookingReviewResponseDto>
    ): ReviewResult<CreateBookingReviewResultData> {
        if (response.code() == REVIEW_HTTP_CREATED) {
            val payload = response.body()
                ?: return invalidReviewResponseError(statusCode = response.code())
            val review = payload.review.toDomainOrNull()
                ?: return invalidReviewResponseError(statusCode = response.code())
            val listingRating = payload.listingRating.toDomainOrNull()
                ?: return invalidReviewResponseError(statusCode = response.code())
            return ReviewResult.Success(
                CreateBookingReviewResultData(
                    review = review,
                    listingRating = listingRating
                )
            )
        }
        return mapReviewHttpError(response = response, json = json)
    }

    private fun handleReplyToReviewResponse(response: Response<ReplyToReviewResponseDto>): ReviewResult<ReviewItem> {
        if (response.code() == REVIEW_HTTP_OK) {
            val payload = response.body()
                ?: return invalidReviewResponseError(statusCode = response.code())
            val review = payload.review.toDomainOrNull()
                ?: return invalidReviewResponseError(statusCode = response.code())
            return ReviewResult.Success(review)
        }
        return mapReviewHttpError(response = response, json = json)
    }

    private fun handleHostReviewsResponse(
        response: Response<HostReviewsResponseDto>
    ): ReviewResult<List<HostReviewItem>> {
        if (response.code() == REVIEW_HTTP_OK) {
            val payload = response.body()
                ?: return invalidReviewResponseError(statusCode = response.code())
            val reviews = payload.reviews.map { dto ->
                dto.toDomainOrNull() ?: return invalidReviewResponseError(statusCode = response.code())
            }
            return ReviewResult.Success(reviews)
        }
        return mapReviewHttpError(response = response, json = json)
    }
}

private const val REVIEW_HTTP_OK = 200
private const val REVIEW_HTTP_CREATED = 201
private const val REVIEW_HTTP_BAD_REQUEST = 400
private const val REVIEW_HTTP_UNAUTHORIZED = 401
private const val MIN_REVIEW_AVG_RATING = 1.0
private const val MAX_REVIEW_AVG_RATING = 5.0
private const val REVIEW_VALIDATION_ERROR_CODE = "VALIDATION_ERROR"
private const val REVIEW_INVALID_RESPONSE_CODE = "INVALID_RESPONSE"

private sealed interface ReviewRawCallResult<out T> {
    data class Http<T>(val response: Response<T>) : ReviewRawCallResult<T>

    data object NetworkFailure : ReviewRawCallResult<Nothing>

    data object InvalidPayload : ReviewRawCallResult<Nothing>
}

private suspend fun <T> executeReviewRequest(call: suspend () -> Response<T>): ReviewRawCallResult<T> = try {
    ReviewRawCallResult.Http(call())
} catch (e: CancellationException) {
    throw e
} catch (_: IOException) {
    ReviewRawCallResult.NetworkFailure
} catch (_: SerializationException) {
    ReviewRawCallResult.InvalidPayload
} catch (_: IllegalArgumentException) {
    ReviewRawCallResult.InvalidPayload
}

private fun mapReviewHttpError(response: Response<*>, json: Json): ReviewResult<Nothing> {
    val statusCode = response.code()
    // Never clear tokenStore on 401 here; auth session lifecycle owns token invalidation.
    if (statusCode == REVIEW_HTTP_UNAUTHORIZED) {
        return ReviewResult.Unauthorized
    }

    val parsed = parseFavoriteOrReviewHttpError(response = response, json = json)
    return ReviewResult.ApiError(
        statusCode = parsed.statusCode,
        code = parsed.code,
        message = parsed.message,
        fieldErrors = parsed.fieldErrors
    )
}

internal fun ReviewAuthorDto.toDomainOrNull(): ReviewAuthor? {
    if (id.isBlank() || fullName.isBlank()) {
        return null
    }
    return ReviewAuthor(
        id = id,
        fullName = fullName,
        avatarUrl = avatarUrl?.trim()?.takeIf { it.isNotEmpty() }
    )
}

internal fun ReviewItemDto.toDomainOrNull(): ReviewItem? {
    val parsedGuest = guest.toDomainOrNull() ?: return null
    if (
        id.isBlank() ||
        bookingId.isBlank() ||
        listingId.isBlank() ||
        guestId.isBlank() ||
        rating !in MIN_REVIEW_RATING..MAX_REVIEW_RATING ||
        comment.isBlank() ||
        createdAt.isBlank() ||
        (hostReply != null && hostReply.isBlank()) ||
        (hostRepliedAt != null && hostRepliedAt.isBlank()) ||
        (hostReply == null && hostRepliedAt != null)
    ) {
        return null
    }

    return ReviewItem(
        id = id,
        bookingId = bookingId,
        listingId = listingId,
        guestId = guestId,
        rating = rating,
        comment = comment,
        hostReply = hostReply?.trim()?.takeIf { it.isNotEmpty() },
        hostRepliedAt = hostRepliedAt?.trim()?.takeIf { it.isNotEmpty() },
        createdAt = createdAt,
        guest = parsedGuest
    )
}

internal fun HostReviewListingSummaryDto.toDomainOrNull(): HostReviewListingSummary? {
    if (id.isBlank() || title.isBlank() || city.isBlank() || neighborhood.isBlank()) {
        return null
    }
    return HostReviewListingSummary(
        id = id,
        title = title,
        city = city,
        neighborhood = neighborhood,
        coverPhotoUrl = coverPhotoUrl?.trim()?.takeIf { it.isNotEmpty() }
    )
}

internal fun HostReviewItemDto.toDomainOrNull(): HostReviewItem? {
    val parsedGuest = guest.toDomainOrNull() ?: return null
    val parsedListing = listing.toDomainOrNull() ?: return null
    if (
        id.isBlank() ||
        bookingId.isBlank() ||
        listingId.isBlank() ||
        guestId.isBlank() ||
        rating !in MIN_REVIEW_RATING..MAX_REVIEW_RATING ||
        comment.isBlank() ||
        createdAt.isBlank() ||
        (hostReply != null && hostReply.isBlank()) ||
        (hostRepliedAt != null && hostRepliedAt.isBlank()) ||
        (hostReply == null && hostRepliedAt != null)
    ) {
        return null
    }

    return HostReviewItem(
        id = id,
        bookingId = bookingId,
        listingId = listingId,
        guestId = guestId,
        rating = rating,
        comment = comment,
        hostReply = hostReply?.trim()?.takeIf { it.isNotEmpty() },
        hostRepliedAt = hostRepliedAt?.trim()?.takeIf { it.isNotEmpty() },
        createdAt = createdAt,
        guest = parsedGuest,
        listing = parsedListing
    )
}

internal fun ListingRatingSummaryDto.toDomainOrNull(): ListingRatingSummary? {
    if (
        listingId.isBlank() ||
        reviewCount < 0 ||
        (avgRating != null && (!avgRating.isFinite() || avgRating !in MIN_REVIEW_AVG_RATING..MAX_REVIEW_AVG_RATING))
    ) {
        return null
    }
    return ListingRatingSummary(
        listingId = listingId,
        avgRating = avgRating,
        reviewCount = reviewCount
    )
}

private fun invalidReviewPathIdError(message: String): ReviewResult.ApiError = ReviewResult.ApiError(
    statusCode = REVIEW_HTTP_BAD_REQUEST,
    code = REVIEW_VALIDATION_ERROR_CODE,
    message = message
)

private fun invalidReviewResponseError(statusCode: Int = 0): ReviewResult.ApiError = ReviewResult.ApiError(
    statusCode = statusCode,
    code = REVIEW_INVALID_RESPONSE_CODE,
    message = ""
)
