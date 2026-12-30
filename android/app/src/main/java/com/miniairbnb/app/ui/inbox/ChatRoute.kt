package com.miniairbnb.app.ui.inbox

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
import androidx.lifecycle.viewmodel.compose.viewModel
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.domain.ConversationSummary

@Composable
fun ChatRoute(
    detailKey: String,
    conversationId: String,
    currentUserId: String,
    conversationRepository: ConversationRepository,
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier,
    initialConversation: ConversationSummary? = null,
    onConversationUpdated: (ConversationSummary) -> Unit = {}
) {
    val viewModel: ChatViewModel = viewModel(
        key = detailKey,
        factory = ChatViewModel.factory(
            conversationId = conversationId,
            currentUserId = currentUserId,
            repository = conversationRepository,
            initialConversation = initialConversation
        )
    )
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val currentOnConversationUpdated by rememberUpdatedState(onConversationUpdated)
    var hasRequestedInitialLoad by rememberSaveable(detailKey) { mutableStateOf(false) }
    var lastReportedConversation by remember(detailKey) { mutableStateOf(uiState.conversation) }

    // Fetch once per chat session so configuration changes keep active errors and draft text intact.
    LaunchedEffect(detailKey) {
        if (!hasRequestedInitialLoad) {
            hasRequestedInitialLoad = true
            viewModel.loadInitialIfNeeded()
        }
    }

    // Cancel polling cleanly when navigating back or switching away from the Inbox tab.
    LaunchedEffect(detailKey) {
        viewModel.runPollingLoop()
    }

    // Sync loaded, sent, or mark-read conversation summaries back to the inbox list.
    LaunchedEffect(uiState.conversation) {
        val updatedConversation = uiState.conversation ?: return@LaunchedEffect
        if (updatedConversation != lastReportedConversation) {
            lastReportedConversation = updatedConversation
            currentOnConversationUpdated(updatedConversation)
        }
    }

    ChatScreen(
        uiState = uiState,
        currentUserId = currentUserId,
        resolveMediaUrl = viewModel::resolveMediaUrl,
        onNavigateBack = onNavigateBack,
        onRefresh = viewModel::refresh,
        onRetry = viewModel::retry,
        onDraftBodyChange = viewModel::onDraftBodyChanged,
        onSendMessage = viewModel::sendMessage,
        modifier = modifier
    )
}
