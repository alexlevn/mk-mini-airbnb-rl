package com.miniairbnb.app.ui.notifications

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.miniairbnb.app.data.NotificationRepository
import com.miniairbnb.app.domain.DEFAULT_NOTIFICATIONS_LIMIT
import com.miniairbnb.app.domain.DEFAULT_NOTIFICATION_NETWORK_ERROR_MESSAGE
import com.miniairbnb.app.domain.NOTIFICATION_POLL_INTERVAL_MS
import com.miniairbnb.app.domain.NotificationItem
import com.miniairbnb.app.domain.NotificationNavigationTarget
import com.miniairbnb.app.domain.NotificationResult
import com.miniairbnb.app.domain.NotificationsPage
import com.miniairbnb.app.domain.resolveNotificationNavigationTarget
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

class NotificationsViewModel(
    private val repository: NotificationRepository,
    private val pollIntervalMs: Long = NOTIFICATION_POLL_INTERVAL_MS,
    private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate
) : ViewModel() {
    init {
        require(pollIntervalMs > 0L) { "pollIntervalMs must be positive." }
    }

    private sealed interface RetryAction {
        data object LoadList : RetryAction

        data class MarkRead(val notificationId: String) : RetryAction

        data object MarkAllRead : RetryAction
    }

    private val _uiState = MutableStateFlow(NotificationsUiState())
    val uiState: StateFlow<NotificationsUiState> = _uiState.asStateFlow()

    private var loadJob: Job? = null
    private var pollListJob: Job? = null
    private var unreadCountJob: Job? = null
    private var unreadPollJob: Job? = null
    private var latestListRequestId = 0L
    private var latestForegroundLoadId = 0L
    private var latestCountRequestId = 0L
    private var isListPolling = false
    private var isCountPolling = false
    private var lastRetryAction: RetryAction? = null
    private val openingNotificationIds = mutableSetOf<String>()

    fun selectFilter(filter: NotificationsFilter) {
        if (_uiState.value.selectedFilter == filter) {
            return
        }
        _uiState.update { state ->
            state.copy(selectedFilter = filter)
        }
    }

    fun clearError() {
        val current = _uiState.value
        if (
            current.isLoading ||
            current.isRefreshing ||
            current.isMarkingAllRead ||
            current.markingReadIds.isNotEmpty()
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

    fun loadInitialIfNeeded() {
        val current = _uiState.value
        if (
            current.hasLoaded ||
            current.isLoading ||
            current.isRefreshing ||
            current.isMarkingAllRead ||
            current.markingReadIds.isNotEmpty()
        ) {
            return
        }
        fetchNotifications(isRefresh = false)
    }

    fun refresh() {
        val current = _uiState.value
        if (current.isMarkingAllRead || current.markingReadIds.isNotEmpty()) {
            return
        }
        fetchNotifications(isRefresh = current.hasLoaded)
    }

    fun pollListOnce() {
        val current = _uiState.value
        if (
            current.isUnauthorized ||
            current.isLoading ||
            current.isRefreshing ||
            isListPolling ||
            current.isMarkingAllRead ||
            current.markingReadIds.isNotEmpty()
        ) {
            return
        }
        pollListJob?.cancel()
        pollListJob = viewModelScope.launch(dispatcher) {
            executePollListOnce()
        }
    }

    fun refreshUnreadCount() {
        unreadCountJob?.cancel()
        unreadPollJob?.cancel()
        val requestId = ++latestCountRequestId
        _uiState.update { state ->
            if (state.isUnauthorized) state.copy(isUnauthorized = false) else state
        }

        unreadCountJob = viewModelScope.launch(dispatcher) {
            val result = repository.fetchUnreadCount()
            if (requestId != latestCountRequestId) {
                return@launch
            }
            applyUnreadCountResult(result)
        }
    }

    fun pollUnreadCountOnce() {
        val current = _uiState.value
        if (
            current.isUnauthorized ||
            isCountPolling ||
            current.isLoading ||
            current.isRefreshing ||
            current.isMarkingAllRead ||
            current.markingReadIds.isNotEmpty()
        ) {
            return
        }
        unreadPollJob?.cancel()
        unreadPollJob = viewModelScope.launch(dispatcher) {
            executePollUnreadCountOnce()
        }
    }

    fun markAsRead(notificationId: String) {
        val current = _uiState.value
        if (notificationId in current.markingReadIds || current.isMarkingAllRead) {
            return
        }
        viewModelScope.launch(dispatcher) {
            executeMarkAsRead(notificationId)
        }
    }

    suspend fun openNotification(item: NotificationItem): NotificationNavigationTarget = withContext(dispatcher) {
        val currentItem = _uiState.value.notifications.firstOrNull { it.id == item.id } ?: item
        if (!currentItem.isUnread) {
            return@withContext resolveNotificationNavigationTarget(currentItem)
        }
        val updated = executeMarkAsRead(currentItem.id)
        // Navigate even if mark-read hits a transient error so tapping an alert never stalls.
        resolveNotificationNavigationTarget(updated ?: currentItem)
    }

    fun openNotification(item: NotificationItem, onTargetResolved: (NotificationNavigationTarget) -> Unit) {
        val currentItem = _uiState.value.notifications.firstOrNull { it.id == item.id } ?: item
        if (!currentItem.isUnread) {
            onTargetResolved(resolveNotificationNavigationTarget(currentItem))
            return
        }
        if (
            currentItem.id in openingNotificationIds ||
            currentItem.id in _uiState.value.markingReadIds
        ) {
            return
        }

        openingNotificationIds.add(currentItem.id)
        viewModelScope.launch(dispatcher) {
            try {
                val target = openNotification(currentItem)
                onTargetResolved(target)
            } finally {
                openingNotificationIds.remove(currentItem.id)
            }
        }
    }

    fun markAllAsRead() {
        val current = _uiState.value
        if (
            current.isMarkingAllRead ||
            current.markingReadIds.isNotEmpty() ||
            (!current.hasUnread && current.notifications.none { it.isUnread })
        ) {
            return
        }

        // Invalidate older in-flight fetches so stale unread payloads cannot overwrite this mutation.
        cancelPendingFetches()
        latestListRequestId += 1
        latestCountRequestId += 1
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                isRefreshing = false,
                isMarkingAllRead = true,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        viewModelScope.launch(dispatcher) {
            try {
                when (val result = repository.markAllNotificationsRead()) {
                    is NotificationResult.Success -> {
                        latestListRequestId += 1
                        latestCountRequestId += 1
                        lastRetryAction = null
                        val readAt = result.data.readAt
                        val nextUnreadCount = maxOf(0, result.data.unreadCount)
                        _uiState.update { state ->
                            val updatedItems = state.notifications.map { item ->
                                if (item.isUnread) item.copy(readAt = readAt) else item
                            }
                            state.copy(
                                notifications = updatedItems,
                                unreadCount = nextUnreadCount,
                                isMarkingAllRead = false,
                                isUnauthorized = false,
                                bannerError = null,
                                isNetworkError = false,
                                canRetry = false
                            )
                        }
                    }

                    NotificationResult.Unauthorized,
                    is NotificationResult.ApiError,
                    is NotificationResult.NetworkError -> {
                        applyNotificationsError(
                            result = result,
                            retryAction = RetryAction.MarkAllRead,
                            isBackgroundPoll = false
                        )
                    }
                }
            } finally {
                _uiState.update { state ->
                    if (state.isMarkingAllRead) state.copy(isMarkingAllRead = false) else state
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
            current.isMarkingAllRead ||
            current.markingReadIds.isNotEmpty()
        ) {
            return
        }

        when (val action = lastRetryAction) {
            RetryAction.LoadList -> fetchNotifications(isRefresh = current.hasLoaded)
            is RetryAction.MarkRead -> markAsRead(action.notificationId)
            RetryAction.MarkAllRead -> markAllAsRead()
            null -> return
        }
    }

    suspend fun runUnreadPollingLoop() {
        while (currentCoroutineContext().isActive && !_uiState.value.isUnauthorized) {
            delay(pollIntervalMs)
            if (!currentCoroutineContext().isActive || _uiState.value.isUnauthorized) {
                return
            }
            executePollUnreadCountOnce()
        }
    }

    suspend fun runListPollingLoop() {
        while (currentCoroutineContext().isActive && !_uiState.value.isUnauthorized) {
            delay(pollIntervalMs)
            if (!currentCoroutineContext().isActive || _uiState.value.isUnauthorized) {
                return
            }
            executePollListOnce()
        }
    }

    private fun fetchNotifications(isRefresh: Boolean) {
        loadJob?.cancel()
        pollListJob?.cancel()
        val requestId = ++latestListRequestId
        val foregroundLoadId = ++latestForegroundLoadId
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = !isRefresh,
                isRefreshing = isRefresh,
                isUnauthorized = false,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        loadJob = viewModelScope.launch(dispatcher) {
            try {
                val result = repository.fetchNotifications(
                    unreadOnly = false,
                    limit = DEFAULT_NOTIFICATIONS_LIMIT
                )
                if (requestId != latestListRequestId) {
                    return@launch
                }
                applyListFetchResult(result = result, isBackgroundPoll = false)
            } finally {
                if (foregroundLoadId == latestForegroundLoadId) {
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

    private suspend fun executePollListOnce() {
        withContext(dispatcher) {
            val current = _uiState.value
            if (
                current.isUnauthorized ||
                current.isLoading ||
                current.isRefreshing ||
                isListPolling ||
                current.isMarkingAllRead ||
                current.markingReadIds.isNotEmpty()
            ) {
                return@withContext
            }

            val requestId = ++latestListRequestId
            isListPolling = true
            try {
                val result = repository.fetchNotifications(
                    unreadOnly = false,
                    limit = DEFAULT_NOTIFICATIONS_LIMIT
                )
                if (requestId != latestListRequestId) {
                    return@withContext
                }
                applyListFetchResult(result = result, isBackgroundPoll = true)
            } finally {
                isListPolling = false
            }
        }
    }

    private suspend fun executePollUnreadCountOnce() {
        withContext(dispatcher) {
            val current = _uiState.value
            if (
                current.isUnauthorized ||
                isCountPolling ||
                current.isLoading ||
                current.isRefreshing ||
                current.isMarkingAllRead ||
                current.markingReadIds.isNotEmpty()
            ) {
                return@withContext
            }

            val requestId = ++latestCountRequestId
            isCountPolling = true
            try {
                val result = repository.fetchUnreadCount()
                if (requestId != latestCountRequestId) {
                    return@withContext
                }
                applyUnreadCountResult(result)
            } finally {
                isCountPolling = false
            }
        }
    }

    private suspend fun executeMarkAsRead(notificationId: String): NotificationItem? {
        val current = _uiState.value
        if (notificationId in current.markingReadIds || current.isMarkingAllRead) {
            return current.notifications.firstOrNull { it.id == notificationId }
        }

        // Invalidate older in-flight polls so stale unread payloads cannot overwrite this mutation.
        cancelPendingFetches()
        latestListRequestId += 1
        latestCountRequestId += 1
        val countRequestId = latestCountRequestId
        lastRetryAction = null

        _uiState.update { state ->
            state.copy(
                isLoading = false,
                isRefreshing = false,
                markingReadIds = state.markingReadIds + notificationId,
                bannerError = null,
                isNetworkError = false,
                canRetry = false
            )
        }

        try {
            return when (val result = repository.markNotificationRead(notificationId)) {
                is NotificationResult.Success -> {
                    latestListRequestId += 1
                    val updatedNotification = result.data.notification
                    val normalizedCount = maxOf(0, result.data.unreadCount)
                    val isLatestCountCall = latestCountRequestId == countRequestId
                    if (isLatestCountCall) {
                        // Advance the count token only when no newer count call superseded this one.
                        latestCountRequestId += 1
                    }
                    lastRetryAction = null

                    _uiState.update { state ->
                        val updatedItems = state.notifications.map { existing ->
                            if (existing.id == updatedNotification.id) updatedNotification else existing
                        }
                        // Prevent an earlier mark-read response arriving late from raising unreadCount.
                        val nextUnreadCount = if (isLatestCountCall) {
                            normalizedCount
                        } else {
                            minOf(state.unreadCount, normalizedCount)
                        }
                        state.copy(
                            notifications = updatedItems,
                            unreadCount = nextUnreadCount,
                            isUnauthorized = false,
                            bannerError = null,
                            isNetworkError = false,
                            canRetry = false
                        )
                    }
                    updatedNotification
                }

                NotificationResult.Unauthorized,
                is NotificationResult.ApiError,
                is NotificationResult.NetworkError -> {
                    applyNotificationsError(
                        result = result,
                        retryAction = RetryAction.MarkRead(notificationId),
                        isBackgroundPoll = false,
                        completedMarkReadId = notificationId
                    )
                    null
                }
            }
        } finally {
            _uiState.update { state ->
                if (notificationId in state.markingReadIds) {
                    state.copy(markingReadIds = state.markingReadIds - notificationId)
                } else {
                    state
                }
            }
        }
    }

    private fun applyListFetchResult(result: NotificationResult<NotificationsPage>, isBackgroundPoll: Boolean) {
        when (result) {
            is NotificationResult.Success -> {
                latestCountRequestId += 1
                val page = result.data
                val clearError = !isBackgroundPoll || shouldClearErrorAfterListSync(page)
                if (clearError) {
                    lastRetryAction = null
                }

                _uiState.update { state ->
                    state.copy(
                        notifications = sortNotifications(page.notifications),
                        unreadCount = maxOf(0, page.unreadCount),
                        isLoading = false,
                        isRefreshing = false,
                        hasLoaded = true,
                        isUnauthorized = false,
                        bannerError = if (clearError) null else state.bannerError,
                        isNetworkError = if (clearError) false else state.isNetworkError,
                        canRetry = if (clearError) false else state.canRetry
                    )
                }
            }

            NotificationResult.Unauthorized,
            is NotificationResult.ApiError,
            is NotificationResult.NetworkError -> {
                applyNotificationsError(
                    result = result,
                    retryAction = RetryAction.LoadList,
                    isBackgroundPoll = isBackgroundPoll
                )
            }
        }
    }

    private fun applyUnreadCountResult(result: NotificationResult<Int>) {
        when (result) {
            is NotificationResult.Success -> {
                _uiState.update { state ->
                    state.copy(
                        unreadCount = maxOf(0, result.data),
                        isUnauthorized = false
                    )
                }
            }

            NotificationResult.Unauthorized -> {
                _uiState.update { state ->
                    state.copy(
                        unreadCount = 0,
                        isUnauthorized = true
                    )
                }
            }

            is NotificationResult.ApiError,
            is NotificationResult.NetworkError -> {
                // Keep the last known badge count on transient count-poll failures without showing a banner.
            }
        }
    }

    private fun shouldClearErrorAfterListSync(page: NotificationsPage): Boolean = when (val action = lastRetryAction) {
        RetryAction.LoadList -> true
        is RetryAction.MarkRead ->
            page.notifications.firstOrNull { it.id == action.notificationId }?.isUnread == false
        RetryAction.MarkAllRead -> page.unreadCount == 0
        null -> false
    }

    private fun applyNotificationsError(
        result: NotificationResult<*>,
        retryAction: RetryAction,
        isBackgroundPoll: Boolean,
        completedMarkReadId: String? = null
    ) {
        when (result) {
            is NotificationResult.Success -> Unit

            NotificationResult.Unauthorized -> {
                lastRetryAction = null
                _uiState.update { state ->
                    state.copy(
                        unreadCount = 0,
                        isLoading = false,
                        isRefreshing = false,
                        isMarkingAllRead = false,
                        markingReadIds = completedMarkReadId?.let { state.markingReadIds - it } ?: state.markingReadIds,
                        bannerError = UNAUTHORIZED_MESSAGE,
                        isNetworkError = false,
                        canRetry = false,
                        isUnauthorized = true
                    )
                }
            }

            is NotificationResult.NetworkError -> {
                val current = _uiState.value
                // Avoid overwriting a pending mutation retry banner during a background list poll.
                if (!isBackgroundPoll || current.bannerError == null || lastRetryAction == RetryAction.LoadList) {
                    lastRetryAction = retryAction
                    _uiState.update { state ->
                        state.copy(
                            isLoading = false,
                            isRefreshing = false,
                            isMarkingAllRead = if (isBackgroundPoll) state.isMarkingAllRead else false,
                            markingReadIds = completedMarkReadId?.let { state.markingReadIds - it }
                                ?: state.markingReadIds,
                            bannerError = result.message.ifBlank { NETWORK_ERROR_MESSAGE },
                            isNetworkError = true,
                            canRetry = true
                        )
                    }
                }
            }

            is NotificationResult.ApiError -> {
                val retryable = !result.isForbidden &&
                    !result.isNotFound &&
                    result.statusCode !in HTTP_CLIENT_ERROR_RANGE
                val message = result.message.ifBlank {
                    when {
                        result.isForbidden -> FORBIDDEN_MESSAGE
                        result.isNotFound -> NOT_FOUND_MESSAGE
                        retryable -> UNEXPECTED_RESPONSE_MESSAGE
                        else -> UNEXPECTED_CLIENT_ERROR_MESSAGE
                    }
                }
                val current = _uiState.value
                if (
                    !isBackgroundPoll ||
                    !retryable ||
                    current.bannerError == null ||
                    lastRetryAction == RetryAction.LoadList
                ) {
                    lastRetryAction = if (retryable) retryAction else null
                    _uiState.update { state ->
                        state.copy(
                            isLoading = false,
                            isRefreshing = false,
                            isMarkingAllRead = if (isBackgroundPoll) state.isMarkingAllRead else false,
                            markingReadIds = completedMarkReadId?.let { state.markingReadIds - it }
                                ?: state.markingReadIds,
                            bannerError = message,
                            isNetworkError = false,
                            canRetry = retryable
                        )
                    }
                }
            }
        }
    }

    private fun cancelPendingFetches() {
        latestForegroundLoadId += 1
        loadJob?.cancel()
        pollListJob?.cancel()
        unreadCountJob?.cancel()
        unreadPollJob?.cancel()
    }

    // Match backend ordering: created_at DESC, id DESC.
    private fun sortNotifications(items: List<NotificationItem>): List<NotificationItem> {
        val uniqueById = LinkedHashMap<String, NotificationItem>(items.size)
        for (item in items) {
            uniqueById[item.id] = item
        }
        return uniqueById.values.sortedWith { lhs, rhs ->
            val createdOrder = compareIsoTimestampsAscending(rhs.createdAt, lhs.createdAt)
            if (createdOrder != 0) {
                return@sortedWith createdOrder
            }
            rhs.id.compareTo(lhs.id)
        }
    }

    companion object {
        private val HTTP_CLIENT_ERROR_RANGE = 400..499

        const val NETWORK_ERROR_MESSAGE = DEFAULT_NOTIFICATION_NETWORK_ERROR_MESSAGE
        const val UNAUTHORIZED_MESSAGE = "Your session has expired. Please sign in again."
        const val FORBIDDEN_MESSAGE = "You do not have permission to access this notification."
        const val NOT_FOUND_MESSAGE = "This notification could not be found."
        const val UNEXPECTED_RESPONSE_MESSAGE =
            "The API returned an unexpected response. Tap Retry to try again."
        const val UNEXPECTED_CLIENT_ERROR_MESSAGE =
            "Unable to complete this notification request."

        fun factory(
            repository: NotificationRepository,
            pollIntervalMs: Long = NOTIFICATION_POLL_INTERVAL_MS
        ): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                NotificationsViewModel(
                    repository = repository,
                    pollIntervalMs = pollIntervalMs
                )
            }
        }
    }
}

private fun compareIsoTimestampsAscending(lhs: String, rhs: String): Int {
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
