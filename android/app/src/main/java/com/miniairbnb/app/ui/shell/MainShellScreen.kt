package com.miniairbnb.app.ui.shell

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.DateRange
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.compose.AsyncImagePainter
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.domain.UserRole
import com.miniairbnb.app.ui.profile.ProfileUiState
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import java.util.Locale

private enum class MainShellTab {
    EXPLORE,
    TRIPS,
    LISTINGS,
    BOOKINGS,
    PROFILE
}

private data class ShellNavItem(
    val tab: MainShellTab,
    val labelRes: Int,
    val icon: ImageVector
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainShellScreen(
    profileUiState: ProfileUiState,
    isSigningOut: Boolean,
    authBannerError: String?,
    isAuthNetworkError: Boolean,
    canRetryAuth: Boolean,
    onSwitchMode: (UserMode) -> Unit,
    onRetryProfile: () -> Unit,
    onRetryAuth: () -> Unit,
    onOpenHealthStatus: () -> Unit,
    hostListingsContent: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    profileContent: @Composable () -> Unit
) {
    val user = profileUiState.user
    val isBusy = profileUiState.isMutating || isSigningOut
    var selectedTab by rememberSaveable(user.id) {
        mutableStateOf(defaultTabForMode(user.activeMode))
    }

    LaunchedEffect(user.activeMode) {
        selectedTab = reconcileTabForMode(selectedTab, user.activeMode)
    }

    val effectiveTab = reconcileTabForMode(selectedTab, user.activeMode)
    val navItems = remember(user.activeMode) { navItemsForMode(user.activeMode) }
    val targetMode = if (user.activeMode == UserMode.GUEST) UserMode.HOST else UserMode.GUEST

    Scaffold(
        modifier = modifier.fillMaxSize(),
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.surface,
                    titleContentColor = MaterialTheme.colorScheme.onSurface
                ),
                title = {
                    Row(
                        modifier = Modifier.semantics(mergeDescendants = true) {},
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.app_name),
                            style = MaterialTheme.typography.titleMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false)
                        )
                        ShellModeBadge(mode = user.activeMode)
                    }
                },
                actions = {
                    ModeSwitchActionButton(
                        targetMode = targetMode,
                        isSwitching = profileUiState.isSwitchingMode,
                        isDisabled = isBusy,
                        onClick = { onSwitchMode(targetMode) }
                    )
                }
            )
        },
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                navItems.forEach { item ->
                    val label = stringResource(item.labelRes)
                    NavigationBarItem(
                        selected = effectiveTab == item.tab,
                        onClick = { selectedTab = item.tab },
                        icon = {
                            Icon(
                                imageVector = item.icon,
                                contentDescription = null
                            )
                        },
                        label = {
                            Text(
                                text = label,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    )
                }
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .consumeWindowInsets(innerPadding)
                .imePadding()
        ) {
            when (effectiveTab) {
                MainShellTab.EXPLORE -> {
                    ShellHomeTabContent(
                        profileUiState = profileUiState,
                        profileSubtitle = stringResource(R.string.shell_explore_profile_subtitle),
                        sectionIcon = Icons.Outlined.Search,
                        sectionHeading = stringResource(R.string.shell_explore_heading),
                        sectionDescription = stringResource(R.string.shell_explore_description),
                        authBannerError = authBannerError,
                        isAuthNetworkError = isAuthNetworkError,
                        canRetryAuth = canRetryAuth,
                        isSigningOut = isSigningOut,
                        onRetryProfile = onRetryProfile,
                        onRetryAuth = onRetryAuth,
                        onOpenProfile = { selectedTab = MainShellTab.PROFILE },
                        onOpenHealthStatus = onOpenHealthStatus
                    )
                }

                MainShellTab.TRIPS -> {
                    ShellPlaceholderTabContent(
                        profileUiState = profileUiState,
                        sectionIcon = Icons.Outlined.DateRange,
                        sectionHeading = stringResource(R.string.shell_trips_heading),
                        sectionDescription = stringResource(R.string.shell_trips_description),
                        authBannerError = authBannerError,
                        isAuthNetworkError = isAuthNetworkError,
                        canRetryAuth = canRetryAuth,
                        isSigningOut = isSigningOut,
                        onRetryProfile = onRetryProfile,
                        onRetryAuth = onRetryAuth
                    )
                }

                MainShellTab.LISTINGS -> {
                    Column(modifier = Modifier.fillMaxSize()) {
                        if (profileUiState.bannerError != null || authBannerError != null) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 20.dp, vertical = 12.dp),
                                verticalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                ShellFeedbackBanners(
                                    profileUiState = profileUiState.copy(infoMessage = null),
                                    authBannerError = authBannerError,
                                    isAuthNetworkError = isAuthNetworkError,
                                    canRetryAuth = canRetryAuth,
                                    isSigningOut = isSigningOut,
                                    onRetryProfile = onRetryProfile,
                                    onRetryAuth = onRetryAuth
                                )
                            }
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f)
                        ) {
                            hostListingsContent()
                        }
                    }
                }

                MainShellTab.BOOKINGS -> {
                    ShellPlaceholderTabContent(
                        profileUiState = profileUiState,
                        sectionIcon = Icons.Outlined.DateRange,
                        sectionHeading = stringResource(R.string.shell_bookings_heading),
                        sectionDescription = stringResource(R.string.shell_bookings_description),
                        authBannerError = authBannerError,
                        isAuthNetworkError = isAuthNetworkError,
                        canRetryAuth = canRetryAuth,
                        isSigningOut = isSigningOut,
                        onRetryProfile = onRetryProfile,
                        onRetryAuth = onRetryAuth
                    )
                }

                MainShellTab.PROFILE -> {
                    profileContent()
                }
            }
        }
    }
}

@Composable
private fun ModeSwitchActionButton(
    targetMode: UserMode,
    isSwitching: Boolean,
    isDisabled: Boolean,
    onClick: () -> Unit
) {
    val labelText = when {
        isSwitching -> stringResource(R.string.shell_action_switching_mode)
        targetMode == UserMode.HOST -> stringResource(R.string.shell_action_switch_to_host)
        else -> stringResource(R.string.shell_action_switch_to_guest)
    }
    val descriptionText = when {
        isSwitching -> stringResource(R.string.shell_content_desc_switching_mode)
        targetMode == UserMode.HOST -> stringResource(R.string.shell_content_desc_switch_to_host)
        else -> stringResource(R.string.shell_content_desc_switch_to_guest)
    }

    TextButton(
        onClick = onClick,
        enabled = !isDisabled,
        modifier = Modifier
            .heightIn(min = 48.dp)
            .semantics { contentDescription = descriptionText }
    ) {
        if (isSwitching) {
            CircularProgressIndicator(
                modifier = Modifier.size(16.dp),
                strokeWidth = 2.dp
            )
            Spacer(modifier = Modifier.width(6.dp))
        }
        Text(
            text = labelText,
            style = MaterialTheme.typography.labelLarge,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun ShellHomeTabContent(
    profileUiState: ProfileUiState,
    profileSubtitle: String,
    sectionIcon: ImageVector,
    sectionHeading: String,
    sectionDescription: String,
    authBannerError: String?,
    isAuthNetworkError: Boolean,
    canRetryAuth: Boolean,
    isSigningOut: Boolean,
    onRetryProfile: () -> Unit,
    onRetryAuth: () -> Unit,
    onOpenProfile: () -> Unit,
    onOpenHealthStatus: () -> Unit
) {
    ShellTabScrollColumn {
        ShellFeedbackBanners(
            profileUiState = profileUiState,
            authBannerError = authBannerError,
            isAuthNetworkError = isAuthNetworkError,
            canRetryAuth = canRetryAuth,
            isSigningOut = isSigningOut,
            onRetryProfile = onRetryProfile,
            onRetryAuth = onRetryAuth
        )

        ShellProfileSummaryCard(
            user = profileUiState.user,
            resolvedAvatarUrl = profileUiState.resolvedAvatarUrl,
            subtitle = profileSubtitle,
            onOpenProfile = onOpenProfile
        )

        ShellSectionCard(
            icon = sectionIcon,
            heading = sectionHeading,
            description = sectionDescription
        )

        ShellCard {
            OutlinedButton(
                onClick = onOpenHealthStatus,
                enabled = !profileUiState.isMutating && !isSigningOut,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
            ) {
                Text(text = stringResource(R.string.auth_action_local_api_status))
            }
        }
    }
}

@Composable
private fun ShellPlaceholderTabContent(
    profileUiState: ProfileUiState,
    sectionIcon: ImageVector,
    sectionHeading: String,
    sectionDescription: String,
    authBannerError: String?,
    isAuthNetworkError: Boolean,
    canRetryAuth: Boolean,
    isSigningOut: Boolean,
    onRetryProfile: () -> Unit,
    onRetryAuth: () -> Unit
) {
    ShellTabScrollColumn {
        ShellFeedbackBanners(
            profileUiState = profileUiState,
            authBannerError = authBannerError,
            isAuthNetworkError = isAuthNetworkError,
            canRetryAuth = canRetryAuth,
            isSigningOut = isSigningOut,
            onRetryProfile = onRetryProfile,
            onRetryAuth = onRetryAuth
        )

        ShellSectionCard(
            icon = sectionIcon,
            heading = sectionHeading,
            description = sectionDescription
        )
    }
}

@Composable
private fun ShellTabScrollColumn(content: @Composable ColumnScope.() -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 20.dp),
        contentAlignment = Alignment.TopCenter
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 600.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            content = content
        )
    }
}

@Composable
private fun ShellFeedbackBanners(
    profileUiState: ProfileUiState,
    authBannerError: String?,
    isAuthNetworkError: Boolean,
    canRetryAuth: Boolean,
    isSigningOut: Boolean,
    onRetryProfile: () -> Unit,
    onRetryAuth: () -> Unit
) {
    profileUiState.infoMessage?.let { info ->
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

    profileUiState.bannerError?.let { error ->
        ShellErrorBanner(
            message = error,
            isNetworkError = profileUiState.isNetworkError,
            showRetry = profileUiState.canRetry,
            isRetrying = profileUiState.isRefreshing || profileUiState.isMutating,
            onRetry = onRetryProfile
        )
    }

    authBannerError?.let { error ->
        ShellErrorBanner(
            message = error,
            isNetworkError = isAuthNetworkError,
            showRetry = canRetryAuth,
            isRetrying = isSigningOut,
            onRetry = onRetryAuth
        )
    }
}

@Composable
private fun ShellErrorBanner(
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
private fun ShellProfileSummaryCard(
    user: AuthUser,
    resolvedAvatarUrl: String?,
    subtitle: String,
    onOpenProfile: () -> Unit
) {
    ShellCard {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            ShellUserAvatar(
                fullName = user.fullName,
                avatarUrl = resolvedAvatarUrl
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(
                    text = user.fullName,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = user.email,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }

        val summaryText = user.bio?.takeIf { it.isNotBlank() } ?: subtitle
        Text(
            text = summaryText,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
        )

        OutlinedButton(
            onClick = onOpenProfile,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(text = stringResource(R.string.shell_action_edit_profile))
        }
    }
}

@Composable
private fun ShellSectionCard(icon: ImageVector, heading: String, description: String) {
    ShellCard {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary
            )
            Text(
                text = heading,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
        }
        Text(
            text = description,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun ShellCard(content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            content = content
        )
    }
}

@Composable
private fun ShellModeBadge(mode: UserMode) {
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
            style = MaterialTheme.typography.labelMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
        )
    }
}

@Composable
private fun ShellUserAvatar(fullName: String, avatarUrl: String?) {
    val initials = remember(fullName) { shellAvatarInitials(fullName) }
    val avatarDescription = stringResource(R.string.shell_content_desc_avatar, fullName)
    var imageState by remember(avatarUrl) {
        mutableStateOf<AsyncImagePainter.State>(AsyncImagePainter.State.Empty)
    }

    Box(
        modifier = Modifier
            .size(48.dp)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
            .semantics { contentDescription = avatarDescription },
        contentAlignment = Alignment.Center
    ) {
        if (avatarUrl == null || imageState !is AsyncImagePainter.State.Success) {
            Text(
                text = initials,
                style = MaterialTheme.typography.labelLarge,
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
    }
}

private fun defaultTabForMode(mode: UserMode): MainShellTab = when (mode) {
    UserMode.GUEST -> MainShellTab.EXPLORE
    UserMode.HOST -> MainShellTab.LISTINGS
}

private fun reconcileTabForMode(current: MainShellTab, mode: UserMode): MainShellTab = when (mode) {
    UserMode.GUEST -> when (current) {
        MainShellTab.LISTINGS, MainShellTab.BOOKINGS -> MainShellTab.EXPLORE
        MainShellTab.EXPLORE, MainShellTab.TRIPS, MainShellTab.PROFILE -> current
    }

    UserMode.HOST -> when (current) {
        MainShellTab.EXPLORE, MainShellTab.TRIPS -> MainShellTab.LISTINGS
        MainShellTab.LISTINGS, MainShellTab.BOOKINGS, MainShellTab.PROFILE -> current
    }
}

private fun navItemsForMode(mode: UserMode): List<ShellNavItem> = when (mode) {
    UserMode.GUEST -> listOf(
        ShellNavItem(MainShellTab.EXPLORE, R.string.shell_tab_explore, Icons.Outlined.Search),
        ShellNavItem(MainShellTab.TRIPS, R.string.shell_tab_trips, Icons.Outlined.DateRange),
        ShellNavItem(MainShellTab.PROFILE, R.string.shell_tab_profile, Icons.Outlined.Person)
    )

    UserMode.HOST -> listOf(
        ShellNavItem(MainShellTab.LISTINGS, R.string.shell_tab_listings, Icons.Outlined.Home),
        ShellNavItem(MainShellTab.BOOKINGS, R.string.shell_tab_bookings, Icons.Outlined.DateRange),
        ShellNavItem(MainShellTab.PROFILE, R.string.shell_tab_profile, Icons.Outlined.Person)
    )
}

private fun shellAvatarInitials(fullName: String): String {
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
private fun MainShellGuestPreview() {
    val user = AuthUser(
        id = "usr-1",
        email = "alex@example.com",
        fullName = "Alex Morgan",
        phone = "+1 555 0100",
        avatarUrl = null,
        bio = "Weekend traveler exploring quiet mountain cabins.",
        activeMode = UserMode.GUEST,
        role = UserRole.USER,
        createdAt = "2026-12-29T12:00:00.000Z"
    )
    MiniAirbnbTheme {
        MainShellScreen(
            profileUiState = ProfileUiState(user = user),
            isSigningOut = false,
            authBannerError = null,
            isAuthNetworkError = false,
            canRetryAuth = false,
            onSwitchMode = {},
            onRetryProfile = {},
            onRetryAuth = {},
            onOpenHealthStatus = {},
            hostListingsContent = {},
            profileContent = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun MainShellHostDarkPreview() {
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
        MainShellScreen(
            profileUiState = ProfileUiState(
                user = user,
                infoMessage = "Switched to Host mode."
            ),
            isSigningOut = false,
            authBannerError = null,
            isAuthNetworkError = false,
            canRetryAuth = false,
            onSwitchMode = {},
            onRetryProfile = {},
            onRetryAuth = {},
            onOpenHealthStatus = {},
            hostListingsContent = {},
            profileContent = {}
        )
    }
}
