package com.miniairbnb.app.ui.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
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
fun ForgotPasswordScreen(
    uiState: AuthUiState,
    onFieldChange: (String) -> Unit,
    onSubmit: (email: String) -> Unit,
    onRetry: () -> Unit,
    onOpenResetPassword: () -> Unit,
    onOpenLogin: () -> Unit,
    modifier: Modifier = Modifier
) {
    var email by rememberSaveable { mutableStateOf("") }
    val focusManager = LocalFocusManager.current

    val submitForm = {
        if (!uiState.isSubmitting) {
            focusManager.clearFocus()
            onSubmit(email)
        }
    }

    AuthScreenScaffold(
        title = stringResource(R.string.forgot_password_title),
        subtitle = stringResource(R.string.forgot_password_subtitle),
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
                imeAction = ImeAction.Send,
                onImeAction = submitForm
            )

            AuthPrimaryButton(
                text = stringResource(R.string.forgot_password_action_submit),
                loadingText = stringResource(R.string.forgot_password_action_submitting),
                isLoading = uiState.isSubmitting,
                onClick = submitForm
            )

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                AuthLinkButton(
                    text = stringResource(R.string.forgot_password_link_reset),
                    enabled = !uiState.isSubmitting,
                    onClick = onOpenResetPassword
                )
                AuthLinkButton(
                    text = stringResource(R.string.forgot_password_link_login),
                    enabled = !uiState.isSubmitting,
                    onClick = onOpenLogin
                )
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun ForgotPasswordScreenPreview() {
    MiniAirbnbTheme {
        ForgotPasswordScreen(
            uiState = AuthUiState(
                sessionStatus = AuthSessionStatus.Unauthenticated(AuthScreenStep.FORGOT_PASSWORD),
                infoMessage = "If an account with that email exists, password reset instructions have been sent."
            ),
            onFieldChange = {},
            onSubmit = {},
            onRetry = {},
            onOpenResetPassword = {},
            onOpenLogin = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun ForgotPasswordScreenErrorPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        ForgotPasswordScreen(
            uiState = AuthUiState(
                sessionStatus = AuthSessionStatus.Unauthenticated(AuthScreenStep.FORGOT_PASSWORD),
                bannerError = AuthViewModel.NETWORK_ERROR_MESSAGE,
                isNetworkError = true,
                canRetry = true
            ),
            onFieldChange = {},
            onSubmit = {},
            onRetry = {},
            onOpenResetPassword = {},
            onOpenLogin = {}
        )
    }
}
