package com.miniairbnb.app

import com.miniairbnb.app.data.AuthRepository
import com.miniairbnb.app.domain.AuthFieldKey
import com.miniairbnb.app.domain.AuthResult
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.domain.UserRole
import com.miniairbnb.app.ui.auth.AuthScreenStep
import com.miniairbnb.app.ui.auth.AuthSessionStatus
import com.miniairbnb.app.ui.auth.AuthViewModel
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
class AuthViewModelTest {
    private val sampleUser = AuthUser(
        id = "550e8400-e29b-41d4-a716-446655440000",
        email = "alex@example.com",
        fullName = "Alex Guest",
        phone = null,
        avatarUrl = null,
        bio = null,
        activeMode = UserMode.GUEST,
        role = UserRole.USER,
        createdAt = "2026-12-29T12:00:00.000Z"
    )

    @Test
    fun `loadSessionIfNeeded restores authenticated user once`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeAuthRepository(
            restoreResponses = ArrayDeque(listOf(AuthResult.Success(sampleUser)))
        )
        val viewModel = AuthViewModel(repository = repository, dispatcher = dispatcher)

        assertEquals(AuthSessionStatus.CheckingSession, viewModel.uiState.value.sessionStatus)

        viewModel.loadSessionIfNeeded()
        advanceUntilIdle()
        viewModel.loadSessionIfNeeded()
        advanceUntilIdle()

        assertEquals(AuthSessionStatus.Authenticated(sampleUser), viewModel.uiState.value.sessionStatus)
        assertEquals(1, repository.restoreCallCount)
    }

    @Test
    fun `restoreSession transitions to login when no active session exists`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeAuthRepository(
            restoreResponses = ArrayDeque(listOf(AuthResult.Success(null)))
        )
        val viewModel = AuthViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.restoreSession()
        advanceUntilIdle()

        assertEquals(
            AuthSessionStatus.Unauthenticated(AuthScreenStep.LOGIN),
            viewModel.uiState.value.sessionStatus
        )
    }

    @Test
    fun `register transitions to authenticated on 201`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeAuthRepository(
            registerResponses = ArrayDeque(listOf(AuthResult.Success(sampleUser)))
        )
        val viewModel = AuthViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.navigateToStep(AuthScreenStep.REGISTER)

        viewModel.submitRegister(
            fullName = "Alex Guest",
            email = "alex@example.com",
            password = "password123"
        )
        advanceUntilIdle()

        assertEquals(AuthSessionStatus.Authenticated(sampleUser), viewModel.uiState.value.sessionStatus)
        assertFalse(viewModel.uiState.value.isSubmitting)
        assertNull(viewModel.uiState.value.bannerError)
    }

    @Test
    fun `register maps 409 duplicate email to email field error and disables retry`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeAuthRepository(
            registerResponses = ArrayDeque(
                listOf(
                    AuthResult.ApiError(
                        statusCode = 409,
                        code = "EMAIL_ALREADY_EXISTS",
                        message = "An account with this email already exists.",
                        fieldErrors = mapOf(
                            AuthFieldKey.EMAIL to "An account with this email already exists."
                        )
                    )
                )
            )
        )
        val viewModel = AuthViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.navigateToStep(AuthScreenStep.REGISTER)

        viewModel.submitRegister(
            fullName = "Alex Guest",
            email = "alex@example.com",
            password = "password123"
        )
        advanceUntilIdle()

        val state = viewModel.uiState.value
        assertEquals(
            "An account with this email already exists.",
            state.fieldErrors[AuthFieldKey.EMAIL]
        )
        assertNull(state.bannerError)
        assertFalse(state.canRetry)

        viewModel.clearFieldError(AuthFieldKey.EMAIL)
        assertTrue(viewModel.uiState.value.fieldErrors.isEmpty())
    }

    @Test
    fun `register rejects short password client-side without calling repository`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeAuthRepository()
        val viewModel = AuthViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.navigateToStep(AuthScreenStep.REGISTER)

        viewModel.submitRegister(
            fullName = "Alex Guest",
            email = "alex@example.com",
            password = "short"
        )
        advanceUntilIdle()

        assertEquals(0, repository.registerCallCount)
        assertEquals(
            "Password must be at least 8 characters.",
            viewModel.uiState.value.fieldErrors[AuthFieldKey.PASSWORD]
        )
    }

    @Test
    fun `login succeeds on 200 and surfaces banner error on 401`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeAuthRepository(
            loginResponses = ArrayDeque(
                listOf(
                    AuthResult.ApiError(
                        statusCode = 401,
                        code = "INVALID_CREDENTIALS",
                        message = "Invalid email or password."
                    ),
                    AuthResult.Success(sampleUser)
                )
            )
        )
        val viewModel = AuthViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.navigateToStep(AuthScreenStep.LOGIN)

        viewModel.submitLogin(email = "alex@example.com", password = "wrongpassword")
        advanceUntilIdle()

        assertEquals("Invalid email or password.", viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)
        assertEquals(
            AuthSessionStatus.Unauthenticated(AuthScreenStep.LOGIN),
            viewModel.uiState.value.sessionStatus
        )

        viewModel.clearBannerError()
        assertNull(viewModel.uiState.value.bannerError)

        viewModel.submitLogin(email = "alex@example.com", password = "password123")
        advanceUntilIdle()

        assertEquals(AuthSessionStatus.Authenticated(sampleUser), viewModel.uiState.value.sessionStatus)
    }

    @Test
    fun `logout returns user to unauthenticated login step`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeAuthRepository(
            restoreResponses = ArrayDeque(listOf(AuthResult.Success(sampleUser))),
            logoutResponses = ArrayDeque(listOf(AuthResult.Success(Unit)))
        )
        val viewModel = AuthViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.restoreSession()
        advanceUntilIdle()
        assertEquals(AuthSessionStatus.Authenticated(sampleUser), viewModel.uiState.value.sessionStatus)

        viewModel.submitLogout()
        advanceUntilIdle()
        assertEquals(
            AuthSessionStatus.Unauthenticated(AuthScreenStep.LOGIN),
            viewModel.uiState.value.sessionStatus
        )
        assertEquals(1, repository.logoutCallCount)
    }

    @Test
    fun `forgot and reset password handle 200, 409 reused token, and 400 expired token`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeAuthRepository(
            forgotResponses = ArrayDeque(
                listOf(AuthResult.Success("If an account exists, a reset code was sent."))
            ),
            resetResponses = ArrayDeque(
                listOf(
                    AuthResult.ApiError(
                        statusCode = 409,
                        code = "RESET_TOKEN_ALREADY_USED",
                        message = "This password reset token has already been used."
                    ),
                    AuthResult.ApiError(
                        statusCode = 400,
                        code = "RESET_TOKEN_EXPIRED",
                        message = "This password reset token has expired."
                    ),
                    AuthResult.Success("Your password has been updated.")
                )
            )
        )
        val viewModel = AuthViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.navigateToStep(AuthScreenStep.FORGOT_PASSWORD)
        viewModel.submitForgotPassword(email = "alex@example.com")
        advanceUntilIdle()
        assertEquals(
            "If an account exists, a reset code was sent.",
            viewModel.uiState.value.infoMessage
        )

        viewModel.navigateToStep(AuthScreenStep.RESET_PASSWORD)
        viewModel.submitResetPassword(
            token = "used-code",
            newPassword = "newpassword123",
            confirmPassword = "newpassword123"
        )
        advanceUntilIdle()
        assertEquals(
            "This password reset token has already been used.",
            viewModel.uiState.value.bannerError
        )
        assertEquals(
            AuthSessionStatus.Unauthenticated(AuthScreenStep.RESET_PASSWORD),
            viewModel.uiState.value.sessionStatus
        )

        viewModel.submitResetPassword(
            token = "expired-code",
            newPassword = "newpassword123",
            confirmPassword = "newpassword123"
        )
        advanceUntilIdle()
        assertEquals(
            "This password reset token has expired.",
            viewModel.uiState.value.bannerError
        )

        viewModel.submitResetPassword(
            token = "valid-code",
            newPassword = "newpassword123",
            confirmPassword = "newpassword123"
        )
        advanceUntilIdle()
        assertEquals(
            AuthSessionStatus.Unauthenticated(AuthScreenStep.LOGIN),
            viewModel.uiState.value.sessionStatus
        )
        assertEquals("Your password has been updated.", viewModel.uiState.value.infoMessage)
    }

    @Test
    fun `network error enables retryLastAction for session restore and form submissions`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeAuthRepository(
            restoreResponses = ArrayDeque(
                listOf(
                    AuthResult.NetworkError,
                    AuthResult.Success(null)
                )
            ),
            loginResponses = ArrayDeque(
                listOf(
                    AuthResult.NetworkError,
                    AuthResult.Success(sampleUser)
                )
            )
        )
        val viewModel = AuthViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.restoreSession()
        advanceUntilIdle()
        assertEquals(
            AuthSessionStatus.SessionError(
                message = AuthViewModel.NETWORK_ERROR_MESSAGE,
                isNetworkError = true
            ),
            viewModel.uiState.value.sessionStatus
        )
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)

        viewModel.retryLastAction()
        advanceUntilIdle()
        assertEquals(
            AuthSessionStatus.Unauthenticated(AuthScreenStep.LOGIN),
            viewModel.uiState.value.sessionStatus
        )

        viewModel.submitLogin(email = "alex@example.com", password = "password123")
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertEquals(AuthViewModel.NETWORK_ERROR_MESSAGE, viewModel.uiState.value.bannerError)

        viewModel.retryLastAction()
        advanceUntilIdle()
        assertEquals(AuthSessionStatus.Authenticated(sampleUser), viewModel.uiState.value.sessionStatus)
        assertEquals(2, repository.loginCallCount)
    }

    @Test
    fun `clearBannerError drops retained retry action and 4xx blank error omits retry prompt`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeAuthRepository(
            loginResponses = ArrayDeque(
                listOf(
                    AuthResult.NetworkError,
                    AuthResult.ApiError(
                        statusCode = 400,
                        code = "HTTP_400",
                        message = ""
                    )
                )
            )
        )
        val viewModel = AuthViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.navigateToStep(AuthScreenStep.LOGIN)

        viewModel.submitLogin(email = "alex@example.com", password = "password123")
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.canRetry)

        viewModel.clearBannerError()
        viewModel.retryLastAction()
        advanceUntilIdle()
        assertEquals(1, repository.loginCallCount)

        viewModel.submitLogin(email = "alex@example.com", password = "password123")
        advanceUntilIdle()
        assertEquals(AuthViewModel.UNEXPECTED_CLIENT_ERROR_MESSAGE, viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)
    }

    private class FakeAuthRepository(
        private val restoreResponses: ArrayDeque<AuthResult<AuthUser?>> = ArrayDeque(),
        private val registerResponses: ArrayDeque<AuthResult<AuthUser>> = ArrayDeque(),
        private val loginResponses: ArrayDeque<AuthResult<AuthUser>> = ArrayDeque(),
        private val logoutResponses: ArrayDeque<AuthResult<Unit>> = ArrayDeque(),
        private val forgotResponses: ArrayDeque<AuthResult<String>> = ArrayDeque(),
        private val resetResponses: ArrayDeque<AuthResult<String>> = ArrayDeque()
    ) : AuthRepository {
        var restoreCallCount: Int = 0
            private set
        var registerCallCount: Int = 0
            private set
        var loginCallCount: Int = 0
            private set
        var logoutCallCount: Int = 0
            private set

        override suspend fun restoreSession(): AuthResult<AuthUser?> {
            restoreCallCount += 1
            return restoreResponses.removeFirst()
        }

        override suspend fun register(fullName: String, email: String, password: String): AuthResult<AuthUser> {
            registerCallCount += 1
            return registerResponses.removeFirst()
        }

        override suspend fun login(email: String, password: String): AuthResult<AuthUser> {
            loginCallCount += 1
            return loginResponses.removeFirst()
        }

        override suspend fun logout(): AuthResult<Unit> {
            logoutCallCount += 1
            return logoutResponses.removeFirst()
        }

        override suspend fun forgotPassword(email: String): AuthResult<String> = forgotResponses.removeFirst()

        override suspend fun resetPassword(token: String, newPassword: String): AuthResult<String> =
            resetResponses.removeFirst()
    }
}
