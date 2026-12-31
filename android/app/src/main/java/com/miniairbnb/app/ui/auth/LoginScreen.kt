package com.miniairbnb.app.ui.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.AuthFieldKey
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

private data class DemoLoginAccount(
    val label: String,
    val email: String
)

private const val DEMO_LOGIN_PASSWORD = "12345678"

private val DEMO_LOGIN_ACCOUNTS = listOf(
    DemoLoginAccount(label = "Host 1 · Elena", email = "host1@demo.com"),
    DemoLoginAccount(label = "Host 2 · Liam", email = "host2@demo.com"),
    DemoLoginAccount(label = "Guest 1 · Marcus", email = "guest1@demo.com"),
    DemoLoginAccount(label = "Guest 2 · Sofia", email = "guest2@demo.com")
)

@Composable
fun LoginScreen(
    uiState: AuthUiState,
    onFieldChange: (String) -> Unit,
    onSubmit: (email: String, password: String) -> Unit,
    onRetry: () -> Unit,
    onOpenRegister: () -> Unit,
    onOpenForgotPassword: () -> Unit,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier
) {
    var email by rememberSaveable { mutableStateOf("") }
    // Keep password out of saved instance state Bundles.
    var password by remember { mutableStateOf("") }
    val focusManager = LocalFocusManager.current

    val submitForm = {
        if (!uiState.isSubmitting) {
            focusManager.clearFocus()
            onSubmit(email, password)
        }
    }

    AuthScreenScaffold(
        title = stringResource(R.string.login_title),
        subtitle = stringResource(R.string.login_subtitle),
        modifier = modifier
    ) {
        AuthCard {
            uiState.infoMessage?.let { message ->
                AuthInfoBanner(message = message)
            }

            uiState.bannerError?.let { error ->
                AuthErrorBanner(
                    message = error,
                    isNetworkError = uiState.isNetworkError,
                    showRetry = uiState.canRetry,
                    isRetrying = uiState.isSubmitting,
                    onRetry = onRetry
                )
            }

            AuthTextField(
                value = email,
                onValueChange = { updated ->
                    email = updated
                    onFieldChange(AuthFieldKey.EMAIL)
                },
                label = stringResource(R.string.auth_label_email),
                placeholder = stringResource(R.string.auth_placeholder_email),
                isSubmitting = uiState.isSubmitting,
                errorMessage = uiState.fieldErrors[AuthFieldKey.EMAIL],
                keyboardType = KeyboardType.Email,
                imeAction = ImeAction.Next,
                onImeAction = { focusManager.moveFocus(FocusDirection.Down) }
            )

            AuthPasswordField(
                value = password,
                onValueChange = { updated ->
                    password = updated
                    onFieldChange(AuthFieldKey.PASSWORD)
                },
                label = stringResource(R.string.auth_label_password),
                placeholder = stringResource(R.string.login_placeholder_password),
                isSubmitting = uiState.isSubmitting,
                errorMessage = uiState.fieldErrors[AuthFieldKey.PASSWORD],
                imeAction = ImeAction.Done,
                onImeAction = submitForm
            )

            AuthPrimaryButton(
                text = stringResource(R.string.login_action_submit),
                loadingText = stringResource(R.string.login_action_submitting),
                isLoading = uiState.isSubmitting,
                onClick = submitForm
            )

            DemoAccountAutofillSection(
                enabled = !uiState.isSubmitting,
                onSelectAccount = { account ->
                    email = account.email
                    password = DEMO_LOGIN_PASSWORD
                    onFieldChange(AuthFieldKey.EMAIL)
                    onFieldChange(AuthFieldKey.PASSWORD)
                }
            )

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                AuthLinkButton(
                    text = stringResource(R.string.login_link_forgot_password),
                    enabled = !uiState.isSubmitting,
                    onClick = onOpenForgotPassword
                )
                AuthLinkButton(
                    text = stringResource(R.string.login_link_register),
                    enabled = !uiState.isSubmitting,
                    onClick = onOpenRegister
                )
                AuthLinkButton(
                    text = stringResource(R.string.auth_action_local_api_status),
                    enabled = !uiState.isSubmitting,
                    onClick = onOpenHealthStatus
                )
            }
        }
    }
}

@Composable
private fun DemoAccountAutofillSection(
    enabled: Boolean,
    onSelectAccount: (DemoLoginAccount) -> Unit,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = stringResource(R.string.login_demo_autofill_heading),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Text(
                text = stringResource(R.string.login_demo_password_hint, DEMO_LOGIN_PASSWORD),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        DEMO_LOGIN_ACCOUNTS.chunked(2).forEach { rowAccounts ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                rowAccounts.forEach { account ->
                    OutlinedButton(
                        onClick = { onSelectAccount(account) },
                        enabled = enabled,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 48.dp)
                    ) {
                        Column(modifier = Modifier.fillMaxWidth()) {
                            Text(
                                text = account.label,
                                style = MaterialTheme.typography.labelMedium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = account.email,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun LoginScreenPreview() {
    MiniAirbnbTheme {
        LoginScreen(
            uiState = AuthUiState(
                sessionStatus = AuthSessionStatus.Unauthenticated(AuthScreenStep.LOGIN),
                infoMessage = "Your password has been updated. You can now sign in."
            ),
            onFieldChange = {},
            onSubmit = { _, _ -> },
            onRetry = {},
            onOpenRegister = {},
            onOpenForgotPassword = {},
            onOpenHealthStatus = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun LoginScreenErrorPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        LoginScreen(
            uiState = AuthUiState(
                sessionStatus = AuthSessionStatus.Unauthenticated(AuthScreenStep.LOGIN),
                fieldErrors = mapOf(AuthFieldKey.EMAIL to "Enter a valid email address."),
                bannerError = AuthViewModel.NETWORK_ERROR_MESSAGE,
                isNetworkError = true,
                canRetry = true
            ),
            onFieldChange = {},
            onSubmit = { _, _ -> },
            onRetry = {},
            onOpenRegister = {},
            onOpenForgotPassword = {},
            onOpenHealthStatus = {}
        )
    }
}
