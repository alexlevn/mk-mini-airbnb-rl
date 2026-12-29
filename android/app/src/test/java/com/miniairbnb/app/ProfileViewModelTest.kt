package com.miniairbnb.app

import com.miniairbnb.app.data.AuthRepository
import com.miniairbnb.app.data.ProfileRepository
import com.miniairbnb.app.domain.AuthResult
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.AvatarUploadPayload
import com.miniairbnb.app.domain.MAX_AVATAR_BYTES
import com.miniairbnb.app.domain.ProfileFieldKey
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.domain.UserRole
import com.miniairbnb.app.ui.auth.AuthScreenStep
import com.miniairbnb.app.ui.auth.AuthSessionStatus
import com.miniairbnb.app.ui.auth.AuthViewModel
import com.miniairbnb.app.ui.profile.ProfileViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileViewModelTest {
    private val apiBaseUrl = "http://10.0.2.2:23313"

    private val initialUser = AuthUser(
        id = "550e8400-e29b-41d4-a716-446655440000",
        email = "alex@example.com",
        fullName = "Alex Guest",
        phone = "+1-555-0100",
        avatarUrl = "/uploads/avatars/initial.png",
        bio = "Weekend traveler",
        activeMode = UserMode.GUEST,
        role = UserRole.USER,
        createdAt = "2026-12-29T12:00:00.000Z"
    )

    @Test
    fun `saveProfile updates user, enforces local validation, and maps 400 field errors`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val updatedUser = initialUser.copy(
            fullName = "Alex Updated",
            phone = "+1-555-0199",
            bio = "Updated bio"
        )
        val repository = FakeProfileRepository(
            updateProfileResponses = ArrayDeque(
                listOf(
                    AuthResult.ApiError(
                        statusCode = 400,
                        code = "VALIDATION_ERROR",
                        message = "Validation failed.",
                        fieldErrors = mapOf(ProfileFieldKey.PHONE to "Phone must be at most 30 characters.")
                    ),
                    AuthResult.Success(updatedUser)
                )
            )
        )
        var syncedUser: AuthUser? = null
        val viewModel = ProfileViewModel(
            initialUser = initialUser,
            apiBaseUrl = apiBaseUrl,
            repository = repository,
            dispatcher = dispatcher,
            onUserUpdated = { syncedUser = it }
        )

        assertEquals(
            "http://10.0.2.2:23313/uploads/avatars/initial.png",
            viewModel.uiState.value.resolvedAvatarUrl
        )

        viewModel.saveProfile(fullName = "   ", phone = "+1-555-0100", bio = "b".repeat(501))
        advanceUntilIdle()
        assertEquals(0, repository.updateProfileCallCount)
        assertEquals(
            setOf(ProfileFieldKey.FULL_NAME, ProfileFieldKey.BIO),
            viewModel.uiState.value.fieldErrors.keys
        )

        viewModel.saveProfile(fullName = "Alex Updated", phone = "+1-555-0199", bio = "Updated bio")
        advanceUntilIdle()
        assertEquals(1, repository.updateProfileCallCount)
        assertEquals(
            "Phone must be at most 30 characters.",
            viewModel.uiState.value.fieldErrors[ProfileFieldKey.PHONE]
        )
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)

        viewModel.clearFieldError(ProfileFieldKey.PHONE)
        assertTrue(viewModel.uiState.value.fieldErrors.isEmpty())

        viewModel.saveProfile(fullName = "Alex Updated", phone = "+1-555-0199", bio = "Updated bio")
        advanceUntilIdle()
        val state = viewModel.uiState.value
        assertEquals(updatedUser, state.user)
        assertEquals(updatedUser, syncedUser)
        assertEquals(ProfileViewModel.PROFILE_UPDATED_MESSAGE, state.infoMessage)
        assertFalse(state.isSavingProfile)
        assertNull(state.bannerError)
    }

    @Test
    fun `uploadAvatar updates resolvedAvatarUrl, rejects files over 5 MB, and maps 400 INVALID_FILE_TYPE`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val userWithNewAvatar = initialUser.copy(
            avatarUrl = "/uploads/avatars/550e8400-e29b-41d4-a716-446655440000.webp"
        )
        val repository = FakeProfileRepository(
            uploadAvatarResponses = ArrayDeque(
                listOf(
                    AuthResult.ApiError(
                        statusCode = 400,
                        code = "INVALID_FILE_TYPE",
                        message = "Only JPEG, PNG, and WebP images are supported."
                    ),
                    AuthResult.Success(userWithNewAvatar)
                )
            )
        )
        val viewModel = ProfileViewModel(
            initialUser = initialUser,
            apiBaseUrl = apiBaseUrl,
            repository = repository,
            dispatcher = dispatcher
        )

        viewModel.uploadAvatar(
            AvatarUploadPayload(
                bytes = ByteArray(MAX_AVATAR_BYTES + 1),
                filename = "huge.png",
                mimeType = "image/png"
            )
        )
        advanceUntilIdle()
        assertEquals(0, repository.uploadAvatarCallCount)
        assertEquals(
            "Image file must be at most 5 MB.",
            viewModel.uiState.value.fieldErrors[ProfileFieldKey.AVATAR]
        )

        viewModel.uploadAvatar(
            AvatarUploadPayload(
                bytes = "not-really-png".encodeToByteArray(),
                filename = "fake.png",
                mimeType = "image/png"
            )
        )
        advanceUntilIdle()
        assertEquals(1, repository.uploadAvatarCallCount)
        assertEquals(
            "Only JPEG, PNG, and WebP images are supported.",
            viewModel.uiState.value.fieldErrors[ProfileFieldKey.AVATAR]
        )
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)

        viewModel.uploadAvatar(
            AvatarUploadPayload(
                bytes = byteArrayOf(0x52, 0x49, 0x46, 0x46),
                filename = "avatar.webp",
                mimeType = "image/webp"
            )
        )
        advanceUntilIdle()
        val state = viewModel.uiState.value
        assertEquals(userWithNewAvatar, state.user)
        assertEquals(
            "http://10.0.2.2:23313/uploads/avatars/550e8400-e29b-41d4-a716-446655440000.webp",
            state.resolvedAvatarUrl
        )
        assertEquals(ProfileViewModel.AVATAR_UPDATED_MESSAGE, state.infoMessage)
        assertTrue(state.fieldErrors.isEmpty())
    }

    @Test
    fun `switchMode toggles Guest and Host while preserving profile details`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val hostUser = initialUser.copy(activeMode = UserMode.HOST)
        val guestUser = hostUser.copy(activeMode = UserMode.GUEST)
        val repository = FakeProfileRepository(
            updateModeResponses = ArrayDeque(
                listOf(
                    AuthResult.Success(hostUser),
                    AuthResult.Success(guestUser)
                )
            )
        )
        val viewModel = ProfileViewModel(
            initialUser = initialUser,
            apiBaseUrl = apiBaseUrl,
            repository = repository,
            dispatcher = dispatcher
        )

        // Switching to the active mode is a no-op.
        viewModel.switchMode(UserMode.GUEST)
        advanceUntilIdle()
        assertEquals(0, repository.updateModeCallCount)

        viewModel.switchMode(UserMode.HOST)
        advanceUntilIdle()
        assertEquals(UserMode.HOST, viewModel.uiState.value.user.activeMode)
        assertEquals(initialUser.fullName, viewModel.uiState.value.user.fullName)
        assertEquals(initialUser.phone, viewModel.uiState.value.user.phone)
        assertEquals(initialUser.bio, viewModel.uiState.value.user.bio)
        assertEquals(initialUser.avatarUrl, viewModel.uiState.value.user.avatarUrl)
        assertEquals("Switched to Host mode.", viewModel.uiState.value.infoMessage)

        viewModel.switchMode(UserMode.GUEST)
        advanceUntilIdle()
        assertEquals(UserMode.GUEST, viewModel.uiState.value.user.activeMode)
        assertEquals(initialUser.fullName, viewModel.uiState.value.user.fullName)
        assertEquals("Switched to Guest mode.", viewModel.uiState.value.infoMessage)
        assertEquals(2, repository.updateModeCallCount)
    }

    @Test
    fun `403 FORBIDDEN surfaces non-retryable banner error without mutating user`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeProfileRepository(
            updateProfileResponses = ArrayDeque(
                listOf(
                    AuthResult.ApiError(
                        statusCode = 403,
                        code = "FORBIDDEN",
                        message = "You do not have permission to modify this resource."
                    )
                )
            )
        )
        val viewModel = ProfileViewModel(
            initialUser = initialUser,
            apiBaseUrl = apiBaseUrl,
            repository = repository,
            dispatcher = dispatcher
        )

        viewModel.saveProfile(fullName = "Other Name", phone = null, bio = null)
        advanceUntilIdle()

        val state = viewModel.uiState.value
        assertEquals(initialUser, state.user)
        assertEquals("You do not have permission to modify this resource.", state.bannerError)
        assertFalse(state.isNetworkError)
        assertFalse(state.canRetry)

        viewModel.retryLastAction()
        advanceUntilIdle()
        assertEquals(1, repository.updateProfileCallCount)
    }

    @Test
    fun `network error enables retryLastAction and clearBannerError drops retained action`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val hostUser = initialUser.copy(activeMode = UserMode.HOST)
        val repository = FakeProfileRepository(
            updateModeResponses = ArrayDeque(
                listOf(
                    AuthResult.NetworkError,
                    AuthResult.Success(hostUser)
                )
            ),
            updateProfileResponses = ArrayDeque(
                listOf(AuthResult.NetworkError)
            )
        )
        val viewModel = ProfileViewModel(
            initialUser = initialUser,
            apiBaseUrl = apiBaseUrl,
            repository = repository,
            dispatcher = dispatcher
        )

        viewModel.switchMode(UserMode.HOST)
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertEquals(ProfileViewModel.NETWORK_ERROR_MESSAGE, viewModel.uiState.value.bannerError)

        viewModel.retryLastAction()
        advanceUntilIdle()
        assertEquals(UserMode.HOST, viewModel.uiState.value.user.activeMode)
        assertFalse(viewModel.uiState.value.isNetworkError)
        assertFalse(viewModel.uiState.value.canRetry)
        assertNull(viewModel.uiState.value.bannerError)
        assertEquals(2, repository.updateModeCallCount)

        viewModel.saveProfile(fullName = "Offline Edit", phone = null, bio = null)
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.canRetry)

        viewModel.clearBannerError()
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)

        viewModel.retryLastAction()
        advanceUntilIdle()
        assertEquals(1, repository.updateProfileCallCount)
    }

    @Test
    fun `syncUser and AuthViewModel updateAuthenticatedUser keep authenticated state synchronized`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val authRepository = FakeAuthRepositoryForProfile(
            restoreResult = AuthResult.Success(initialUser)
        )
        val authViewModel = AuthViewModel(repository = authRepository, dispatcher = dispatcher)

        // Ignored before session is authenticated.
        authViewModel.updateAuthenticatedUser(initialUser.copy(fullName = "Ignored"))
        assertEquals(AuthSessionStatus.CheckingSession, authViewModel.uiState.value.sessionStatus)

        authViewModel.restoreSession()
        advanceUntilIdle()
        assertEquals(AuthSessionStatus.Authenticated(initialUser), authViewModel.uiState.value.sessionStatus)

        val updatedUser = initialUser.copy(
            fullName = "Alex Host",
            activeMode = UserMode.HOST,
            avatarUrl = "/uploads/avatars/synced.jpg"
        )
        authViewModel.updateAuthenticatedUser(updatedUser)
        assertEquals(AuthSessionStatus.Authenticated(updatedUser), authViewModel.uiState.value.sessionStatus)

        // Different user ID cannot overwrite the active authenticated session.
        authViewModel.updateAuthenticatedUser(updatedUser.copy(id = "different-user-id"))
        assertEquals(AuthSessionStatus.Authenticated(updatedUser), authViewModel.uiState.value.sessionStatus)

        val profileViewModel = ProfileViewModel(
            initialUser = initialUser,
            apiBaseUrl = apiBaseUrl,
            repository = FakeProfileRepository(),
            dispatcher = dispatcher
        )
        profileViewModel.syncUser(updatedUser)
        assertEquals(updatedUser, profileViewModel.uiState.value.user)
        assertEquals(
            "http://10.0.2.2:23313/uploads/avatars/synced.jpg",
            profileViewModel.uiState.value.resolvedAvatarUrl
        )

        authViewModel.navigateToStep(AuthScreenStep.LOGIN)
        authViewModel.updateAuthenticatedUser(updatedUser.copy(fullName = "Still Ignored"))
        assertEquals(
            AuthSessionStatus.Unauthenticated(AuthScreenStep.LOGIN),
            authViewModel.uiState.value.sessionStatus
        )
    }

    @Test
    fun `syncUser during an in-flight save does not strand loading state and account change resets state`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val pendingSave = CompletableDeferred<AuthResult<AuthUser>>()
        val savedUser = initialUser.copy(fullName = "Alex Saved")
        val repository = object : ProfileRepository {
            override suspend fun getProfile(): AuthResult<AuthUser> = throw AssertionError("Unexpected getProfile")

            override suspend fun updateProfile(fullName: String, phone: String?, bio: String?): AuthResult<AuthUser> =
                pendingSave.await()

            override suspend fun updateActiveMode(mode: UserMode): AuthResult<AuthUser> =
                throw AssertionError("Unexpected updateActiveMode")

            override suspend fun uploadAvatar(payload: AvatarUploadPayload): AuthResult<AuthUser> =
                throw AssertionError("Unexpected uploadAvatar")
        }
        val viewModel = ProfileViewModel(
            initialUser = initialUser,
            apiBaseUrl = apiBaseUrl,
            repository = repository,
            dispatcher = dispatcher
        )

        viewModel.saveProfile(fullName = "Alex Saved", phone = initialUser.phone, bio = initialUser.bio)
        assertTrue(viewModel.uiState.value.isSavingProfile)

        // Same-user sync while save is in flight must not orphan the loading indicator.
        viewModel.syncUser(initialUser.copy(activeMode = UserMode.HOST))
        pendingSave.complete(AuthResult.Success(savedUser))
        advanceUntilIdle()

        assertFalse(viewModel.uiState.value.isSavingProfile)
        assertEquals(savedUser, viewModel.uiState.value.user)
        assertEquals(ProfileViewModel.PROFILE_UPDATED_MESSAGE, viewModel.uiState.value.infoMessage)

        // Switching to a different account resets feedback state cleanly.
        val otherUser = initialUser.copy(
            id = "660e8400-e29b-41d4-a716-446655440001",
            fullName = "Jordan Host",
            avatarUrl = null
        )
        viewModel.syncUser(otherUser)
        assertEquals(otherUser, viewModel.uiState.value.user)
        assertNull(viewModel.uiState.value.resolvedAvatarUrl)
        assertNull(viewModel.uiState.value.infoMessage)
        assertFalse(viewModel.uiState.value.isMutating)
    }

    private class FakeProfileRepository(
        private val getProfileResponses: ArrayDeque<AuthResult<AuthUser>> = ArrayDeque(),
        private val updateProfileResponses: ArrayDeque<AuthResult<AuthUser>> = ArrayDeque(),
        private val updateModeResponses: ArrayDeque<AuthResult<AuthUser>> = ArrayDeque(),
        private val uploadAvatarResponses: ArrayDeque<AuthResult<AuthUser>> = ArrayDeque()
    ) : ProfileRepository {
        var getProfileCallCount: Int = 0
            private set
        var updateProfileCallCount: Int = 0
            private set
        var updateModeCallCount: Int = 0
            private set
        var uploadAvatarCallCount: Int = 0
            private set

        override suspend fun getProfile(): AuthResult<AuthUser> {
            getProfileCallCount += 1
            return getProfileResponses.removeFirst()
        }

        override suspend fun updateProfile(fullName: String, phone: String?, bio: String?): AuthResult<AuthUser> {
            updateProfileCallCount += 1
            return updateProfileResponses.removeFirst()
        }

        override suspend fun updateActiveMode(mode: UserMode): AuthResult<AuthUser> {
            updateModeCallCount += 1
            return updateModeResponses.removeFirst()
        }

        override suspend fun uploadAvatar(payload: AvatarUploadPayload): AuthResult<AuthUser> {
            uploadAvatarCallCount += 1
            return uploadAvatarResponses.removeFirst()
        }
    }

    private class FakeAuthRepositoryForProfile(
        private val restoreResult: AuthResult<AuthUser?>
    ) : AuthRepository {
        override suspend fun restoreSession(): AuthResult<AuthUser?> = restoreResult

        override suspend fun register(fullName: String, email: String, password: String): AuthResult<AuthUser> =
            throw AssertionError("Unexpected register call")

        override suspend fun login(email: String, password: String): AuthResult<AuthUser> =
            throw AssertionError("Unexpected login call")

        override suspend fun logout(): AuthResult<Unit> = throw AssertionError("Unexpected logout call")

        override suspend fun forgotPassword(email: String): AuthResult<String> =
            throw AssertionError("Unexpected forgotPassword call")

        override suspend fun resetPassword(token: String, newPassword: String): AuthResult<String> =
            throw AssertionError("Unexpected resetPassword call")
    }
}
