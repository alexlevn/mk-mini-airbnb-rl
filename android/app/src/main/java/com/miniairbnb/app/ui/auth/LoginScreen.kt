package com.miniairbnb.app.ui.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.AuthFieldKey
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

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
