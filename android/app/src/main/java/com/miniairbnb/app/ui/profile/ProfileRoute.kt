package com.miniairbnb.app.ui.profile

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.AvatarUploadPayload
import com.miniairbnb.app.domain.MAX_AVATAR_BYTES
import com.miniairbnb.app.domain.ProfileFieldKey
import com.miniairbnb.app.ui.components.LocalImageReadResult
import com.miniairbnb.app.ui.components.readLocalImageFromUri
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun ProfileRoute(
    viewModel: ProfileViewModel,
    isSigningOut: Boolean,
    authBannerError: String?,
    isAuthNetworkError: Boolean,
    canRetryAuth: Boolean,
    onSignOut: () -> Unit,
    onRetryAuth: () -> Unit,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier,
    ioDispatcher: CoroutineDispatcher = Dispatchers.IO
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var isPreparingPhoto by remember(uiState.user.id) { mutableStateOf(false) }
    var localAvatarError by remember(uiState.user.id) { mutableStateOf<String?>(null) }

    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { selectedUri ->
        if (selectedUri == null) {
            return@rememberLauncherForActivityResult
        }

        val appContext = context.applicationContext
        val capturedUserId = uiState.user.id
        isPreparingPhoto = true
        localAvatarError = null

        scope.launch {
            try {
                val readResult = withContext(ioDispatcher) {
                    readLocalImageFromUri(
                        context = appContext,
                        uri = selectedUri,
                        defaultBaseName = "avatar",
                        maxBytes = MAX_AVATAR_BYTES
                    )
                }
                // Discard the result if the signed-in user changed while reading the photo.
                if (viewModel.uiState.value.user.id != capturedUserId) {
                    return@launch
                }

                when (readResult) {
                    is LocalImageReadResult.Ready -> {
                        if (viewModel.uiState.value.isMutating) {
                            localAvatarError = appContext.getString(R.string.profile_avatar_busy_error)
                        } else {
                            val payload = readResult.payload
                            viewModel.uploadAvatar(
                                AvatarUploadPayload(
                                    bytes = payload.bytes,
                                    filename = payload.filename,
                                    mimeType = payload.mimeType
                                )
                            )
                        }
                    }

                    LocalImageReadResult.TooLarge -> {
                        localAvatarError = appContext.getString(R.string.profile_avatar_too_large_error)
                    }

                    LocalImageReadResult.UnsupportedType -> {
                        localAvatarError = appContext.getString(R.string.profile_avatar_unsupported_type_error)
                    }

                    LocalImageReadResult.ReadError -> {
                        localAvatarError = appContext.getString(R.string.profile_avatar_read_error)
                    }
                }
            } finally {
                isPreparingPhoto = false
            }
        }
    }

    ProfileScreen(
        uiState = uiState,
        isPreparingPhoto = isPreparingPhoto,
        localAvatarError = localAvatarError,
        isSigningOut = isSigningOut,
        authBannerError = authBannerError,
        isAuthNetworkError = isAuthNetworkError,
        canRetryAuth = canRetryAuth,
        onFieldChange = { field ->
            if (field == ProfileFieldKey.AVATAR) {
                localAvatarError = null
            }
            viewModel.clearFieldError(field)
            viewModel.clearBannerError()
        },
        onPickAvatar = {
            if (!uiState.isMutating && !isPreparingPhoto && !isSigningOut) {
                localAvatarError = null
                viewModel.clearFieldError(ProfileFieldKey.AVATAR)
                viewModel.clearBannerError()
                photoPickerLauncher.launch(
                    PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                )
            }
        },
        onSaveProfile = viewModel::saveProfile,
        onSwitchMode = viewModel::switchMode,
        onRetryProfile = viewModel::retryLastAction,
        onRetryAuth = onRetryAuth,
        onOpenHealthStatus = onOpenHealthStatus,
        onSignOut = onSignOut,
        modifier = modifier
    )
}
