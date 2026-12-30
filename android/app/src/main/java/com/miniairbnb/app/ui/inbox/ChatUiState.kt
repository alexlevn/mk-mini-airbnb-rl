package com.miniairbnb.app.ui.inbox

import com.miniairbnb.app.domain.ConversationMessage
import com.miniairbnb.app.domain.ConversationSummary

data class ChatUiState(
    val conversationId: String = "",
    val conversation: ConversationSummary? = null,
    val messages: List<ConversationMessage> = emptyList(),
    val draftBody: String = "",
    val validationError: String? = null,
    val isLoading: Boolean = false,
    val isRefreshing: Boolean = false,
    val hasLoaded: Boolean = false,
    val isSending: Boolean = false,
    val bannerError: String? = null,
    val isNetworkError: Boolean = false,
    val canRetry: Boolean = false,
    val isForbidden: Boolean = false,
    val isNotFound: Boolean = false
)
