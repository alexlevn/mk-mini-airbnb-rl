package com.miniairbnb.app.data

import com.miniairbnb.app.domain.AuthResult
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.AvatarUploadPayload
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.domain.UserRole
import com.miniairbnb.app.domain.normalizeOptionalProfileText
import java.io.IOException
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Response

interface ProfileRepository {
    suspend fun getProfile(): AuthResult<AuthUser>

    suspend fun updateProfile(fullName: String, phone: String?, bio: String?): AuthResult<AuthUser>

    suspend fun updateActiveMode(mode: UserMode): AuthResult<AuthUser>

    suspend fun uploadAvatar(payload: AvatarUploadPayload): AuthResult<AuthUser>
}

class RemoteProfileRepository(
    private val api: ProfileApi,
    private val tokenStore: TokenStore,
    private val json: Json
) : ProfileRepository {
    override suspend fun getProfile(): AuthResult<AuthUser> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()

        return when (val call = executeRequest { api.getProfile(bearerHeader(token)) }) {
            RawCallResult.NetworkFailure -> AuthResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleProfileResponse(call.response)
        }
    }

    override suspend fun updateProfile(fullName: String, phone: String?, bio: String?): AuthResult<AuthUser> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()
        val payload = UpdateProfileRequestDto(
            fullName = fullName.trim(),
            phone = normalizeOptionalProfileText(phone),
            bio = normalizeOptionalProfileText(bio)
        )

        return when (val call = executeRequest { api.updateProfile(bearerHeader(token), payload) }) {
            RawCallResult.NetworkFailure -> AuthResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleProfileResponse(call.response)
        }
    }

    override suspend fun updateActiveMode(mode: UserMode): AuthResult<AuthUser> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()
        val payload = UpdateModeRequestDto(activeMode = mode.wireValue)

        return when (val call = executeRequest { api.updateActiveMode(bearerHeader(token), payload) }) {
            RawCallResult.NetworkFailure -> AuthResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleProfileResponse(call.response)
        }
    }

    override suspend fun uploadAvatar(payload: AvatarUploadPayload): AuthResult<AuthUser> {
        val token = readValidTokenOrClear() ?: return unauthorizedError()
        val normalizedMime = payload.mimeType.trim().lowercase(Locale.US)
        val mediaType = normalizedMime.toMediaTypeOrNull() ?: OCTET_STREAM_MEDIA_TYPE.toMediaType()
        val safeFilename = sanitizeFilename(payload.filename, normalizedMime)
        val requestBody = payload.bytes.toRequestBody(mediaType)
        val part = MultipartBody.Part.createFormData(AVATAR_PART_NAME, safeFilename, requestBody)

        return when (val call = executeRequest { api.uploadAvatar(bearerHeader(token), part) }) {
            RawCallResult.NetworkFailure -> AuthResult.NetworkError
            RawCallResult.InvalidPayload -> invalidResponseError(HTTP_OK)
            is RawCallResult.Http -> handleProfileResponse(call.response)
        }
    }

    private fun handleProfileResponse(response: Response<AuthMeResponseDto>): AuthResult<AuthUser> {
        if (response.code() == HTTP_OK) {
            val user = response.body()?.user?.toDomainOrNull()
                ?: return invalidResponseError(response.code())
            return AuthResult.Success(user)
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

    // Strip characters that can break or inject into multipart Content-Disposition headers.
    private fun sanitizeFilename(rawFilename: String, normalizedMime: String): String {
        val cleaned = rawFilename
            .replace('\r', '_')
            .replace('\n', '_')
            .replace('"', '_')
            .replace('/', '_')
            .replace('\\', '_')
            .replace('\u0000', '_')
            .trim()
        if (cleaned.isNotEmpty()) {
            return cleaned
        }

        return when (normalizedMime) {
            "image/png" -> "avatar.png"
            "image/webp" -> "avatar.webp"
            else -> "avatar.jpg"
        }
    }

    private fun bearerHeader(token: String): String = "Bearer $token"

    private fun isSafeHeaderToken(token: String): Boolean = token.none { it == '\r' || it == '\n' || it == '\u0000' }

    private fun unauthorizedError(): AuthResult.ApiError = AuthResult.ApiError(
        statusCode = HTTP_UNAUTHORIZED,
        code = UNAUTHORIZED_CODE,
        message = UNAUTHORIZED_MESSAGE
    )

    private fun invalidResponseError(statusCode: Int): AuthResult.ApiError = AuthResult.ApiError(
        statusCode = statusCode,
        code = INVALID_RESPONSE_CODE,
        message = ""
    )

    private sealed interface RawCallResult<out T> {
        data class Http<T>(val response: Response<T>) : RawCallResult<T>

        data object NetworkFailure : RawCallResult<Nothing>

        data object InvalidPayload : RawCallResult<Nothing>
    }

    private companion object {
        const val HTTP_OK = 200
        const val HTTP_UNAUTHORIZED = 401
        const val AVATAR_PART_NAME = "avatar"
        const val OCTET_STREAM_MEDIA_TYPE = "application/octet-stream"
        const val UNAUTHORIZED_CODE = "UNAUTHORIZED"
        const val UNAUTHORIZED_MESSAGE = "Authentication is required."
        const val INVALID_RESPONSE_CODE = "INVALID_RESPONSE"
    }
}
