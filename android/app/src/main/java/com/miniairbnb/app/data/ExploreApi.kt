package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.Path
import retrofit2.http.Query

interface ExploreApi {
    @GET("api/v1/listings")
    suspend fun searchPublicListings(
        @Query("q") q: String? = null,
        @Query("check_in") checkIn: String? = null,
        @Query("check_out") checkOut: String? = null,
        @Query("guests") guests: Int? = null,
        @Query("min_price_cents") minPriceCents: Long? = null,
        @Query("max_price_cents") maxPriceCents: Long? = null,
        @Query("property_type") propertyType: String? = null,
        @Query("amenities") amenities: String? = null,
        @Query("sort") sort: String? = null,
        @Header("Authorization") authorization: String? = null
    ): Response<PublicListingsResponseDto>

    @GET("api/v1/listings/{listingId}")
    suspend fun getPublicListingDetail(
        @Path("listingId") listingId: String,
        @Query("month") month: String? = null,
        @Header("Authorization") authorization: String? = null
    ): Response<PublicListingDetailResponseDto>

    @GET("api/v1/listings/{listingId}/quote")
    suspend fun getListingQuote(
        @Path("listingId") listingId: String,
        @Query("check_in") checkIn: String,
        @Query("check_out") checkOut: String,
        @Query("guests") guests: Int
    ): Response<ListingQuoteResponseDto>
}

// Public host DTO omits email and phone.
@Serializable
data class PublicListingHostDto(
    @SerialName("id")
    val id: String,
    @SerialName("full_name")
    val fullName: String,
    @SerialName("avatar_url")
    val avatarUrl: String? = null
)

// Public detail DTO unlocks full_address and check_in_instructions only for the host or confirmed guests.
@Serializable
data class PublicListingDetailDto(
    @SerialName("id")
    val id: String,
    @SerialName("host_id")
    val hostId: String,
    @SerialName("title")
    val title: String,
    @SerialName("description")
    val description: String,
    @SerialName("property_type")
    val propertyType: String,
    @SerialName("city")
    val city: String,
    @SerialName("neighborhood")
    val neighborhood: String,
    @SerialName("house_rules")
    val houseRules: String? = null,
    @SerialName("max_guests")
    val maxGuests: Int,
    @SerialName("bedrooms")
    val bedrooms: Int,
    @SerialName("beds")
    val beds: Int,
    @SerialName("bathrooms")
    val bathrooms: Double,
    @SerialName("amenities")
    val amenities: List<String> = emptyList(),
    @SerialName("nightly_price_cents")
    val nightlyPriceCents: Long,
    @SerialName("cleaning_fee_cents")
    val cleaningFeeCents: Long,
    @SerialName("min_nights")
    val minNights: Int,
    @SerialName("cancellation_policy")
    val cancellationPolicy: String,
    @SerialName("status")
    val status: String,
    @SerialName("avg_rating")
    val avgRating: Double? = null,
    @SerialName("review_count")
    val reviewCount: Int,
    @SerialName("photos")
    val photos: List<ListingPhotoDto> = emptyList(),
    @SerialName("created_at")
    val createdAt: String,
    @SerialName("updated_at")
    val updatedAt: String,
    @SerialName("host")
    val host: PublicListingHostDto,
    @SerialName("full_address")
    val fullAddress: String? = null,
    @SerialName("check_in_instructions")
    val checkInInstructions: String? = null,
    @SerialName("is_favorited")
    val isFavorited: Boolean = false
)

// Public calendar DTO omits host block reasons.
@Serializable
data class PublicListingCalendarMonthDto(
    @SerialName("month")
    val month: String,
    @SerialName("unavailable_dates")
    val unavailableDates: List<String> = emptyList()
)

@Serializable
data class PublicListingDetailResponseDto(
    @SerialName("listing")
    val listing: PublicListingDetailDto,
    @SerialName("calendar")
    val calendar: PublicListingCalendarMonthDto,
    @SerialName("reviews")
    val reviews: List<ReviewItemDto> = emptyList()
)

@Serializable
data class QuoteValidationReasonDto(
    @SerialName("code")
    val code: String,
    @SerialName("message")
    val message: String
)

@Serializable
data class ListingQuoteDto(
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("check_in")
    val checkIn: String,
    @SerialName("check_out")
    val checkOut: String,
    @SerialName("guests")
    val guests: Int,
    @SerialName("nights")
    val nights: Int,
    @SerialName("nightly_price_cents")
    val nightlyPriceCents: Long,
    @SerialName("subtotal_cents")
    val subtotalCents: Long,
    @SerialName("cleaning_fee_cents")
    val cleaningFeeCents: Long,
    @SerialName("total_price_cents")
    val totalPriceCents: Long,
    @SerialName("available")
    val available: Boolean,
    @SerialName("unavailable_dates")
    val unavailableDates: List<String> = emptyList(),
    @SerialName("reasons")
    val reasons: List<QuoteValidationReasonDto> = emptyList()
)

@Serializable
data class ListingQuoteResponseDto(
    @SerialName("quote")
    val quote: ListingQuoteDto
)
