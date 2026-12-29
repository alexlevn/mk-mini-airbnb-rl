package com.miniairbnb.app.ui.health

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.HealthRepository
import com.miniairbnb.app.domain.HealthResult
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class HealthViewModel(
    private val repository: HealthRepository,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    private val _uiState = MutableStateFlow<HealthUiState>(HealthUiState.Loading)
    val uiState: StateFlow<HealthUiState> = _uiState.asStateFlow()

    private var activeLoadJob: Job? = null
    private var latestRequestId = 0L
    private var hasStartedInitialLoad = false

    fun loadIfNeeded() {
        // Avoid re-fetching and flickering Loading across configuration changes.
        if (hasStartedInitialLoad) {
            return
        }
        load()
    }

    fun load() {
        hasStartedInitialLoad = true
        // Cancel any superseded request so slower responses never overwrite newer state.
        activeLoadJob?.cancel()
        val requestId = ++latestRequestId
        _uiState.value = HealthUiState.Loading

        activeLoadJob = viewModelScope.launch(dispatcher) {
            val result = repository.fetchHealth()
            if (requestId != latestRequestId) {
                return@launch
            }

            _uiState.value = when (result) {
                is HealthResult.Success -> HealthUiState.Connected(health = result.health)
                HealthResult.NetworkError -> HealthUiState.Error(isNetworkError = true)
                is HealthResult.ApiError -> HealthUiState.Error(
                    isNetworkError = false,
                    errorCode = result.code,
                    serverMessage = result.message.takeIf { it.isNotBlank() }
                )
            }
        }
    }

    fun onRetry() {
        load()
    }

    companion object {
        fun factory(repository: HealthRepository): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                HealthViewModel(repository = repository)
            }
        }
    }
}
