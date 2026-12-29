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
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.AuthFieldKey
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

@Composable
fun RegisterScreen(
    uiState: AuthUiState,
    onFieldChange: (String) -> Unit,
    onSubmit: (fullName: String, email: String, password: String) -> Unit,
    onRetry: () -> Unit,
    onOpenLogin: () -> Unit,
    onOpenHealthStatus: () -> Unit,
    modifier: Modifier = Modifier
) {
    var fullName by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    // Keep password out of saved instance state Bundles.
    var password by remember { mutableStateOf("") }
    val focusManager = LocalFocusManager.current

    val submitForm = {
        if (!uiState.isSubmitting) {
            focusManager.clearFocus()
            onSubmit(fullName, email, password)
        }
    }

    AuthScreenScaffold(
        title = stringResource(R.string.register_title),
        subtitle = stringResource(R.string.register_subtitle),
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
                value = fullName,
                onValueChange = { updated ->
                    fullName = updated
                    onFieldChange(AuthFieldKey.FULL_NAME)
                },
                label = stringResource(R.string.auth_label_full_name),
                placeholder = stringResource(R.string.auth_placeholder_full_name),
                isSubmitting = uiState.isSubmitting,
                errorMessage = uiState.fieldErrors[AuthFieldKey.FULL_NAME],
                keyboardType = KeyboardType.Text,
                capitalization = KeyboardCapitalization.Words,
                imeAction = ImeAction.Next,
                onImeAction = { focusManager.moveFocus(FocusDirection.Down) }
            )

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
                placeholder = stringResource(R.string.register_placeholder_password),
                isSubmitting = uiState.isSubmitting,
                helperText = stringResource(R.string.auth_helper_password),
                errorMessage = uiState.fieldErrors[AuthFieldKey.PASSWORD],
                imeAction = ImeAction.Done,
                onImeAction = submitForm
            )

            AuthPrimaryButton(
                text = stringResource(R.string.register_action_submit),
                loadingText = stringResource(R.string.register_action_submitting),
                isLoading = uiState.isSubmitting,
                onClick = submitForm
            )

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                AuthLinkButton(
                    text = stringResource(R.string.register_link_login),
                    enabled = !uiState.isSubmitting,
                    onClick = onOpenLogin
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
private fun RegisterScreenPreview() {
    MiniAirbnbTheme {
        RegisterScreen(
            uiState = AuthUiState(
                sessionStatus = AuthSessionStatus.Unauthenticated(AuthScreenStep.REGISTER)
            ),
            onFieldChange = {},
            onSubmit = { _, _, _ -> },
            onRetry = {},
            onOpenLogin = {},
            onOpenHealthStatus = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun RegisterScreenErrorPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        RegisterScreen(
            uiState = AuthUiState(
                sessionStatus = AuthSessionStatus.Unauthenticated(AuthScreenStep.REGISTER),
                fieldErrors = mapOf(
                    AuthFieldKey.EMAIL to "An account with this email already exists.",
                    AuthFieldKey.PASSWORD to "Password must be at least 8 characters."
                )
            ),
            onFieldChange = {},
            onSubmit = { _, _, _ -> },
            onRetry = {},
            onOpenLogin = {},
            onOpenHealthStatus = {}
        )
    }
}
