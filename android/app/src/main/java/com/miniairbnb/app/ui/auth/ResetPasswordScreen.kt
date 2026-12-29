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
fun ResetPasswordScreen(
    uiState: AuthUiState,
    onFieldChange: (String) -> Unit,
    onSubmit: (token: String, newPassword: String, confirmPassword: String) -> Unit,
    onRetry: () -> Unit,
    onOpenForgotPassword: () -> Unit,
    onOpenLogin: () -> Unit,
    modifier: Modifier = Modifier
) {
    var resetCode by rememberSaveable { mutableStateOf("") }
    // Keep passwords out of saved instance state Bundles.
    var newPassword by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    val focusManager = LocalFocusManager.current

    val submitForm = {
        if (!uiState.isSubmitting) {
            focusManager.clearFocus()
            onSubmit(resetCode, newPassword, confirmPassword)
        }
    }

    AuthScreenScaffold(
        title = stringResource(R.string.reset_password_title),
        subtitle = stringResource(R.string.reset_password_subtitle),
        modifier = modifier
    ) {
        AuthCard {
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
                value = resetCode,
                onValueChange = { updated ->
                    resetCode = updated
                    onFieldChange(AuthFieldKey.TOKEN)
                },
                label = stringResource(R.string.reset_password_label_code),
                placeholder = stringResource(R.string.reset_password_placeholder_code),
                isSubmitting = uiState.isSubmitting,
                helperText = stringResource(R.string.reset_password_helper_code),
                errorMessage = uiState.fieldErrors[AuthFieldKey.TOKEN],
                keyboardType = KeyboardType.Ascii,
                imeAction = ImeAction.Next,
                onImeAction = { focusManager.moveFocus(FocusDirection.Down) }
            )

            AuthPasswordField(
                value = newPassword,
                onValueChange = { updated ->
                    newPassword = updated
                    onFieldChange(AuthFieldKey.NEW_PASSWORD)
                    // Clear stale mismatch feedback as soon as the primary password changes.
                    onFieldChange(AuthFieldKey.CONFIRM_PASSWORD)
                },
                label = stringResource(R.string.reset_password_label_new_password),
                placeholder = stringResource(R.string.reset_password_placeholder_new_password),
                isSubmitting = uiState.isSubmitting,
                helperText = stringResource(R.string.auth_helper_password),
                errorMessage = uiState.fieldErrors[AuthFieldKey.NEW_PASSWORD],
                imeAction = ImeAction.Next,
                onImeAction = { focusManager.moveFocus(FocusDirection.Down) }
            )

            AuthPasswordField(
                value = confirmPassword,
                onValueChange = { updated ->
                    confirmPassword = updated
                    onFieldChange(AuthFieldKey.CONFIRM_PASSWORD)
                },
                label = stringResource(R.string.reset_password_label_confirm_password),
                placeholder = stringResource(R.string.reset_password_placeholder_confirm_password),
                isSubmitting = uiState.isSubmitting,
                errorMessage = uiState.fieldErrors[AuthFieldKey.CONFIRM_PASSWORD],
                imeAction = ImeAction.Done,
                onImeAction = submitForm
            )

            AuthPrimaryButton(
                text = stringResource(R.string.reset_password_action_submit),
                loadingText = stringResource(R.string.reset_password_action_submitting),
                isLoading = uiState.isSubmitting,
                onClick = submitForm
            )

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                AuthLinkButton(
                    text = stringResource(R.string.reset_password_link_forgot),
                    enabled = !uiState.isSubmitting,
                    onClick = onOpenForgotPassword
                )
                AuthLinkButton(
                    text = stringResource(R.string.reset_password_link_login),
                    enabled = !uiState.isSubmitting,
                    onClick = onOpenLogin
                )
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun ResetPasswordScreenPreview() {
    MiniAirbnbTheme {
        ResetPasswordScreen(
            uiState = AuthUiState(
                sessionStatus = AuthSessionStatus.Unauthenticated(AuthScreenStep.RESET_PASSWORD)
            ),
            onFieldChange = {},
            onSubmit = { _, _, _ -> },
            onRetry = {},
            onOpenForgotPassword = {},
            onOpenLogin = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun ResetPasswordScreenErrorPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        ResetPasswordScreen(
            uiState = AuthUiState(
                sessionStatus = AuthSessionStatus.Unauthenticated(AuthScreenStep.RESET_PASSWORD),
                fieldErrors = mapOf(AuthFieldKey.CONFIRM_PASSWORD to "Passwords do not match."),
                bannerError = "This reset code has already been used."
            ),
            onFieldChange = {},
            onSubmit = { _, _, _ -> },
            onRetry = {},
            onOpenForgotPassword = {},
            onOpenLogin = {}
        )
    }
}
