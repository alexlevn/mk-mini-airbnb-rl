package com.miniairbnb.app.data

import com.miniairbnb.app.domain.AuthResult
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.domain.UserRole
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.ProviderException
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import retrofit2.Response

interface AuthRepository {
    suspend fun restoreSession(): AuthResult<AuthUser?>

    suspend fun register(fullName: String, email: String, password: String): AuthResult<AuthUser>

    suspend fun login(email: String, password: String): AuthResult<AuthUser>

    suspend fun logout(): AuthResult<Unit>

    suspend fun forgotPassword(email: String): AuthResult<String>

    suspend fun resetPassword(token: String, newPassword: String): AuthResult<String>
}

class RemoteAuthRepository(
    private val api: AuthApi,
    private val tokenStore: TokenStore,
    private val json: Json
) : AuthRepository {
    override suspend fun restoreSession(): AuthResult<AuthUser?> {
        val token = readValidTokenOrClear() ?: return AuthResult.Success(null)

        return when (val call = executeRequest { api.getMe(bearerHeader(token)) }) {
            RawCallResult.NetworkFailure -> AuthResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleRestoreResponse(call.response)
        }
    }

    override suspend fun register(fullName: String, email: String, password: String): AuthResult<AuthUser> {
        val payload = RegisterRequestDto(
            email = email.trim(),
            password = password,
            fullName = fullName.trim()
        )
        return when (val call = executeRequest { api.register(payload) }) {
            RawCallResult.NetworkFailure -> AuthResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_CREATED)
            is RawCallResult.Http -> handleSessionResponse(
                response = call.response,
                expectedStatusCode = HTTP_CREATED
            )
        }
    }

    override suspend fun login(email: String, password: String): AuthResult<AuthUser> {
        val payload = LoginRequestDto(
            email = email.trim(),
            password = password
        )
        return when (val call = executeRequest { api.login(payload) }) {
            RawCallResult.NetworkFailure -> AuthResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleSessionResponse(
                response = call.response,
                expectedStatusCode = HTTP_OK
            )
        }
    }

    override suspend fun logout(): AuthResult<Unit> {
        val token = readValidTokenOrClear() ?: return AuthResult.Success(Unit)

        return when (val call = executeRequest { api.logout(bearerHeader(token)) }) {
            RawCallResult.NetworkFailure -> AuthResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleLogoutResponse(call.response)
        }
    }

    override suspend fun forgotPassword(email: String): AuthResult<String> {
        val payload = ForgotPasswordRequestDto(email = email.trim())
        return when (val call = executeRequest { api.forgotPassword(payload) }) {
            RawCallResult.NetworkFailure -> AuthResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleMessageResponse(call.response)
        }
    }

    override suspend fun resetPassword(token: String, newPassword: String): AuthResult<String> {
        val payload = ResetPasswordRequestDto(
            token = token.trim(),
            newPassword = newPassword
        )
        return when (val call = executeRequest { api.resetPassword(payload) }) {
            RawCallResult.NetworkFailure -> AuthResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleMessageResponse(call.response)
        }
    }

    private suspend fun handleRestoreResponse(response: Response<AuthMeResponseDto>): AuthResult<AuthUser?> {
        if (response.code() == HTTP_OK) {
            val user = response.body()?.user?.toDomainOrNull()
                ?: return invalidResponseError(response.code())
            return AuthResult.Success(user)
        }

        if (response.code() == HTTP_UNAUTHORIZED) {
            tokenStore.clearToken()
            return AuthResult.Success(null)
        }

        return parseErrorEnvelope(
            statusCode = response.code(),
            rawBody = readRawErrorBody(response)
        )
    }

    private suspend fun handleSessionResponse(
        response: Response<AuthSessionResponseDto>,
        expectedStatusCode: Int
    ): AuthResult<AuthUser> {
        if (response.code() == expectedStatusCode) {
            val body = response.body() ?: return invalidResponseError(response.code())
            val trimmedToken = body.token.trim()
            val user = body.user.toDomainOrNull()
            if (trimmedToken.isEmpty() || !isSafeHeaderToken(trimmedToken) || user == null) {
                return invalidResponseError(response.code())
            }

            return try {
                tokenStore.writeToken(trimmedToken)
                AuthResult.Success(user)
            } catch (e: CancellationException) {
                throw e
            } catch (_: GeneralSecurityException) {
                tokenStorageError()
            } catch (_: ProviderException) {
                tokenStorageError()
            } catch (_: IOException) {
                tokenStorageError()
            }
        }

        return parseErrorEnvelope(
            statusCode = response.code(),
            rawBody = readRawErrorBody(response)
        )
    }

    private suspend fun handleLogoutResponse(response: Response<OkResponseDto>): AuthResult<Unit> {
        if (response.code() == HTTP_OK) {
            val body = response.body()
            if (body == null || !body.ok) {
                return invalidResponseError(response.code())
            }
            tokenStore.clearToken()
            return AuthResult.Success(Unit)
        }

        if (response.code() == HTTP_UNAUTHORIZED) {
            // Session is already revoked or expired on the server, so clearing locally finishes sign-out.
            tokenStore.clearToken()
            return AuthResult.Success(Unit)
        }

        return parseErrorEnvelope(
            statusCode = response.code(),
            rawBody = readRawErrorBody(response)
        )
    }

    private fun handleMessageResponse(response: Response<MessageResponseDto>): AuthResult<String> {
        if (response.code() == HTTP_OK) {
            val message = response.body()?.message?.trim()
            if (message.isNullOrEmpty()) {
                return invalidResponseError(response.code())
            }
            return AuthResult.Success(message)
        }

        return parseErrorEnvelope(
            statusCode = response.code(),
            rawBody = readRawErrorBody(response)
        )
    }

    private suspend fun readValidTokenOrClear(): String? {
        val rawToken = tokenStore.readToken() ?: return null
        val trimmed = rawToken.trim()
        if (trimmed.isEmpty() || !isSafeHeaderToken(trimmed)) {
            tokenStore.clearToken()
            return null
        }
        return trimmed
    }

    private suspend fun <T> executeRequest(call: suspend () -> Response<T>): RawCallResult<T> = try {
        RawCallResult.Http(call())
    } catch (e: CancellationException) {
        throw e
    } catch (_: IOException) {
        RawCallResult.NetworkFailure
    } catch (_: SerializationException) {
        RawCallResult.InvalidPayload
    } catch (_: IllegalArgumentException) {
        RawCallResult.InvalidPayload
    }

    private fun readRawErrorBody(response: Response<*>): String? = try {
        response.errorBody()?.use { it.string() }
    } catch (_: IOException) {
        null
    }

    private fun parseErrorEnvelope(statusCode: Int, rawBody: String?): AuthResult.ApiError {
        if (!rawBody.isNullOrBlank()) {
            val decoded = try {
                json.decodeFromString<ErrorResponseDto>(rawBody)
            } catch (_: SerializationException) {
                null
            } catch (_: IllegalArgumentException) {
                null
            }

            if (decoded != null && decoded.error.code.isNotBlank() && decoded.error.message.isNotBlank()) {
                val fieldErrors = extractFieldErrors(
                    details = decoded.error.details,
                    fallbackMessage = decoded.error.message
                )
                return AuthResult.ApiError(
                    statusCode = statusCode,
                    code = decoded.error.code,
                    message = decoded.error.message,
                    fieldErrors = fieldErrors
                )
            }
        }

        return AuthResult.ApiError(
            statusCode = statusCode,
            code = "HTTP_$statusCode",
            message = ""
        )
    }

    private fun extractFieldErrors(details: JsonObject?, fallbackMessage: String): Map<String, String> {
        if (details == null) {
            return emptyMap()
        }

        val errors = linkedMapOf<String, String>()
        val issues = details["issues"] as? JsonArray
        if (issues != null) {
            for (element in issues) {
                val issueObj = element as? JsonObject ?: continue
                val path = (issueObj["path"] as? JsonPrimitive)?.contentOrNull?.trim()
                val issueMessage = (issueObj["message"] as? JsonPrimitive)?.contentOrNull?.trim()
                if (!path.isNullOrEmpty() && !issueMessage.isNullOrEmpty() && !errors.containsKey(path)) {
                    errors[path] = issueMessage
                }
            }
        }

        val field = (details["field"] as? JsonPrimitive)?.contentOrNull?.trim()
        if (!field.isNullOrEmpty() && !errors.containsKey(field)) {
            errors[field] = fallbackMessage
        }

        return errors
    }

    private fun AuthUserDto.toDomainOrNull(): AuthUser? {
        val parsedMode = UserMode.fromWireValue(activeMode) ?: return null
        val parsedRole = UserRole.fromWireValue(role) ?: return null
        if (id.isBlank() || email.isBlank() || fullName.isBlank() || createdAt.isBlank()) {
            return null
        }

        return AuthUser(
            id = id,
            email = email,
            fullName = fullName,
            phone = phone,
            avatarUrl = avatarUrl,
            bio = bio,
            activeMode = parsedMode,
            role = parsedRole,
            createdAt = createdAt
        )
    }

    private fun bearerHeader(token: String): String = "Bearer $token"

    private fun isSafeHeaderToken(token: String): Boolean = token.none { it == '\r' || it == '\n' || it == '\u0000' }

    private fun invalidResponseError(statusCode: Int): AuthResult.ApiError = AuthResult.ApiError(
        statusCode = statusCode,
        code = INVALID_RESPONSE_CODE,
        message = ""
    )

    private fun tokenStorageError(): AuthResult.ApiError = AuthResult.ApiError(
        statusCode = HTTP_STORAGE_FAILURE,
        code = TOKEN_STORAGE_ERROR_CODE,
        message = TOKEN_STORAGE_ERROR_MESSAGE
    )

    private sealed interface RawCallResult<out T> {
        data class Http<T>(val response: Response<T>) : RawCallResult<T>

        data object NetworkFailure : RawCallResult<Nothing>

        data object InvalidPayload : RawCallResult<Nothing>
    }

    private companion object {
        const val HTTP_OK = 200
        const val HTTP_CREATED = 201
        const val HTTP_UNAUTHORIZED = 401
        const val HTTP_STORAGE_FAILURE = 500
        const val INVALID_RESPONSE_CODE = "INVALID_RESPONSE"
        const val TOKEN_STORAGE_ERROR_CODE = "TOKEN_STORAGE_ERROR"
        const val TOKEN_STORAGE_ERROR_MESSAGE = "Unable to save your session securely. Please try again."
    }
}
