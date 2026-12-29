package com.miniairbnb.app.ui.health

import com.miniairbnb.app.domain.HealthStatus

sealed interface HealthUiState {
    data object Loading : HealthUiState

    data class Connected(val health: HealthStatus) : HealthUiState

    data class Error(
        val isNetworkError: Boolean,
        val errorCode: String? = null,
        val serverMessage: String? = null
    ) : HealthUiState
}
