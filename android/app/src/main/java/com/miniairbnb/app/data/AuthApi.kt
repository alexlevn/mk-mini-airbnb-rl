package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST

interface AuthApi {
    @POST("api/v1/auth/register")
    suspend fun register(@Body body: RegisterRequestDto): Response<AuthSessionResponseDto>

    @POST("api/v1/auth/login")
    suspend fun login(@Body body: LoginRequestDto): Response<AuthSessionResponseDto>

    @POST("api/v1/auth/logout")
    suspend fun logout(@Header("Authorization") authorization: String): Response<OkResponseDto>

    @GET("api/v1/auth/me")
    suspend fun getMe(@Header("Authorization") authorization: String): Response<AuthMeResponseDto>

    @POST("api/v1/auth/forgot-password")
    suspend fun forgotPassword(@Body body: ForgotPasswordRequestDto): Response<MessageResponseDto>

    @POST("api/v1/auth/reset-password")
    suspend fun resetPassword(@Body body: ResetPasswordRequestDto): Response<MessageResponseDto>
}

@Serializable
data class RegisterRequestDto(
    @SerialName("email")
    val email: String,
    @SerialName("password")
    val password: String,
    @SerialName("full_name")
    val fullName: String
)

@Serializable
data class LoginRequestDto(
    @SerialName("email")
    val email: String,
    @SerialName("password")
    val password: String
)

@Serializable
data class ForgotPasswordRequestDto(
    @SerialName("email")
    val email: String
)

@Serializable
data class ResetPasswordRequestDto(
    @SerialName("token")
    val token: String,
    @SerialName("new_password")
    val newPassword: String
)

@Serializable
data class AuthUserDto(
    @SerialName("id")
    val id: String,
    @SerialName("email")
    val email: String,
    @SerialName("full_name")
    val fullName: String,
    @SerialName("phone")
    val phone: String? = null,
    @SerialName("avatar_url")
    val avatarUrl: String? = null,
    @SerialName("bio")
    val bio: String? = null,
    @SerialName("active_mode")
    val activeMode: String,
    @SerialName("role")
    val role: String,
    @SerialName("created_at")
    val createdAt: String
)

@Serializable
data class AuthSessionResponseDto(
    @SerialName("user")
    val user: AuthUserDto,
    @SerialName("token")
    val token: String
)

@Serializable
data class AuthMeResponseDto(
    @SerialName("user")
    val user: AuthUserDto
)

@Serializable
data class MessageResponseDto(
    @SerialName("message")
    val message: String
)

@Serializable
data class OkResponseDto(
    @SerialName("ok")
    val ok: Boolean
)
