package com.miniairbnb.app

import com.miniairbnb.app.data.AuthApi
import com.miniairbnb.app.data.AuthMeResponseDto
import com.miniairbnb.app.data.AuthSessionResponseDto
import com.miniairbnb.app.data.AuthUserDto
import com.miniairbnb.app.data.ErrorResponseDto
import com.miniairbnb.app.data.ForgotPasswordRequestDto
import com.miniairbnb.app.data.InMemoryTokenStore
import com.miniairbnb.app.data.LoginRequestDto
import com.miniairbnb.app.data.MessageResponseDto
import com.miniairbnb.app.data.OkResponseDto
import com.miniairbnb.app.data.RegisterRequestDto
import com.miniairbnb.app.data.RemoteAuthRepository
import com.miniairbnb.app.data.ResetPasswordRequestDto
import com.miniairbnb.app.data.TokenStore
import com.miniairbnb.app.domain.AuthFieldKey
import com.miniairbnb.app.domain.AuthResult
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.domain.UserRole
import com.miniairbnb.app.domain.validateForgotPasswordInput
import com.miniairbnb.app.domain.validateLoginInput
import com.miniairbnb.app.domain.validateRegisterInput
import com.miniairbnb.app.domain.validateResetPasswordInput
import java.io.IOException
import java.security.ProviderException
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response

class AuthDtoTest {
    private val json = Json { ignoreUnknownKeys = true }

    private val sampleUserDto = AuthUserDto(
        id = "550e8400-e29b-41d4-a716-446655440000",
        email = "guest@example.com",
        fullName = "Alex Guest",
        phone = null,
        avatarUrl = "/uploads/avatars/alex.jpg",
        bio = "Traveler",
        activeMode = "guest",
        role = "user",
        createdAt = "2026-12-29T12:00:00.000Z"
    )

    private val expectedUser = AuthUser(
        id = "550e8400-e29b-41d4-a716-446655440000",
        email = "guest@example.com",
        fullName = "Alex Guest",
        phone = null,
        avatarUrl = "/uploads/avatars/alex.jpg",
        bio = "Traveler",
        activeMode = UserMode.GUEST,
        role = UserRole.USER,
        createdAt = "2026-12-29T12:00:00.000Z"
    )

    @Test
    fun `decodes OpenAPI auth session, me, message, ok, and error detail DTOs`() {
        val sessionJson = """
            {
              "user": {
                "id": "550e8400-e29b-41d4-a716-446655440000",
                "email": "guest@example.com",
                "full_name": "Alex Guest",
                "phone": null,
                "avatar_url": "/uploads/avatars/alex.jpg",
                "bio": "Traveler",
                "active_mode": "guest",
                "role": "user",
                "created_at": "2026-12-29T12:00:00.000Z",
                "future_field": "ignored"
              },
              "token": "tok_live_12345"
            }
        """.trimIndent()

        val decodedSession = json.decodeFromString<AuthSessionResponseDto>(sessionJson)
        assertEquals(sampleUserDto, decodedSession.user)
        assertEquals("tok_live_12345", decodedSession.token)

        val meJson = """{"user":${json.encodeToString(sampleUserDto)}}"""
        val decodedMe = json.decodeFromString<AuthMeResponseDto>(meJson)
        assertEquals(sampleUserDto, decodedMe.user)

        val messageDto = json.decodeFromString<MessageResponseDto>(
            """{"message":"If an account matches that email, a reset link has been sent."}"""
        )
        assertEquals("If an account matches that email, a reset link has been sent.", messageDto.message)

        val okDto = json.decodeFromString<OkResponseDto>("""{"ok":true}""")
        assertTrue(okDto.ok)

        val validationErrorJson = """
            {
              "error": {
                "code": "VALIDATION_ERROR",
                "message": "Invalid input.",
                "details": {
                  "issues": [
                    {"path": "email", "message": "Enter a valid email address."},
                    {"path": "password", "message": "Password must be at least 8 characters."}
                  ]
                }
              }
            }
        """.trimIndent()
        val decodedError = json.decodeFromString<ErrorResponseDto>(validationErrorJson)
        assertEquals("VALIDATION_ERROR", decodedError.error.code)
        val issues = decodedError.error.details?.get("issues") as? JsonArray
        assertEquals(2, issues?.size)

        val duplicateErrorJson = """
            {
              "error": {
                "code": "EMAIL_ALREADY_EXISTS",
                "message": "An account with this email already exists.",
                "details": {"field": "email"}
              }
            }
        """.trimIndent()
        val decodedDuplicate = json.decodeFromString<ErrorResponseDto>(duplicateErrorJson)
        assertEquals(
            "email",
            (decodedDuplicate.error.details?.get("field") as? JsonPrimitive)?.content
        )
    }

    @Test
    fun `encodes auth request DTOs using exact OpenAPI snake_case keys`() {
        val registerObj = json.parseToJsonElement(
            json.encodeToString(
                RegisterRequestDto(
                    email = "host@example.com",
                    password = "password123",
                    fullName = "Taylor Host"
                )
            )
        ).jsonObject
        assertEquals("host@example.com", registerObj["email"]?.jsonPrimitive?.content)
        assertEquals("password123", registerObj["password"]?.jsonPrimitive?.content)
        assertEquals("Taylor Host", registerObj["full_name"]?.jsonPrimitive?.content)

        val resetObj = json.parseToJsonElement(
            json.encodeToString(
                ResetPasswordRequestDto(
                    token = "abcdef0123456789abcdef0123456789",
                    newPassword = "newpassword123"
                )
            )
        ).jsonObject
        assertEquals("abcdef0123456789abcdef0123456789", resetObj["token"]?.jsonPrimitive?.content)
        assertEquals("newpassword123", resetObj["new_password"]?.jsonPrimitive?.content)
    }

    @Test
    fun `remote repository registers, persists token, and maps 409 and 400 error details`() = runTest {
        val tokenStore = InMemoryTokenStore()
        var capturedRequest: RegisterRequestDto? = null
        val api = FakeAuthApi(
            onRegister = { body ->
                capturedRequest = body
                Response.success(
                    201,
                    AuthSessionResponseDto(user = sampleUserDto, token = "tok_created_1")
                )
            }
        )
        val repository = RemoteAuthRepository(api = api, tokenStore = tokenStore, json = json)

        val created = repository.register(
            fullName = "  Alex Guest  ",
            email = "  guest@example.com  ",
            password = "password123"
        )
        assertEquals(AuthResult.Success(expectedUser), created)
        assertEquals("Alex Guest", capturedRequest?.fullName)
        assertEquals("guest@example.com", capturedRequest?.email)
        assertEquals("tok_created_1", tokenStore.readToken())

        val duplicateRepo = RemoteAuthRepository(
            api = FakeAuthApi(
                onRegister = {
                    errorResponse(
                        409,
                        """
                        {
                          "error": {
                            "code": "EMAIL_ALREADY_EXISTS",
                            "message": "An account with this email already exists.",
                            "details": {"field": "email"}
                          }
                        }
                        """.trimIndent()
                    )
                }
            ),
            tokenStore = InMemoryTokenStore(),
            json = json
        )
        val duplicateResult = duplicateRepo.register("Alex Guest", "guest@example.com", "password123")
        assertEquals(
            AuthResult.ApiError(
                statusCode = 409,
                code = "EMAIL_ALREADY_EXISTS",
                message = "An account with this email already exists.",
                fieldErrors = mapOf(AuthFieldKey.EMAIL to "An account with this email already exists.")
            ),
            duplicateResult
        )

        val validationRepo = RemoteAuthRepository(
            api = FakeAuthApi(
                onRegister = {
                    errorResponse(
                        400,
                        """
                        {
                          "error": {
                            "code": "VALIDATION_ERROR",
                            "message": "Validation failed.",
                            "details": {
                              "issues": [
                                {"path": "password", "message": "Password must be at least 8 characters."}
                              ]
                            }
                          }
                        }
                        """.trimIndent()
                    )
                }
            ),
            tokenStore = InMemoryTokenStore(),
            json = json
        )
        val validationResult = validationRepo.register("Alex", "guest@example.com", "short")
        assertEquals(
            AuthResult.ApiError(
                statusCode = 400,
                code = "VALIDATION_ERROR",
                message = "Validation failed.",
                fieldErrors = mapOf(AuthFieldKey.PASSWORD to "Password must be at least 8 characters.")
            ),
            validationResult
        )
    }

    @Test
    fun `remote repository restores session with Bearer token and clears token on 401`() = runTest {
        val emptyStore = InMemoryTokenStore()
        var calledMe = false
        val emptyRepo = RemoteAuthRepository(
            api = FakeAuthApi(
                onGetMe = {
                    calledMe = true
                    Response.success(AuthMeResponseDto(user = sampleUserDto))
                }
            ),
            tokenStore = emptyStore,
            json = json
        )
        assertEquals(AuthResult.Success(null), emptyRepo.restoreSession())
        assertEquals(false, calledMe)

        val validStore = InMemoryTokenStore(initialToken = "tok_valid_123")
        var capturedHeader: String? = null
        val okRepo = RemoteAuthRepository(
            api = FakeAuthApi(
                onGetMe = { authHeader ->
                    capturedHeader = authHeader
                    Response.success(AuthMeResponseDto(user = sampleUserDto))
                }
            ),
            tokenStore = validStore,
            json = json
        )
        assertEquals(AuthResult.Success(expectedUser), okRepo.restoreSession())
        assertEquals("Bearer tok_valid_123", capturedHeader)

        val expiredStore = InMemoryTokenStore(initialToken = "tok_revoked_456")
        val unauthorizedRepo = RemoteAuthRepository(
            api = FakeAuthApi(
                onGetMe = {
                    errorResponse(
                        401,
                        """{"error":{"code":"UNAUTHORIZED","message":"Authentication required."}}"""
                    )
                }
            ),
            tokenStore = expiredStore,
            json = json
        )
        assertEquals(AuthResult.Success(null), unauthorizedRepo.restoreSession())
        assertNull(expiredStore.readToken())

        val offlineStore = InMemoryTokenStore(initialToken = "tok_keep_offline")
        val offlineRepo = RemoteAuthRepository(
            api = FakeAuthApi(onGetMe = { throw IOException("Connection refused") }),
            tokenStore = offlineStore,
            json = json
        )
        assertEquals(AuthResult.NetworkError, offlineRepo.restoreSession())
        assertEquals("tok_keep_offline", offlineStore.readToken())
    }

    @Test
    fun `remote repository handles logout, forgot password, and reset password errors`() = runTest {
        val tokenStore = InMemoryTokenStore(initialToken = "tok_logout_1")
        var capturedLogoutHeader: String? = null
        val repo = RemoteAuthRepository(
            api = FakeAuthApi(
                onLogout = { header ->
                    capturedLogoutHeader = header
                    Response.success(OkResponseDto(ok = true))
                },
                onForgotPassword = {
                    Response.success(MessageResponseDto(message = "Reset instructions sent."))
                },
                onResetPassword = { body ->
                    when (body.token) {
                        "used-token" -> errorResponse(
                            409,
                            """{"error":{"code":"RESET_TOKEN_ALREADY_USED","message":"Reset link already used."}}"""
                        )

                        "expired-token" -> errorResponse(
                            400,
                            """{"error":{"code":"RESET_TOKEN_EXPIRED","message":"Reset link has expired."}}"""
                        )

                        else -> Response.success(
                            MessageResponseDto(message = "Password updated. Sign in with your new password.")
                        )
                    }
                }
            ),
            tokenStore = tokenStore,
            json = json
        )

        assertEquals(AuthResult.Success(Unit), repo.logout())
        assertEquals("Bearer tok_logout_1", capturedLogoutHeader)
        assertNull(tokenStore.readToken())

        assertEquals(AuthResult.Success("Reset instructions sent."), repo.forgotPassword("guest@example.com"))
        assertEquals(
            AuthResult.ApiError(
                statusCode = 409,
                code = "RESET_TOKEN_ALREADY_USED",
                message = "Reset link already used."
            ),
            repo.resetPassword("used-token", "newpassword123")
        )
        assertEquals(
            AuthResult.ApiError(
                statusCode = 400,
                code = "RESET_TOKEN_EXPIRED",
                message = "Reset link has expired."
            ),
            repo.resetPassword("expired-token", "newpassword123")
        )
        assertEquals(
            AuthResult.Success("Password updated. Sign in with your new password."),
            repo.resetPassword("valid-token", "newpassword123")
        )
    }

    @Test
    fun `pure validators reject invalid register, login, forgot, and reset inputs`() {
        val registerErrors = validateRegisterInput(fullName = "   ", email = "bad-email", password = "short")
        assertTrue(registerErrors.containsKey(AuthFieldKey.FULL_NAME))
        assertTrue(registerErrors.containsKey(AuthFieldKey.EMAIL))
        assertTrue(registerErrors.containsKey(AuthFieldKey.PASSWORD))

        val loginErrors = validateLoginInput(email = "guest@example.com", password = "")
        assertEquals(setOf(AuthFieldKey.PASSWORD), loginErrors.keys)

        val forgotErrors = validateForgotPasswordInput(email = "no-domain@")
        assertEquals(setOf(AuthFieldKey.EMAIL), forgotErrors.keys)

        val resetErrors = validateResetPasswordInput(
            token = "",
            newPassword = "password123",
            confirmPassword = "different123"
        )
        assertEquals(
            setOf(AuthFieldKey.TOKEN, AuthFieldKey.CONFIRM_PASSWORD),
            resetErrors.keys
        )
    }

    @Test
    fun `remote repository maps Keystore ProviderException during login to TOKEN_STORAGE_ERROR`() = runTest {
        val failingStore = object : TokenStore {
            override suspend fun readToken(): String? = null

            override suspend fun writeToken(token: String) {
                throw ProviderException("AndroidKeyStore failure")
            }

            override suspend fun clearToken() = Unit
        }
        val repo = RemoteAuthRepository(
            api = FakeAuthApi(
                onLogin = {
                    Response.success(
                        200,
                        AuthSessionResponseDto(user = sampleUserDto, token = "tok_login_1")
                    )
                }
            ),
            tokenStore = failingStore,
            json = json
        )

        val result = repo.login(email = "guest@example.com", password = "password123")
        assertEquals(
            AuthResult.ApiError(
                statusCode = 500,
                code = "TOKEN_STORAGE_ERROR",
                message = "Unable to save your session securely. Please try again."
            ),
            result
        )
    }

    private fun <T> errorResponse(statusCode: Int, jsonBody: String): Response<T> =
        Response.error(statusCode, jsonBody.toResponseBody("application/json".toMediaType()))

    private class FakeAuthApi(
        private val onRegister: suspend (RegisterRequestDto) -> Response<AuthSessionResponseDto> = {
            throw AssertionError("Unexpected register call")
        },
        private val onLogin: suspend (LoginRequestDto) -> Response<AuthSessionResponseDto> = {
            throw AssertionError("Unexpected login call")
        },
        private val onLogout: suspend (String) -> Response<OkResponseDto> = {
            throw AssertionError("Unexpected logout call")
        },
        private val onGetMe: suspend (String) -> Response<AuthMeResponseDto> = {
            throw AssertionError("Unexpected getMe call")
        },
        private val onForgotPassword: suspend (ForgotPasswordRequestDto) -> Response<MessageResponseDto> = {
            throw AssertionError("Unexpected forgotPassword call")
        },
        private val onResetPassword: suspend (ResetPasswordRequestDto) -> Response<MessageResponseDto> = {
            throw AssertionError("Unexpected resetPassword call")
        }
    ) : AuthApi {
        override suspend fun register(body: RegisterRequestDto): Response<AuthSessionResponseDto> = onRegister(body)

        override suspend fun login(body: LoginRequestDto): Response<AuthSessionResponseDto> = onLogin(body)

        override suspend fun logout(authorization: String): Response<OkResponseDto> = onLogout(authorization)

        override suspend fun getMe(authorization: String): Response<AuthMeResponseDto> = onGetMe(authorization)

        override suspend fun forgotPassword(body: ForgotPasswordRequestDto): Response<MessageResponseDto> =
            onForgotPassword(body)

        override suspend fun resetPassword(body: ResetPasswordRequestDto): Response<MessageResponseDto> =
            onResetPassword(body)
    }
}
