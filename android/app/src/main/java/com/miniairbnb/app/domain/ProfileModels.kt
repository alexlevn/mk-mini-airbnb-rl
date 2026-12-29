package com.miniairbnb.app.domain

import java.util.Locale

object ProfileFieldKey {
    const val FULL_NAME = "full_name"
    const val PHONE = "phone"
    const val BIO = "bio"
    const val AVATAR = "avatar"
}

data class AvatarUploadPayload(
    val bytes: ByteArray,
    val filename: String,
    val mimeType: String
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) {
            return true
        }
        if (other !is AvatarUploadPayload) {
            return false
        }
        return bytes.contentEquals(other.bytes) &&
            filename == other.filename &&
            mimeType == other.mimeType
    }

    override fun hashCode(): Int {
        var result = bytes.contentHashCode()
        result = 31 * result + filename.hashCode()
        result = 31 * result + mimeType.hashCode()
        return result
    }
}

const val MAX_AVATAR_BYTES = 5 * 1024 * 1024
val ALLOWED_AVATAR_MIME_TYPES: Set<String> = setOf(
    "image/jpeg",
    "image/png",
    "image/webp"
)

private const val MAX_PHONE_LENGTH = 30
private const val MAX_BIO_LENGTH = 500

fun validateProfileInput(fullName: String, phone: String?, bio: String?): Map<String, String> = buildMap {
    validateFullName(fullName)?.let { put(ProfileFieldKey.FULL_NAME, it) }
    validatePhone(phone)?.let { put(ProfileFieldKey.PHONE, it) }
    validateBio(bio)?.let { put(ProfileFieldKey.BIO, it) }
}

fun validatePhone(rawValue: String?): String? {
    if (rawValue == null) {
        return null
    }
    if (rawValue.contains('\u0000')) {
        return "Phone contains invalid characters."
    }
    val trimmed = rawValue.trim()
    return if (trimmed.length > MAX_PHONE_LENGTH) {
        "Phone must be at most 30 characters."
    } else {
        null
    }
}

fun validateBio(rawValue: String?): String? {
    if (rawValue == null) {
        return null
    }
    if (rawValue.contains('\u0000')) {
        return "Bio contains invalid characters."
    }
    val trimmed = rawValue.trim()
    return if (trimmed.length > MAX_BIO_LENGTH) {
        "Bio must be at most 500 characters."
    } else {
        null
    }
}

fun normalizeOptionalProfileText(rawValue: String?): String? {
    val trimmed = rawValue?.trim() ?: return null
    return trimmed.ifEmpty { null }
}

fun validateAvatarUpload(bytes: ByteArray, mimeType: String): String? {
    if (bytes.isEmpty()) {
        return "Avatar image file is required."
    }
    if (bytes.size > MAX_AVATAR_BYTES) {
        return "Image file must be at most 5 MB."
    }
    val normalizedMimeType = mimeType.trim().lowercase(Locale.US)
    if (normalizedMimeType !in ALLOWED_AVATAR_MIME_TYPES) {
        return "Only JPEG, PNG, and WebP images are supported."
    }
    return null
}
