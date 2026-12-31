package com.miniairbnb.app.domain

const val MIN_REVIEW_RATING = 1
const val MAX_REVIEW_RATING = 5
const val MIN_REVIEW_COMMENT_LENGTH = 10
const val MAX_REVIEW_COMMENT_LENGTH = 1500
const val MAX_HOST_REPLY_LENGTH = 1000
const val DEFAULT_FAVORITE_NETWORK_ERROR_MESSAGE =
    "Unable to connect. Check your connection and try again."
const val DEFAULT_REVIEW_NETWORK_ERROR_MESSAGE =
    "Unable to connect. Check your connection and try again."

private const val HTTP_BAD_REQUEST = 400
private const val HTTP_FORBIDDEN = 403
private const val HTTP_NOT_FOUND = 404
private const val HTTP_CONFLICT = 409
private const val REVIEW_VALIDATION_ERROR_CODE = "VALIDATION_ERROR"

// Privacy-safe guest author projection matching OpenAPI; omits email and phone.
data class ReviewAuthor(
    val id: String,
    val fullName: String,
    val avatarUrl: String? = null
)

// Post-stay guest review with optional one-time public host reply; omits private fields.
data class ReviewItem(
    val id: String,
    val bookingId: String,
    val listingId: String,
    val guestId: String,
    val rating: Int,
    val comment: String,
    val hostReply: String? = null,
    val hostRepliedAt: String? = null,
    val createdAt: String,
    val guest: ReviewAuthor
) {
    val hasHostReply: Boolean
        get() = !hostReply.isNullOrBlank()
}

// Privacy-safe listing projection embedded in host reviews; omits full_address and check_in_instructions.
data class HostReviewListingSummary(
    val id: String,
    val title: String,
    val city: String,
    val neighborhood: String,
    val coverPhotoUrl: String? = null
)

data class HostReviewItem(
    val id: String,
    val bookingId: String,
    val listingId: String,
    val guestId: String,
    val rating: Int,
    val comment: String,
    val hostReply: String? = null,
    val hostRepliedAt: String? = null,
    val createdAt: String,
    val guest: ReviewAuthor,
    val listing: HostReviewListingSummary
) {
    val hasHostReply: Boolean
        get() = !hostReply.isNullOrBlank()

    fun toReviewItem(): ReviewItem = ReviewItem(
        id = id,
        bookingId = bookingId,
        listingId = listingId,
        guestId = guestId,
        rating = rating,
        comment = comment,
        hostReply = hostReply,
        hostRepliedAt = hostRepliedAt,
        createdAt = createdAt,
        guest = guest
    )
}

data class ListingRatingSummary(
    val listingId: String,
    val avgRating: Double?,
    val reviewCount: Int
)

data class FavoriteItem(
    val listing: PublicListingSummary,
    val favoritedAt: String
) {
    val id: String
        get() = listing.id
}

data class CreateBookingReviewPayload(
    val rating: Int,
    val comment: String
)

data class CreateBookingReviewResultData(
    val review: ReviewItem,
    val listingRating: ListingRatingSummary
)

sealed interface FavoriteResult<out T> {
    data class Success<out T>(val data: T) : FavoriteResult<T>

    data class NetworkError(
        val message: String = DEFAULT_FAVORITE_NETWORK_ERROR_MESSAGE
    ) : FavoriteResult<Nothing>

    data object Unauthorized : FavoriteResult<Nothing>

    data class ApiError(
        val statusCode: Int,
        val code: String,
        val message: String,
        val fieldErrors: Map<String, String> = emptyMap()
    ) : FavoriteResult<Nothing> {
        val isForbidden: Boolean
            get() = statusCode == HTTP_FORBIDDEN

        val isNotFound: Boolean
            get() = statusCode == HTTP_NOT_FOUND

        val isConflict: Boolean
            get() = statusCode == HTTP_CONFLICT
    }
}

sealed interface ReviewResult<out T> {
    data class Success<out T>(val data: T) : ReviewResult<T>

    data class NetworkError(
        val message: String = DEFAULT_REVIEW_NETWORK_ERROR_MESSAGE
    ) : ReviewResult<Nothing>

    data object Unauthorized : ReviewResult<Nothing>

    data class ApiError(
        val statusCode: Int,
        val code: String,
        val message: String,
        val fieldErrors: Map<String, String> = emptyMap()
    ) : ReviewResult<Nothing> {
        val isForbidden: Boolean
            get() = statusCode == HTTP_FORBIDDEN

        val isNotFound: Boolean
            get() = statusCode == HTTP_NOT_FOUND

        val isConflict: Boolean
            get() = statusCode == HTTP_CONFLICT
    }
}

// Count Unicode code points so client length checks match PostgreSQL length(text) and backend Zod schemas.
fun countUnicodeCodePoints(value: String): Int = value.codePointCount(0, value.length)

fun validateReviewInput(rating: Int, comment: String): ReviewResult<CreateBookingReviewPayload> {
    val fieldErrors = linkedMapOf<String, String>()

    if (rating !in MIN_REVIEW_RATING..MAX_REVIEW_RATING) {
        fieldErrors["rating"] =
            "Please select a rating between $MIN_REVIEW_RATING and $MAX_REVIEW_RATING stars."
    }

    val trimmedComment = comment.trim()
    if ('\u0000' in comment) {
        fieldErrors["comment"] = "Review comment contains invalid characters."
    } else {
        val codePointLength = countUnicodeCodePoints(trimmedComment)
        if (codePointLength < MIN_REVIEW_COMMENT_LENGTH) {
            fieldErrors["comment"] =
                "Review comment must be at least $MIN_REVIEW_COMMENT_LENGTH characters."
        } else if (codePointLength > MAX_REVIEW_COMMENT_LENGTH) {
            fieldErrors["comment"] =
                "Review comment must be at most $MAX_REVIEW_COMMENT_LENGTH characters."
        }
    }

    if (fieldErrors.isNotEmpty()) {
        val message = fieldErrors["rating"]
            ?: fieldErrors["comment"]
            ?: "Please check your review and try again."
        return ReviewResult.ApiError(
            statusCode = HTTP_BAD_REQUEST,
            code = REVIEW_VALIDATION_ERROR_CODE,
            message = message,
            fieldErrors = fieldErrors
        )
    }

    return ReviewResult.Success(
        CreateBookingReviewPayload(
            rating = rating,
            comment = trimmedComment
        )
    )
}

// Mirror backend NUL-byte and trimmed length guards for one-time public host replies.
fun validateHostReplyInput(hostReply: String): ReviewResult<String> {
    if ('\u0000' in hostReply) {
        val message = "Reply contains invalid characters."
        return ReviewResult.ApiError(
            statusCode = HTTP_BAD_REQUEST,
            code = REVIEW_VALIDATION_ERROR_CODE,
            message = message,
            fieldErrors = mapOf("host_reply" to message)
        )
    }

    val trimmed = hostReply.trim()
    val codePointLength = countUnicodeCodePoints(trimmed)
    if (codePointLength == 0) {
        val message = "Please enter a reply before posting."
        return ReviewResult.ApiError(
            statusCode = HTTP_BAD_REQUEST,
            code = REVIEW_VALIDATION_ERROR_CODE,
            message = message,
            fieldErrors = mapOf("host_reply" to message)
        )
    }

    if (codePointLength > MAX_HOST_REPLY_LENGTH) {
        val message = "Reply must be at most $MAX_HOST_REPLY_LENGTH characters."
        return ReviewResult.ApiError(
            statusCode = HTTP_BAD_REQUEST,
            code = REVIEW_VALIDATION_ERROR_CODE,
            message = message,
            fieldErrors = mapOf("host_reply" to message)
        )
    }

    return ReviewResult.Success(trimmed)
}
