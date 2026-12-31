package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import okhttp3.MultipartBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.Multipart
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Part
import retrofit2.http.Path

interface ListingApi {
    @GET("api/v1/host/listings")
    suspend fun listHostListings(@Header("Authorization") authorization: String): Response<HostListingsResponseDto>

    @POST("api/v1/host/listings")
    suspend fun createHostListing(
        @Header("Authorization") authorization: String,
        @Body body: CreateHostListingRequestDto
    ): Response<HostListingResponseDto>

    @GET("api/v1/host/listings/{listingId}")
    suspend fun getHostListing(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String
    ): Response<HostListingResponseDto>

    @PATCH("api/v1/host/listings/{listingId}")
    suspend fun updateHostListing(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String,
        @Body body: UpdateHostListingRequestDto
    ): Response<HostListingResponseDto>

    @PATCH("api/v1/host/listings/{listingId}/status")
    suspend fun updateHostListingStatus(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String,
        @Body body: UpdateListingStatusRequestDto
    ): Response<HostListingResponseDto>

    @Multipart
    @POST("api/v1/host/listings/{listingId}/photos")
    suspend fun uploadListingPhoto(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String,
        @Part photo: MultipartBody.Part
    ): Response<ListingPhotoCreatedResponseDto>

    @PUT("api/v1/host/listings/{listingId}/photos/order")
    suspend fun reorderListingPhotos(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String,
        @Body body: ReorderListingPhotosRequestDto
    ): Response<HostListingResponseDto>

    @PATCH("api/v1/host/listings/{listingId}/photos/{photoId}/cover")
    suspend fun setListingCoverPhoto(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String,
        @Path("photoId") photoId: String
    ): Response<HostListingResponseDto>

    @DELETE("api/v1/host/listings/{listingId}/photos/{photoId}")
    suspend fun deleteListingPhoto(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String,
        @Path("photoId") photoId: String
    ): Response<HostListingResponseDto>

    @GET("api/v1/listings")
    suspend fun listPublicListings(): Response<PublicListingsResponseDto>
}

@Serializable
data class ListingPhotoDto(
    @SerialName("id")
    val id: String,
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("url")
    val url: String,
    @SerialName("sort_order")
    val sortOrder: Int,
    @SerialName("created_at")
    val createdAt: String
)

@Serializable
data class HostListingDto(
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
    @SerialName("full_address")
    val fullAddress: String,
    @SerialName("check_in_instructions")
    val checkInInstructions: String? = null,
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
    val updatedAt: String
)

// Public summary DTO omits full_address and check_in_instructions per contract.
@Serializable
data class PublicListingSummaryDto(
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
    @SerialName("is_favorited")
    val isFavorited: Boolean = false
)

@Serializable
data class HostListingResponseDto(
    @SerialName("listing")
    val listing: HostListingDto
)

@Serializable
data class HostListingsResponseDto(
    @SerialName("listings")
    val listings: List<HostListingDto>
)

@Serializable
data class ListingPhotoCreatedResponseDto(
    @SerialName("listing")
    val listing: HostListingDto,
    @SerialName("photo")
    val photo: ListingPhotoDto
)

@Serializable
data class PublicListingsResponseDto(
    @SerialName("listings")
    val listings: List<PublicListingSummaryDto>
)

@Serializable
data class CreateHostListingRequestDto(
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
    @SerialName("full_address")
    val fullAddress: String,
    @SerialName("check_in_instructions")
    val checkInInstructions: String?,
    @SerialName("house_rules")
    val houseRules: String?,
    @SerialName("max_guests")
    val maxGuests: Int,
    @SerialName("bedrooms")
    val bedrooms: Int,
    @SerialName("beds")
    val beds: Int,
    @SerialName("bathrooms")
    val bathrooms: Double,
    @SerialName("amenities")
    val amenities: List<String>,
    @SerialName("nightly_price_cents")
    val nightlyPriceCents: Long,
    @SerialName("cleaning_fee_cents")
    val cleaningFeeCents: Long,
    @SerialName("min_nights")
    val minNights: Int,
    @SerialName("cancellation_policy")
    val cancellationPolicy: String
)

// Omit default values so kotlinx.serialization encodes explicit nulls when clearing optional text fields.
@Serializable
data class UpdateHostListingRequestDto(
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
    @SerialName("full_address")
    val fullAddress: String,
    @SerialName("check_in_instructions")
    val checkInInstructions: String?,
    @SerialName("house_rules")
    val houseRules: String?,
    @SerialName("max_guests")
    val maxGuests: Int,
    @SerialName("bedrooms")
    val bedrooms: Int,
    @SerialName("beds")
    val beds: Int,
    @SerialName("bathrooms")
    val bathrooms: Double,
    @SerialName("amenities")
    val amenities: List<String>,
    @SerialName("nightly_price_cents")
    val nightlyPriceCents: Long,
    @SerialName("cleaning_fee_cents")
    val cleaningFeeCents: Long,
    @SerialName("min_nights")
    val minNights: Int,
    @SerialName("cancellation_policy")
    val cancellationPolicy: String
)

@Serializable
data class UpdateListingStatusRequestDto(
    @SerialName("status")
    val status: String
)

@Serializable
data class ReorderListingPhotosRequestDto(
    @SerialName("photo_ids")
    val photoIds: List<String>
)
