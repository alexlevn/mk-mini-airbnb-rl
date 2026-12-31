package com.miniairbnb.app.ui.inbox

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.domain.ConversationSummary
import java.util.UUID

@Composable
fun InboxRoute(
    userId: String,
    viewModel: InboxViewModel,
    conversationRepository: ConversationRepository,
    pendingOpenConversation: ConversationSummary?,
    onConsumePendingOpenConversation: () -> Unit,
    onExploreStays: () -> Unit,
    modifier: Modifier = Modifier,
    pendingOpenConversationId: String? = null,
    onConsumePendingOpenConversationId: () -> Unit = {}
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val currentOnConsumePendingOpenConversation by rememberUpdatedState(onConsumePendingOpenConversation)
    val currentOnConsumePendingOpenConversationId by rememberUpdatedState(onConsumePendingOpenConversationId)
    var hasRequestedInitialLoad by rememberSaveable(userId) { mutableStateOf(false) }
    var detailSessionKey by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var selectedConversationId by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var initialDetailConversation by remember(userId) { mutableStateOf<ConversationSummary?>(null) }

    // Fetch once per signed-in user while the list is visible so config changes preserve retry state.
    LaunchedEffect(userId, selectedConversationId, pendingOpenConversation, pendingOpenConversationId) {
        if (
            selectedConversationId == null &&
            pendingOpenConversation == null &&
            pendingOpenConversationId == null
        ) {
            if (!hasRequestedInitialLoad || (!uiState.hasLoaded && uiState.bannerError == null)) {
                hasRequestedInitialLoad = true
                viewModel.loadInitialIfNeeded()
            }
            // Cancel list polling automatically whenever ChatRoute is open or the user leaves Inbox.
            viewModel.runPollingLoop()
        }
    }

    LaunchedEffect(pendingOpenConversation) {
        val opened = pendingOpenConversation ?: return@LaunchedEffect
        viewModel.upsertConversation(opened)
        selectedConversationId = opened.id
        initialDetailConversation = opened
        // Use a fresh UUID so reopening a conversation never collides with a prior ChatViewModel instance.
        detailSessionKey = "$userId:chat:${opened.id}:${UUID.randomUUID()}"
        currentOnConsumePendingOpenConversation()
    }

    LaunchedEffect(pendingOpenConversationId) {
        val conversationId = pendingOpenConversationId ?: return@LaunchedEffect
        val trimmedId = conversationId.trim()
        if (trimmedId.isNotEmpty()) {
            selectedConversationId = trimmedId
            initialDetailConversation = uiState.conversations.firstOrNull { it.id == trimmedId }
            // Use a fresh UUID so reopening a conversation never collides with a prior ChatViewModel instance.
            detailSessionKey = "$userId:chat:$trimmedId:${UUID.randomUUID()}"
        }
        currentOnConsumePendingOpenConversationId()
    }

    val clearSelection = {
        detailSessionKey = null
        selectedConversationId = null
        initialDetailConversation = null
    }

    val activeDetailKey = detailSessionKey
    val activeConversationId = selectedConversationId
    BackHandler(enabled = activeDetailKey != null && activeConversationId != null) {
        clearSelection()
    }

    if (activeDetailKey != null && activeConversationId != null) {
        ChatRoute(
            detailKey = activeDetailKey,
            conversationId = activeConversationId,
            currentUserId = userId,
            conversationRepository = conversationRepository,
            onNavigateBack = clearSelection,
            modifier = modifier,
            initialConversation = initialDetailConversation?.takeIf { it.id == activeConversationId }
                ?: uiState.conversations.firstOrNull { it.id == activeConversationId },
            onConversationUpdated = viewModel::upsertConversation
        )
    } else if (pendingOpenConversation != null || pendingOpenConversationId != null) {
        // Hold one frame while pending conversation navigation transitions directly into ChatRoute.
        Box(modifier = modifier.fillMaxSize())
    } else {
        InboxScreen(
            uiState = uiState,
            currentUserId = userId,
            resolveMediaUrl = viewModel::resolveMediaUrl,
            onSelectConversation = { conversation ->
                if (selectedConversationId == null) {
                    selectedConversationId = conversation.id
                    initialDetailConversation = conversation
                    detailSessionKey = "$userId:chat:${conversation.id}:${UUID.randomUUID()}"
                }
            },
            onRefresh = viewModel::refresh,
            onRetry = viewModel::retry,
            onExploreStays = onExploreStays,
            modifier = modifier
        )
    }
}
