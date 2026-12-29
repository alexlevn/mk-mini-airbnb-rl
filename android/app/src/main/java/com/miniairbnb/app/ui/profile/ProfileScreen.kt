package com.miniairbnb.app.ui.profile

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.compose.AsyncImagePainter
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.ProfileFieldKey
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.domain.UserRole
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import java.util.Locale

private const val MAX_BIO_CHARACTERS = 500

@Composable
fun ProfileScreen(
    uiState: ProfileUiState,
    isPreparingPhoto: Boolean,
    localAvatarError: String?,
    isSigningOut: Boolean,
    authBannerError: String?,
    isAuthNetworkError: Boolean,
    canRetryAuth: Boolean,
    onFieldChange: (String) -> Unit,
    onPickAvatar: () -> Unit,
    onSaveProfile: (fullName: String, phone: String?, bio: String?) -> Unit,
    onSwitchMode: (UserMode) -> Unit,
    onRetryProfile: () -> Unit,
    onRetryAuth: () -> Unit,
    onOpenHealthStatus: () -> Unit,
    onSignOut: () -> Unit,
    modifier: Modifier = Modifier
) {
    val user = uiState.user
    val focusManager = LocalFocusManager.current
    val isBusy = uiState.isMutating || isPreparingPhoto || isSigningOut

    var fullName by rememberSaveable(user.id) { mutableStateOf(user.fullName) }
    var phone by rememberSaveable(user.id) { mutableStateOf(user.phone.orEmpty()) }
    var bio by rememberSaveable(user.id) { mutableStateOf(user.bio.orEmpty()) }
    var lastSyncedFullName by rememberSaveable(user.id) { mutableStateOf(user.fullName) }
    var lastSyncedPhone by rememberSaveable(user.id) { mutableStateOf(user.phone.orEmpty()) }
    var lastSyncedBio by rememberSaveable(user.id) { mutableStateOf(user.bio.orEmpty()) }
    var wasSavingProfile by remember(user.id) { mutableStateOf(false) }

    val hasUnsavedChanges =
        fullName != lastSyncedFullName ||
            phone != lastSyncedPhone ||
            bio != lastSyncedBio

    LaunchedEffect(user.fullName, user.phone, user.bio) {
        if (!hasUnsavedChanges) {
            fullName = user.fullName
            phone = user.phone.orEmpty()
            bio = user.bio.orEmpty()
            lastSyncedFullName = user.fullName
            lastSyncedPhone = user.phone.orEmpty()
            lastSyncedBio = user.bio.orEmpty()
        }
    }

    LaunchedEffect(uiState.isSavingProfile) {
        val completedSave =
            wasSavingProfile &&
                !uiState.isSavingProfile &&
                uiState.bannerError == null &&
                uiState.fieldErrors.isEmpty() &&
                uiState.infoMessage != null
        if (completedSave) {
            fullName = user.fullName
            phone = user.phone.orEmpty()
            bio = user.bio.orEmpty()
            lastSyncedFullName = user.fullName
            lastSyncedPhone = user.phone.orEmpty()
            lastSyncedBio = user.bio.orEmpty()
        }
        wasSavingProfile = uiState.isSavingProfile
    }

    val submitProfile = {
        if (!isBusy) {
            focusManager.clearFocus()
            onSaveProfile(fullName, phone, bio)
        }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 20.dp),
        contentAlignment = Alignment.TopCenter
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 600.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = stringResource(R.string.profile_title),
                    style = MaterialTheme.typography.headlineMedium,
                    color = MaterialTheme.colorScheme.onBackground
                )
                Text(
                    text = stringResource(R.string.profile_subtitle),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            ProfileBanners(
                uiState = uiState,
                authBannerError = authBannerError,
                isAuthNetworkError = isAuthNetworkError,
                canRetryAuth = canRetryAuth,
                isSigningOut = isSigningOut,
                onRetryProfile = onRetryProfile,
                onRetryAuth = onRetryAuth
            )

            ProfileAvatarCard(
                user = user,
                resolvedAvatarUrl = uiState.resolvedAvatarUrl,
                isPreparingPhoto = isPreparingPhoto,
                isUploadingAvatar = uiState.isUploadingAvatar,
                isDisabled = isBusy,
                avatarError = localAvatarError ?: uiState.fieldErrors[ProfileFieldKey.AVATAR],
                onPickAvatar = onPickAvatar
            )

            ProfileDetailsCard(
                fullName = fullName,
                phone = phone,
                bio = bio,
                fullNameError = uiState.fieldErrors[ProfileFieldKey.FULL_NAME],
                phoneError = uiState.fieldErrors[ProfileFieldKey.PHONE],
                bioError = uiState.fieldErrors[ProfileFieldKey.BIO],
                isSavingProfile = uiState.isSavingProfile,
                isDisabled = isBusy,
                onFullNameChange = { value ->
                    fullName = value
                    onFieldChange(ProfileFieldKey.FULL_NAME)
                },
                onPhoneChange = { value ->
                    phone = value
                    onFieldChange(ProfileFieldKey.PHONE)
                },
                onBioChange = { value ->
                    bio = value
                    onFieldChange(ProfileFieldKey.BIO)
                },
                onMoveFocusNext = { focusManager.moveFocus(FocusDirection.Down) },
                onSubmit = submitProfile
            )

            ProfileWorkspaceActionsCard(
                activeMode = user.activeMode,
                isSwitchingMode = uiState.isSwitchingMode,
                isSigningOut = isSigningOut,
                isDisabled = isBusy,
                onSwitchMode = onSwitchMode,
                onOpenHealthStatus = onOpenHealthStatus,
                onSignOut = onSignOut
            )
        }
    }
}

@Composable
private fun ProfileBanners(
    uiState: ProfileUiState,
    authBannerError: String?,
    isAuthNetworkError: Boolean,
    canRetryAuth: Boolean,
    isSigningOut: Boolean,
    onRetryProfile: () -> Unit,
    onRetryAuth: () -> Unit
) {
    uiState.infoMessage?.let { info ->
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.small,
            color = MaterialTheme.colorScheme.secondaryContainer,
            contentColor = MaterialTheme.colorScheme.onSecondaryContainer
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(14.dp)
                    .semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = stringResource(R.string.auth_banner_info_title),
                    style = MaterialTheme.typography.labelLarge
                )
                Text(
                    text = info,
                    style = MaterialTheme.typography.bodyMedium
                )
            }
        }
    }

    uiState.bannerError?.let { error ->
        ProfileErrorBanner(
            message = error,
            isNetworkError = uiState.isNetworkError,
            showRetry = uiState.canRetry,
            isRetrying = uiState.isRefreshing || uiState.isMutating,
            onRetry = onRetryProfile
        )
    }

    authBannerError?.let { error ->
        ProfileErrorBanner(
            message = error,
            isNetworkError = isAuthNetworkError,
            showRetry = canRetryAuth,
            isRetrying = isSigningOut,
            onRetry = onRetryAuth
        )
    }
}

@Composable
private fun ProfileErrorBanner(
    message: String,
    isNetworkError: Boolean,
    showRetry: Boolean,
    isRetrying: Boolean,
    onRetry: () -> Unit
) {
    val titleRes = if (isNetworkError) {
        R.string.auth_banner_network_title
    } else {
        R.string.auth_banner_error_title
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Column(
                modifier = Modifier.semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = stringResource(titleRes),
                    style = MaterialTheme.typography.labelLarge
                )
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium
                )
            }

            if (showRetry) {
                val borderColor = if (isRetrying) {
                    MaterialTheme.colorScheme.outline
                } else {
                    MaterialTheme.colorScheme.onErrorContainer
                }
                OutlinedButton(
                    onClick = onRetry,
                    enabled = !isRetrying,
                    border = BorderStroke(1.dp, borderColor),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = MaterialTheme.colorScheme.onErrorContainer
                    ),
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text(
                        text = stringResource(
                            if (isRetrying) R.string.auth_action_retrying else R.string.auth_action_retry
                        )
                    )
                }
            }
        }
    }
}

@Composable
private fun ProfileAvatarCard(
    user: AuthUser,
    resolvedAvatarUrl: String?,
    isPreparingPhoto: Boolean,
    isUploadingAvatar: Boolean,
    isDisabled: Boolean,
    avatarError: String?,
    onPickAvatar: () -> Unit
) {
    ProfileCard {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            ProfileAvatar(
                fullName = user.fullName,
                avatarUrl = resolvedAvatarUrl
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = user.fullName,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = user.email,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                ProfileModeBadge(mode = user.activeMode)
            }
        }

        val buttonText = when {
            isPreparingPhoto -> stringResource(R.string.profile_action_preparing_photo)
            isUploadingAvatar -> stringResource(R.string.profile_action_uploading_photo)
            else -> stringResource(R.string.profile_action_change_photo)
        }

        OutlinedButton(
            onClick = onPickAvatar,
            enabled = !isDisabled,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            if (isPreparingPhoto || isUploadingAvatar) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp
                )
                Spacer(modifier = Modifier.width(10.dp))
            }
            Text(text = buttonText)
        }

        if (avatarError != null) {
            Text(
                text = avatarError,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.error
            )
        } else {
            Text(
                text = stringResource(R.string.profile_avatar_helper),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun ProfileDetailsCard(
    fullName: String,
    phone: String,
    bio: String,
    fullNameError: String?,
    phoneError: String?,
    bioError: String?,
    isSavingProfile: Boolean,
    isDisabled: Boolean,
    onFullNameChange: (String) -> Unit,
    onPhoneChange: (String) -> Unit,
    onBioChange: (String) -> Unit,
    onMoveFocusNext: () -> Unit,
    onSubmit: () -> Unit
) {
    ProfileCard {
        Text(
            text = stringResource(R.string.profile_section_details),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        OutlinedTextField(
            value = fullName,
            onValueChange = onFullNameChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            singleLine = true,
            label = { Text(text = stringResource(R.string.auth_label_full_name)) },
            placeholder = { Text(text = stringResource(R.string.auth_placeholder_full_name)) },
            isError = fullNameError != null,
            supportingText = supportingTextOrNull(errorMessage = fullNameError, helperText = null),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Words,
                autoCorrectEnabled = false,
                keyboardType = KeyboardType.Text,
                imeAction = ImeAction.Next
            ),
            keyboardActions = KeyboardActions(onNext = { onMoveFocusNext() })
        )

        OutlinedTextField(
            value = phone,
            onValueChange = onPhoneChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            singleLine = true,
            label = { Text(text = stringResource(R.string.profile_label_phone)) },
            placeholder = { Text(text = stringResource(R.string.profile_placeholder_phone)) },
            isError = phoneError != null,
            supportingText = supportingTextOrNull(
                errorMessage = phoneError,
                helperText = stringResource(R.string.profile_helper_phone)
            ),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.None,
                autoCorrectEnabled = false,
                keyboardType = KeyboardType.Phone,
                imeAction = ImeAction.Next
            ),
            keyboardActions = KeyboardActions(onNext = { onMoveFocusNext() })
        )

        val bioHelper = pluralStringResource(
            id = R.plurals.profile_helper_bio,
            count = MAX_BIO_CHARACTERS,
            bio.trim().length,
            MAX_BIO_CHARACTERS
        )
        OutlinedTextField(
            value = bio,
            onValueChange = onBioChange,
            modifier = Modifier.fillMaxWidth(),
            enabled = !isDisabled,
            minLines = 3,
            maxLines = 6,
            label = { Text(text = stringResource(R.string.profile_label_bio)) },
            placeholder = { Text(text = stringResource(R.string.profile_placeholder_bio)) },
            isError = bioError != null,
            supportingText = supportingTextOrNull(
                errorMessage = bioError,
                helperText = bioHelper
            ),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences,
                autoCorrectEnabled = true,
                keyboardType = KeyboardType.Text,
                imeAction = ImeAction.Default
            )
        )

        Button(
            onClick = onSubmit,
            enabled = !isDisabled,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            if (isSavingProfile) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp
                )
                Spacer(modifier = Modifier.width(10.dp))
            }
            Text(
                text = stringResource(
                    if (isSavingProfile) R.string.profile_action_saving else R.string.profile_action_save
                )
            )
        }
    }
}

@Composable
private fun ProfileWorkspaceActionsCard(
    activeMode: UserMode,
    isSwitchingMode: Boolean,
    isSigningOut: Boolean,
    isDisabled: Boolean,
    onSwitchMode: (UserMode) -> Unit,
    onOpenHealthStatus: () -> Unit,
    onSignOut: () -> Unit
) {
    val targetMode = if (activeMode == UserMode.GUEST) UserMode.HOST else UserMode.GUEST
    val switchLabel = when {
        isSwitchingMode -> stringResource(R.string.profile_action_switching_mode)
        targetMode == UserMode.HOST -> stringResource(R.string.shell_action_switch_to_host)
        else -> stringResource(R.string.shell_action_switch_to_guest)
    }

    ProfileCard {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = stringResource(R.string.profile_section_workspace),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = stringResource(R.string.profile_workspace_description),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        OutlinedButton(
            onClick = { onSwitchMode(targetMode) },
            enabled = !isDisabled,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            if (isSwitchingMode) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp
                )
                Spacer(modifier = Modifier.width(10.dp))
            }
            Text(text = switchLabel)
        }

        OutlinedButton(
            onClick = onOpenHealthStatus,
            enabled = !isDisabled,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(text = stringResource(R.string.auth_action_local_api_status))
        }

        val signOutBorderColor = if (isDisabled) {
            MaterialTheme.colorScheme.outline
        } else {
            MaterialTheme.colorScheme.error
        }
        OutlinedButton(
            onClick = onSignOut,
            enabled = !isDisabled,
            border = BorderStroke(1.dp, signOutBorderColor),
            colors = ButtonDefaults.outlinedButtonColors(
                contentColor = MaterialTheme.colorScheme.error
            ),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            if (isSigningOut) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp
                )
                Spacer(modifier = Modifier.width(10.dp))
            }
            Text(
                text = stringResource(
                    if (isSigningOut) {
                        R.string.signed_in_action_signing_out
                    } else {
                        R.string.signed_in_action_sign_out
                    }
                )
            )
        }
    }
}

@Composable
private fun ProfileAvatar(fullName: String, avatarUrl: String?) {
    val initials = remember(fullName) { profileAvatarInitials(fullName) }
    val avatarDescription = stringResource(R.string.shell_content_desc_avatar, fullName)
    var imageState by remember(avatarUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .size(88.dp)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
            .semantics { contentDescription = avatarDescription },
        contentAlignment = Alignment.Center
    ) {
        if (avatarUrl == null || imageState !is AsyncImagePainter.State.Success) {
            Text(
                text = initials,
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        if (avatarUrl != null) {
            AsyncImage(
                model = avatarUrl,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onState = { imageState = it },
                modifier = Modifier.fillMaxSize()
            )
        }
        if (avatarUrl != null && imageState is AsyncImagePainter.State.Loading) {
            CircularProgressIndicator(
                modifier = Modifier.size(24.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@Composable
private fun ProfileModeBadge(mode: UserMode) {
    val labelRes = when (mode) {
        UserMode.GUEST -> R.string.auth_mode_guest
        UserMode.HOST -> R.string.auth_mode_host
    }

    Surface(
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer
    ) {
        Text(
            text = stringResource(labelRes),
            style = MaterialTheme.typography.labelLarge,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
        )
    }
}

@Composable
private fun ProfileCard(content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            content = content
        )
    }
}

private fun supportingTextOrNull(errorMessage: String?, helperText: String?): (@Composable () -> Unit)? = when {
    errorMessage != null -> {
        { Text(text = errorMessage) }
    }

    helperText != null -> {
        { Text(text = helperText) }
    }

    else -> null
}

private fun profileAvatarInitials(fullName: String): String {
    val letters = fullName
        .trim()
        .split(Regex("\\s+"))
        .filter { it.isNotEmpty() }
        .take(2)
        .mapNotNull { it.firstOrNull()?.uppercaseChar()?.toString() }
        .joinToString("")
        .uppercase(Locale.US)
    return letters.ifEmpty { "U" }
}

@Preview(showBackground = true)
@Composable
private fun ProfileScreenLightPreview() {
    val user = AuthUser(
        id = "usr-1",
        email = "alex@example.com",
        fullName = "Alex Morgan",
        phone = "+1 555 0100",
        avatarUrl = null,
        bio = "Weekend traveler exploring quiet cabins and coastal stays.",
        activeMode = UserMode.GUEST,
        role = UserRole.USER,
        createdAt = "2026-12-29T12:00:00.000Z"
    )
    MiniAirbnbTheme {
        ProfileScreen(
            uiState = ProfileUiState(
                user = user,
                infoMessage = ProfileViewModel.PROFILE_UPDATED_MESSAGE
            ),
            isPreparingPhoto = false,
            localAvatarError = null,
            isSigningOut = false,
            authBannerError = null,
            isAuthNetworkError = false,
            canRetryAuth = false,
            onFieldChange = {},
            onPickAvatar = {},
            onSaveProfile = { _, _, _ -> },
            onSwitchMode = {},
            onRetryProfile = {},
            onRetryAuth = {},
            onOpenHealthStatus = {},
            onSignOut = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun ProfileScreenDarkErrorPreview() {
    val user = AuthUser(
        id = "usr-2",
        email = "host@example.com",
        fullName = "Jordan Lee",
        phone = null,
        avatarUrl = null,
        bio = null,
        activeMode = UserMode.HOST,
        role = UserRole.USER,
        createdAt = "2026-12-29T12:00:00.000Z"
    )
    MiniAirbnbTheme(darkTheme = true) {
        ProfileScreen(
            uiState = ProfileUiState(
                user = user,
                fieldErrors = mapOf(
                    ProfileFieldKey.FULL_NAME to "Full name is required.",
                    ProfileFieldKey.AVATAR to "Image file must be at most 5 MB."
                ),
                bannerError = ProfileViewModel.NETWORK_ERROR_MESSAGE,
                isNetworkError = true,
                canRetry = true
            ),
            isPreparingPhoto = false,
            localAvatarError = null,
            isSigningOut = false,
            authBannerError = null,
            isAuthNetworkError = false,
            canRetryAuth = false,
            onFieldChange = {},
            onPickAvatar = {},
            onSaveProfile = { _, _, _ -> },
            onSwitchMode = {},
            onRetryProfile = {},
            onRetryAuth = {},
            onOpenHealthStatus = {},
            onSignOut = {}
        )
    }
}
