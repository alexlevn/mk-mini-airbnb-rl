package com.miniairbnb.app.ui.auth

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.AuthUser
import com.miniairbnb.app.domain.UserMode
import com.miniairbnb.app.domain.UserRole
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

@Composable
fun SignedInHomeScreen(
    user: AuthUser,
    uiState: AuthUiState,
    onSignOut: () -> Unit,
    onRetry: () -> Unit,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier
) {
    AuthScreenScaffold(
        title = stringResource(R.string.signed_in_title),
        subtitle = stringResource(R.string.signed_in_subtitle),
        modifier = modifier
    ) {
        uiState.bannerError?.let { error ->
            AuthCard {
                AuthErrorBanner(
                    message = error,
                    isNetworkError = uiState.isNetworkError,
                    showRetry = uiState.canRetry,
                    isRetrying = uiState.isSubmitting,
                    onRetry = onRetry
                )
            }
        }

        AuthCard {
            Text(
                text = stringResource(R.string.signed_in_account_card_title),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(4.dp)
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
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = stringResource(R.string.signed_in_label_mode),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                UserModeBadge(mode = user.activeMode)
            }
        }

        AuthCard {
            Text(
                text = stringResource(R.string.signed_in_actions_card_title),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )

            OutlinedButton(
                onClick = onOpenHealthStatus,
                enabled = !uiState.isSubmitting,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
            ) {
                Text(text = stringResource(R.string.auth_action_local_api_status))
            }

            val signOutBorderColor = if (uiState.isSubmitting) {
                MaterialTheme.colorScheme.outline
            } else {
                MaterialTheme.colorScheme.error
            }
            OutlinedButton(
                onClick = onSignOut,
                enabled = !uiState.isSubmitting,
                border = BorderStroke(1.dp, signOutBorderColor),
                colors = ButtonDefaults.outlinedButtonColors(
                    contentColor = MaterialTheme.colorScheme.error
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
            ) {
                if (uiState.isSubmitting) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(18.dp),
                        strokeWidth = 2.dp
                    )
                    Spacer(modifier = Modifier.width(10.dp))
                }
                Text(
                    text = stringResource(
                        if (uiState.isSubmitting) {
                            R.string.signed_in_action_signing_out
                        } else {
                            R.string.signed_in_action_sign_out
                        }
                    )
                )
            }
        }
    }
}

@Composable
private fun UserModeBadge(mode: UserMode) {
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
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun SignedInHomeScreenPreview() {
    MiniAirbnbTheme {
        SignedInHomeScreen(
            user = AuthUser(
                id = "usr-1",
                email = "alex@example.com",
                fullName = "Alex Morgan",
                phone = null,
                avatarUrl = null,
                bio = null,
                activeMode = UserMode.GUEST,
                role = UserRole.USER,
                createdAt = "2026-12-29T12:00:00.000Z"
            ),
            uiState = AuthUiState(
                sessionStatus = AuthSessionStatus.Authenticated(
                    user = AuthUser(
                        id = "usr-1",
                        email = "alex@example.com",
                        fullName = "Alex Morgan",
                        phone = null,
                        avatarUrl = null,
                        bio = null,
                        activeMode = UserMode.GUEST,
                        role = UserRole.USER,
                        createdAt = "2026-12-29T12:00:00.000Z"
                    )
                )
            ),
            onSignOut = {},
            onRetry = {},
            onOpenHealthStatus = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun SignedInHomeScreenErrorPreview() {
    val previewUser = AuthUser(
        id = "usr-1",
        email = "alex@example.com",
        fullName = "Alex Morgan",
        phone = null,
        avatarUrl = null,
        bio = null,
        activeMode = UserMode.GUEST,
        role = UserRole.USER,
        createdAt = "2026-12-29T12:00:00.000Z"
    )
    MiniAirbnbTheme(darkTheme = true) {
        SignedInHomeScreen(
            user = previewUser,
            uiState = AuthUiState(
                sessionStatus = AuthSessionStatus.Authenticated(previewUser),
                bannerError = AuthViewModel.NETWORK_ERROR_MESSAGE,
                isNetworkError = true,
                canRetry = true
            ),
            onSignOut = {},
            onRetry = {},
            onOpenHealthStatus = {}
        )
    }
}
