package com.miniairbnb.app.data

import com.miniairbnb.app.domain.HealthResult
import com.miniairbnb.app.domain.HealthStatus
import com.miniairbnb.app.domain.MailerStatus
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json

interface HealthRepository {
    suspend fun fetchHealth(): HealthResult
}

class RemoteHealthRepository(
    private val api: HealthApi,
    private val json: Json
) : HealthRepository {
    override suspend fun fetchHealth(): HealthResult {
        val response = try {
            api.getHealth()
        } catch (e: CancellationException) {
            throw e
        } catch (_: IOException) {
            return HealthResult.NetworkError
        } catch (_: SerializationException) {
            return HealthResult.ApiError(
                statusCode = HTTP_OK,
                code = INVALID_RESPONSE_CODE,
                message = ""
            )
        } catch (_: IllegalArgumentException) {
            return HealthResult.ApiError(
                statusCode = HTTP_OK,
                code = INVALID_RESPONSE_CODE,
                message = ""
            )
        }

        if (response.code() == HTTP_OK) {
            val body = response.body() ?: return HealthResult.ApiError(
                statusCode = response.code(),
                code = INVALID_RESPONSE_CODE,
                message = ""
            )
            val health = body.toDomainOrNull() ?: return HealthResult.ApiError(
                statusCode = response.code(),
                code = INVALID_RESPONSE_CODE,
                message = ""
            )
            return HealthResult.Success(health)
        }

        val rawErrorBody = try {
            response.errorBody()?.use { it.string() }
        } catch (_: IOException) {
            null
        }
        return parseErrorEnvelope(statusCode = response.code(), rawBody = rawErrorBody)
    }

    private fun parseErrorEnvelope(statusCode: Int, rawBody: String?): HealthResult.ApiError {
        if (!rawBody.isNullOrBlank()) {
            val decoded = try {
                json.decodeFromString<ErrorResponseDto>(rawBody)
            } catch (_: SerializationException) {
                null
            } catch (_: IllegalArgumentException) {
                null
            }
            if (decoded != null && decoded.error.code.isNotBlank() && decoded.error.message.isNotBlank()) {
                return HealthResult.ApiError(
                    statusCode = statusCode,
                    code = decoded.error.code,
                    message = decoded.error.message
                )
            }
        }

        return HealthResult.ApiError(
            statusCode = statusCode,
            code = "HTTP_$statusCode",
            message = ""
        )
    }

    private fun HealthResponseDto.toDomainOrNull(): HealthStatus? {
        if (
            status != EXPECTED_STATUS ||
            database != EXPECTED_DATABASE ||
            mailer.host.isBlank() ||
            mailer.port !in MIN_PORT..MAX_PORT ||
            timestamp.isBlank()
        ) {
            return null
        }

        return HealthStatus(
            status = status,
            database = database,
            mailer = MailerStatus(
                isConfigured = mailer.configured,
                host = mailer.host,
                port = mailer.port
            ),
            timestamp = timestamp
        )
    }

    private companion object {
        const val HTTP_OK = 200
        const val EXPECTED_STATUS = "ok"
        const val EXPECTED_DATABASE = "connected"
        const val MIN_PORT = 1
        const val MAX_PORT = 65_535
        const val INVALID_RESPONSE_CODE = "INVALID_RESPONSE"
    }
}
