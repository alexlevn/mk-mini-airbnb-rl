package com.miniairbnb.app.ui.auth

import com.miniairbnb.app.domain.AuthUser

enum class AuthScreenStep {
    LOGIN,
    REGISTER,
    FORGOT_PASSWORD,
    RESET_PASSWORD
}

sealed interface AuthSessionStatus {
    data object CheckingSession : AuthSessionStatus

    data class Unauthenticated(val step: AuthScreenStep = AuthScreenStep.LOGIN) : AuthSessionStatus

    data class Authenticated(val user: AuthUser) : AuthSessionStatus

    data class SessionError(
        val message: String,
        val isNetworkError: Boolean
    ) : AuthSessionStatus
}

data class AuthUiState(
    val sessionStatus: AuthSessionStatus = AuthSessionStatus.CheckingSession,
    val isSubmitting: Boolean = false,
    val fieldErrors: Map<String, String> = emptyMap(),
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val infoMessage: String? = null,
    val canRetry: Boolean = false
)
