package com.miniairbnb.app.ui.profile

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.ProfileRepository
import com.miniairbnb.app.domain.AuthResult
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.AvatarUploadPayload
import com.miniairbnb.app.domain.ProfileFieldKey
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.domain.resolveMediaUrl
import com.miniairbnb.app.domain.validateAvatarUpload
import com.miniairbnb.app.domain.validateProfileInput
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class ProfileViewModel(
    initialUser: AuthUser,
    private val apiBaseUrl: String,
    private val repository: ProfileRepository,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val onUserUpdated: (AuthUser) -> Unit = {}
) : ViewModel() {
    private sealed interface RetryableAction {
        data object RefreshProfile : RetryableAction

        data class SaveProfile(
            val fullName: String,
            val phone: String?,
            val bio: String?
        ) : RetryableAction

        data class UploadAvatar(val payload: AvatarUploadPayload) : RetryableAction

        data class SwitchMode(val mode: UserMode) : RetryableAction
    }

    private val _uiState = MutableStateFlow(
        ProfileUiState(
            user = initialUser,
            resolvedAvatarUrl = resolveAvatarUrl(initialUser.avatarUrl)
        )
    )
    val uiState: StateFlow<ProfileUiState> = _uiState.asStateFlow()

    private var activeJob: Job? = null

    // Monotonic token prevents a cancelled or slow response from overwriting newer profile state.
    private var latestRequestId = 0L
    private var lastAction: RetryableAction? = null

    fun syncUser(user: AuthUser) {
        val current = _uiState.value
        if (current.user == user) {
            return
        }

        if (current.user.id != user.id) {
            // Account changed: cancel in-flight work and reset feedback state for the new user.
            activeJob?.cancel()
            latestRequestId += 1
            lastAction = null
            _uiState.value = ProfileUiState(
                user = user,
                resolvedAvatarUrl = resolveAvatarUrl(user.avatarUrl)
            )
            return
        }

        if (current.isMutating) {
            // Keep the active mutation requestId alive so its loading indicator always clears cleanly.
            _uiState.update { state ->
                state.copy(
                    user = user,
                    resolvedAvatarUrl = resolveAvatarUrl(user.avatarUrl)
                )
            }
            return
        }

        // Supersede any in-flight refresh so a stale response cannot revert a newer shell update.
        if (current.isRefreshing) {
            activeJob?.cancel()
        }
        latestRequestId += 1
        _uiState.update { state ->
            state.copy(
                user = user,
                resolvedAvatarUrl = resolveAvatarUrl(user.avatarUrl),
                isRefreshing = false
            )
        }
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
        if (_uiState.value.isMutating || _uiState.value.isRefreshing) {
            return
        }
        // Drop retained retry payloads (including avatar bytes) once the user dismisses the banner.
        lastAction = null
        _uiState.update { state ->
            state.copy(
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun clearInfoMessage() {
        _uiState.update { state ->
            if (state.infoMessage == null) state else state.copy(infoMessage = null)
        }
    }

    fun refreshProfile() {
        val current = _uiState.value
        if (current.isRefreshing || current.isMutating) {
            return
        }

        lastAction = RetryableAction.RefreshProfile
        val requestId = beginRequest { state ->
            state.copy(
                isRefreshing = true,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.getProfile()
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is AuthResult.Success -> {
                    lastAction = null
                    applyUpdatedUser(
                        updatedUser = result.data,
                        infoMessage = _uiState.value.infoMessage
                    )
                }

                AuthResult.NetworkError -> applyNetworkError()
                is AuthResult.ApiError -> applyApiError(
                    error = result,
                    allowedFields = emptySet()
                )
            }
        }
    }

    fun saveProfile(fullName: String, phone: String?, bio: String?) {
        if (_uiState.value.isMutating) {
            return
        }

        val validationErrors = validateProfileInput(
            fullName = fullName,
            phone = phone,
            bio = bio
        )
        if (validationErrors.isNotEmpty()) {
            applyValidationErrors(validationErrors)
            return
        }

        lastAction = RetryableAction.SaveProfile(
            fullName = fullName,
            phone = phone,
            bio = bio
        )
        val requestId = beginRequest { state ->
            clearFeedbackForMutation(state).copy(isSavingProfile = true)
        }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.updateProfile(
                fullName = fullName,
                phone = phone,
                bio = bio
            )
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is AuthResult.Success -> {
                    lastAction = null
                    applyUpdatedUser(
                        updatedUser = result.data,
                        infoMessage = PROFILE_UPDATED_MESSAGE
                    )
                }

                AuthResult.NetworkError -> applyNetworkError()
                is AuthResult.ApiError -> applyApiError(
                    error = result,
                    allowedFields = PROFILE_FIELDS
                )
            }
        }
    }

    fun uploadAvatar(payload: AvatarUploadPayload) {
        if (_uiState.value.isMutating) {
            return
        }

        val avatarError = validateAvatarUpload(
            bytes = payload.bytes,
            mimeType = payload.mimeType
        )
        if (avatarError != null) {
            applyValidationErrors(mapOf(ProfileFieldKey.AVATAR to avatarError))
            return
        }

        lastAction = RetryableAction.UploadAvatar(payload)
        val requestId = beginRequest { state ->
            clearFeedbackForMutation(state).copy(isUploadingAvatar = true)
        }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.uploadAvatar(payload)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is AuthResult.Success -> {
                    lastAction = null
                    applyUpdatedUser(
                        updatedUser = result.data,
                        infoMessage = AVATAR_UPDATED_MESSAGE
                    )
                }

                AuthResult.NetworkError -> applyNetworkError()
                is AuthResult.ApiError -> applyApiError(
                    error = result,
                    allowedFields = AVATAR_FIELDS,
                    mapAvatarErrorCodes = true
                )
            }
        }
    }

    fun switchMode(mode: UserMode) {
        val current = _uiState.value
        if (current.isMutating || current.user.activeMode == mode) {
            return
        }

        lastAction = RetryableAction.SwitchMode(mode)
        val requestId = beginRequest { state ->
            clearFeedbackForMutation(state).copy(isSwitchingMode = true)
        }

        activeJob = viewModelScope.launch(dispatcher) {
            val result = repository.updateActiveMode(mode)
            if (requestId != latestRequestId) {
                return@launch
            }

            when (result) {
                is AuthResult.Success -> {
                    lastAction = null
                    applyUpdatedUser(
                        updatedUser = result.data,
                        infoMessage = "Switched to ${result.data.activeMode.displayLabel} mode."
                    )
                }

                AuthResult.NetworkError -> applyNetworkError()
                is AuthResult.ApiError -> applyApiError(
                    error = result,
                    allowedFields = emptySet()
                )
            }
        }
    }

    fun retryLastAction() {
        val current = _uiState.value
        if (current.isMutating || current.isRefreshing) {
            return
        }

        when (val action = lastAction ?: return) {
            RetryableAction.RefreshProfile -> refreshProfile()
            is RetryableAction.SaveProfile -> saveProfile(
                fullName = action.fullName,
                phone = action.phone,
                bio = action.bio
            )

            is RetryableAction.UploadAvatar -> uploadAvatar(payload = action.payload)
            is RetryableAction.SwitchMode -> switchMode(mode = action.mode)
        }
    }

    private fun beginRequest(transform: (ProfileUiState) -> ProfileUiState): Long {
        activeJob?.cancel()
        val requestId = ++latestRequestId
        _uiState.update(transform)
        return requestId
    }

    private fun clearFeedbackForMutation(state: ProfileUiState): ProfileUiState = state.copy(
        isRefreshing = false,
        isSavingProfile = false,
        isUploadingAvatar = false,
        isSwitchingMode = false,
        fieldErrors = emptyMap(),
        bannerError = null,
        isNetworkError = false,
        canRetry = false,
        infoMessage = null
    )

    private fun applyUpdatedUser(updatedUser: AuthUser, infoMessage: String?) {
        _uiState.update { state ->
            state.copy(
                user = updatedUser,
                resolvedAvatarUrl = resolveAvatarUrl(updatedUser.avatarUrl),
                isRefreshing = false,
                isSavingProfile = false,
                isUploadingAvatar = false,
                isSwitchingMode = false,
                fieldErrors = emptyMap(),
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                infoMessage = infoMessage
            )
        }
        onUserUpdated(updatedUser)
    }

    private fun applyValidationErrors(validationErrors: Map<String, String>) {
        // Supersede any in-flight refresh and drop stale retry payloads when local validation fails.
        activeJob?.cancel()
        latestRequestId += 1
        lastAction = null
        _uiState.update { state ->
            state.copy(
                isRefreshing = false,
                fieldErrors = validationErrors,
                bannerError = null,
                isNetworkError = false,
                canRetry = false,
                infoMessage = null
            )
        }
    }

    private fun applyNetworkError() {
        _uiState.update { state ->
            state.copy(
                isRefreshing = false,
                isSavingProfile = false,
                isUploadingAvatar = false,
                isSwitchingMode = false,
                fieldErrors = emptyMap(),
                bannerError = NETWORK_ERROR_MESSAGE,
                isNetworkError = true,
                canRetry = lastAction != null
            )
        }
    }

    private fun applyApiError(
        error: AuthResult.ApiError,
        allowedFields: Set<String>,
        mapAvatarErrorCodes: Boolean = false
    ) {
        // Do not retain payloads for non-retryable client errors.
        if (error.statusCode in CLIENT_ERROR_MIN..CLIENT_ERROR_MAX) {
            lastAction = null
        }

        val canRetryNow = lastAction != null
        val visibleFieldErrors = error.fieldErrors
            .filterKeys { it in allowedFields }
            .toMutableMap()
        if (
            mapAvatarErrorCodes &&
            !visibleFieldErrors.containsKey(ProfileFieldKey.AVATAR) &&
            error.code in AVATAR_ERROR_CODES &&
            error.message.isNotBlank()
        ) {
            visibleFieldErrors[ProfileFieldKey.AVATAR] = error.message
        }

        val banner = if (visibleFieldErrors.isEmpty()) {
            fallbackErrorMessage(error.message, canRetryNow)
        } else {
            null
        }

        _uiState.update { state ->
            state.copy(
                isRefreshing = false,
                isSavingProfile = false,
                isUploadingAvatar = false,
                isSwitchingMode = false,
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

    private fun resolveAvatarUrl(avatarPath: String?): String? =
        avatarPath?.let { resolveMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

    companion object {
        const val NETWORK_ERROR_MESSAGE =
            "Unable to reach the local Mini-airbnb API. Check that the server is running and tap Retry."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "The API returned an unexpected response. Please check your input and try again."
        const val PROFILE_UPDATED_MESSAGE = "Profile updated."
        const val AVATAR_UPDATED_MESSAGE = "Avatar updated."

        private const val CLIENT_ERROR_MIN = 400
        private const val CLIENT_ERROR_MAX = 499

        private val PROFILE_FIELDS = setOf(
            ProfileFieldKey.FULL_NAME,
            ProfileFieldKey.PHONE,
            ProfileFieldKey.BIO
        )
        private val AVATAR_FIELDS = setOf(ProfileFieldKey.AVATAR)
        private val AVATAR_ERROR_CODES = setOf(
            "MISSING_FILE",
            "INVALID_FILE_TYPE",
            "FILE_TOO_LARGE"
        )

        fun factory(
            initialUser: AuthUser,
            apiBaseUrl: String,
            repository: ProfileRepository,
            onUserUpdated: (AuthUser) -> Unit = {}
        ): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                ProfileViewModel(
                    initialUser = initialUser,
                    apiBaseUrl = apiBaseUrl,
                    repository = repository,
                    onUserUpdated = onUserUpdated
                )
            }
        }
    }
}
