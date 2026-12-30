package com.miniairbnb.app.ui.inbox

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.domain.CONVERSATION_POLL_INTERVAL_MS
import com.miniairbnb.app.domain.ConversationDetail
import com.miniairbnb.app.domain.ConversationMessage
import com.miniairbnb.app.domain.ConversationResult
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.DEFAULT_CONVERSATION_NETWORK_ERROR_MESSAGE
import com.miniairbnb.app.domain.MessageBodyValidationResult
import com.miniairbnb.app.domain.validateMessageBody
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

class ChatViewModel(
    private val conversationId: String,
    private val currentUserId: String,
    private val repository: ConversationRepository,
    initialConversation: ConversationSummary? = null,
    private val pollIntervalMs: Long = CONVERSATION_POLL_INTERVAL_MS,
    private val onConversationUpdated: ((ConversationSummary) -> Unit)? = null,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    init {
        require(pollIntervalMs > 0L) { "pollIntervalMs must be positive." }
    }

    private sealed interface RetryAction {
        data object LoadDetail : RetryAction

        data object SendMessage : RetryAction
    }

    // Discard mismatched initial snapshots and keep hasLoaded = false so messages still load on open.
    private val matchingInitialConversation: ConversationSummary? =
        initialConversation?.takeIf { it.id == conversationId }

    private val _uiState = MutableStateFlow(
        ChatUiState(
            conversationId = conversationId,
            conversation = matchingInitialConversation
        )
    )
    val uiState: StateFlow<ChatUiState> = _uiState.asStateFlow()

    private var loadJob: Job? = null
    private var pollJob: Job? = null
    private var sendJob: Job? = null
    private var latestRequestId = 0L
    private var isPolling = false
    private var isMarkingRead = false
    private var lastRetryAction: RetryAction? = null

    fun resolveMediaUrl(path: String?): String? = repository.resolveMediaUrl(path)

    fun clearError() {
        val current = _uiState.value
        if (
            current.isLoading ||
            current.isRefreshing ||
            current.isSending ||
            current.isForbidden ||
            current.isNotFound
        ) {
            return
        }
        lastRetryAction = null
        _uiState.update { state ->
            state.copy(
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    fun onDraftBodyChanged(value: String) {
        if (_uiState.value.isSending) {
            return
        }
        _uiState.update { state ->
            state.copy(
                draftBody = value,
                validationError = if (value != state.draftBody) null else state.validationError
            )
        }
    }

    fun loadInitialIfNeeded() {
        val current = _uiState.value
        if (
            current.hasLoaded ||
            current.isLoading ||
            current.isRefreshing ||
            current.isSending ||
            current.isForbidden ||
            current.isNotFound
        ) {
            return
        }
        fetchDetail(isRefresh = false)
    }

    fun refresh() {
        val current = _uiState.value
        if (current.isSending) {
            return
        }
        fetchDetail(isRefresh = current.hasLoaded)
    }

    fun pollOnce() {
        val current = _uiState.value
        if (
            current.isLoading ||
            current.isRefreshing ||
            current.isSending ||
            current.isForbidden ||
            current.isNotFound ||
            isPolling
        ) {
            return
        }
        pollJob?.cancel()
        pollJob = viewModelScope.launch(dispatcher) {
            executePollOnce()
        }
    }

    fun sendMessage() {
        val current = _uiState.value
        if (current.isSending || current.isForbidden || current.isNotFound) {
            return
        }

        val validatedBody = when (val validation = validateMessageBody(current.draftBody)) {
            is MessageBodyValidationResult.Valid -> validation.trimmedBody
            is MessageBodyValidationResult.Invalid -> {
                lastRetryAction = null
                _uiState.update { state ->
                    state.copy(
                        validationError = validation.message,
                        bannerError = null,
                        isNetworkError = false,
                        canRetry = false
                    )
                }
                return
            }
        }

        // Invalidate earlier in-flight fetches so stale polling cannot overwrite send progress or results.
        loadJob?.cancel()
        pollJob?.cancel()
        latestRequestId += 1
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                isRefreshing = false,
                isSending = true,
                validationError = null,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        sendJob = viewModelScope.launch(dispatcher) {
            try {
                when (
                    val result = repository.sendMessage(
                        conversationId = conversationId,
                        body = validatedBody
                    )
                ) {
                    is ConversationResult.Success -> {
                        latestRequestId += 1
                        val updatedConversation = result.data.conversation
                        _uiState.update { state ->
                            state.copy(
                                conversation = updatedConversation,
                                messages = mergeMessages(state.messages, listOf(result.data.message)),
                                draftBody = "",
                                validationError = null,
                                hasLoaded = true,
                                bannerError = null,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                        onConversationUpdated?.invoke(updatedConversation)
                    }

                    is ConversationResult.NetworkError -> {
                        lastRetryAction = RetryAction.SendMessage
                        _uiState.update { state ->
                            state.copy(
                                bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                                isNetworkError = true,
                                canRetry = true
                            )
                        }
                    }

                    ConversationResult.Unauthorized -> {
                        lastRetryAction = null
                        _uiState.update { state ->
                            state.copy(
                                bannerError = UNAUTHORIZED_MESSAGE,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    is ConversationResult.ApiError -> {
                        applySendApiError(result)
                    }
                }
            } finally {
                _uiState.update { state ->
                    state.copy(isSending = false)
                }
            }
        }
    }

    fun retry() {
        val current = _uiState.value
        if (
            !current.canRetry ||
            current.isLoading ||
            current.isRefreshing ||
            current.isSending ||
            current.isForbidden ||
            current.isNotFound
        ) {
            return
        }

        when (lastRetryAction) {
            RetryAction.LoadDetail -> fetchDetail(isRefresh = current.hasLoaded)
            RetryAction.SendMessage -> sendMessage()
            null -> return
        }
    }

    suspend fun runPollingLoop() {
        while (currentCoroutineContext().isActive && !isTerminalAccessError()) {
            delay(pollIntervalMs)
            if (isTerminalAccessError()) {
                return
            }
            if (_uiState.value.isSending) {
                continue
            }
            executePollOnce()
        }
    }

    private fun isTerminalAccessError(): Boolean {
        val current = _uiState.value
        return current.isForbidden || current.isNotFound
    }

    private fun fetchDetail(isRefresh: Boolean) {
        loadJob?.cancel()
        pollJob?.cancel()
        val requestId = ++latestRequestId
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = !isRefresh,
                isRefreshing = isRefresh,
                isForbidden = false,
                isNotFound = false,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        loadJob = viewModelScope.launch(dispatcher) {
            try {
                val result = repository.fetchConversationDetail(conversationId = conversationId)
                if (requestId != latestRequestId) {
                    return@launch
                }
                handleDetailResult(result = result, isBackgroundPoll = false)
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
            if (
                current.isLoading ||
                current.isRefreshing ||
                current.isSending ||
                current.isForbidden ||
                current.isNotFound ||
                isPolling
            ) {
                return@withContext
            }

            val requestId = ++latestRequestId
            isPolling = true
            try {
                val result = repository.fetchConversationDetail(conversationId = conversationId)
                if (requestId != latestRequestId) {
                    return@withContext
                }
                handleDetailResult(result = result, isBackgroundPoll = true)
            } finally {
                isPolling = false
            }
        }
    }

    private suspend fun handleDetailResult(result: ConversationResult<ConversationDetail>, isBackgroundPoll: Boolean) {
        when (result) {
            is ConversationResult.Success -> {
                val detail = result.data
                val previousConversation = _uiState.value.conversation
                val sortedMessages = mergeMessages(emptyList(), detail.messages)
                val preservePendingSendRetry = isBackgroundPoll && lastRetryAction == RetryAction.SendMessage

                if (!preservePendingSendRetry) {
                    lastRetryAction = null
                }

                _uiState.update { state ->
                    state.copy(
                        conversation = detail.conversation,
                        messages = sortedMessages,
                        isLoading = false,
                        isRefreshing = false,
                        hasLoaded = true,
                        isForbidden = false,
                        isNotFound = false,
                        bannerError = if (preservePendingSendRetry) state.bannerError else null,
                        isNetworkError = if (preservePendingSendRetry) state.isNetworkError else false,
                        canRetry = if (preservePendingSendRetry) state.canRetry else false
                    )
                }

                val hasUnreadFromCounterpart = detail.conversation.unreadCount > 0 ||
                    sortedMessages.any { it.senderId != currentUserId && it.readAt == null }

                if (hasUnreadFromCounterpart) {
                    val markedRead = markReadIfNeeded()
                    if (!markedRead && detail.conversation != previousConversation && !isTerminalAccessError()) {
                        onConversationUpdated?.invoke(detail.conversation)
                    }
                } else if (detail.conversation != previousConversation) {
                    onConversationUpdated?.invoke(detail.conversation)
                }
            }

            is ConversationResult.NetworkError -> {
                if (!isBackgroundPoll || lastRetryAction != RetryAction.SendMessage) {
                    lastRetryAction = RetryAction.LoadDetail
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
            }

            ConversationResult.Unauthorized -> {
                if (!isBackgroundPoll || lastRetryAction != RetryAction.SendMessage) {
                    lastRetryAction = null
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
            }

            is ConversationResult.ApiError -> {
                applyLoadApiError(error = result, isBackgroundPoll = isBackgroundPoll)
            }
        }
    }

    private suspend fun markReadIfNeeded(): Boolean {
        if (isMarkingRead || isTerminalAccessError()) {
            return false
        }

        isMarkingRead = true
        try {
            return when (val result = repository.markConversationRead(conversationId = conversationId)) {
                is ConversationResult.Success -> {
                    val readAt = result.data.readAt
                    var updatedConversation: ConversationSummary? = null
                    _uiState.update { state ->
                        val updatedMessages = state.messages.map { message ->
                            val arrivedBeforeRead =
                                compareIsoTimestampsAscending(message.createdAt, readAt) <= 0
                            if (message.senderId != currentUserId && message.readAt == null && arrivedBeforeRead) {
                                message.copy(readAt = readAt)
                            } else {
                                message
                            }
                        }
                        val remainingUnreadCount = updatedMessages.count {
                            it.senderId != currentUserId && it.readAt == null
                        }
                        val nextConversation = state.conversation?.copy(unreadCount = remainingUnreadCount)
                        updatedConversation = nextConversation
                        state.copy(
                            conversation = nextConversation,
                            messages = updatedMessages
                        )
                    }
                    updatedConversation?.let { onConversationUpdated?.invoke(it) }
                    true
                }

                is ConversationResult.ApiError -> {
                    if (result.isForbidden) {
                        applyTerminalAccessError(
                            isForbidden = true,
                            message = result.message.ifBlank { FORBIDDEN_MESSAGE }
                        )
                    } else if (result.isNotFound) {
                        applyTerminalAccessError(
                            isForbidden = false,
                            message = result.message.ifBlank { NOT_FOUND_MESSAGE }
                        )
                    }
                    // Keep loaded messages visible on transient errors; the next poll or refresh retries read sync.
                    false
                }

                ConversationResult.Unauthorized,
                is ConversationResult.NetworkError -> false
            }
        } finally {
            isMarkingRead = false
        }
    }

    private fun applyLoadApiError(error: ConversationResult.ApiError, isBackgroundPoll: Boolean) {
        if (error.isForbidden) {
            applyTerminalAccessError(
                isForbidden = true,
                message = error.message.ifBlank { FORBIDDEN_MESSAGE }
            )
            return
        }
        if (error.isNotFound) {
            applyTerminalAccessError(
                isForbidden = false,
                message = error.message.ifBlank { NOT_FOUND_MESSAGE }
            )
            return
        }

        if (!isBackgroundPoll || lastRetryAction != RetryAction.SendMessage) {
            val retryable = error.statusCode !in HTTP_CLIENT_ERROR_RANGE
            lastRetryAction = if (retryable) RetryAction.LoadDetail else null
            _uiState.update { state ->
                state.copy(
                    isLoading = false,
                    isRefreshing = false,
                    bannerError = error.message.ifBlank {
                        if (retryable) UNEXPECTED_RESPONSE_MESSAGE else UNEXPECTED_CLIENT_ERROR_MESSAGE
                    },
                    isNetworkError = false,
                    canRetry = retryable
                )
            }
        }
    }

    private fun applySendApiError(error: ConversationResult.ApiError) {
        if (error.isForbidden) {
            applyTerminalAccessError(
                isForbidden = true,
                message = error.message.ifBlank { FORBIDDEN_MESSAGE }
            )
            return
        }
        if (error.isNotFound) {
            applyTerminalAccessError(
                isForbidden = false,
                message = error.message.ifBlank { NOT_FOUND_MESSAGE }
            )
            return
        }

        val bodyFieldError = error.fieldErrors["body"]?.trim()?.takeIf { it.isNotEmpty() }
        if (bodyFieldError != null) {
            lastRetryAction = null
            _uiState.update { state ->
                state.copy(
                    validationError = bodyFieldError,
                    bannerError = null,
                    isNetworkError = false,
                    canRetry = false
                )
            }
            return
        }

        val retryable = error.statusCode !in HTTP_CLIENT_ERROR_RANGE
        lastRetryAction = if (retryable) RetryAction.SendMessage else null
        _uiState.update { state ->
            state.copy(
                bannerError = error.message.ifBlank {
                    if (retryable) UNEXPECTED_RESPONSE_MESSAGE else SEND_CLIENT_ERROR_MESSAGE
                },
                isNetworkError = false,
                canRetry = retryable
            )
        }
    }

    private fun applyTerminalAccessError(isForbidden: Boolean, message: String) {
        lastRetryAction = null
        _uiState.update { state ->
            state.copy(
                conversation = null,
                messages = emptyList(),
                isLoading = false,
                isRefreshing = false,
                isForbidden = isForbidden,
                isNotFound = !isForbidden,
                bannerError = message,
                isNetworkError = false,
                canRetry = false
            )
        }
    }

    // Match backend chronological ordering: created_at ASC, id ASC.
    private fun mergeMessages(
        existing: List<ConversationMessage>,
        incoming: List<ConversationMessage>
    ): List<ConversationMessage> {
        val byId = LinkedHashMap<String, ConversationMessage>(existing.size + incoming.size)
        for (message in existing) {
            byId[message.id] = message
        }
        for (message in incoming) {
            byId[message.id] = message
        }
        return byId.values.sortedWith { lhs, rhs ->
            val createdOrder = compareIsoTimestampsAscending(lhs.createdAt, rhs.createdAt)
            if (createdOrder != 0) {
                createdOrder
            } else {
                lhs.id.compareTo(rhs.id)
            }
        }
    }

    companion object {
        private val HTTP_CLIENT_ERROR_RANGE = 400..499

        const val NETWORK_ERROR_MESSAGE = DEFAULT_CONVERSATION_NETWORK_ERROR_MESSAGE
        const val UNAUTHORIZED_MESSAGE = "Your session has expired. Please sign in again."
        const val FORBIDDEN_MESSAGE = "You do not have permission to view this conversation."
        const val NOT_FOUND_MESSAGE = "This conversation could not be found."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "Unable to load this conversation. Please check the link and try again."
        const val SEND_CLIENT_ERROR_MESSAGE =
            "Unable to send this message. Please review and try again."

        fun factory(
            conversationId: String,
            currentUserId: String,
            repository: ConversationRepository,
            initialConversation: ConversationSummary? = null,
            pollIntervalMs: Long = CONVERSATION_POLL_INTERVAL_MS,
            onConversationUpdated: ((ConversationSummary) -> Unit)? = null
        ): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                ChatViewModel(
                    conversationId = conversationId,
                    currentUserId = currentUserId,
                    repository = repository,
                    initialConversation = initialConversation,
                    pollIntervalMs = pollIntervalMs,
                    onConversationUpdated = onConversationUpdated
                )
            }
        }
    }
}
