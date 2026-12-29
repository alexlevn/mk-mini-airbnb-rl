package com.miniairbnb.app.ui.health

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.miniairbnb.app.data.HealthRepository

@Composable
fun HealthRoute(repository: HealthRepository, apiBaseUrl: String, modifier: Modifier = Modifier) {
    val viewModel: HealthViewModel = viewModel(factory = HealthViewModel.factory(repository))
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) {
        viewModel.loadIfNeeded()
    }

    HealthScreen(
        uiState = uiState,
        apiBaseUrl = apiBaseUrl,
        onRetry = viewModel::onRetry,
        modifier = modifier
    )
}
