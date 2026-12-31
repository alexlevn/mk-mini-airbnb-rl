package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.PUT
import retrofit2.http.Path

interface FavoriteApi {
    @GET("api/v1/favorites")
    suspend fun listFavorites(@Header("Authorization") authorization: String): Response<FavoritesListResponseDto>

    @PUT("api/v1/favorites/{listingId}")
    suspend fun addFavorite(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String
    ): Response<AddFavoriteResponseDto>

    @DELETE("api/v1/favorites/{listingId}")
    suspend fun removeFavorite(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String
    ): Response<RemoveFavoriteResponseDto>
}

@Serializable
data class FavoriteItemDto(
    @SerialName("listing")
    val listing: PublicListingSummaryDto,
    @SerialName("favorited_at")
    val favoritedAt: String
)

@Serializable
data class FavoritesListResponseDto(
    @SerialName("favorites")
    val favorites: List<FavoriteItemDto>
)

@Serializable
data class AddFavoriteResponseDto(
    @SerialName("favorite")
    val favorite: FavoriteItemDto,
    @SerialName("is_favorited")
    val isFavorited: Boolean
)

@Serializable
data class RemoveFavoriteResponseDto(
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("is_favorited")
    val isFavorited: Boolean
)
