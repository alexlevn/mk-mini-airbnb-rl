package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import retrofit2.Response
import retrofit2.http.GET

interface HealthApi {
    @GET("health")
    suspend fun getHealth(): Response<HealthResponseDto>
}

@Serializable
data class HealthResponseDto(
    @SerialName("status")
    val status: String,
    @SerialName("database")
    val database: String,
    @SerialName("mailer")
    val mailer: MailerStatusDto,
    @SerialName("timestamp")
    val timestamp: String
)

@Serializable
data class MailerStatusDto(
    @SerialName("configured")
    val configured: Boolean,
    @SerialName("host")
    val host: String,
    @SerialName("port")
    val port: Int
)

@Serializable
data class ErrorResponseDto(
    @SerialName("error")
    val error: ErrorDetailDto
)

@Serializable
data class ErrorDetailDto(
    @SerialName("code")
    val code: String,
    @SerialName("message")
    val message: String,
    @SerialName("details")
    val details: JsonObject? = null
)
