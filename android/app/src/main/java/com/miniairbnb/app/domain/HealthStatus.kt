package com.miniairbnb.app.domain

data class MailerStatus(
    val isConfigured: Boolean,
    val host: String,
    val port: Int
)

data class HealthStatus(
    val status: String,
    val database: String,
    val mailer: MailerStatus,
    val timestamp: String
)

sealed interface HealthResult {
    data class Success(val health: HealthStatus) : HealthResult

    data object NetworkError : HealthResult

    data class ApiError(
        val statusCode: Int,
        val code: String,
        val message: String
    ) : HealthResult
}
