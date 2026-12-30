package com.miniairbnb.app.ui.inbox

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.domain.CONVERSATION_POLL_INTERVAL_MS
import com.miniairbnb.app.domain.ConversationResult
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.DEFAULT_CONVERSATION_NETWORK_ERROR_MESSAGE
import java.time.Instant
import java.time.OffsetDateTime
import java.time.format.DateTimeParseException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// Share ISO-8601 timestamp ordering across messaging view models without duplicating parsing rules.
internal fun compareIsoTimestampsAscending(lhs: String, rhs: String): Int {
    val lhsInstant = parseIsoTimestampOrNull(lhs)
    val rhsInstant = parseIsoTimestampOrNull(rhs)
    if (lhsInstant != null && rhsInstant != null) {
        return lhsInstant.compareTo(rhsInstant)
    }
    return lhs.compareTo(rhs)
}

private fun parseIsoTimestampOrNull(raw: String): Instant? {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) {
        return null
    }
    return try {
        Instant.parse(trimmed)
    } catch (_: DateTimeParseException) {
        try {
            OffsetDateTime.parse(trimmed).toInstant()
        } catch (_: DateTimeParseException) {
            null
        }
    }
}

class InboxViewModel(
    private val repository: ConversationRepository,
    private val pollIntervalMs: Long = CONVERSATION_POLL_INTERVAL_MS,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    init {
        require(pollIntervalMs > 0L) { "pollIntervalMs must be positive." }
    }

    private val _uiState = MutableStateFlow(InboxUiState())
    val uiState: StateFlow<InboxUiState> = _uiState.asStateFlow()

    private var loadJob: Job? = null
    private var pollJob: Job? = null
    private var latestRequestId = 0L
    private var isPolling = false

    fun resolveMediaUrl(path: String?): String? = repository.resolveMediaUrl(path)

    fun clearError() {
        val current = _uiState.value
        if (current.isLoading || current.isRefreshing) {
            return
        }
        _uiState.update { state ->
            state.copy(
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun loadInitialIfNeeded() {
        val current = _uiState.value
        if (current.hasLoaded || current.isLoading || current.isRefreshing) {
            return
        }
        fetchConversations(isRefresh = false)
    }

    fun refresh() {
        fetchConversations(isRefresh = _uiState.value.hasLoaded)
    }

    fun pollOnce() {
        val current = _uiState.value
        if (current.isLoading || current.isRefreshing || isPolling) {
            return
        }
        pollJob?.cancel()
        pollJob = viewModelScope.launch(dispatcher) {
            executePollOnce()
        }
    }

    fun retry() {
        val current = _uiState.value
        if (!current.canRetry || current.isLoading || current.isRefreshing) {
            return
        }
        fetchConversations(isRefresh = current.hasLoaded)
    }

    fun upsertConversation(summary: ConversationSummary) {
        // Invalidate older in-flight fetches so stale polling results cannot overwrite fresher updates.
        loadJob?.cancel()
        pollJob?.cancel()
        latestRequestId += 1
        _uiState.update { state ->
            val updated = buildList(state.conversations.size + 1) {
                var replaced = false
                for (existing in state.conversations) {
                    if (existing.id == summary.id) {
                        add(summary)
                        replaced = true
                    } else {
                        add(existing)
                    }
                }
                if (!replaced) {
                    add(summary)
                }
            }
            state.copy(
                conversations = sortConversations(updated),
                isLoading = false,
                isRefreshing = false
            )
        }
    }

    fun markLocallyRead(conversationId: String) {
        val current = _uiState.value
        val existing = current.conversations.firstOrNull { it.id == conversationId } ?: return
        if (existing.unreadCount <= 0) {
            return
        }

        // Invalidate older in-flight fetches so stale unread counts cannot revert local read state.
        loadJob?.cancel()
        pollJob?.cancel()
        latestRequestId += 1
        _uiState.update { state ->
            state.copy(
                conversations = state.conversations.map { item ->
                    if (item.id == conversationId) item.copy(unreadCount = 0) else item
                },
                isLoading = false,
                isRefreshing = false
            )
        }
    }

    suspend fun runPollingLoop() {
        while (currentCoroutineContext().isActive) {
            delay(pollIntervalMs)
            executePollOnce()
        }
    }

    private fun fetchConversations(isRefresh: Boolean) {
        loadJob?.cancel()
        pollJob?.cancel()
        val requestId = ++latestRequestId

        _uiState.update { state ->
            state.copy(
                isLoading = !isRefresh,
                isRefreshing = isRefresh,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        loadJob = viewModelScope.launch(dispatcher) {
            try {
                val result = repository.fetchConversations()
                if (requestId != latestRequestId) {
                    return@launch
                }
                applyFetchResult(result)
            } finally {
                if (requestId == latestRequestId) {
                    _uiState.update { state ->
                        state.copy(
                            isLoading = false,
                            isRefreshing = false
                        )
                    }
                }
            }
        }
    }

    private suspend fun executePollOnce() {
        withContext(dispatcher) {
            val current = _uiState.value
            if (current.isLoading || current.isRefreshing || isPolling) {
                return@withContext
            }

            val requestId = ++latestRequestId
            isPolling = true
            try {
                val result = repository.fetchConversations()
                if (requestId != latestRequestId) {
                    return@withContext
                }
                applyFetchResult(result)
            } finally {
                isPolling = false
            }
        }
    }

    private fun applyFetchResult(result: ConversationResult<List<ConversationSummary>>) {
        when (result) {
            is ConversationResult.Success -> {
                _uiState.update { state ->
                    state.copy(
                        conversations = sortConversations(result.data),
                        isLoading = false,
                        isRefreshing = false,
                        hasLoaded = true,
                        bannerError = null,
                        isNetworkError = false,
                        canRetry = false
                    )
                }
            }

            is ConversationResult.NetworkError -> {
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        isRefreshing = false,
                        bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                        isNetworkError = true,
                        canRetry = true
                    )
                }
            }

            ConversationResult.Unauthorized -> {
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        isRefreshing = false,
                        bannerError = UNAUTHORIZED_MESSAGE,
                        isNetworkError = false,
                        canRetry = false
                    )
                }
            }

            is ConversationResult.ApiError -> {
                val forbidden = result.isForbidden
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        isRefreshing = false,
                        bannerError = result.message.ifBlank {
                            if (forbidden) FORBIDDEN_MESSAGE else UNEXPECTED_RESPONSE_MESSAGE
                        },
                        isNetworkError = false,
                        canRetry = !forbidden
                    )
                }
            }
        }
    }

    // Match backend ordering: COALESCE(last_message_at, created_at) DESC, created_at DESC, id DESC.
    private fun sortConversations(items: List<ConversationSummary>): List<ConversationSummary> {
        val uniqueById = LinkedHashMap<String, ConversationSummary>(items.size)
        for (item in items) {
            uniqueById[item.id] = item
        }
        return uniqueById.values.sortedWith { lhs, rhs ->
            val lhsActivity = lhs.lastMessageAt ?: lhs.createdAt
            val rhsActivity = rhs.lastMessageAt ?: rhs.createdAt
            val activityOrder = compareIsoTimestampsAscending(rhsActivity, lhsActivity)
            if (activityOrder != 0) {
                return@sortedWith activityOrder
            }

            val createdOrder = compareIsoTimestampsAscending(rhs.createdAt, lhs.createdAt)
            if (createdOrder != 0) {
                return@sortedWith createdOrder
            }

            rhs.id.compareTo(lhs.id)
        }
    }

    companion object {
        const val NETWORK_ERROR_MESSAGE = DEFAULT_CONVERSATION_NETWORK_ERROR_MESSAGE
        const val UNAUTHORIZED_MESSAGE = "Your session has expired. Please sign in again."
        const val FORBIDDEN_MESSAGE = "You do not have permission to view these messages."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."

        fun factory(
            repository: ConversationRepository,
            pollIntervalMs: Long = CONVERSATION_POLL_INTERVAL_MS
        ): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                InboxViewModel(
                    repository = repository,
                    pollIntervalMs = pollIntervalMs
                )
            }
        }
    }
}
