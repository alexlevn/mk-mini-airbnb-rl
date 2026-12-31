package com.miniairbnb.app.ui.auth

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.miniairbnb.app.R
import com.miniairbnb.app.data.AuthRepository
import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.data.CalendarRepository
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.data.ExploreRepository
import com.miniairbnb.app.data.FavoriteRepository
import com.miniairbnb.app.data.HealthRepository
import com.miniairbnb.app.data.HostBookingRepository
import com.miniairbnb.app.data.ListingRepository
import com.miniairbnb.app.data.NotificationRepository
import com.miniairbnb.app.data.ProfileRepository
import com.miniairbnb.app.data.ReviewRepository
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.GuestBookingDetail
import com.miniairbnb.app.domain.NotificationNavigationTarget
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.ui.explore.ExploreRoute
import com.miniairbnb.app.ui.explore.SearchViewModel
import com.miniairbnb.app.ui.health.HealthRoute
import com.miniairbnb.app.ui.hostbookings.HostBookingsRoute
import com.miniairbnb.app.ui.hostbookings.HostBookingsViewModel
import com.miniairbnb.app.ui.hostlistings.HostListingsRoute
import com.miniairbnb.app.ui.hostlistings.HostListingsViewModel
import com.miniairbnb.app.ui.inbox.InboxRoute
import com.miniairbnb.app.ui.inbox.InboxViewModel
import com.miniairbnb.app.ui.notifications.NotificationsRoute
import com.miniairbnb.app.ui.notifications.NotificationsViewModel
import com.miniairbnb.app.ui.profile.ProfileRoute
import com.miniairbnb.app.ui.profile.ProfileViewModel
import com.miniairbnb.app.ui.reviews.HostReviewsRoute
import com.miniairbnb.app.ui.reviews.HostReviewsViewModel
import com.miniairbnb.app.ui.shell.MainShellScreen
import com.miniairbnb.app.ui.shell.MainShellTab
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme
import com.miniairbnb.app.ui.trips.TripsRoute
import com.miniairbnb.app.ui.trips.TripsViewModel
import com.miniairbnb.app.ui.wishlist.WishlistRoute
import com.miniairbnb.app.ui.wishlist.WishlistViewModel

@Composable
fun AuthRoute(
    authRepository: AuthRepository,
    profileRepository: ProfileRepository,
    listingRepository: ListingRepository,
    calendarRepository: CalendarRepository,
    exploreRepository: ExploreRepository,
    bookingRepository: BookingRepository,
    hostBookingRepository: HostBookingRepository,
    conversationRepository: ConversationRepository,
    notificationRepository: NotificationRepository,
    favoriteRepository: FavoriteRepository,
    reviewRepository: ReviewRepository,
    healthRepository: HealthRepository,
    apiBaseUrl: String,
    modifier: Modifier = Modifier
) {
    val viewModel: AuthViewModel = viewModel(factory = AuthViewModel.factory(authRepository))
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    var isHealthStatusVisible by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        viewModel.loadSessionIfNeeded()
    }

    val onFieldChange: (String) -> Unit = { field ->
        viewModel.clearFieldError(field)
        viewModel.clearBannerError()
    }

    when (val status = uiState.sessionStatus) {
        AuthSessionStatus.CheckingSession -> {
            SessionCheckingScreen(modifier = modifier)
        }

        is AuthSessionStatus.SessionError -> {
            SessionErrorScreen(
                message = status.message,
                isNetworkError = status.isNetworkError,
                isRetrying = uiState.isSubmitting,
                onRetry = viewModel::retryLastAction,
                onOpenHealthStatus = { isHealthStatusVisible = true },
                modifier = modifier
            )
        }

        is AuthSessionStatus.Unauthenticated -> {
            UnauthenticatedAuthFlow(
                step = status.step,
                uiState = uiState,
                isBackEnabled = !isHealthStatusVisible,
                onFieldChange = onFieldChange,
                onNavigateToStep = viewModel::navigateToStep,
                onSubmitLogin = viewModel::submitLogin,
                onSubmitRegister = viewModel::submitRegister,
                onSubmitForgotPassword = viewModel::submitForgotPassword,
                onSubmitResetPassword = viewModel::submitResetPassword,
                onRetry = viewModel::retryLastAction,
                onOpenHealthStatus = { isHealthStatusVisible = true },
                modifier = modifier
            )
        }

        is AuthSessionStatus.Authenticated -> {
            val user = status.user
            // Namespace ViewModelStore keys per ViewModel type; identical keys overwrite and clear prior ViewModels.
            val profileViewModel: ProfileViewModel = viewModel(
                key = "${user.id}:profile",
                factory = ProfileViewModel.factory(
                    initialUser = user,
                    apiBaseUrl = apiBaseUrl,
                    repository = profileRepository,
                    onUserUpdated = viewModel::updateAuthenticatedUser
                )
            )
            val hostListingsViewModel: HostListingsViewModel = viewModel(
                key = "${user.id}:host-listings",
                factory = HostListingsViewModel.factory(
                    repository = listingRepository
                )
            )
            val searchViewModel: SearchViewModel = viewModel(
                key = "${user.id}:search",
                factory = SearchViewModel.factory(
                    repository = exploreRepository
                )
            )
            val tripsViewModel: TripsViewModel = viewModel(
                key = "${user.id}:trips",
                factory = TripsViewModel.factory(
                    repository = bookingRepository
                )
            )
            val hostBookingsViewModel: HostBookingsViewModel = viewModel(
                key = "${user.id}:host-bookings",
                factory = HostBookingsViewModel.factory(
                    repository = hostBookingRepository
                )
            )
            // Keep InboxViewModel scoped by user.id so switching Guest <-> Host keeps threads and chat state intact.
            val inboxViewModel: InboxViewModel = viewModel(
                key = "${user.id}:inbox",
                factory = InboxViewModel.factory(
                    repository = conversationRepository
                )
            )
            // Keep NotificationsViewModel scoped by user.id so switching Guest <-> Host preserves badge and list state.
            val notificationsViewModel: NotificationsViewModel = viewModel(
                key = "${user.id}:notifications",
                factory = NotificationsViewModel.factory(
                    repository = notificationRepository
                )
            )
            // Keep WishlistViewModel scoped by user.id so saved stays stay synchronized across tabs and mode switches.
            val wishlistViewModel: WishlistViewModel = viewModel(
                key = "${user.id}:wishlist",
                factory = WishlistViewModel.factory(
                    repository = favoriteRepository
                )
            )
            // Keep HostReviewsViewModel scoped by user.id so review filters and reply drafts survive mode switches.
            val hostReviewsViewModel: HostReviewsViewModel = viewModel(
                key = "${user.id}:host-reviews",
                factory = HostReviewsViewModel.factory(
                    repository = reviewRepository
                )
            )
            val profileUiState by profileViewModel.uiState.collectAsStateWithLifecycle()
            val notificationsUiState by notificationsViewModel.uiState.collectAsStateWithLifecycle()
            var isNotificationsVisible by rememberSaveable(user.id) {
                mutableStateOf(false)
            }
            val shellSaveableStateHolder = rememberSaveableStateHolder()
            var hasRequestedInitialProfileRefresh by rememberSaveable(user.id) {
                mutableStateOf(false)
            }
            var hasRequestedInitialWishlistLoad by rememberSaveable(user.id) {
                mutableStateOf(false)
            }
            var requestedShellTab by rememberSaveable(user.id) {
                mutableStateOf<MainShellTab?>(null)
            }
            var pendingOpenBooking by remember(user.id) {
                mutableStateOf<GuestBookingDetail?>(null)
            }
            var pendingOpenBookingId by rememberSaveable(user.id) {
                mutableStateOf<String?>(null)
            }
            var pendingOpenConversation by remember(user.id) {
                mutableStateOf<ConversationSummary?>(null)
            }
            var pendingOpenConversationId by rememberSaveable(user.id) {
                mutableStateOf<String?>(null)
            }
            var pendingFocusBookingId by rememberSaveable(user.id) {
                mutableStateOf<String?>(null)
            }
            var pendingOpenListingId by rememberSaveable(user.id) {
                mutableStateOf<String?>(null)
            }
            var pendingExploreAfterGuestSwitch by rememberSaveable(user.id) {
                mutableStateOf(false)
            }
            var pendingTargetAfterModeSwitch by remember(user.id) {
                mutableStateOf<NotificationNavigationTarget?>(null)
            }
            val openConversation: (ConversationSummary) -> Unit = { conversation ->
                inboxViewModel.upsertConversation(conversation)
                pendingOpenConversationId = null
                pendingOpenConversation = conversation
                requestedShellTab = MainShellTab.INBOX
            }
            val applyNotificationTarget: (NotificationNavigationTarget) -> Unit = { target ->
                when (target) {
                    is NotificationNavigationTarget.Conversation -> {
                        pendingOpenConversation = null
                        pendingOpenConversationId = target.conversationId
                        requestedShellTab = MainShellTab.INBOX
                    }

                    is NotificationNavigationTarget.GuestTrip -> {
                        pendingOpenBooking = null
                        pendingOpenBookingId = target.bookingId
                        requestedShellTab = MainShellTab.TRIPS
                    }

                    is NotificationNavigationTarget.HostBooking -> {
                        pendingFocusBookingId = target.bookingId
                        requestedShellTab = MainShellTab.BOOKINGS
                    }

                    is NotificationNavigationTarget.Listing -> {
                        pendingOpenListingId = target.listingId
                        requestedShellTab = MainShellTab.EXPLORE
                    }
                }
            }
            val handleNotificationTarget: (NotificationNavigationTarget) -> Unit = { target ->
                isNotificationsVisible = false
                val requiredMode = target.requiredMode()
                if (requiredMode == null || profileUiState.user.activeMode == requiredMode) {
                    pendingTargetAfterModeSwitch = null
                    applyNotificationTarget(target)
                } else if (!profileUiState.isMutating && !uiState.isSubmitting) {
                    // Defer requestedShellTab until activeMode finishes switching so MainShellScreen does not revert it.
                    pendingExploreAfterGuestSwitch = false
                    pendingTargetAfterModeSwitch = target
                    profileViewModel.switchMode(requiredMode)
                } else {
                    pendingTargetAfterModeSwitch = null
                }
            }

            LaunchedEffect(user) {
                profileViewModel.syncUser(user)
            }

            // Reconcile mode-scoped pending deep links only after activeMode has switched.
            LaunchedEffect(profileUiState.user.activeMode) {
                val activeMode = profileUiState.user.activeMode
                if (activeMode == UserMode.HOST) {
                    pendingOpenBooking = null
                    pendingOpenBookingId = null
                    pendingOpenListingId = null
                } else {
                    pendingFocusBookingId = null
                }

                val pendingTarget = pendingTargetAfterModeSwitch
                if (pendingTarget != null && pendingTarget.requiredMode() == activeMode) {
                    pendingTargetAfterModeSwitch = null
                    pendingExploreAfterGuestSwitch = false
                    applyNotificationTarget(pendingTarget)
                } else if (activeMode == UserMode.GUEST && pendingExploreAfterGuestSwitch) {
                    pendingExploreAfterGuestSwitch = false
                    requestedShellTab = MainShellTab.EXPLORE
                }
            }

            // Drop pending cross-mode targets if mode switching finishes without reaching the requested mode.
            LaunchedEffect(profileUiState.isSwitchingMode, profileUiState.user.activeMode) {
                if (!profileUiState.isSwitchingMode) {
                    if (profileUiState.user.activeMode != UserMode.GUEST) {
                        pendingExploreAfterGuestSwitch = false
                    }
                    val pendingRequiredMode = pendingTargetAfterModeSwitch?.requiredMode()
                    if (pendingRequiredMode != null && pendingRequiredMode != profileUiState.user.activeMode) {
                        pendingTargetAfterModeSwitch = null
                    }
                }
            }

            val navigateToExploreStays: () -> Unit = {
                if (profileUiState.user.activeMode == UserMode.GUEST) {
                    requestedShellTab = MainShellTab.EXPLORE
                } else if (!profileUiState.isMutating && !uiState.isSubmitting) {
                    pendingTargetAfterModeSwitch = null
                    pendingExploreAfterGuestSwitch = true
                    profileViewModel.switchMode(UserMode.GUEST)
                }
            }

            // Fetch once per signed-in user so configuration changes keep active errors and retry state intact.
            LaunchedEffect(user.id) {
                if (!hasRequestedInitialProfileRefresh) {
                    hasRequestedInitialProfileRefresh = true
                    profileViewModel.refreshProfile()
                }
                if (!hasRequestedInitialWishlistLoad) {
                    hasRequestedInitialWishlistLoad = true
                    wishlistViewModel.loadInitialIfNeeded()
                }
            }

            // Poll lightweight unread count while the shell is active; cancel cleanly on Notifications or sign-out.
            LaunchedEffect(user.id, isNotificationsVisible) {
                if (!isNotificationsVisible) {
                    notificationsViewModel.refreshUnreadCount()
                    notificationsViewModel.runUnreadPollingLoop()
                }
            }

            if (isNotificationsVisible) {
                NotificationsRoute(
                    userId = user.id,
                    viewModel = notificationsViewModel,
                    onNavigateBack = { isNotificationsVisible = false },
                    onNavigateToTarget = handleNotificationTarget,
                    modifier = modifier
                )
            } else {
                // Keep selected tab and tab saveable state intact when returning from Notifications.
                shellSaveableStateHolder.SaveableStateProvider(key = "shell:${user.id}") {
                    MainShellScreen(
                        profileUiState = profileUiState,
                        isSigningOut = uiState.isSubmitting,
                        authBannerError = uiState.bannerError,
                        isAuthNetworkError = uiState.isNetworkError,
                        canRetryAuth = uiState.canRetry,
                        onSwitchMode = profileViewModel::switchMode,
                        onRetryProfile = profileViewModel::retryLastAction,
                        onRetryAuth = viewModel::retryLastAction,
                        exploreContent = {
                            ExploreRoute(
                                userId = user.id,
                                viewModel = searchViewModel,
                                wishlistViewModel = wishlistViewModel,
                                exploreRepository = exploreRepository,
                                bookingRepository = bookingRepository,
                                conversationRepository = conversationRepository,
                                reviewRepository = reviewRepository,
                                onBookingCreated = { createdBooking ->
                                    tripsViewModel.prependOrUpdate(createdBooking)
                                    pendingOpenBookingId = null
                                    pendingOpenBooking = createdBooking
                                    requestedShellTab = MainShellTab.TRIPS
                                },
                                onOpenConversation = openConversation,
                                onOpenHealthStatus = { isHealthStatusVisible = true },
                                onHostReviewReplied = hostReviewsViewModel::refresh,
                                pendingOpenListingId = pendingOpenListingId,
                                onConsumePendingOpenListingId = { pendingOpenListingId = null }
                            )
                        },
                        tripsContent = {
                            TripsRoute(
                                userId = user.id,
                                viewModel = tripsViewModel,
                                bookingRepository = bookingRepository,
                                conversationRepository = conversationRepository,
                                reviewRepository = reviewRepository,
                                pendingOpenBooking = pendingOpenBooking,
                                onConsumePendingOpenBooking = { pendingOpenBooking = null },
                                onOpenConversation = openConversation,
                                onExploreStays = navigateToExploreStays,
                                pendingOpenBookingId = pendingOpenBookingId,
                                onConsumePendingOpenBookingId = { pendingOpenBookingId = null }
                            )
                        },
                        hostListingsContent = {
                            HostListingsRoute(
                                userId = user.id,
                                viewModel = hostListingsViewModel,
                                listingRepository = listingRepository,
                                calendarRepository = calendarRepository,
                                onOpenHealthStatus = { isHealthStatusVisible = true }
                            )
                        },
                        hostBookingsContent = {
                            HostBookingsRoute(
                                userId = user.id,
                                viewModel = hostBookingsViewModel,
                                conversationRepository = conversationRepository,
                                onOpenConversation = openConversation,
                                pendingFocusBookingId = pendingFocusBookingId,
                                onConsumePendingFocusBookingId = { pendingFocusBookingId = null }
                            )
                        },
                        inboxContent = {
                            InboxRoute(
                                userId = user.id,
                                viewModel = inboxViewModel,
                                conversationRepository = conversationRepository,
                                pendingOpenConversation = pendingOpenConversation,
                                onConsumePendingOpenConversation = { pendingOpenConversation = null },
                                onExploreStays = navigateToExploreStays,
                                pendingOpenConversationId = pendingOpenConversationId,
                                onConsumePendingOpenConversationId = { pendingOpenConversationId = null }
                            )
                        },
                        modifier = modifier,
                        wishlistContent = {
                            WishlistRoute(
                                userId = user.id,
                                viewModel = wishlistViewModel,
                                onSelectListing = { listingId ->
                                    handleNotificationTarget(NotificationNavigationTarget.Listing(listingId))
                                },
                                onExploreStays = navigateToExploreStays
                            )
                        },
                        hostReviewsContent = {
                            HostReviewsRoute(
                                userId = user.id,
                                viewModel = hostReviewsViewModel,
                                onSelectListing = { listingId ->
                                    handleNotificationTarget(NotificationNavigationTarget.Listing(listingId))
                                }
                            )
                        },
                        requestedTab = requestedShellTab,
                        onRequestedTabConsumed = { requestedShellTab = null },
                        unreadNotificationsCount = notificationsUiState.unreadCount,
                        onOpenNotifications = {
                            pendingTargetAfterModeSwitch = null
                            isNotificationsVisible = true
                        }
                    ) {
                        ProfileRoute(
                            viewModel = profileViewModel,
                            isSigningOut = uiState.isSubmitting,
                            authBannerError = uiState.bannerError,
                            isAuthNetworkError = uiState.isNetworkError,
                            canRetryAuth = uiState.canRetry,
                            onSignOut = viewModel::submitLogout,
                            onRetryAuth = viewModel::retryLastAction,
                            onOpenHealthStatus = { isHealthStatusVisible = true }
                        )
                    }
                }
            }
        }
    }

    // Keep the underlying auth screen mounted in a full-screen dialog so form inputs survive checking API status.
    if (isHealthStatusVisible) {
        HealthStatusDialog(
            healthRepository = healthRepository,
            apiBaseUrl = apiBaseUrl,
            onDismiss = { isHealthStatusVisible = false }
        )
    }
}

@Composable
private fun UnauthenticatedAuthFlow(
    step: AuthScreenStep,
    uiState: AuthUiState,
    isBackEnabled: Boolean,
    onFieldChange: (String) -> Unit,
    onNavigateToStep: (AuthScreenStep) -> Unit,
    onSubmitLogin: (email: String, password: String) -> Unit,
    onSubmitRegister: (fullName: String, email: String, password: String) -> Unit,
    onSubmitForgotPassword: (email: String) -> Unit,
    onSubmitResetPassword: (token: String, newPassword: String, confirmPassword: String) -> Unit,
    onRetry: () -> Unit,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier
) {
    val backTarget = when (step) {
        AuthScreenStep.LOGIN -> null
        AuthScreenStep.REGISTER -> AuthScreenStep.LOGIN
        AuthScreenStep.FORGOT_PASSWORD -> AuthScreenStep.LOGIN
        AuthScreenStep.RESET_PASSWORD -> AuthScreenStep.FORGOT_PASSWORD
    }

    BackHandler(enabled = isBackEnabled && backTarget != null && !uiState.isSubmitting) {
        backTarget?.let(onNavigateToStep)
    }

    when (step) {
        AuthScreenStep.LOGIN -> {
            LoginScreen(
                uiState = uiState,
                onFieldChange = onFieldChange,
                onSubmit = onSubmitLogin,
                onRetry = onRetry,
                onOpenRegister = { onNavigateToStep(AuthScreenStep.REGISTER) },
                onOpenForgotPassword = { onNavigateToStep(AuthScreenStep.FORGOT_PASSWORD) },
                onOpenHealthStatus = onOpenHealthStatus,
                modifier = modifier
            )
        }

        AuthScreenStep.REGISTER -> {
            RegisterScreen(
                uiState = uiState,
                onFieldChange = onFieldChange,
                onSubmit = onSubmitRegister,
                onRetry = onRetry,
                onOpenLogin = { onNavigateToStep(AuthScreenStep.LOGIN) },
                onOpenHealthStatus = onOpenHealthStatus,
                modifier = modifier
            )
        }

        AuthScreenStep.FORGOT_PASSWORD -> {
            ForgotPasswordScreen(
                uiState = uiState,
                onFieldChange = onFieldChange,
                onSubmit = onSubmitForgotPassword,
                onRetry = onRetry,
                onOpenResetPassword = { onNavigateToStep(AuthScreenStep.RESET_PASSWORD) },
                onOpenLogin = { onNavigateToStep(AuthScreenStep.LOGIN) },
                modifier = modifier
            )
        }

        AuthScreenStep.RESET_PASSWORD -> {
            ResetPasswordScreen(
                uiState = uiState,
                onFieldChange = onFieldChange,
                onSubmit = onSubmitResetPassword,
                onRetry = onRetry,
                onOpenForgotPassword = { onNavigateToStep(AuthScreenStep.FORGOT_PASSWORD) },
                onOpenLogin = { onNavigateToStep(AuthScreenStep.LOGIN) },
                modifier = modifier
            )
        }
    }
}

@Composable
private fun HealthStatusDialog(healthRepository: HealthRepository, apiBaseUrl: String, onDismiss: () -> Unit) {
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        // Consume only the exact Scaffold padding so inner HealthScreen handles any remaining insets cleanly.
        Scaffold(
            modifier = Modifier.fillMaxSize(),
            containerColor = MaterialTheme.colorScheme.background,
            contentWindowInsets = WindowInsets(0, 0, 0, 0),
            bottomBar = {
                Surface(color = MaterialTheme.colorScheme.surface) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .navigationBarsPadding()
                    ) {
                        HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 20.dp, vertical = 12.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Button(
                                onClick = onDismiss,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .widthIn(max = 600.dp)
                                    .heightIn(min = 48.dp)
                            ) {
                                Text(text = stringResource(R.string.auth_action_done))
                            }
                        }
                    }
                }
            }
        ) { innerPadding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
                    .consumeWindowInsets(innerPadding)
            ) {
                HealthRoute(
                    repository = healthRepository,
                    apiBaseUrl = apiBaseUrl
                )
            }
        }
    }
}

@Composable
private fun SessionCheckingScreen(modifier: Modifier = Modifier) {
    AuthScreenScaffold(
        title = stringResource(R.string.auth_checking_title),
        subtitle = stringResource(R.string.auth_checking_subtitle),
        modifier = modifier
    ) {
        AuthCard {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 8.dp)
                    .semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                CircularProgressIndicator(
                    modifier = Modifier.size(24.dp),
                    strokeWidth = 2.5.dp,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = stringResource(R.string.auth_checking_message),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun SessionErrorScreen(
    message: String,
    isNetworkError: Boolean,
    isRetrying: Boolean,
    onRetry: () -> Unit,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier
) {
    AuthScreenScaffold(
        title = stringResource(R.string.auth_session_error_title),
        subtitle = stringResource(R.string.auth_session_error_subtitle),
        modifier = modifier
    ) {
        AuthCard {
            AuthErrorBanner(
                message = message,
                isNetworkError = isNetworkError,
                showRetry = true,
                isRetrying = isRetrying,
                onRetry = onRetry
            )

            OutlinedButton(
                onClick = onOpenHealthStatus,
                enabled = !isRetrying,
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
internal fun AuthScreenScaffold(
    title: String,
    subtitle: String,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit
) {
    Scaffold(
        modifier = modifier.fillMaxSize(),
        containerColor = MaterialTheme.colorScheme.background
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 24.dp),
            contentAlignment = Alignment.TopCenter
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 600.dp),
                verticalArrangement = Arrangement.spacedBy(20.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = stringResource(R.string.app_name),
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Text(
                        text = title,
                        style = MaterialTheme.typography.headlineMedium,
                        color = MaterialTheme.colorScheme.onBackground
                    )
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                content()
            }
        }
    }
}

@Composable
internal fun AuthCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface
        )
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

@Composable
internal fun AuthInfoBanner(message: String, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier.fillMaxWidth(),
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
                text = message,
                style = MaterialTheme.typography.bodyMedium
            )
        }
    }
}

@Composable
internal fun AuthErrorBanner(
    message: String,
    isNetworkError: Boolean,
    showRetry: Boolean,
    isRetrying: Boolean,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier
) {
    val titleRes = if (isNetworkError) {
        R.string.auth_banner_network_title
    } else {
        R.string.auth_banner_error_title
    }

    Surface(
        modifier = modifier.fillMaxWidth(),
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
internal fun AuthTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    placeholder: String,
    isSubmitting: Boolean,
    modifier: Modifier = Modifier,
    helperText: String? = null,
    errorMessage: String? = null,
    keyboardType: KeyboardType = KeyboardType.Text,
    capitalization: KeyboardCapitalization = KeyboardCapitalization.None,
    autoCorrectEnabled: Boolean = false,
    imeAction: ImeAction = ImeAction.Next,
    onImeAction: () -> Unit = {}
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier.fillMaxWidth(),
        enabled = !isSubmitting,
        singleLine = true,
        label = { Text(text = label) },
        placeholder = { Text(text = placeholder) },
        isError = errorMessage != null,
        supportingText = supportingTextOrNull(errorMessage = errorMessage, helperText = helperText),
        keyboardOptions = KeyboardOptions(
            capitalization = capitalization,
            autoCorrectEnabled = autoCorrectEnabled,
            keyboardType = keyboardType,
            imeAction = imeAction
        ),
        keyboardActions = KeyboardActions(
            onNext = { onImeAction() },
            onDone = { onImeAction() },
            onSend = { onImeAction() }
        )
    )
}

@Composable
internal fun AuthPasswordField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    placeholder: String,
    isSubmitting: Boolean,
    modifier: Modifier = Modifier,
    helperText: String? = null,
    errorMessage: String? = null,
    imeAction: ImeAction = ImeAction.Done,
    onImeAction: () -> Unit = {}
) {
    var isPasswordVisible by remember { mutableStateOf(false) }

    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier.fillMaxWidth(),
        enabled = !isSubmitting,
        singleLine = true,
        label = { Text(text = label) },
        placeholder = { Text(text = placeholder) },
        isError = errorMessage != null,
        supportingText = supportingTextOrNull(errorMessage = errorMessage, helperText = helperText),
        visualTransformation = if (isPasswordVisible) {
            VisualTransformation.None
        } else {
            PasswordVisualTransformation()
        },
        trailingIcon = {
            val toggleDescription = stringResource(
                if (isPasswordVisible) {
                    R.string.auth_content_desc_hide_password
                } else {
                    R.string.auth_content_desc_show_password
                }
            )
            IconButton(
                onClick = { isPasswordVisible = !isPasswordVisible },
                enabled = !isSubmitting,
                modifier = Modifier.semantics { contentDescription = toggleDescription }
            ) {
                Icon(
                    painter = painterResource(
                        id = if (isPasswordVisible) {
                            R.drawable.ic_visibility_off
                        } else {
                            R.drawable.ic_visibility
                        }
                    ),
                    contentDescription = null
                )
            }
        },
        keyboardOptions = KeyboardOptions(
            capitalization = KeyboardCapitalization.None,
            autoCorrectEnabled = false,
            keyboardType = KeyboardType.Password,
            imeAction = imeAction
        ),
        keyboardActions = KeyboardActions(
            onNext = { onImeAction() },
            onDone = { onImeAction() }
        )
    )
}

@Composable
internal fun AuthPrimaryButton(
    text: String,
    loadingText: String,
    isLoading: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Button(
        onClick = onClick,
        enabled = !isLoading,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
    ) {
        if (isLoading) {
            CircularProgressIndicator(
                modifier = Modifier.size(18.dp),
                strokeWidth = 2.dp
            )
            Spacer(modifier = Modifier.width(10.dp))
        }
        Text(text = if (isLoading) loadingText else text)
    }
}

@Composable
internal fun AuthLinkButton(text: String, enabled: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    TextButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
    ) {
        Text(
            text = text,
            textAlign = TextAlign.Start,
            modifier = Modifier.fillMaxWidth()
        )
    }
}

private fun NotificationNavigationTarget.requiredMode(): UserMode? = when (this) {
    is NotificationNavigationTarget.Conversation -> null
    is NotificationNavigationTarget.GuestTrip -> UserMode.GUEST
    is NotificationNavigationTarget.HostBooking -> UserMode.HOST
    is NotificationNavigationTarget.Listing -> UserMode.GUEST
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

@Preview(showBackground = true)
@Composable
private fun SessionCheckingScreenPreview() {
    MiniAirbnbTheme {
        SessionCheckingScreen()
    }
}

@Preview(showBackground = true)
@Composable
private fun SessionErrorScreenPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        SessionErrorScreen(
            message = AuthViewModel.NETWORK_ERROR_MESSAGE,
            isNetworkError = true,
            isRetrying = false,
            onRetry = {},
            onOpenHealthStatus = {}
        )
    }
}
