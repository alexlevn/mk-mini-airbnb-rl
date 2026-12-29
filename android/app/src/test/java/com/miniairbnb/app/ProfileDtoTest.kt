package com.miniairbnb.app

import com.miniairbnb.app.data.AuthMeResponseDto
import com.miniairbnb.app.data.AuthUserDto
import com.miniairbnb.app.data.InMemoryTokenStore
import com.miniairbnb.app.data.ProfileApi
import com.miniairbnb.app.data.RemoteProfileRepository
import com.miniairbnb.app.data.UpdateModeRequestDto
import com.miniairbnb.app.data.UpdateProfileRequestDto
import com.miniairbnb.app.domain.AuthResult
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.AvatarUploadPayload
import com.miniairbnb.app.domain.MAX_AVATAR_BYTES
import com.miniairbnb.app.domain.ProfileFieldKey
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.domain.UserRole
import com.miniairbnb.app.domain.resolveMediaUrl
import com.miniairbnb.app.domain.validateAvatarUpload
import com.miniairbnb.app.domain.validateProfileInput
import java.io.IOException
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response

class ProfileDtoTest {
    private val json = Json { ignoreUnknownKeys = true }

    private val sampleUserDto = AuthUserDto(
        id = "550e8400-e29b-41d4-a716-446655440000",
        email = "alex@example.com",
        fullName = "Alex Traveler",
        phone = "+1-555-0100",
        avatarUrl = "/uploads/avatars/550e8400-e29b-41d4-a716-446655440000.png",
        bio = "Weekend mountain traveler.",
        activeMode = "host",
        role = "user",
        createdAt = "2026-12-29T12:00:00.000Z"
    )

    private val expectedUser = AuthUser(
        id = "550e8400-e29b-41d4-a716-446655440000",
        email = "alex@example.com",
        fullName = "Alex Traveler",
        phone = "+1-555-0100",
        avatarUrl = "/uploads/avatars/550e8400-e29b-41d4-a716-446655440000.png",
        bio = "Weekend mountain traveler.",
        activeMode = UserMode.HOST,
        role = UserRole.USER,
        createdAt = "2026-12-29T12:00:00.000Z"
    )

    @Test
    fun `encodes UpdateProfileRequestDto with explicit nulls when clearing phone and bio`() {
        val clearedPayload = UpdateProfileRequestDto(
            fullName = "Alex Traveler",
            phone = null,
            bio = null
        )
        val encoded = json.encodeToString(clearedPayload)
        val parsed = json.parseToJsonElement(encoded).jsonObject

        assertEquals("Alex Traveler", parsed["full_name"]?.jsonPrimitive?.content)
        assertTrue(parsed.containsKey("phone"))
        assertEquals(JsonNull, parsed["phone"])
        assertTrue(parsed.containsKey("bio"))
        assertEquals(JsonNull, parsed["bio"])

        val populatedPayload = UpdateProfileRequestDto(
            fullName = "Alex Traveler",
            phone = "+1-555-0100",
            bio = "Loves coastal cottages."
        )
        val populatedObj = json.parseToJsonElement(json.encodeToString(populatedPayload)).jsonObject
        assertEquals("Alex Traveler", populatedObj["full_name"]?.jsonPrimitive?.content)
        assertEquals("+1-555-0100", populatedObj["phone"]?.jsonPrimitive?.content)
        assertEquals("Loves coastal cottages.", populatedObj["bio"]?.jsonPrimitive?.content)
    }

    @Test
    fun `encodes UpdateModeRequestDto and decodes ProfileResponse matching OpenAPI`() {
        val modeObj = json.parseToJsonElement(
            json.encodeToString(UpdateModeRequestDto(activeMode = UserMode.HOST.wireValue))
        ).jsonObject
        assertEquals("host", modeObj["active_mode"]?.jsonPrimitive?.content)

        val profileResponseJson = """
            {
              "user": {
                "id": "550e8400-e29b-41d4-a716-446655440000",
                "email": "alex@example.com",
                "full_name": "Alex Traveler",
                "phone": "+1-555-0100",
                "avatar_url": "/uploads/avatars/550e8400-e29b-41d4-a716-446655440000.png",
                "bio": "Weekend mountain traveler.",
                "active_mode": "host",
                "role": "user",
                "created_at": "2026-12-29T12:00:00.000Z",
                "future_field": "ignored"
              }
            }
        """.trimIndent()
        val decoded = json.decodeFromString<AuthMeResponseDto>(profileResponseJson)
        assertEquals(sampleUserDto, decoded.user)
    }

    @Test
    fun `resolves relative avatar upload path against Android emulator base URL`() {
        val resolved = resolveMediaUrl(
            relativePath = "/uploads/avatars/550e8400-e29b-41d4-a716-446655440000.png",
            apiBaseUrl = "http://10.0.2.2:23313"
        )
        assertEquals(
            "http://10.0.2.2:23313/uploads/avatars/550e8400-e29b-41d4-a716-446655440000.png",
            resolved
        )

        assertNull(resolveMediaUrl("/uploads/../etc/passwd", "http://10.0.2.2:23313"))
        assertNull(resolveMediaUrl("https://evil.example.com/a.png", "http://10.0.2.2:23313"))
    }

    @Test
    fun `remote profile repository sends Bearer token, normalizes nulls, and maps errors`() = runTest {
        val tokenStore = InMemoryTokenStore(initialToken = "tok_profile_1")
        var capturedAuthHeader: String? = null
        var capturedPatch: UpdateProfileRequestDto? = null
        var capturedMode: UpdateModeRequestDto? = null
        var capturedPart: MultipartBody.Part? = null

        val api = FakeProfileApi(
            onGetProfile = { auth ->
                capturedAuthHeader = auth
                Response.success(AuthMeResponseDto(user = sampleUserDto))
            },
            onUpdateProfile = { auth, body ->
                capturedAuthHeader = auth
                capturedPatch = body
                Response.success(AuthMeResponseDto(user = sampleUserDto.copy(phone = null, bio = null)))
            },
            onUpdateActiveMode = { auth, body ->
                capturedAuthHeader = auth
                capturedMode = body
                Response.success(AuthMeResponseDto(user = sampleUserDto.copy(activeMode = body.activeMode)))
            },
            onUploadAvatar = { auth, part ->
                capturedAuthHeader = auth
                capturedPart = part
                Response.success(AuthMeResponseDto(user = sampleUserDto))
            }
        )
        val repository = RemoteProfileRepository(api = api, tokenStore = tokenStore, json = json)

        assertEquals(AuthResult.Success(expectedUser), repository.getProfile())
        assertEquals("Bearer tok_profile_1", capturedAuthHeader)

        val updated = repository.updateProfile(
            fullName = "  Alex Traveler  ",
            phone = "   ",
            bio = ""
        )
        assertEquals(AuthResult.Success(expectedUser.copy(phone = null, bio = null)), updated)
        assertEquals(
            UpdateProfileRequestDto(fullName = "Alex Traveler", phone = null, bio = null),
            capturedPatch
        )

        val switched = repository.updateActiveMode(UserMode.GUEST)
        assertEquals(AuthResult.Success(expectedUser.copy(activeMode = UserMode.GUEST)), switched)
        assertEquals(UpdateModeRequestDto(activeMode = "guest"), capturedMode)

        val pngBytes = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47)
        val uploaded = repository.uploadAvatar(
            AvatarUploadPayload(
                bytes = pngBytes,
                filename = "my\"avatar\n.png",
                mimeType = "image/png"
            )
        )
        assertEquals(AuthResult.Success(expectedUser), uploaded)
        val disposition = requireNotNull(capturedPart?.headers?.get("Content-Disposition")) {
            "Expected Content-Disposition header on avatar multipart part"
        }
        assertTrue(disposition.contains("name=\"avatar\""))
        assertFalse(disposition.contains("\n"))
        assertEquals("image/png", capturedPart?.body?.contentType()?.toString())
    }

    @Test
    fun `remote profile repository maps missing token, 400 validation, 403 forbidden, and network failure`() = runTest {
        val emptyRepo = RemoteProfileRepository(
            api = FakeProfileApi(),
            tokenStore = InMemoryTokenStore(),
            json = json
        )
        assertEquals(
            AuthResult.ApiError(
                statusCode = 401,
                code = "UNAUTHORIZED",
                message = "Authentication is required."
            ),
            emptyRepo.getProfile()
        )

        val errorRepo = RemoteProfileRepository(
            api = FakeProfileApi(
                onUpdateProfile = { _, _ ->
                    errorResponse(
                        400,
                        """
                        {
                          "error": {
                            "code": "VALIDATION_ERROR",
                            "message": "Invalid profile fields.",
                            "details": {
                              "issues": [
                                {"path": "phone", "message": "Phone must be at most 30 characters."}
                              ]
                            }
                          }
                        }
                        """.trimIndent()
                    )
                },
                onUpdateActiveMode = { _, _ ->
                    errorResponse(
                        403,
                        """
                        {
                          "error": {
                            "code": "FORBIDDEN",
                            "message": "You do not have permission to modify this resource.",
                            "details": {}
                          }
                        }
                        """.trimIndent()
                    )
                },
                onUploadAvatar = { _, _ -> throw IOException("Connection refused") }
            ),
            tokenStore = InMemoryTokenStore(initialToken = "tok_123"),
            json = json
        )

        assertEquals(
            AuthResult.ApiError(
                statusCode = 400,
                code = "VALIDATION_ERROR",
                message = "Invalid profile fields.",
                fieldErrors = mapOf(ProfileFieldKey.PHONE to "Phone must be at most 30 characters.")
            ),
            errorRepo.updateProfile("Alex", "+12345", null)
        )
        assertEquals(
            AuthResult.ApiError(
                statusCode = 403,
                code = "FORBIDDEN",
                message = "You do not have permission to modify this resource."
            ),
            errorRepo.updateActiveMode(UserMode.HOST)
        )
        assertEquals(
            AuthResult.NetworkError,
            errorRepo.uploadAvatar(
                AvatarUploadPayload(
                    bytes = byteArrayOf(1, 2, 3),
                    filename = "a.png",
                    mimeType = "image/png"
                )
            )
        )
    }

    @Test
    fun `pure profile and avatar validators enforce length, size, MIME, and payload equality`() {
        val profileErrors = validateProfileInput(
            fullName = "   ",
            phone = "1".repeat(31),
            bio = "b".repeat(501)
        )
        assertEquals(
            setOf(ProfileFieldKey.FULL_NAME, ProfileFieldKey.PHONE, ProfileFieldKey.BIO),
            profileErrors.keys
        )
        assertTrue(validateProfileInput(fullName = "Alex", phone = null, bio = "").isEmpty())

        assertNotNull(validateAvatarUpload(ByteArray(0), "image/png"))
        assertNotNull(validateAvatarUpload(ByteArray(MAX_AVATAR_BYTES + 1), "image/png"))
        assertNotNull(validateAvatarUpload(byteArrayOf(1, 2, 3), "image/svg+xml"))
        assertNull(validateAvatarUpload(byteArrayOf(1, 2, 3), "IMAGE/WEBP"))

        val first = AvatarUploadPayload(byteArrayOf(1, 2, 3), "a.png", "image/png")
        val same = AvatarUploadPayload(byteArrayOf(1, 2, 3), "a.png", "image/png")
        val different = AvatarUploadPayload(byteArrayOf(1, 2, 4), "a.png", "image/png")
        assertEquals(first, same)
        assertEquals(first.hashCode(), same.hashCode())
        assertNotEquals(first, different)
    }

    private fun <T> errorResponse(statusCode: Int, jsonBody: String): Response<T> =
        Response.error(statusCode, jsonBody.toResponseBody("application/json".toMediaType()))

    private class FakeProfileApi(
        private val onGetProfile: suspend (String) -> Response<AuthMeResponseDto> = {
            throw AssertionError("Unexpected getProfile call")
        },
        private val onUpdateProfile: suspend (
            String,
            UpdateProfileRequestDto
        ) -> Response<AuthMeResponseDto> = { _, _ ->
            throw AssertionError("Unexpected updateProfile call")
        },
        private val onUpdateActiveMode: suspend (
            String,
            UpdateModeRequestDto
        ) -> Response<AuthMeResponseDto> = { _, _ ->
            throw AssertionError("Unexpected updateActiveMode call")
        },
        private val onUploadAvatar: suspend (
            String,
            MultipartBody.Part
        ) -> Response<AuthMeResponseDto> = { _, _ ->
            throw AssertionError("Unexpected uploadAvatar call")
        }
    ) : ProfileApi {
        override suspend fun getProfile(authorization: String): Response<AuthMeResponseDto> =
            onGetProfile(authorization)

        override suspend fun updateProfile(
            authorization: String,
            body: UpdateProfileRequestDto
        ): Response<AuthMeResponseDto> = onUpdateProfile(authorization, body)

        override suspend fun updateActiveMode(
            authorization: String,
            body: UpdateModeRequestDto
        ): Response<AuthMeResponseDto> = onUpdateActiveMode(authorization, body)

        override suspend fun uploadAvatar(
            authorization: String,
            avatar: MultipartBody.Part
        ): Response<AuthMeResponseDto> = onUploadAvatar(authorization, avatar)
    }
}
