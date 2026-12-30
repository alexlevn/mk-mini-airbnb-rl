package com.miniairbnb.app

import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.domain.BookingListingSummary
import com.miniairbnb.app.domain.BookingStatus
import com.miniairbnb.app.domain.CONVERSATION_POLL_INTERVAL_MS
import com.miniairbnb.app.domain.ConversationBookingSummary
import com.miniairbnb.app.domain.ConversationDetail
import com.miniairbnb.app.domain.ConversationLastMessage
import com.miniairbnb.app.domain.ConversationMessage
import com.miniairbnb.app.domain.ConversationParticipant
import com.miniairbnb.app.domain.ConversationResult
import com.miniairbnb.app.domain.ConversationRole
import com.miniairbnb.app.domain.ConversationSummary
import com.miniairbnb.app.domain.MAX_MESSAGE_BODY_LENGTH
import com.miniairbnb.app.domain.MarkConversationReadResult
import com.miniairbnb.app.domain.PropertyType
import com.miniairbnb.app.domain.SendMessageResult
import com.miniairbnb.app.domain.resolveMediaUrl as resolveDomainMediaUrl
import com.miniairbnb.app.ui.inbox.ChatViewModel
import com.miniairbnb.app.ui.inbox.InboxViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class MessagingViewModelsTest {
    private val conversationId = "660e8400-e29b-41d4-a716-446655440001"
    private val secondConversationId = "660e8400-e29b-41d4-a716-446655440002"
    private val listingId = "110e8400-e29b-41d4-a716-446655440001"
    private val bookingId = "330e8400-e29b-41d4-a716-446655440001"
    private val guestId = "440e8400-e29b-41d4-a716-446655440001"
    private val hostId = "550e8400-e29b-41d4-a716-446655440000"

    @Test
    fun `inbox loads initial conversations once, resolves media URLs, and marks read locally`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeConversationRepository()
        val older = sampleConversationSummary(
            id = conversationId,
            unreadCount = 2,
            lastMessageAt = "2027-06-08T15:00:00.000Z",
            createdAt = "2027-06-08T14:00:00.000Z"
        )
        val newer = sampleConversationSummary(
            id = secondConversationId,
            viewerRole = ConversationRole.HOST,
            counterpartName = "Alex Guest",
            unreadCount = 1,
            lastMessageAt = "2027-06-08T16:00:00.000Z",
            createdAt = "2027-06-08T14:30:00.000Z"
        )
        repository.listResponses.addLast(ConversationResult.Success(listOf(older, newer)))

        val viewModel = InboxViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        val state = viewModel.uiState.value
        assertTrue(state.hasLoaded)
        assertFalse(state.isLoading)
        assertFalse(state.isRefreshing)
        assertNull(state.bannerError)
        assertEquals(listOf(secondConversationId, conversationId), state.conversations.map { it.id })
        assertEquals(1, repository.listCallCount)

        // Repeat initial load is ignored once loaded.
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(1, repository.listCallCount)

        viewModel.markLocallyRead(conversationId)
        assertEquals(0, viewModel.uiState.value.conversations[1].unreadCount)
        assertEquals(1, viewModel.uiState.value.conversations[0].unreadCount)

        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/cover.jpg",
            viewModel.resolveMediaUrl("/uploads/listings/cover.jpg")
        )
        assertNull(viewModel.resolveMediaUrl(null))
    }

    @Test
    fun `inbox upsert inserts and updates conversations sorted by lastMessageAt or createdAt descending`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeConversationRepository()
        val first = sampleConversationSummary(
            id = "conv-a",
            lastMessageAt = "2027-06-08T15:00:00.000Z",
            createdAt = "2027-06-08T12:00:00.000Z"
        )
        val second = sampleConversationSummary(
            id = "conv-b",
            lastMessageAt = null,
            createdAt = "2027-06-08T16:00:00.000Z"
        )
        repository.listResponses.addLast(ConversationResult.Success(listOf(first, second)))

        val viewModel = InboxViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(listOf("conv-b", "conv-a"), viewModel.uiState.value.conversations.map { it.id })

        val updatedFirst = sampleConversationSummary(
            id = "conv-a",
            lastMessage = ConversationLastMessage(
                id = "msg-1",
                senderId = guestId,
                body = "Just landed!",
                createdAt = "2027-06-08T17:00:00.000Z"
            ),
            lastMessageAt = "2027-06-08T17:00:00.000Z",
            createdAt = "2027-06-08T12:00:00.000Z"
        )
        viewModel.upsertConversation(updatedFirst)
        assertEquals(listOf("conv-a", "conv-b"), viewModel.uiState.value.conversations.map { it.id })
        assertEquals("Just landed!", viewModel.uiState.value.conversations.first().lastMessage?.body)

        val newest = sampleConversationSummary(
            id = "conv-c",
            lastMessageAt = null,
            createdAt = "2027-06-08T18:00:00.000Z"
        )
        viewModel.upsertConversation(newest)
        assertEquals(listOf("conv-c", "conv-a", "conv-b"), viewModel.uiState.value.conversations.map { it.id })
    }

    @Test
    fun `inbox background network error preserves loaded conversations and retry recovers cleanly`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeConversationRepository()
        val existing = sampleConversationSummary(
            id = conversationId,
            lastMessageAt = "2027-06-08T15:00:00.000Z"
        )
        val recovered = sampleConversationSummary(
            id = conversationId,
            unreadCount = 1,
            lastMessageAt = "2027-06-08T15:30:00.000Z"
        )
        repository.listResponses.addLast(ConversationResult.Success(listOf(existing)))
        repository.listResponses.addLast(ConversationResult.NetworkError(""))
        repository.listResponses.addLast(ConversationResult.Success(listOf(recovered)))

        val viewModel = InboxViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(listOf(existing), viewModel.uiState.value.conversations)

        viewModel.pollOnce()
        advanceUntilIdle()
        val errorState = viewModel.uiState.value
        assertEquals(listOf(existing), errorState.conversations)
        assertTrue(errorState.isNetworkError)
        assertTrue(errorState.canRetry)
        assertEquals(InboxViewModel.NETWORK_ERROR_MESSAGE, errorState.bannerError)

        viewModel.retry()
        advanceUntilIdle()
        val recoveredState = viewModel.uiState.value
        assertEquals(listOf(recovered), recoveredState.conversations)
        assertNull(recoveredState.bannerError)
        assertFalse(recoveredState.isNetworkError)
        assertFalse(recoveredState.canRetry)
    }

    @Test
    fun `inbox polling loop refreshes every 5 seconds and stops cleanly when cancelled`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeConversationRepository()
        val first = sampleConversationSummary(
            id = conversationId,
            lastMessageAt = "2027-06-08T15:00:00.000Z"
        )
        val second = sampleConversationSummary(
            id = secondConversationId,
            viewerRole = ConversationRole.HOST,
            counterpartName = "Alex Guest",
            unreadCount = 1,
            lastMessageAt = "2027-06-08T15:05:00.000Z"
        )
        repository.listResponses.addLast(ConversationResult.Success(listOf(first)))
        repository.listResponses.addLast(ConversationResult.Success(listOf(second, first)))

        val viewModel = InboxViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(listOf(conversationId), viewModel.uiState.value.conversations.map { it.id })

        val pollJob = launch {
            viewModel.runPollingLoop()
        }

        // Before 5 seconds elapse, no background poll is issued.
        advanceTimeBy(CONVERSATION_POLL_INTERVAL_MS - 1L)
        runCurrent()
        assertEquals(1, repository.listCallCount)

        // At 5 seconds, the polling tick fetches and updates conversations.
        advanceTimeBy(1L)
        runCurrent()
        assertEquals(2, repository.listCallCount)
        assertEquals(listOf(secondConversationId, conversationId), viewModel.uiState.value.conversations.map { it.id })

        // Cancelling the polling coroutine stops further ticks with zero extra calls or errors.
        pollJob.cancel()
        advanceTimeBy(CONVERSATION_POLL_INTERVAL_MS * 4)
        runCurrent()

        assertTrue(pollJob.isCancelled)
        assertEquals(2, repository.listCallCount)
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.isNetworkError)
    }

    @Test
    fun `chat loads detail, auto marks counterpart messages read, and skips markRead when unreadCount is zero`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val repository = FakeConversationRepository()
            val initialPreview = sampleConversationSummary(
                unreadCount = 1,
                lastMessageAt = "2027-06-08T15:00:00.000Z"
            )
            val hostMessage = sampleMessage(
                id = "msg-host-1",
                senderId = hostId,
                body = "Welcome! Check-in is at 3 PM.",
                readAt = null,
                createdAt = "2027-06-08T15:00:00.000Z"
            )
            repository.detailResponses.addLast(
                ConversationResult.Success(
                    ConversationDetail(conversation = initialPreview, messages = listOf(hostMessage))
                )
            )
            repository.markReadResponses.addLast(
                ConversationResult.Success(
                    MarkConversationReadResult(
                        conversationId = conversationId,
                        markedCount = 1,
                        readAt = "2027-06-08T15:01:00.000Z"
                    )
                )
            )

            val updatedSummaries = mutableListOf<ConversationSummary>()
            val viewModel = ChatViewModel(
                conversationId = conversationId,
                currentUserId = guestId,
                repository = repository,
                initialConversation = initialPreview,
                onConversationUpdated = { updatedSummaries.add(it) },
                dispatcher = dispatcher
            )

            // Passing initialConversation keeps hasLoaded = false so loadInitialIfNeeded still loads messages.
            assertFalse(viewModel.uiState.value.hasLoaded)
            assertEquals(initialPreview, viewModel.uiState.value.conversation)

            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()

            val loadedState = viewModel.uiState.value
            assertTrue(loadedState.hasLoaded)
            assertEquals(0, loadedState.conversation?.unreadCount)
            assertEquals(1, loadedState.messages.size)
            assertEquals("2027-06-08T15:01:00.000Z", loadedState.messages.single().readAt)
            assertEquals(listOf(conversationId), repository.markReadCalls)
            assertEquals(0, updatedSummaries.last().unreadCount)

            // Refresh with unreadCount = 0 and only own unread message must not trigger markConversationRead.
            val readSummary = sampleConversationSummary(
                unreadCount = 0,
                lastMessageAt = "2027-06-08T15:02:00.000Z"
            )
            val alreadyReadHostMessage = hostMessage.copy(readAt = "2027-06-08T15:01:00.000Z")
            val ownUnreadMessage = sampleMessage(
                id = "msg-guest-1",
                senderId = guestId,
                body = "Sounds great, thank you!",
                readAt = null,
                createdAt = "2027-06-08T15:02:00.000Z"
            )
            repository.detailResponses.addLast(
                ConversationResult.Success(
                    ConversationDetail(
                        conversation = readSummary,
                        messages = listOf(alreadyReadHostMessage, ownUnreadMessage)
                    )
                )
            )

            viewModel.refresh()
            advanceUntilIdle()
            assertEquals(1, repository.markReadCalls.size)
            assertEquals(listOf("msg-host-1", "msg-guest-1"), viewModel.uiState.value.messages.map { it.id })
        }

    @Test
    fun `chat rejects empty, whitespace, NUL-byte, and over-2000-character drafts without calling repository`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val repository = FakeConversationRepository()
            val viewModel = ChatViewModel(
                conversationId = conversationId,
                currentUserId = guestId,
                repository = repository,
                dispatcher = dispatcher
            )

            viewModel.onDraftBodyChanged("   \n  ")
            viewModel.sendMessage()
            advanceUntilIdle()
            assertEquals("Message cannot be empty.", viewModel.uiState.value.validationError)
            assertTrue(repository.sendCalls.isEmpty())

            viewModel.onDraftBodyChanged("Hello\u0000world")
            assertNull(viewModel.uiState.value.validationError)
            viewModel.sendMessage()
            advanceUntilIdle()
            assertEquals("Message contains invalid characters.", viewModel.uiState.value.validationError)
            assertTrue(repository.sendCalls.isEmpty())

            viewModel.onDraftBodyChanged("a".repeat(MAX_MESSAGE_BODY_LENGTH + 1))
            viewModel.sendMessage()
            advanceUntilIdle()
            assertEquals(
                "Message must be $MAX_MESSAGE_BODY_LENGTH characters or fewer.",
                viewModel.uiState.value.validationError
            )
            assertTrue(repository.sendCalls.isEmpty())
            assertFalse(viewModel.uiState.value.canRetry)
        }

    @Test
    fun `chat sends valid message, appends to thread, clears draft, and notifies callback`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeConversationRepository()
        val sentMessage = sampleMessage(
            id = "msg-guest-1",
            senderId = guestId,
            body = "Is parking included?",
            readAt = null,
            createdAt = "2027-06-08T15:05:00.000Z"
        )
        val updatedConversation = sampleConversationSummary(
            lastMessage = ConversationLastMessage(
                id = sentMessage.id,
                senderId = sentMessage.senderId,
                body = sentMessage.body,
                createdAt = sentMessage.createdAt
            ),
            unreadCount = 0,
            lastMessageAt = sentMessage.createdAt
        )
        repository.sendResponses.addLast(
            ConversationResult.Success(
                SendMessageResult(message = sentMessage, conversation = updatedConversation)
            )
        )

        var notifiedSummary: ConversationSummary? = null
        val viewModel = ChatViewModel(
            conversationId = conversationId,
            currentUserId = guestId,
            repository = repository,
            onConversationUpdated = { notifiedSummary = it },
            dispatcher = dispatcher
        )

        viewModel.onDraftBodyChanged("  Is parking included?  ")
        viewModel.sendMessage()
        advanceUntilIdle()

        val state = viewModel.uiState.value
        assertEquals("", state.draftBody)
        assertNull(state.validationError)
        assertNull(state.bannerError)
        assertFalse(state.isSending)
        assertEquals(listOf(sentMessage), state.messages)
        assertEquals(updatedConversation, state.conversation)
        assertEquals(updatedConversation, notifiedSummary)
        assertEquals(listOf(conversationId to "Is parking included?"), repository.sendCalls)
    }

    @Test
    fun `chat preserves draft on network error across background polls and retries sending successfully`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeConversationRepository()
        val initialSummary = sampleConversationSummary(unreadCount = 0)
        val sentMessage = sampleMessage(
            id = "msg-guest-retry",
            senderId = guestId,
            body = "Checking on Wi-Fi speed.",
            readAt = null,
            createdAt = "2027-06-08T15:10:00.000Z"
        )
        val updatedSummary = sampleConversationSummary(
            lastMessage = ConversationLastMessage(
                id = sentMessage.id,
                senderId = sentMessage.senderId,
                body = sentMessage.body,
                createdAt = sentMessage.createdAt
            ),
            unreadCount = 0,
            lastMessageAt = sentMessage.createdAt
        )
        repository.detailResponses.addLast(
            ConversationResult.Success(ConversationDetail(conversation = initialSummary, messages = emptyList()))
        )
        repository.sendResponses.addLast(ConversationResult.NetworkError(""))
        repository.detailResponses.addLast(
            ConversationResult.Success(ConversationDetail(conversation = initialSummary, messages = emptyList()))
        )
        repository.sendResponses.addLast(
            ConversationResult.Success(SendMessageResult(message = sentMessage, conversation = updatedSummary))
        )

        val viewModel = ChatViewModel(
            conversationId = conversationId,
            currentUserId = guestId,
            repository = repository,
            dispatcher = dispatcher
        )
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        viewModel.onDraftBodyChanged("Checking on Wi-Fi speed.")
        viewModel.sendMessage()
        advanceUntilIdle()

        assertEquals("Checking on Wi-Fi speed.", viewModel.uiState.value.draftBody)
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertEquals(ChatViewModel.NETWORK_ERROR_MESSAGE, viewModel.uiState.value.bannerError)

        // A background poll must not wipe the pending send-retry banner or draft.
        viewModel.pollOnce()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.canRetry)
        assertEquals("Checking on Wi-Fi speed.", viewModel.uiState.value.draftBody)

        viewModel.retry()
        advanceUntilIdle()

        val state = viewModel.uiState.value
        assertEquals("", state.draftBody)
        assertNull(state.bannerError)
        assertFalse(state.isNetworkError)
        assertFalse(state.canRetry)
        assertEquals(listOf(sentMessage), state.messages)
        assertEquals(2, repository.sendCalls.size)
    }

    @Test
    fun `chat 403 forbidden sets isForbidden, disables retry, and stops polling loop`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeConversationRepository()
        repository.detailResponses.addLast(
            ConversationResult.ApiError(
                statusCode = 403,
                code = "FORBIDDEN",
                message = "You do not have access to this conversation."
            )
        )

        val viewModel = ChatViewModel(
            conversationId = conversationId,
            currentUserId = guestId,
            repository = repository,
            dispatcher = dispatcher
        )

        val pollJob = launch {
            viewModel.runPollingLoop()
        }

        advanceTimeBy(CONVERSATION_POLL_INTERVAL_MS)
        runCurrent()

        val state = viewModel.uiState.value
        assertTrue(state.isForbidden)
        assertFalse(state.isNotFound)
        assertFalse(state.canRetry)
        assertEquals("You do not have access to this conversation.", state.bannerError)
        assertEquals(1, repository.detailCalls.size)

        // Dismissing transient errors must not wipe terminal 403 state.
        viewModel.clearError()
        assertEquals("You do not have access to this conversation.", viewModel.uiState.value.bannerError)
        assertTrue(viewModel.uiState.value.isForbidden)

        // Polling exits automatically after 403 without scheduling more ticks.
        advanceTimeBy(CONVERSATION_POLL_INTERVAL_MS * 3)
        runCurrent()
        assertTrue(pollJob.isCompleted)
        assertEquals(1, repository.detailCalls.size)
    }

    @Test
    fun `chat polling loop receives reply every 5 seconds, marks read automatically, and cancels cleanly`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeConversationRepository()

        val initialSummary = sampleConversationSummary(
            unreadCount = 0,
            lastMessageAt = "2027-06-08T15:00:00.000Z"
        )
        val guestMessage = sampleMessage(
            id = "msg-1",
            senderId = guestId,
            body = "Hi, is the loft quiet at night?",
            readAt = null,
            createdAt = "2027-06-08T15:00:00.000Z"
        )
        val hostReply = sampleMessage(
            id = "msg-2",
            senderId = hostId,
            body = "Yes, the street is very quiet after 9 PM.",
            readAt = null,
            createdAt = "2027-06-08T15:01:00.000Z"
        )
        val replySummary = sampleConversationSummary(
            lastMessage = ConversationLastMessage(
                id = hostReply.id,
                senderId = hostReply.senderId,
                body = hostReply.body,
                createdAt = hostReply.createdAt
            ),
            unreadCount = 1,
            lastMessageAt = hostReply.createdAt
        )

        repository.detailResponses.addLast(
            ConversationResult.Success(
                ConversationDetail(conversation = initialSummary, messages = listOf(guestMessage))
            )
        )
        repository.detailResponses.addLast(
            ConversationResult.Success(
                ConversationDetail(conversation = replySummary, messages = listOf(guestMessage, hostReply))
            )
        )
        repository.markReadResponses.addLast(
            ConversationResult.Success(
                MarkConversationReadResult(
                    conversationId = conversationId,
                    markedCount = 1,
                    readAt = "2027-06-08T15:01:05.000Z"
                )
            )
        )

        var lastNotifiedSummary: ConversationSummary? = null
        val viewModel = ChatViewModel(
            conversationId = conversationId,
            currentUserId = guestId,
            repository = repository,
            onConversationUpdated = { lastNotifiedSummary = it },
            dispatcher = dispatcher
        )

        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(listOf("msg-1"), viewModel.uiState.value.messages.map { it.id })
        assertTrue(repository.markReadCalls.isEmpty())

        val pollJob = launch {
            viewModel.runPollingLoop()
        }

        advanceTimeBy(CONVERSATION_POLL_INTERVAL_MS)
        runCurrent()

        val updatedState = viewModel.uiState.value
        assertEquals(listOf("msg-1", "msg-2"), updatedState.messages.map { it.id })
        assertEquals("2027-06-08T15:01:05.000Z", updatedState.messages[1].readAt)
        assertEquals(0, updatedState.conversation?.unreadCount)
        assertEquals(listOf(conversationId), repository.markReadCalls)
        assertEquals(0, lastNotifiedSummary?.unreadCount)
        assertEquals(2, repository.detailCalls.size)

        // Leaving the screen cancels polling cleanly with zero extra requests or error banner.
        pollJob.cancel()
        advanceTimeBy(CONVERSATION_POLL_INTERVAL_MS * 4)
        runCurrent()

        assertTrue(pollJob.isCancelled)
        assertEquals(2, repository.detailCalls.size)
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.isNetworkError)
    }

    @Test
    fun `chat skips poll while sending, stops polling on 404, and send invalidates stale foreground refresh`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val sendDeferred = CompletableDeferred<ConversationResult<SendMessageResult>>()
            val sentMessage = sampleMessage(
                id = "msg-in-flight",
                senderId = guestId,
                body = "Holding send open.",
                readAt = null,
                createdAt = "2027-06-08T15:12:00.000Z"
            )
            val updatedSummary = sampleConversationSummary(
                lastMessage = ConversationLastMessage(
                    id = sentMessage.id,
                    senderId = sentMessage.senderId,
                    body = sentMessage.body,
                    createdAt = sentMessage.createdAt
                ),
                unreadCount = 0,
                lastMessageAt = sentMessage.createdAt
            )
            val sendingRepo = FakeConversationRepository(
                onSendMessage = { _, _ -> sendDeferred.await() }
            )
            val sendingVm = ChatViewModel(
                conversationId = conversationId,
                currentUserId = guestId,
                repository = sendingRepo,
                dispatcher = dispatcher
            )

            sendingVm.onDraftBodyChanged("Holding send open.")
            sendingVm.sendMessage()
            runCurrent()
            assertTrue(sendingVm.uiState.value.isSending)

            val sendingPollJob = launch {
                sendingVm.runPollingLoop()
            }
            advanceTimeBy(CONVERSATION_POLL_INTERVAL_MS)
            runCurrent()
            assertTrue(sendingRepo.detailCalls.isEmpty())

            sendingPollJob.cancel()
            sendDeferred.complete(
                ConversationResult.Success(SendMessageResult(message = sentMessage, conversation = updatedSummary))
            )
            advanceUntilIdle()
            assertFalse(sendingVm.uiState.value.isSending)
            assertEquals(listOf(sentMessage), sendingVm.uiState.value.messages)

            // 404 stops polling and initial network error retries cleanly.
            val notFoundRepo = FakeConversationRepository()
            val loadedSummary = sampleConversationSummary(unreadCount = 0)
            notFoundRepo.detailResponses.addLast(ConversationResult.NetworkError(""))
            notFoundRepo.detailResponses.addLast(
                ConversationResult.Success(ConversationDetail(conversation = loadedSummary, messages = emptyList()))
            )
            notFoundRepo.detailResponses.addLast(
                ConversationResult.ApiError(
                    statusCode = 404,
                    code = "CONVERSATION_NOT_FOUND",
                    message = "Conversation not found."
                )
            )

            val notFoundVm = ChatViewModel(
                conversationId = conversationId,
                currentUserId = guestId,
                repository = notFoundRepo,
                dispatcher = dispatcher
            )
            notFoundVm.loadInitialIfNeeded()
            advanceUntilIdle()
            assertTrue(notFoundVm.uiState.value.isNetworkError)
            assertTrue(notFoundVm.uiState.value.canRetry)

            notFoundVm.retry()
            advanceUntilIdle()
            assertTrue(notFoundVm.uiState.value.hasLoaded)
            assertNull(notFoundVm.uiState.value.bannerError)

            val notFoundPollJob = launch {
                notFoundVm.runPollingLoop()
            }
            advanceTimeBy(CONVERSATION_POLL_INTERVAL_MS)
            runCurrent()
            assertTrue(notFoundVm.uiState.value.isNotFound)
            assertFalse(notFoundVm.uiState.value.isForbidden)
            assertFalse(notFoundVm.uiState.value.canRetry)
            assertTrue(notFoundPollJob.isCompleted)

            // An earlier slow foreground refresh must not clear a newer send failure.
            val refreshDeferred = CompletableDeferred<ConversationResult<ConversationDetail>>()
            val raceRepo = FakeConversationRepository(
                onFetchDetail = { refreshDeferred.await() }
            )
            raceRepo.sendResponses.addLast(ConversationResult.NetworkError(""))

            val raceVm = ChatViewModel(
                conversationId = conversationId,
                currentUserId = guestId,
                repository = raceRepo,
                dispatcher = dispatcher
            )
            raceVm.refresh()
            runCurrent()
            assertTrue(raceVm.uiState.value.isLoading)

            raceVm.onDraftBodyChanged("Keep this error visible.")
            raceVm.sendMessage()
            advanceUntilIdle()
            assertTrue(raceVm.uiState.value.isNetworkError)
            assertEquals(ChatViewModel.NETWORK_ERROR_MESSAGE, raceVm.uiState.value.bannerError)

            refreshDeferred.complete(
                ConversationResult.Success(ConversationDetail(conversation = loadedSummary, messages = emptyList()))
            )
            advanceUntilIdle()
            assertFalse(raceVm.uiState.value.isLoading)
            assertTrue(raceVm.uiState.value.isNetworkError)
            assertTrue(raceVm.uiState.value.canRetry)
            assertEquals("Keep this error visible.", raceVm.uiState.value.draftBody)
        }

    private fun sampleListingSummary(): BookingListingSummary = BookingListingSummary(
        id = listingId,
        title = "Sunny Mission Loft",
        propertyType = PropertyType.APARTMENT,
        city = "San Francisco",
        neighborhood = "Mission District",
        coverPhotoUrl = "/uploads/listings/cover.jpg"
    )

    private fun sampleConversationSummary(
        id: String = conversationId,
        viewerRole: ConversationRole = ConversationRole.GUEST,
        counterpartName: String = "Jordan Host",
        lastMessage: ConversationLastMessage? = null,
        unreadCount: Int = 0,
        lastMessageAt: String? = null,
        createdAt: String = "2027-06-08T14:00:00.000Z"
    ): ConversationSummary = ConversationSummary(
        id = id,
        listingId = listingId,
        bookingId = bookingId,
        guestId = guestId,
        hostId = hostId,
        viewerRole = viewerRole,
        listing = sampleListingSummary(),
        booking = ConversationBookingSummary(
            id = bookingId,
            checkIn = "2027-06-10",
            checkOut = "2027-06-13",
            status = BookingStatus.CONFIRMED
        ),
        counterpart = ConversationParticipant(
            id = if (viewerRole == ConversationRole.GUEST) hostId else guestId,
            fullName = counterpartName,
            avatarUrl = "/uploads/avatars/counterpart.jpg"
        ),
        lastMessage = lastMessage,
        unreadCount = unreadCount,
        lastMessageAt = lastMessageAt,
        createdAt = createdAt
    )

    private fun sampleMessage(
        id: String,
        senderId: String,
        body: String,
        readAt: String? = null,
        createdAt: String
    ): ConversationMessage = ConversationMessage(
        id = id,
        conversationId = conversationId,
        senderId = senderId,
        body = body,
        readAt = readAt,
        createdAt = createdAt
    )

    private class FakeConversationRepository(
        private val apiBaseUrl: String = "http://10.0.2.2:23313",
        private val onFetchDetail: (suspend (String) -> ConversationResult<ConversationDetail>)? = null,
        private val onSendMessage: (suspend (String, String) -> ConversationResult<SendMessageResult>)? = null
    ) : ConversationRepository {
        val listResponses = ArrayDeque<ConversationResult<List<ConversationSummary>>>()
        val detailResponses = ArrayDeque<ConversationResult<ConversationDetail>>()
        val sendResponses = ArrayDeque<ConversationResult<SendMessageResult>>()
        val markReadResponses = ArrayDeque<ConversationResult<MarkConversationReadResult>>()

        var listCallCount = 0
            private set
        val detailCalls = mutableListOf<String>()
        val sendCalls = mutableListOf<Pair<String, String>>()
        val markReadCalls = mutableListOf<String>()

        override fun resolveMediaUrl(path: String?): String? =
            path?.let { resolveDomainMediaUrl(relativePath = it, apiBaseUrl = apiBaseUrl) }

        override suspend fun createOrOpenConversation(
            listingId: String?,
            bookingId: String?
        ): ConversationResult<ConversationSummary> = ConversationResult.ApiError(
            statusCode = 500,
            code = "UNEXPECTED",
            message = "Not used in ViewModel tests."
        )

        override suspend fun fetchConversations(): ConversationResult<List<ConversationSummary>> {
            listCallCount += 1
            return listResponses.removeFirstOrNull()
                ?: ConversationResult.ApiError(statusCode = 500, code = "EMPTY_QUEUE", message = "")
        }

        override suspend fun fetchConversationDetail(conversationId: String): ConversationResult<ConversationDetail> {
            detailCalls.add(conversationId)
            onFetchDetail?.let { return it(conversationId) }
            return detailResponses.removeFirstOrNull()
                ?: ConversationResult.ApiError(statusCode = 500, code = "EMPTY_QUEUE", message = "")
        }

        override suspend fun sendMessage(conversationId: String, body: String): ConversationResult<SendMessageResult> {
            sendCalls.add(conversationId to body)
            onSendMessage?.let { return it(conversationId, body) }
            return sendResponses.removeFirstOrNull()
                ?: ConversationResult.ApiError(statusCode = 500, code = "EMPTY_QUEUE", message = "")
        }

        override suspend fun markConversationRead(
            conversationId: String
        ): ConversationResult<MarkConversationReadResult> {
            markReadCalls.add(conversationId)
            return markReadResponses.removeFirstOrNull()
                ?: ConversationResult.ApiError(statusCode = 500, code = "EMPTY_QUEUE", message = "")
        }
    }
}
