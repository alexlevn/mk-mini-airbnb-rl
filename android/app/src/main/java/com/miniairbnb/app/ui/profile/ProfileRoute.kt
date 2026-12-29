package com.miniairbnb.app.ui.profile

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.Locale
import kotlinx.coroutines.CancellationException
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

    LaunchedEffect(uiState.user.id) {
        isPreparingPhoto = false
        localAvatarError = null
    }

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
                    readAvatarFromUri(appContext, selectedUri)
                }
                // Discard the result if the signed-in user changed while reading the photo.
                if (viewModel.uiState.value.user.id != capturedUserId) {
                    return@launch
                }

                when (readResult) {
                    is AvatarReadResult.Ready -> {
                        if (viewModel.uiState.value.isMutating) {
                            localAvatarError = appContext.getString(R.string.profile_avatar_busy_error)
                        } else {
                            viewModel.uploadAvatar(readResult.payload)
                        }
                    }

                    AvatarReadResult.TooLarge -> {
                        localAvatarError = appContext.getString(R.string.profile_avatar_too_large_error)
                    }

                    AvatarReadResult.UnsupportedType -> {
                        localAvatarError = appContext.getString(R.string.profile_avatar_unsupported_type_error)
                    }

                    AvatarReadResult.ReadError -> {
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

private sealed interface AvatarReadResult {
    data class Ready(val payload: AvatarUploadPayload) : AvatarReadResult

    data object TooLarge : AvatarReadResult

    data object UnsupportedType : AvatarReadResult

    data object ReadError : AvatarReadResult
}

private data class DetectedImageFormat(
    val extension: String,
    val mimeType: String
)

private const val STREAM_BUFFER_SIZE = 16 * 1024
private const val JPEG_COMPRESSION_QUALITY = 85
private val HEIF_MIME_TYPES = setOf("image/heic", "image/heif")

private fun readAvatarFromUri(context: Context, uri: Uri): AvatarReadResult {
    val bytes = try {
        val stream = context.contentResolver.openInputStream(uri) ?: return AvatarReadResult.ReadError
        stream.use { input ->
            // Cap reads at MAX_AVATAR_BYTES + 1 to avoid OOM on oversized gallery photos.
            val buffer = ByteArray(STREAM_BUFFER_SIZE)
            val output = ByteArrayOutputStream()
            var totalRead = 0
            while (true) {
                val count = input.read(buffer)
                if (count < 0) {
                    break
                }
                totalRead += count
                if (totalRead > MAX_AVATAR_BYTES) {
                    return AvatarReadResult.TooLarge
                }
                output.write(buffer, 0, count)
            }
            output.toByteArray()
        }
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: IOException) {
        return AvatarReadResult.ReadError
    } catch (_: SecurityException) {
        return AvatarReadResult.ReadError
    }

    if (bytes.isEmpty()) {
        return AvatarReadResult.ReadError
    }

    val detected = detectSupportedImageFormat(bytes)
    if (detected != null) {
        return AvatarReadResult.Ready(
            AvatarUploadPayload(
                bytes = bytes,
                filename = "avatar.${detected.extension}",
                mimeType = detected.mimeType
            )
        )
    }

    val resolverMimeType = context.contentResolver.getType(uri)?.trim()?.lowercase(Locale.US)
    if (resolverMimeType in HEIF_MIME_TYPES) {
        return transcodeHeifToJpeg(bytes)
    }

    return AvatarReadResult.UnsupportedType
}

private fun transcodeHeifToJpeg(rawBytes: ByteArray): AvatarReadResult {
    val bitmap = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size)
        ?: return AvatarReadResult.UnsupportedType
    return try {
        val output = ByteArrayOutputStream()
        val compressed = bitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_COMPRESSION_QUALITY, output)
        if (!compressed) {
            return AvatarReadResult.ReadError
        }
        val jpegBytes = output.toByteArray()
        if (jpegBytes.isEmpty()) {
            AvatarReadResult.ReadError
        } else if (jpegBytes.size > MAX_AVATAR_BYTES) {
            AvatarReadResult.TooLarge
        } else {
            AvatarReadResult.Ready(
                AvatarUploadPayload(
                    bytes = jpegBytes,
                    filename = "avatar.jpg",
                    mimeType = "image/jpeg"
                )
            )
        }
    } finally {
        bitmap.recycle()
    }
}

private fun detectSupportedImageFormat(bytes: ByteArray): DetectedImageFormat? {
    if (
        bytes.size >= 3 &&
        bytes[0] == 0xFF.toByte() &&
        bytes[1] == 0xD8.toByte() &&
        bytes[2] == 0xFF.toByte()
    ) {
        return DetectedImageFormat(extension = "jpg", mimeType = "image/jpeg")
    }

    if (
        bytes.size >= 8 &&
        bytes[0] == 0x89.toByte() &&
        bytes[1] == 0x50.toByte() &&
        bytes[2] == 0x4E.toByte() &&
        bytes[3] == 0x47.toByte() &&
        bytes[4] == 0x0D.toByte() &&
        bytes[5] == 0x0A.toByte() &&
        bytes[6] == 0x1A.toByte() &&
        bytes[7] == 0x0A.toByte()
    ) {
        return DetectedImageFormat(extension = "png", mimeType = "image/png")
    }

    if (
        bytes.size >= 12 &&
        bytes[0] == 0x52.toByte() &&
        bytes[1] == 0x49.toByte() &&
        bytes[2] == 0x46.toByte() &&
        bytes[3] == 0x46.toByte() &&
        bytes[8] == 0x57.toByte() &&
        bytes[9] == 0x45.toByte() &&
        bytes[10] == 0x42.toByte() &&
        bytes[11] == 0x50.toByte()
    ) {
        return DetectedImageFormat(extension = "webp", mimeType = "image/webp")
    }

    return null
}
