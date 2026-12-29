package com.miniairbnb.app.ui.profile

import com.miniairbnb.app.domain.AuthUser

data class ProfileUiState(
    val user: AuthUser,
    val resolvedAvatarUrl: String? = null,
    val isRefreshing: Boolean = false,
    val isSavingProfile: Boolean = false,
    val isUploadingAvatar: Boolean = false,
    val isSwitchingMode: Boolean = false,
    val fieldErrors: Map<String, String> = emptyMap(),
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false,
    val infoMessage: String? = null
) {
    val isMutating: Boolean
        get() = isSavingProfile || isUploadingAvatar || isSwitchingMode
}
