package com.miniairbnb.app

import com.miniairbnb.app.data.HealthRepository
import com.miniairbnb.app.domain.HealthResult
import com.miniairbnb.app.domain.HealthStatus
import com.miniairbnb.app.domain.MailerStatus
import com.miniairbnb.app.ui.health.HealthUiState
import com.miniairbnb.app.ui.health.HealthViewModel
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class HealthViewModelTest {
    private val sampleHealth = HealthStatus(
        status = "ok",
        database = "connected",
        mailer = MailerStatus(
            isConfigured = true,
            host = "127.0.0.1",
            port = 11414
        ),
        timestamp = "2026-12-29T12:00:00.000Z"
    )

    @Test
    fun `load transitions from loading to connected when repository succeeds`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeHealthRepository(ArrayDeque(listOf(HealthResult.Success(sampleHealth))))
        val viewModel = HealthViewModel(repository = repository, dispatcher = dispatcher)

        assertEquals(HealthUiState.Loading, viewModel.uiState.value)

        viewModel.load()
        advanceUntilIdle()

        assertEquals(HealthUiState.Connected(sampleHealth), viewModel.uiState.value)
        assertEquals(1, repository.callCount)
    }

    @Test
    fun `load exposes network error and onRetry recovers to connected`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeHealthRepository(
            ArrayDeque(
                listOf(
                    HealthResult.NetworkError,
                    HealthResult.Success(sampleHealth)
                )
            )
        )
        val viewModel = HealthViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.load()
        advanceUntilIdle()

        assertEquals(
            HealthUiState.Error(isNetworkError = true),
            viewModel.uiState.value
        )

        viewModel.onRetry()
        assertEquals(HealthUiState.Loading, viewModel.uiState.value)

        advanceUntilIdle()
        assertEquals(HealthUiState.Connected(sampleHealth), viewModel.uiState.value)
        assertEquals(2, repository.callCount)
    }

    @Test
    fun `load maps api error envelope code and message`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeHealthRepository(
            ArrayDeque(
                listOf(
                    HealthResult.ApiError(
                        statusCode = 503,
                        code = "SERVICE_UNAVAILABLE",
                        message = "Database connection is unavailable."
                    )
                )
            )
        )
        val viewModel = HealthViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.load()
        advanceUntilIdle()

        assertEquals(
            HealthUiState.Error(
                isNetworkError = false,
                errorCode = "SERVICE_UNAVAILABLE",
                serverMessage = "Database connection is unavailable."
            ),
            viewModel.uiState.value
        )
    }

    private class FakeHealthRepository(
        private val responses: ArrayDeque<HealthResult>
    ) : HealthRepository {
        var callCount: Int = 0
            private set

        override suspend fun fetchHealth(): HealthResult {
            callCount += 1
            return responses.removeFirst()
        }
    }
}
