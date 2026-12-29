package com.miniairbnb.app

import com.miniairbnb.app.data.HealthApi
import com.miniairbnb.app.data.HealthRepository
import com.miniairbnb.app.data.HealthResponseDto
import com.miniairbnb.app.data.MailerStatusDto
import com.miniairbnb.app.data.RemoteHealthRepository
import com.miniairbnb.app.domain.HealthResult
import com.miniairbnb.app.domain.HealthStatus
import com.miniairbnb.app.domain.MailerStatus
import com.miniairbnb.app.ui.health.HealthUiState
import com.miniairbnb.app.ui.health.HealthViewModel
import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Test
import retrofit2.Response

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

    private val json = Json { ignoreUnknownKeys = true }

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
    fun `loadIfNeeded does not refetch after initial load`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeHealthRepository(ArrayDeque(listOf(HealthResult.Success(sampleHealth))))
        val viewModel = HealthViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.loadIfNeeded()
        advanceUntilIdle()
        viewModel.loadIfNeeded()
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
    fun `onRetry cancels superseded slow request so stale failure cannot overwrite newer success`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val firstResponse = CompletableDeferred<HealthResult>()
        val secondResponse = CompletableDeferred<HealthResult>()
        val repository = DeferredHealthRepository(ArrayDeque(listOf(firstResponse, secondResponse)))
        val viewModel = HealthViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.load()
        runCurrent()
        viewModel.onRetry()
        runCurrent()
        secondResponse.complete(HealthResult.Success(sampleHealth))
        firstResponse.complete(HealthResult.NetworkError)
        advanceUntilIdle()

        assertEquals(HealthUiState.Connected(sampleHealth), viewModel.uiState.value)
    }

    @Test
    fun `remote repository parses 200 health payload, 503 error envelope, and IOException`() = runTest {
        val okRepo = RemoteHealthRepository(
            api = FakeHealthApi {
                Response.success(
                    HealthResponseDto(
                        status = "ok",
                        database = "connected",
                        mailer = MailerStatusDto(
                            configured = true,
                            host = "127.0.0.1",
                            port = 11414
                        ),
                        timestamp = "2026-12-29T12:00:00.000Z"
                    )
                )
            },
            json = json
        )
        assertEquals(HealthResult.Success(sampleHealth), okRepo.fetchHealth())

        val errorEnvelopeRepo = RemoteHealthRepository(
            api = FakeHealthApi {
                val body = """
                    {"error":{"code":"SERVICE_UNAVAILABLE","message":"Database connection is unavailable."}}
                """.trimIndent()
                Response.error(503, body.toResponseBody("application/json".toMediaType()))
            },
            json = json
        )
        assertEquals(
            HealthResult.ApiError(
                statusCode = 503,
                code = "SERVICE_UNAVAILABLE",
                message = "Database connection is unavailable."
            ),
            errorEnvelopeRepo.fetchHealth()
        )

        val offlineRepo = RemoteHealthRepository(
            api = FakeHealthApi { throw IOException("Connection refused") },
            json = json
        )
        assertEquals(HealthResult.NetworkError, offlineRepo.fetchHealth())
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

    private class DeferredHealthRepository(
        private val responses: ArrayDeque<CompletableDeferred<HealthResult>>
    ) : HealthRepository {
        override suspend fun fetchHealth(): HealthResult = responses.removeFirst().await()
    }

    private class FakeHealthApi(
        private val handler: suspend () -> Response<HealthResponseDto>
    ) : HealthApi {
        override suspend fun getHealth(): Response<HealthResponseDto> = handler()
    }
}
