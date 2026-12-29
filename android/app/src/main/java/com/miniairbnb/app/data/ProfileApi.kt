package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import okhttp3.MultipartBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.Multipart
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Part

interface ProfileApi {
    @GET("api/v1/profile")
    suspend fun getProfile(@Header("Authorization") authorization: String): Response<AuthMeResponseDto>

    @PATCH("api/v1/profile")
    suspend fun updateProfile(
        @Header("Authorization") authorization: String,
        @Body body: UpdateProfileRequestDto
    ): Response<AuthMeResponseDto>

    @PATCH("api/v1/profile/mode")
    suspend fun updateActiveMode(
        @Header("Authorization") authorization: String,
        @Body body: UpdateModeRequestDto
    ): Response<AuthMeResponseDto>

    @Multipart
    @POST("api/v1/profile/avatar")
    suspend fun uploadAvatar(
        @Header("Authorization") authorization: String,
        @Part avatar: MultipartBody.Part
    ): Response<AuthMeResponseDto>
}

// Omit default values so default kotlinx.serialization encodes explicit nulls when clearing phone or bio.
@Serializable
data class UpdateProfileRequestDto(
    @SerialName("full_name")
    val fullName: String,
    @SerialName("phone")
    val phone: String?,
    @SerialName("bio")
    val bio: String?
)

@Serializable
data class UpdateModeRequestDto(
    @SerialName("active_mode")
    val activeMode: String
)
