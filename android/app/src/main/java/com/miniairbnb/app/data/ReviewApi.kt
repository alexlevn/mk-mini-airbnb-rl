package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface ReviewApi {
    @POST("api/v1/bookings/{bookingId}/review")
    suspend fun createBookingReview(
        @Header("Authorization") authorization: String,
        @Path("bookingId") bookingId: String,
        @Body body: CreateBookingReviewRequestDto
    ): Response<CreateBookingReviewResponseDto>

    @POST("api/v1/reviews/{reviewId}/reply")
    suspend fun replyToReview(
        @Header("Authorization") authorization: String,
        @Path("reviewId") reviewId: String,
        @Body body: ReplyToReviewRequestDto
    ): Response<ReplyToReviewResponseDto>

    @GET("api/v1/host/reviews")
    suspend fun listHostReviews(
        @Header("Authorization") authorization: String,
        @Query("listing_id") listingId: String? = null
    ): Response<HostReviewsResponseDto>
}

// Privacy-safe guest author DTO matching OpenAPI; omits email and phone.
@Serializable
data class ReviewAuthorDto(
    @SerialName("id")
    val id: String,
    @SerialName("full_name")
    val fullName: String,
    @SerialName("avatar_url")
    val avatarUrl: String? = null
)

// Post-stay guest review DTO matching OpenAPI; omits private fields.
@Serializable
data class ReviewItemDto(
    @SerialName("id")
    val id: String,
    @SerialName("booking_id")
    val bookingId: String,
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("guest_id")
    val guestId: String,
    @SerialName("rating")
    val rating: Int,
    @SerialName("comment")
    val comment: String,
    @SerialName("host_reply")
    val hostReply: String? = null,
    @SerialName("host_replied_at")
    val hostRepliedAt: String? = null,
    @SerialName("created_at")
    val createdAt: String,
    @SerialName("guest")
    val guest: ReviewAuthorDto
)

// Privacy-safe listing summary embedded in host reviews; omits full_address and check_in_instructions.
@Serializable
data class HostReviewListingSummaryDto(
    @SerialName("id")
    val id: String,
    @SerialName("title")
    val title: String,
    @SerialName("city")
    val city: String,
    @SerialName("neighborhood")
    val neighborhood: String,
    @SerialName("cover_photo_url")
    val coverPhotoUrl: String? = null
)

@Serializable
data class HostReviewItemDto(
    @SerialName("id")
    val id: String,
    @SerialName("booking_id")
    val bookingId: String,
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("guest_id")
    val guestId: String,
    @SerialName("rating")
    val rating: Int,
    @SerialName("comment")
    val comment: String,
    @SerialName("host_reply")
    val hostReply: String? = null,
    @SerialName("host_replied_at")
    val hostRepliedAt: String? = null,
    @SerialName("created_at")
    val createdAt: String,
    @SerialName("guest")
    val guest: ReviewAuthorDto,
    @SerialName("listing")
    val listing: HostReviewListingSummaryDto
)

@Serializable
data class ListingRatingSummaryDto(
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("avg_rating")
    val avgRating: Double? = null,
    @SerialName("review_count")
    val reviewCount: Int
)

@Serializable
data class CreateBookingReviewRequestDto(
    @SerialName("rating")
    val rating: Int,
    @SerialName("comment")
    val comment: String
)

@Serializable
data class CreateBookingReviewResponseDto(
    @SerialName("review")
    val review: ReviewItemDto,
    @SerialName("listing_rating")
    val listingRating: ListingRatingSummaryDto
)

@Serializable
data class ReplyToReviewRequestDto(
    @SerialName("host_reply")
    val hostReply: String
)

@Serializable
data class ReplyToReviewResponseDto(
    @SerialName("review")
    val review: ReviewItemDto
)

@Serializable
data class HostReviewsResponseDto(
    @SerialName("reviews")
    val reviews: List<HostReviewItemDto>
)
