package com.miniairbnb.app.domain

enum class UserMode(val wireValue: String) {
    GUEST("guest"),
    HOST("host");

    val displayLabel: String
        get() = when (this) {
            GUEST -> "Guest"
            HOST -> "Host"
        }

    companion object {
        fun fromWireValue(value: String): UserMode? = entries.firstOrNull { it.wireValue == value }
    }
}

enum class UserRole(val wireValue: String) {
    USER("user"),
    ADMIN("admin");

    companion object {
        fun fromWireValue(value: String): UserRole? = entries.firstOrNull { it.wireValue == value }
    }
}

data class AuthUser(
    val id: String,
    val email: String,
    val fullName: String,
    val phone: String?,
    val avatarUrl: String?,
    val bio: String?,
    val activeMode: UserMode,
    val role: UserRole,
    val createdAt: String
)

sealed interface AuthResult<out T> {
    data class Success<out T>(val data: T) : AuthResult<T>

    data object NetworkError : AuthResult<Nothing>

    data class ApiError(
        val statusCode: Int,
        val code: String,
        val message: String,
        val fieldErrors: Map<String, String> = emptyMap()
    ) : AuthResult<Nothing>
}

object AuthFieldKey {
    const val FULL_NAME = "full_name"
    const val EMAIL = "email"
    const val PASSWORD = "password"
    const val TOKEN = "token"
    const val NEW_PASSWORD = "new_password"
    const val CONFIRM_PASSWORD = "confirm_password"
}

private const val MAX_FULL_NAME_LENGTH = 100
private const val MAX_EMAIL_LENGTH = 254
private const val MIN_PASSWORD_LENGTH = 8
private const val MAX_PASSWORD_LENGTH = 128
private const val MAX_RESET_TOKEN_LENGTH = 256

fun validateRegisterInput(fullName: String, email: String, password: String): Map<String, String> = buildMap {
    validateFullName(fullName)?.let { put(AuthFieldKey.FULL_NAME, it) }
    validateEmail(email)?.let { put(AuthFieldKey.EMAIL, it) }
    validateNewPassword(password)?.let { put(AuthFieldKey.PASSWORD, it) }
}

fun validateLoginInput(email: String, password: String): Map<String, String> = buildMap {
    validateEmail(email)?.let { put(AuthFieldKey.EMAIL, it) }
    validateLoginPassword(password)?.let { put(AuthFieldKey.PASSWORD, it) }
}

fun validateForgotPasswordInput(email: String): Map<String, String> = buildMap {
    validateEmail(email)?.let { put(AuthFieldKey.EMAIL, it) }
}

fun validateResetPasswordInput(token: String, newPassword: String, confirmPassword: String): Map<String, String> =
    buildMap {
        validateResetToken(token)?.let { put(AuthFieldKey.TOKEN, it) }
        validateNewPassword(newPassword)?.let { put(AuthFieldKey.NEW_PASSWORD, it) }
        if (confirmPassword.isEmpty()) {
            put(AuthFieldKey.CONFIRM_PASSWORD, "Please confirm your new password.")
        } else if (confirmPassword != newPassword) {
            put(AuthFieldKey.CONFIRM_PASSWORD, "Passwords do not match.")
        }
    }

fun validateFullName(rawValue: String): String? {
    val trimmed = rawValue.trim()
    return when {
        trimmed.isEmpty() -> "Full name is required."
        trimmed.length > MAX_FULL_NAME_LENGTH -> "Full name must be at most 100 characters."
        rawValue.contains('\u0000') -> "Full name contains invalid characters."
        else -> null
    }
}

fun validateEmail(rawValue: String): String? {
    val trimmed = rawValue.trim()
    return when {
        trimmed.isEmpty() -> "Email is required."
        trimmed.length > MAX_EMAIL_LENGTH -> "Email must be at most 254 characters."
        rawValue.contains('\u0000') -> "Email contains invalid characters."
        !isValidEmailFormat(trimmed) -> "Enter a valid email address."
        else -> null
    }
}

fun validateNewPassword(value: String): String? = when {
    value.length < MIN_PASSWORD_LENGTH -> "Password must be at least 8 characters."
    value.length > MAX_PASSWORD_LENGTH -> "Password must be at most 128 characters."
    value.contains('\u0000') -> "Password contains invalid characters."
    else -> null
}

fun validateLoginPassword(value: String): String? = when {
    value.isEmpty() -> "Password is required."
    value.length > MAX_PASSWORD_LENGTH -> "Password must be at most 128 characters."
    value.contains('\u0000') -> "Password contains invalid characters."
    else -> null
}

fun validateResetToken(rawValue: String): String? {
    val trimmed = rawValue.trim()
    return when {
        trimmed.isEmpty() -> "Reset code is required."
        trimmed.length > MAX_RESET_TOKEN_LENGTH -> "Reset code must be at most 256 characters."
        rawValue.contains('\u0000') -> "Reset code contains invalid characters."
        else -> null
    }
}

private fun isValidEmailFormat(email: String): Boolean {
    if (email.any { it.isWhitespace() }) {
        return false
    }

    val parts = email.split('@')
    if (parts.size != 2) {
        return false
    }

    val localPart = parts[0]
    val domainPart = parts[1]
    if (localPart.isEmpty() || domainPart.isEmpty()) {
        return false
    }

    val domainLabels = domainPart.split('.')
    if (domainLabels.size < 2 || domainLabels.any { it.isEmpty() }) {
        return false
    }

    return domainLabels.last().length >= 2
}
