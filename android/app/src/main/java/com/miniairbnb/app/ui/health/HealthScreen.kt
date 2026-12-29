package com.miniairbnb.app.ui.health

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.miniairbnb.app.BuildConfig
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.HealthStatus
import com.miniairbnb.app.domain.MailerStatus
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

@Composable
fun HealthScreen(uiState: HealthUiState, apiBaseUrl: String, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    Scaffold(
        modifier = modifier.fillMaxSize(),
        containerColor = MaterialTheme.colorScheme.background
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 24.dp),
            contentAlignment = Alignment.TopCenter
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 600.dp),
                verticalArrangement = Arrangement.spacedBy(20.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = stringResource(R.string.app_name),
                        style = MaterialTheme.typography.headlineMedium,
                        color = MaterialTheme.colorScheme.onBackground
                    )
                    Text(
                        text = stringResource(R.string.health_screen_subtitle),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(
                        containerColor = MaterialTheme.colorScheme.surface
                    )
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.health_card_title),
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.onSurface
                        )

                        when (uiState) {
                            HealthUiState.Loading -> LoadingSection()
                            is HealthUiState.Connected -> ConnectedSection(
                                health = uiState.health,
                                apiBaseUrl = apiBaseUrl,
                                onRetry = onRetry
                            )
                            is HealthUiState.Error -> ErrorSection(
                                error = uiState,
                                apiBaseUrl = apiBaseUrl,
                                onRetry = onRetry
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LoadingSection() {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
        Text(
            text = stringResource(R.string.health_loading_message),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun ConnectedSection(health: HealthStatus, apiBaseUrl: String, onRetry: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        StatusBadge(
            label = stringResource(R.string.health_connected_badge),
            isHealthy = true
        )

        Text(
            text = stringResource(R.string.health_connected_summary),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        val mailerText = if (health.mailer.isConfigured) {
            stringResource(R.string.health_mailer_ready, health.mailer.host, health.mailer.port)
        } else {
            stringResource(R.string.health_mailer_unconfigured, health.mailer.host, health.mailer.port)
        }

        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            HealthDetailRow(
                label = stringResource(R.string.health_label_endpoint),
                value = apiBaseUrl
            )
            HealthDetailRow(
                label = stringResource(R.string.health_label_status),
                value = health.status
            )
            HealthDetailRow(
                label = stringResource(R.string.health_label_database),
                value = health.database
            )
            HealthDetailRow(
                label = stringResource(R.string.health_label_mailer),
                value = mailerText
            )
            HealthDetailRow(
                label = stringResource(R.string.health_label_checked_at),
                value = health.timestamp
            )
        }

        Spacer(modifier = Modifier.height(4.dp))

        OutlinedButton(
            onClick = onRetry,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(text = stringResource(R.string.health_action_refresh))
        }
    }
}

@Composable
private fun ErrorSection(error: HealthUiState.Error, apiBaseUrl: String, onRetry: () -> Unit) {
    val titleRes = if (error.isNetworkError) {
        R.string.health_error_network_title
    } else {
        R.string.health_error_api_title
    }
    val message = if (error.isNetworkError) {
        stringResource(R.string.health_error_network_message)
    } else {
        error.serverMessage ?: stringResource(R.string.health_error_api_fallback_message)
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        StatusBadge(
            label = stringResource(R.string.health_error_badge),
            isHealthy = false
        )

        Text(
            text = stringResource(titleRes),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        Text(
            text = message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        if (!error.errorCode.isNullOrBlank()) {
            Text(
                text = stringResource(R.string.health_error_code_label, error.errorCode),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.error
            )
        }

        HealthDetailRow(
            label = stringResource(R.string.health_label_endpoint),
            value = apiBaseUrl
        )

        Spacer(modifier = Modifier.height(4.dp))

        Button(
            onClick = onRetry,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(text = stringResource(R.string.health_action_retry))
        }
    }
}

@Composable
private fun StatusBadge(label: String, isHealthy: Boolean) {
    val containerColor = if (isHealthy) {
        MaterialTheme.colorScheme.secondaryContainer
    } else {
        MaterialTheme.colorScheme.errorContainer
    }
    val contentColor = if (isHealthy) {
        MaterialTheme.colorScheme.onSecondaryContainer
    } else {
        MaterialTheme.colorScheme.onErrorContainer
    }

    Surface(
        shape = MaterialTheme.shapes.small,
        color = containerColor,
        contentColor = contentColor
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
        )
    }
}

@Composable
private fun HealthDetailRow(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {},
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.Top
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(0.4f)
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(0.6f)
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun HealthScreenConnectedPreview() {
    MiniAirbnbTheme {
        HealthScreen(
            uiState = HealthUiState.Connected(
                health = HealthStatus(
                    status = "ok",
                    database = "connected",
                    mailer = MailerStatus(
                        isConfigured = true,
                        host = "127.0.0.1",
                        port = 11414
                    ),
                    timestamp = "2026-12-29T12:00:00.000Z"
                )
            ),
            apiBaseUrl = BuildConfig.API_BASE_URL,
            onRetry = {}
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun HealthScreenErrorPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        HealthScreen(
            uiState = HealthUiState.Error(isNetworkError = true),
            apiBaseUrl = BuildConfig.API_BASE_URL,
            onRetry = {}
        )
    }
}
