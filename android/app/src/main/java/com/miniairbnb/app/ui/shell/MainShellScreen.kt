package com.miniairbnb.app.ui.shell

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.DateRange
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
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
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.domain.UserRole
import com.miniairbnb.app.domain.formatNotificationBadgeCount
import com.miniairbnb.app.ui.profile.ProfileUiState
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

enum class MainShellTab {
    EXPLORE,
    WISHLIST,
    TRIPS,
    LISTINGS,
    BOOKINGS,
    REVIEWS,
    INBOX,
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
    exploreContent: @Composable () -> Unit,
    tripsContent: @Composable () -> Unit,
    hostListingsContent: @Composable () -> Unit,
    hostBookingsContent: @Composable () -> Unit,
    inboxContent: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    wishlistContent: @Composable () -> Unit = {},
    hostReviewsContent: @Composable () -> Unit = {},
    requestedTab: MainShellTab? = null,
    onRequestedTabConsumed: () -> Unit = {},
    unreadNotificationsCount: Int = 0,
    onOpenNotifications: () -> Unit = {},
    profileContent: @Composable () -> Unit
) {
    val user = profileUiState.user
    val isBusy = profileUiState.isMutating || isSigningOut
    var selectedTab by rememberSaveable(user.id) {
        mutableStateOf(defaultTabForMode(user.activeMode))
    }

    val currentOnRequestedTabConsumed by rememberUpdatedState(onRequestedTabConsumed)

    LaunchedEffect(user.activeMode) {
        selectedTab = reconcileTabForMode(selectedTab, user.activeMode)
    }

    LaunchedEffect(requestedTab, user.activeMode) {
        val targetTab = requestedTab ?: return@LaunchedEffect
        selectedTab = reconcileTabForMode(targetTab, user.activeMode)
        currentOnRequestedTabConsumed()
    }

    val effectiveTab = reconcileTabForMode(requestedTab ?: selectedTab, user.activeMode)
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
                    NotificationsBellActionButton(
                        unreadCount = unreadNotificationsCount,
                        isDisabled = isSigningOut,
                        onClick = onOpenNotifications
                    )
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
                        onClick = {
                            selectedTab = item.tab
                            if (requestedTab != null) {
                                onRequestedTabConsumed()
                            }
                        },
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
                    ShellSlotTabContent(
                        profileUiState = profileUiState,
                        authBannerError = authBannerError,
                        isAuthNetworkError = isAuthNetworkError,
                        canRetryAuth = canRetryAuth,
                        isSigningOut = isSigningOut,
                        onRetryProfile = onRetryProfile,
                        onRetryAuth = onRetryAuth,
                        content = exploreContent
                    )
                }

                MainShellTab.WISHLIST -> {
                    ShellSlotTabContent(
                        profileUiState = profileUiState,
                        authBannerError = authBannerError,
                        isAuthNetworkError = isAuthNetworkError,
                        canRetryAuth = canRetryAuth,
                        isSigningOut = isSigningOut,
                        onRetryProfile = onRetryProfile,
                        onRetryAuth = onRetryAuth,
                        content = wishlistContent
                    )
                }

                MainShellTab.TRIPS -> {
                    ShellSlotTabContent(
                        profileUiState = profileUiState,
                        authBannerError = authBannerError,
                        isAuthNetworkError = isAuthNetworkError,
                        canRetryAuth = canRetryAuth,
                        isSigningOut = isSigningOut,
                        onRetryProfile = onRetryProfile,
                        onRetryAuth = onRetryAuth,
                        content = tripsContent
                    )
                }

                MainShellTab.LISTINGS -> {
                    ShellSlotTabContent(
                        profileUiState = profileUiState,
                        authBannerError = authBannerError,
                        isAuthNetworkError = isAuthNetworkError,
                        canRetryAuth = canRetryAuth,
                        isSigningOut = isSigningOut,
                        onRetryProfile = onRetryProfile,
                        onRetryAuth = onRetryAuth,
                        content = hostListingsContent
                    )
                }

                MainShellTab.BOOKINGS -> {
                    ShellSlotTabContent(
                        profileUiState = profileUiState,
                        authBannerError = authBannerError,
                        isAuthNetworkError = isAuthNetworkError,
                        canRetryAuth = canRetryAuth,
                        isSigningOut = isSigningOut,
                        onRetryProfile = onRetryProfile,
                        onRetryAuth = onRetryAuth,
                        content = hostBookingsContent
                    )
                }

                MainShellTab.REVIEWS -> {
                    ShellSlotTabContent(
                        profileUiState = profileUiState,
                        authBannerError = authBannerError,
                        isAuthNetworkError = isAuthNetworkError,
                        canRetryAuth = canRetryAuth,
                        isSigningOut = isSigningOut,
                        onRetryProfile = onRetryProfile,
                        onRetryAuth = onRetryAuth,
                        content = hostReviewsContent
                    )
                }

                MainShellTab.INBOX -> {
                    ShellSlotTabContent(
                        profileUiState = profileUiState,
                        authBannerError = authBannerError,
                        isAuthNetworkError = isAuthNetworkError,
                        canRetryAuth = canRetryAuth,
                        isSigningOut = isSigningOut,
                        onRetryProfile = onRetryProfile,
                        onRetryAuth = onRetryAuth,
                        content = inboxContent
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
private fun NotificationsBellActionButton(unreadCount: Int, isDisabled: Boolean, onClick: () -> Unit) {
    val badgeText = formatNotificationBadgeCount(unreadCount)
    val descriptionText = if (badgeText != null) {
        stringResource(R.string.shell_content_desc_notifications_unread, badgeText)
    } else {
        stringResource(R.string.shell_content_desc_notifications)
    }
    val iconTint = if (!isDisabled && badgeText != null) {
        MaterialTheme.colorScheme.primary
    } else {
        LocalContentColor.current
    }

    // Wrap IconButton with BadgedBox so wide badges like "99+" are not clipped by IconButton's circular bounds.
    BadgedBox(
        modifier = Modifier.padding(end = if (badgeText != null) 4.dp else 0.dp),
        badge = {
            if (badgeText != null) {
                Badge(
                    modifier = Modifier.offset(x = (-8).dp, y = 8.dp),
                    containerColor = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary
                ) {
                    Text(
                        text = badgeText,
                        style = MaterialTheme.typography.labelSmall,
                        maxLines = 1,
                        softWrap = false,
                        modifier = Modifier.clearAndSetSemantics {}
                    )
                }
            }
        }
    ) {
        IconButton(
            onClick = onClick,
            enabled = !isDisabled,
            modifier = Modifier
                .sizeIn(minWidth = 48.dp, minHeight = 48.dp)
                .semantics { contentDescription = descriptionText }
        ) {
            Icon(
                imageVector = Icons.Outlined.Notifications,
                contentDescription = null,
                tint = iconTint
            )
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
private fun ShellSlotTabContent(
    profileUiState: ProfileUiState,
    authBannerError: String?,
    isAuthNetworkError: Boolean,
    canRetryAuth: Boolean,
    isSigningOut: Boolean,
    onRetryProfile: () -> Unit,
    onRetryAuth: () -> Unit,
    content: @Composable () -> Unit
) {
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
            content()
        }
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

private fun defaultTabForMode(mode: UserMode): MainShellTab = when (mode) {
    UserMode.GUEST -> MainShellTab.EXPLORE
    UserMode.HOST -> MainShellTab.LISTINGS
}

private fun reconcileTabForMode(current: MainShellTab, mode: UserMode): MainShellTab = when (mode) {
    UserMode.GUEST -> when (current) {
        MainShellTab.LISTINGS, MainShellTab.BOOKINGS, MainShellTab.REVIEWS -> MainShellTab.EXPLORE
        MainShellTab.EXPLORE, MainShellTab.WISHLIST, MainShellTab.TRIPS,
        MainShellTab.INBOX, MainShellTab.PROFILE -> current
    }

    UserMode.HOST -> when (current) {
        MainShellTab.EXPLORE, MainShellTab.WISHLIST, MainShellTab.TRIPS -> MainShellTab.LISTINGS
        MainShellTab.LISTINGS, MainShellTab.BOOKINGS, MainShellTab.REVIEWS,
        MainShellTab.INBOX, MainShellTab.PROFILE -> current
    }
}

private fun navItemsForMode(mode: UserMode): List<ShellNavItem> = when (mode) {
    UserMode.GUEST -> listOf(
        ShellNavItem(MainShellTab.EXPLORE, R.string.shell_tab_explore, Icons.Outlined.Search),
        ShellNavItem(MainShellTab.WISHLIST, R.string.shell_tab_wishlist, Icons.Outlined.FavoriteBorder),
        ShellNavItem(MainShellTab.TRIPS, R.string.shell_tab_trips, Icons.Outlined.DateRange),
        ShellNavItem(MainShellTab.INBOX, R.string.shell_tab_inbox, Icons.Outlined.Email),
        ShellNavItem(MainShellTab.PROFILE, R.string.shell_tab_profile, Icons.Outlined.Person)
    )

    UserMode.HOST -> listOf(
        ShellNavItem(MainShellTab.LISTINGS, R.string.shell_tab_listings, Icons.Outlined.Home),
        ShellNavItem(MainShellTab.BOOKINGS, R.string.shell_tab_bookings, Icons.Outlined.DateRange),
        ShellNavItem(MainShellTab.REVIEWS, R.string.shell_tab_reviews, Icons.Filled.Star),
        ShellNavItem(MainShellTab.INBOX, R.string.shell_tab_inbox, Icons.Outlined.Email),
        ShellNavItem(MainShellTab.PROFILE, R.string.shell_tab_profile, Icons.Outlined.Person)
    )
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
            exploreContent = {},
            tripsContent = {},
            hostListingsContent = {},
            hostBookingsContent = {},
            inboxContent = {},
            unreadNotificationsCount = 3,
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
            exploreContent = {},
            tripsContent = {},
            hostListingsContent = {},
            hostBookingsContent = {},
            inboxContent = {},
            unreadNotificationsCount = 120,
            profileContent = {}
        )
    }
}
