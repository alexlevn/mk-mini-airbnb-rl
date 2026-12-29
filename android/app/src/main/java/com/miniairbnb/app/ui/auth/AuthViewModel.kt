package com.miniairbnb.app.ui.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.AuthRepository
import com.miniairbnb.app.domain.AuthFieldKey
import com.miniairbnb.app.domain.AuthResult
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.validateForgotPasswordInput
import com.miniairbnb.app.domain.validateLoginInput
import com.miniairbnb.app.domain.validateRegisterInput
import com.miniairbnb.app.domain.validateResetPasswordInput
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class AuthViewModel(
    private val repository: AuthRepository,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    private sealed interface RetryableAction {
        data object RestoreSession : RetryableAction

        data class Register(
            val fullName: String,
            val email: String,
            val password: String
        ) : RetryableAction

        data class Login(
            val email: String,
            val password: String
        ) : RetryableAction

        data object Logout : RetryableAction

        data class ForgotPassword(val email: String) : RetryableAction

        data class ResetPassword(
            val token: String,
            val newPassword: String,
            val confirmPassword: String
        ) : RetryableAction
    }

    private val _uiState = MutableStateFlow(AuthUiState())
    val uiState: StateFlow<AuthUiState> = _uiState.asStateFlow()

    private var activeJob: Job? = null

    // Monotonic token prevents a cancelled or slow response from overwriting newer state.
    private var latestRequestId = 0L
    private var hasStartedInitialLoad = false
    private var lastAction: RetryableAction? = null

    fun loadSessionIfNeeded() {
        // Avoid re-fetching and flickering CheckingSession across configuration changes.
        if (hasStartedInitialLoad) {
            return
        }
        restoreSession()
    }

    fun restoreSession() {
        if (_uiState.value.isSubmitting) {
            return
        }

        hasStartedInitialLoad = true
        lastAction = RetryableAction.RestoreSession
        val requestId = beginSubmission { state ->
            state.copy(
                sessionStatus = AuthSessionStatus.CheckingSession,
                isSubmitting = true,
                fieldErrors = emptyMap(),
                bannerError = null,
                isNetworkError = false,
                infoMessage = null,
                canRetry = false
            )
        }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.restoreSession()
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is AuthResult.Success -> {
                    lastAction = null
                    val nextStatus = if (result.data != null) {
                        AuthSessionStatus.Authenticated(result.data)
                    } else {
                        AuthSessionStatus.Unauthenticated(AuthScreenStep.LOGIN)
                    }
                    _uiState.value = AuthUiState(sessionStatus = nextStatus)
                }

                AuthResult.NetworkError -> {
                    _uiState.value = AuthUiState(
                        sessionStatus = AuthSessionStatus.SessionError(
                            message = NETWORK_ERROR_MESSAGE,
                            isNetworkError = true
                        ),
                        bannerError = NETWORK_ERROR_MESSAGE,
                        isNetworkError = true,
                        canRetry = true
                    )
                }

                is AuthResult.ApiError -> {
                    val message = result.message.ifBlank { SESSION_RESTORE_ERROR_MESSAGE }
                    _uiState.value = AuthUiState(
                        sessionStatus = AuthSessionStatus.SessionError(
                            message = message,
                            isNetworkError = false
                        ),
                        bannerError = message,
                        isNetworkError = false,
                        canRetry = true
                    )
                }
            }
        }
    }

    fun updateAuthenticatedUser(user: AuthUser) {
        _uiState.update { state ->
            val current = state.sessionStatus as? AuthSessionStatus.Authenticated ?: return@update state
            if (current.user.id != user.id || current.user == user) {
                state
            } else {
                state.copy(sessionStatus = AuthSessionStatus.Authenticated(user))
            }
        }
    }

    fun navigateToStep(step: AuthScreenStep) {
        if (_uiState.value.isSubmitting) {
            return
        }

        lastAction = null
        _uiState.value = AuthUiState(
            sessionStatus = AuthSessionStatus.Unauthenticated(step)
        )
    }

    fun clearFieldError(field: String) {
        _uiState.update { state ->
            if (!state.fieldErrors.containsKey(field)) {
                state
            } else {
                state.copy(fieldErrors = state.fieldErrors - field)
            }
        }
    }

    fun clearBannerError() {
        // Drop retained retry credentials once the user dismisses the error banner.
        lastAction = null
        _uiState.update { state ->
            state.copy(
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun submitRegister(fullName: String, email: String, password: String) {
        if (_uiState.value.isSubmitting) {
            return
        }

        val validationErrors = validateRegisterInput(
            fullName = fullName,
            email = email,
            password = password
        )
        if (validationErrors.isNotEmpty()) {
            applyValidationErrors(validationErrors)
            return
        }

        lastAction = RetryableAction.Register(
            fullName = fullName,
            email = email,
            password = password
        )
        val requestId = beginSubmission { clearFeedbackForSubmission(it) }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.register(
                fullName = fullName,
                email = email,
                password = password
            )
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is AuthResult.Success -> {
                    lastAction = null
                    _uiState.value = AuthUiState(
                        sessionStatus = AuthSessionStatus.Authenticated(result.data)
                    )
                }

                AuthResult.NetworkError -> applyNetworkError()
                is AuthResult.ApiError -> applyApiError(
                    error = result,
                    allowedFields = REGISTER_FIELDS
                )
            }
        }
    }

    fun submitLogin(email: String, password: String) {
        if (_uiState.value.isSubmitting) {
            return
        }

        val validationErrors = validateLoginInput(email = email, password = password)
        if (validationErrors.isNotEmpty()) {
            applyValidationErrors(validationErrors)
            return
        }

        lastAction = RetryableAction.Login(email = email, password = password)
        val requestId = beginSubmission { clearFeedbackForSubmission(it) }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.login(email = email, password = password)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is AuthResult.Success -> {
                    lastAction = null
                    _uiState.value = AuthUiState(
                        sessionStatus = AuthSessionStatus.Authenticated(result.data)
                    )
                }

                AuthResult.NetworkError -> applyNetworkError()
                is AuthResult.ApiError -> applyApiError(
                    error = result,
                    allowedFields = LOGIN_FIELDS
                )
            }
        }
    }

    fun submitLogout() {
        if (_uiState.value.isSubmitting) {
            return
        }

        lastAction = RetryableAction.Logout
        val requestId = beginSubmission { clearFeedbackForSubmission(it) }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.logout()
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is AuthResult.Success -> {
                    lastAction = null
                    _uiState.value = AuthUiState(
                        sessionStatus = AuthSessionStatus.Unauthenticated(AuthScreenStep.LOGIN)
                    )
                }

                AuthResult.NetworkError -> applyNetworkError()
                is AuthResult.ApiError -> {
                    if (result.statusCode in CLIENT_ERROR_MIN..CLIENT_ERROR_MAX) {
                        lastAction = null
                    }
                    val canRetryNow = lastAction != null
                    _uiState.update { state ->
                        state.copy(
                            isSubmitting = false,
                            fieldErrors = emptyMap(),
                            bannerError = fallbackErrorMessage(result.message, canRetryNow),
                            isNetworkError = false,
                            canRetry = canRetryNow
                        )
                    }
                }
            }
        }
    }

    fun submitForgotPassword(email: String) {
        if (_uiState.value.isSubmitting) {
            return
        }

        val validationErrors = validateForgotPasswordInput(email = email)
        if (validationErrors.isNotEmpty()) {
            applyValidationErrors(validationErrors)
            return
        }

        lastAction = RetryableAction.ForgotPassword(email = email)
        val requestId = beginSubmission { clearFeedbackForSubmission(it) }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.forgotPassword(email = email)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is AuthResult.Success -> {
                    lastAction = null
                    _uiState.update { state ->
                        state.copy(
                            isSubmitting = false,
                            fieldErrors = emptyMap(),
                            bannerError = null,
                            isNetworkError = false,
                            infoMessage = result.data,
                            canRetry = false
                        )
                    }
                }

                AuthResult.NetworkError -> applyNetworkError()
                is AuthResult.ApiError -> applyApiError(
                    error = result,
                    allowedFields = FORGOT_PASSWORD_FIELDS
                )
            }
        }
    }

    fun submitResetPassword(token: String, newPassword: String, confirmPassword: String) {
        if (_uiState.value.isSubmitting) {
            return
        }

        val validationErrors = validateResetPasswordInput(
            token = token,
            newPassword = newPassword,
            confirmPassword = confirmPassword
        )
        if (validationErrors.isNotEmpty()) {
            applyValidationErrors(validationErrors)
            return
        }

        lastAction = RetryableAction.ResetPassword(
            token = token,
            newPassword = newPassword,
            confirmPassword = confirmPassword
        )
        val requestId = beginSubmission { clearFeedbackForSubmission(it) }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.resetPassword(
                token = token,
                newPassword = newPassword
            )
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is AuthResult.Success -> {
                    lastAction = null
                    _uiState.value = AuthUiState(
                        sessionStatus = AuthSessionStatus.Unauthenticated(AuthScreenStep.LOGIN),
                        infoMessage = result.data
                    )
                }

                AuthResult.NetworkError -> applyNetworkError()
                is AuthResult.ApiError -> applyApiError(
                    error = result,
                    allowedFields = RESET_PASSWORD_FIELDS
                )
            }
        }
    }

    fun retryLastAction() {
        if (_uiState.value.isSubmitting) {
            return
        }

        when (val action = lastAction ?: return) {
            RetryableAction.RestoreSession -> restoreSession()
            is RetryableAction.Register -> submitRegister(
                fullName = action.fullName,
                email = action.email,
                password = action.password
            )

            is RetryableAction.Login -> submitLogin(
                email = action.email,
                password = action.password
            )

            RetryableAction.Logout -> submitLogout()
            is RetryableAction.ForgotPassword -> submitForgotPassword(email = action.email)
            is RetryableAction.ResetPassword -> submitResetPassword(
                token = action.token,
                newPassword = action.newPassword,
                confirmPassword = action.confirmPassword
            )
        }
    }

    private fun beginSubmission(transform: (AuthUiState) -> AuthUiState): Long {
        activeJob?.cancel()
        val requestId = ++latestRequestId
        _uiState.update(transform)
        return requestId
    }

    private fun clearFeedbackForSubmission(state: AuthUiState): AuthUiState = state.copy(
        isSubmitting = true,
        fieldErrors = emptyMap(),
        bannerError = null,
        isNetworkError = false,
        infoMessage = null,
        canRetry = false
    )

    private fun applyValidationErrors(validationErrors: Map<String, String>) {
        // Do not retain prior retryable credentials when local validation rejects the form.
        lastAction = null
        _uiState.update { state ->
            state.copy(
                fieldErrors = validationErrors,
                bannerError = null,
                isNetworkError = false,
                infoMessage = null,
                canRetry = false
            )
        }
    }

    private fun applyNetworkError() {
        _uiState.update { state ->
            state.copy(
                isSubmitting = false,
                fieldErrors = emptyMap(),
                bannerError = NETWORK_ERROR_MESSAGE,
                isNetworkError = true,
                canRetry = lastAction != null
            )
        }
    }

    private fun applyApiError(error: AuthResult.ApiError, allowedFields: Set<String>) {
        // Do not retain credentials for non-retryable client errors.
        if (error.statusCode in CLIENT_ERROR_MIN..CLIENT_ERROR_MAX) {
            lastAction = null
        }

        val canRetryNow = lastAction != null
        // Keep only field errors rendered by the active screen so unknown errors stay visible in the banner.
        val visibleFieldErrors = error.fieldErrors.filterKeys { it in allowedFields }
        val banner = if (visibleFieldErrors.isEmpty()) {
            fallbackErrorMessage(error.message, canRetryNow)
        } else {
            null
        }

        _uiState.update { state ->
            state.copy(
                isSubmitting = false,
                fieldErrors = visibleFieldErrors,
                bannerError = banner,
                isNetworkError = false,
                canRetry = canRetryNow
            )
        }
    }

    private fun fallbackErrorMessage(rawMessage: String, canRetryNow: Boolean): String {
        if (rawMessage.isNotBlank()) {
            return rawMessage
        }
        return if (canRetryNow) {
            UNEXPECTED_RESPONSE_MESSAGE
        } else {
            UNEXPECTED_CLIENT_ERROR_MESSAGE
        }
    }

    companion object {
        const val NETWORK_ERROR_MESSAGE =
            "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        const val SESSION_RESTORE_ERROR_MESSAGE =
            "Unable to restore your session. Tap Retry to try again."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "The API returned an unexpected response. Please check your input and try again."

        private const val CLIENT_ERROR_MIN = 400
        private const val CLIENT_ERROR_MAX = 499

        private val REGISTER_FIELDS = setOf(
            AuthFieldKey.FULL_NAME,
            AuthFieldKey.EMAIL,
            AuthFieldKey.PASSWORD
        )
        private val LOGIN_FIELDS = setOf(
            AuthFieldKey.EMAIL,
            AuthFieldKey.PASSWORD
        )
        private val FORGOT_PASSWORD_FIELDS = setOf(AuthFieldKey.EMAIL)
        private val RESET_PASSWORD_FIELDS = setOf(
            AuthFieldKey.TOKEN,
            AuthFieldKey.NEW_PASSWORD
        )

        fun factory(repository: AuthRepository): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                AuthViewModel(repository = repository)
            }
        }
    }
}
