package com.miniairbnb.app

import com.miniairbnb.app.data.NotificationRepository
import com.miniairbnb.app.domain.DEFAULT_NOTIFICATIONS_LIMIT
import com.miniairbnb.app.domain.MarkAllNotificationsReadResult
import com.miniairbnb.app.domain.MarkNotificationReadResult
import com.miniairbnb.app.domain.NOTIFICATION_POLL_INTERVAL_MS
import com.miniairbnb.app.domain.NotificationItem
import com.miniairbnb.app.domain.NotificationNavigationTarget
import com.miniairbnb.app.domain.NotificationReferenceType
import com.miniairbnb.app.domain.NotificationResult
import com.miniairbnb.app.domain.NotificationTargetRole
import com.miniairbnb.app.domain.NotificationType
import com.miniairbnb.app.domain.NotificationsPage
import com.miniairbnb.app.ui.notifications.NotificationsFilter
import com.miniairbnb.app.ui.notifications.NotificationsViewModel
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
class NotificationsViewModelTest {
    private val userId = "440e8400-e29b-41d4-a716-446655440001"
    private val bookingId = "330e8400-e29b-41d4-a716-446655440001"
    private val conversationId = "660e8400-e29b-41d4-a716-446655440001"
    private val listingId = "110e8400-e29b-41d4-a716-446655440001"

    @Test
    fun `loads initial notifications once, sorts newest first, and filters All vs Unread`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeNotificationRepository()
        val olderRead = sampleNotification(
            id = "notif-1",
            type = NotificationType.BOOKING_CONFIRMED,
            targetRole = NotificationTargetRole.GUEST,
            readAt = "2027-06-08T15:30:00.000Z",
            createdAt = "2027-06-08T14:00:00.000Z"
        )
        val newerUnread = sampleNotification(
            id = "notif-2",
            type = NotificationType.BOOKING_REQUESTED,
            targetRole = NotificationTargetRole.HOST,
            readAt = null,
            createdAt = "2027-06-08T16:00:00.000Z"
        )
        val tiedUnreadHigherId = sampleNotification(
            id = "notif-3",
            type = NotificationType.NEW_MESSAGE,
            referenceType = NotificationReferenceType.CONVERSATION,
            referenceId = conversationId,
            targetRole = null,
            readAt = null,
            createdAt = "2027-06-08T16:00:00.000Z"
        )
        repository.listResponses.addLast(
            NotificationResult.Success(
                NotificationsPage(
                    notifications = listOf(olderRead, newerUnread, tiedUnreadHigherId),
                    unreadCount = 2
                )
            )
        )

        val viewModel = NotificationsViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        val state = viewModel.uiState.value
        assertTrue(state.hasLoaded)
        assertFalse(state.isLoading)
        assertFalse(state.isRefreshing)
        assertEquals(2, state.unreadCount)
        assertTrue(state.hasUnread)
        assertEquals("2", state.badgeText)
        assertEquals(listOf("notif-3", "notif-2", "notif-1"), state.notifications.map { it.id })
        assertEquals(listOf("notif-3", "notif-2", "notif-1"), state.filteredNotifications.map { it.id })
        assertEquals(listOf(false to DEFAULT_NOTIFICATIONS_LIMIT), repository.listCalls)

        // Repeat initial load is ignored once loaded.
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(1, repository.listCalls.size)

        viewModel.selectFilter(NotificationsFilter.UNREAD)
        assertEquals(NotificationsFilter.UNREAD, viewModel.uiState.value.selectedFilter)
        assertEquals(listOf("notif-3", "notif-2"), viewModel.uiState.value.filteredNotifications.map { it.id })

        viewModel.selectFilter(NotificationsFilter.ALL)
        assertEquals(3, viewModel.uiState.value.filteredNotifications.size)
    }

    @Test
    fun `refreshUnreadCount updates badgeText boundaries and preserves count on transient network failure`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeNotificationRepository()
        repository.unreadCountResponses.addLast(NotificationResult.Success(0))
        repository.unreadCountResponses.addLast(NotificationResult.Success(3))
        repository.unreadCountResponses.addLast(NotificationResult.Success(99))
        repository.unreadCountResponses.addLast(NotificationResult.Success(120))
        repository.unreadCountResponses.addLast(NotificationResult.NetworkError(""))

        val viewModel = NotificationsViewModel(repository = repository, dispatcher = dispatcher)

        viewModel.refreshUnreadCount()
        advanceUntilIdle()
        assertEquals(0, viewModel.uiState.value.unreadCount)
        assertFalse(viewModel.uiState.value.hasUnread)
        assertNull(viewModel.uiState.value.badgeText)

        viewModel.refreshUnreadCount()
        advanceUntilIdle()
        assertEquals(3, viewModel.uiState.value.unreadCount)
        assertTrue(viewModel.uiState.value.hasUnread)
        assertEquals("3", viewModel.uiState.value.badgeText)

        viewModel.refreshUnreadCount()
        advanceUntilIdle()
        assertEquals("99", viewModel.uiState.value.badgeText)

        viewModel.refreshUnreadCount()
        advanceUntilIdle()
        assertEquals(120, viewModel.uiState.value.unreadCount)
        assertEquals("99+", viewModel.uiState.value.badgeText)

        // Transient count-poll network error preserves the last badge without showing a banner.
        viewModel.refreshUnreadCount()
        advanceUntilIdle()
        assertEquals(120, viewModel.uiState.value.unreadCount)
        assertEquals("99+", viewModel.uiState.value.badgeText)
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.isUnauthorized)
    }

    @Test
    fun `markAsRead updates list and unreadCount and discards an older in-flight poll response`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeNotificationRepository()
        val unreadFirst = sampleNotification(
            id = "notif-unread-1",
            readAt = null,
            createdAt = "2027-06-08T16:00:00.000Z"
        )
        val unreadSecond = sampleNotification(
            id = "notif-unread-2",
            type = NotificationType.NEW_MESSAGE,
            referenceType = NotificationReferenceType.CONVERSATION,
            referenceId = conversationId,
            targetRole = null,
            readAt = null,
            createdAt = "2027-06-08T15:00:00.000Z"
        )
        val markedFirst = unreadFirst.copy(readAt = "2027-06-08T16:05:00.000Z")

        repository.listResponses.addLast(
            NotificationResult.Success(
                NotificationsPage(notifications = listOf(unreadFirst, unreadSecond), unreadCount = 2)
            )
        )
        repository.markReadResponses.addLast(
            NotificationResult.Success(
                MarkNotificationReadResult(notification = markedFirst, unreadCount = 1)
            )
        )

        val viewModel = NotificationsViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(2, viewModel.uiState.value.unreadCount)

        // Suspend a background poll inside the repository before triggering markAsRead.
        val pollEntered = CompletableDeferred<Unit>()
        val releaseStalePoll = CompletableDeferred<Unit>()
        repository.listHandler = { _, _ ->
            pollEntered.complete(Unit)
            releaseStalePoll.await()
            NotificationResult.Success(
                NotificationsPage(notifications = listOf(unreadFirst, unreadSecond), unreadCount = 2)
            )
        }

        val stalePollJob = launch {
            viewModel.runListPollingLoop()
        }
        advanceTimeBy(NOTIFICATION_POLL_INTERVAL_MS)
        runCurrent()
        pollEntered.await()

        viewModel.markAsRead("notif-unread-1")
        runCurrent()

        assertEquals(1, viewModel.uiState.value.unreadCount)
        assertFalse(viewModel.uiState.value.notifications.first().isUnread)
        assertEquals("2027-06-08T16:05:00.000Z", viewModel.uiState.value.notifications.first().readAt)

        // Release the older in-flight poll; its stale unread payload must be ignored.
        releaseStalePoll.complete(Unit)
        runCurrent()
        stalePollJob.cancel()

        assertEquals(1, viewModel.uiState.value.unreadCount)
        assertFalse(viewModel.uiState.value.notifications.first().isUnread)
    }

    @Test
    fun `concurrent markAsRead responses do not allow an earlier response arriving late to raise unreadCount`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val repository = FakeNotificationRepository()
            val first = sampleNotification(
                id = "notif-a",
                readAt = null,
                createdAt = "2027-06-08T16:00:00.000Z"
            )
            val second = sampleNotification(
                id = "notif-b",
                readAt = null,
                createdAt = "2027-06-08T15:00:00.000Z"
            )
            repository.listResponses.addLast(
                NotificationResult.Success(
                    NotificationsPage(notifications = listOf(first, second), unreadCount = 2)
                )
            )

            val firstGate = CompletableDeferred<Unit>()
            val secondGate = CompletableDeferred<Unit>()
            repository.markReadHandler = { id ->
                when (id) {
                    "notif-a" -> {
                        firstGate.await()
                        NotificationResult.Success(
                            MarkNotificationReadResult(
                                notification = first.copy(readAt = "2027-06-08T16:01:00.000Z"),
                                unreadCount = 1
                            )
                        )
                    }

                    else -> {
                        secondGate.await()
                        NotificationResult.Success(
                            MarkNotificationReadResult(
                                notification = second.copy(readAt = "2027-06-08T16:02:00.000Z"),
                                unreadCount = 0
                            )
                        )
                    }
                }
            }

            val viewModel = NotificationsViewModel(repository = repository, dispatcher = dispatcher)
            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()

            viewModel.markAsRead("notif-a")
            viewModel.markAsRead("notif-b")
            runCurrent()
            assertEquals(setOf("notif-a", "notif-b"), viewModel.uiState.value.markingReadIds)

            // Second call finishes first with unreadCount = 0, then first arrives late with unreadCount = 1.
            secondGate.complete(Unit)
            runCurrent()
            assertEquals(0, viewModel.uiState.value.unreadCount)

            firstGate.complete(Unit)
            advanceUntilIdle()

            assertEquals(0, viewModel.uiState.value.unreadCount)
            assertTrue(viewModel.uiState.value.notifications.none { it.isUnread })
            assertTrue(viewModel.uiState.value.markingReadIds.isEmpty())
        }

    @Test
    fun `markAllAsRead marks all unread items read, resets unreadCount to zero, and skips when already zero`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val repository = FakeNotificationRepository()
            val unreadOne = sampleNotification(
                id = "notif-1",
                readAt = null,
                createdAt = "2027-06-08T16:00:00.000Z"
            )
            val unreadTwo = sampleNotification(
                id = "notif-2",
                readAt = null,
                createdAt = "2027-06-08T15:00:00.000Z"
            )
            val alreadyRead = sampleNotification(
                id = "notif-3",
                readAt = "2027-06-08T14:30:00.000Z",
                createdAt = "2027-06-08T14:00:00.000Z"
            )
            repository.listResponses.addLast(
                NotificationResult.Success(
                    NotificationsPage(
                        notifications = listOf(unreadOne, unreadTwo, alreadyRead),
                        unreadCount = 2
                    )
                )
            )
            repository.markAllReadResponses.addLast(
                NotificationResult.Success(
                    MarkAllNotificationsReadResult(
                        markedCount = 2,
                        unreadCount = 0,
                        readAt = "2027-06-08T16:10:00.000Z"
                    )
                )
            )

            val viewModel = NotificationsViewModel(repository = repository, dispatcher = dispatcher)
            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()
            viewModel.selectFilter(NotificationsFilter.UNREAD)
            assertEquals(2, viewModel.uiState.value.filteredNotifications.size)

            viewModel.markAllAsRead()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isMarkingAllRead)
            assertEquals(0, state.unreadCount)
            assertFalse(state.hasUnread)
            assertNull(state.badgeText)
            assertTrue(state.filteredNotifications.isEmpty())
            assertEquals("2027-06-08T16:10:00.000Z", state.notifications[0].readAt)
            assertEquals("2027-06-08T16:10:00.000Z", state.notifications[1].readAt)
            assertEquals("2027-06-08T14:30:00.000Z", state.notifications[2].readAt)
            assertEquals(1, repository.markAllReadCallCount)

            // Calling markAllAsRead again when nothing is unread must not issue another request.
            viewModel.markAllAsRead()
            advanceUntilIdle()
            assertEquals(1, repository.markAllReadCallCount)
        }

    @Test
    fun `openNotification marks unread items read and resolves all four navigation targets`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeNotificationRepository()
        val hostBookingNotif = sampleNotification(
            id = "notif-host-booking",
            type = NotificationType.BOOKING_REQUESTED,
            referenceType = NotificationReferenceType.BOOKING,
            referenceId = bookingId,
            targetRole = NotificationTargetRole.HOST,
            readAt = null
        )
        val guestTripNotif = sampleNotification(
            id = "notif-guest-trip",
            type = NotificationType.BOOKING_CONFIRMED,
            referenceType = NotificationReferenceType.BOOKING,
            referenceId = bookingId,
            targetRole = NotificationTargetRole.GUEST,
            readAt = null
        )
        val conversationNotif = sampleNotification(
            id = "notif-conversation",
            type = NotificationType.NEW_MESSAGE,
            referenceType = NotificationReferenceType.CONVERSATION,
            referenceId = conversationId,
            targetRole = null,
            readAt = "2027-06-08T15:10:00.000Z"
        )
        val listingNotif = sampleNotification(
            id = "notif-listing",
            type = NotificationType.NEW_REVIEW,
            referenceType = NotificationReferenceType.LISTING,
            referenceId = listingId,
            targetRole = NotificationTargetRole.HOST,
            readAt = null
        )
        repository.listResponses.addLast(
            NotificationResult.Success(
                NotificationsPage(
                    notifications = listOf(hostBookingNotif, guestTripNotif, conversationNotif, listingNotif),
                    unreadCount = 3
                )
            )
        )
        repository.markReadResponses.addLast(
            NotificationResult.Success(
                MarkNotificationReadResult(
                    notification = hostBookingNotif.copy(readAt = "2027-06-08T16:01:00.000Z"),
                    unreadCount = 2
                )
            )
        )
        repository.markReadResponses.addLast(
            NotificationResult.Success(
                MarkNotificationReadResult(
                    notification = guestTripNotif.copy(readAt = "2027-06-08T16:02:00.000Z"),
                    unreadCount = 1
                )
            )
        )
        repository.markReadResponses.addLast(
            NotificationResult.NetworkError("Offline while marking read.")
        )

        val viewModel = NotificationsViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        // 1. Host booking target via callback overload.
        var callbackTarget: NotificationNavigationTarget? = null
        viewModel.openNotification(hostBookingNotif) { callbackTarget = it }
        advanceUntilIdle()
        assertEquals(NotificationNavigationTarget.HostBooking(bookingId), callbackTarget)
        assertEquals(2, viewModel.uiState.value.unreadCount)

        // 2. Guest trip target via suspend overload.
        val guestTarget = viewModel.openNotification(guestTripNotif)
        assertEquals(NotificationNavigationTarget.GuestTrip(bookingId), guestTarget)
        assertEquals(1, viewModel.uiState.value.unreadCount)

        // 3. Already-read conversation target skips markNotificationRead.
        var conversationTarget: NotificationNavigationTarget? = null
        viewModel.openNotification(conversationNotif) { conversationTarget = it }
        assertEquals(NotificationNavigationTarget.Conversation(conversationId), conversationTarget)
        assertEquals(listOf("notif-host-booking", "notif-guest-trip"), repository.markReadCalls)

        // 4. Listing target still resolves even if mark-read fails with a network error.
        val listingTarget = viewModel.openNotification(listingNotif)
        assertEquals(NotificationNavigationTarget.Listing(listingId), listingTarget)
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)
        assertEquals(
            listOf("notif-host-booking", "notif-guest-trip", "notif-listing"),
            repository.markReadCalls
        )
    }

    @Test
    fun `network error sets retry state, preserves loaded items, and retry recovers failed action`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeNotificationRepository()
        val unread = sampleNotification(id = "notif-retry", readAt = null)
        val marked = unread.copy(readAt = "2027-06-08T16:15:00.000Z")

        repository.listResponses.addLast(NotificationResult.NetworkError(""))
        repository.listResponses.addLast(
            NotificationResult.Success(NotificationsPage(notifications = listOf(unread), unreadCount = 1))
        )
        repository.markReadResponses.addLast(NotificationResult.NetworkError("Connection dropped."))
        repository.markReadResponses.addLast(
            NotificationResult.Success(MarkNotificationReadResult(notification = marked, unreadCount = 0))
        )

        val viewModel = NotificationsViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        val initialError = viewModel.uiState.value
        assertFalse(initialError.hasLoaded)
        assertTrue(initialError.isNetworkError)
        assertTrue(initialError.canRetry)
        assertEquals(NotificationsViewModel.NETWORK_ERROR_MESSAGE, initialError.bannerError)

        // Retry reloads the initial list cleanly.
        viewModel.retry()
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.hasLoaded)
        assertNull(viewModel.uiState.value.bannerError)
        assertEquals(listOf(unread), viewModel.uiState.value.notifications)

        // A failed markAsRead keeps loaded notifications visible and allows retrying that mark-read.
        viewModel.markAsRead("notif-retry")
        advanceUntilIdle()
        assertEquals(listOf(unread), viewModel.uiState.value.notifications)
        assertEquals("Connection dropped.", viewModel.uiState.value.bannerError)
        assertTrue(viewModel.uiState.value.isNetworkError)
        assertTrue(viewModel.uiState.value.canRetry)

        viewModel.retry()
        advanceUntilIdle()
        assertNull(viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.isNetworkError)
        assertFalse(viewModel.uiState.value.canRetry)
        assertEquals(0, viewModel.uiState.value.unreadCount)
        assertFalse(viewModel.uiState.value.notifications.single().isUnread)
    }

    @Test
    fun `403 forbidden error sets non-retryable banner and clearError dismisses it`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeNotificationRepository()
        val unread = sampleNotification(id = "notif-other-user", readAt = null)
        repository.listResponses.addLast(
            NotificationResult.Success(NotificationsPage(notifications = listOf(unread), unreadCount = 1))
        )
        repository.markReadResponses.addLast(
            NotificationResult.ApiError(
                statusCode = 403,
                code = "FORBIDDEN",
                message = "You cannot mark another user's notification as read."
            )
        )

        val viewModel = NotificationsViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()

        viewModel.markAsRead("notif-other-user")
        advanceUntilIdle()

        val errorState = viewModel.uiState.value
        assertEquals("You cannot mark another user's notification as read.", errorState.bannerError)
        assertFalse(errorState.isNetworkError)
        assertFalse(errorState.canRetry)
        assertEquals(1, errorState.unreadCount)

        // Retry is a no-op for non-retryable 403 errors.
        viewModel.retry()
        advanceUntilIdle()
        assertEquals(1, repository.markReadCalls.size)

        viewModel.clearError()
        assertNull(viewModel.uiState.value.bannerError)
    }

    @Test
    fun `runUnreadPollingLoop polls every 5s, cancels cleanly, and stops on Unauthorized`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeNotificationRepository()
        repository.unreadCountResponses.addLast(NotificationResult.Success(2))
        repository.unreadCountResponses.addLast(NotificationResult.Success(5))

        val viewModel = NotificationsViewModel(repository = repository, dispatcher = dispatcher)
        val pollJob = launch {
            viewModel.runUnreadPollingLoop()
        }

        // No poll before the 5-second interval elapses.
        advanceTimeBy(NOTIFICATION_POLL_INTERVAL_MS - 1L)
        runCurrent()
        assertEquals(0, repository.unreadCountCallCount)

        // Tick 1 at 5 seconds updates unread count to 2.
        advanceTimeBy(1L)
        runCurrent()
        assertEquals(1, repository.unreadCountCallCount)
        assertEquals(2, viewModel.uiState.value.unreadCount)
        assertEquals("2", viewModel.uiState.value.badgeText)

        // Tick 2 at 10 seconds updates unread count to 5.
        advanceTimeBy(NOTIFICATION_POLL_INTERVAL_MS)
        runCurrent()
        assertEquals(2, repository.unreadCountCallCount)
        assertEquals(5, viewModel.uiState.value.unreadCount)

        // Cancelling stops further ticks with zero extra calls or errors.
        pollJob.cancel()
        advanceTimeBy(NOTIFICATION_POLL_INTERVAL_MS * 4)
        runCurrent()
        assertTrue(pollJob.isCancelled)
        assertEquals(2, repository.unreadCountCallCount)
        assertNull(viewModel.uiState.value.bannerError)

        // Unauthorized clears unreadCount and exits a newly started loop without extra polls.
        repository.unreadCountResponses.addLast(NotificationResult.Unauthorized)
        val unauthorizedLoopJob = launch {
            viewModel.runUnreadPollingLoop()
        }
        advanceTimeBy(NOTIFICATION_POLL_INTERVAL_MS * 3)
        runCurrent()

        assertTrue(unauthorizedLoopJob.isCompleted)
        assertEquals(3, repository.unreadCountCallCount)
        assertEquals(0, viewModel.uiState.value.unreadCount)
        assertTrue(viewModel.uiState.value.isUnauthorized)
    }

    @Test
    fun `runListPollingLoop polls every 5s, cancels cleanly, and stops on Unauthorized`() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val repository = FakeNotificationRepository()
        val first = sampleNotification(
            id = "notif-1",
            readAt = null,
            createdAt = "2027-06-08T15:00:00.000Z"
        )
        val second = sampleNotification(
            id = "notif-2",
            type = NotificationType.NEW_MESSAGE,
            referenceType = NotificationReferenceType.CONVERSATION,
            referenceId = conversationId,
            targetRole = null,
            readAt = null,
            createdAt = "2027-06-08T15:05:00.000Z"
        )
        repository.listResponses.addLast(
            NotificationResult.Success(NotificationsPage(notifications = listOf(first), unreadCount = 1))
        )
        repository.listResponses.addLast(
            NotificationResult.Success(NotificationsPage(notifications = listOf(second, first), unreadCount = 2))
        )

        val viewModel = NotificationsViewModel(repository = repository, dispatcher = dispatcher)
        viewModel.loadInitialIfNeeded()
        advanceUntilIdle()
        assertEquals(listOf("notif-1"), viewModel.uiState.value.notifications.map { it.id })

        val listPollJob = launch {
            viewModel.runListPollingLoop()
        }

        advanceTimeBy(NOTIFICATION_POLL_INTERVAL_MS - 1L)
        runCurrent()
        assertEquals(1, repository.listCalls.size)

        advanceTimeBy(1L)
        runCurrent()
        assertEquals(2, repository.listCalls.size)
        assertEquals(listOf("notif-2", "notif-1"), viewModel.uiState.value.notifications.map { it.id })
        assertEquals(2, viewModel.uiState.value.unreadCount)

        listPollJob.cancel()
        advanceTimeBy(NOTIFICATION_POLL_INTERVAL_MS * 4)
        runCurrent()
        assertTrue(listPollJob.isCancelled)
        assertEquals(2, repository.listCalls.size)
        assertNull(viewModel.uiState.value.bannerError)

        // Unauthorized clears unreadCount, surfaces session expired banner, and halts the loop.
        repository.listResponses.addLast(NotificationResult.Unauthorized)
        val unauthorizedListLoop = launch {
            viewModel.runListPollingLoop()
        }
        advanceTimeBy(NOTIFICATION_POLL_INTERVAL_MS * 3)
        runCurrent()

        assertTrue(unauthorizedListLoop.isCompleted)
        assertEquals(3, repository.listCalls.size)
        assertTrue(viewModel.uiState.value.isUnauthorized)
        assertEquals(0, viewModel.uiState.value.unreadCount)
        assertEquals(NotificationsViewModel.UNAUTHORIZED_MESSAGE, viewModel.uiState.value.bannerError)
        assertFalse(viewModel.uiState.value.canRetry)
    }

    @Test
    fun `refresh is ignored while markAllAsRead is in flight and markAllAsRead network error retries cleanly`() =
        runTest {
            val dispatcher = StandardTestDispatcher(testScheduler)
            val repository = FakeNotificationRepository()
            val unread = sampleNotification(id = "notif-mark-all-retry", readAt = null)
            repository.listResponses.addLast(
                NotificationResult.Success(NotificationsPage(notifications = listOf(unread), unreadCount = 1))
            )

            val markAllGate = CompletableDeferred<Unit>()
            var markAllAttempts = 0
            repository.markAllReadHandler = {
                markAllAttempts += 1
                if (markAllAttempts == 1) {
                    markAllGate.await()
                    NotificationResult.NetworkError("Temporary network drop.")
                } else {
                    NotificationResult.Success(
                        MarkAllNotificationsReadResult(
                            markedCount = 1,
                            unreadCount = 0,
                            readAt = "2027-06-08T16:20:00.000Z"
                        )
                    )
                }
            }

            val viewModel = NotificationsViewModel(repository = repository, dispatcher = dispatcher)
            viewModel.loadInitialIfNeeded()
            advanceUntilIdle()
            assertEquals(1, repository.listCalls.size)

            viewModel.markAllAsRead()
            runCurrent()
            assertTrue(viewModel.uiState.value.isMarkingAllRead)

            // Refresh requested during an active markAllAsRead must not start or leave isRefreshing stuck.
            viewModel.refresh()
            runCurrent()
            assertFalse(viewModel.uiState.value.isRefreshing)
            assertEquals(1, repository.listCalls.size)

            // Release the first attempt with a network error, then retry cleanly.
            markAllGate.complete(Unit)
            advanceUntilIdle()
            assertFalse(viewModel.uiState.value.isMarkingAllRead)
            assertTrue(viewModel.uiState.value.isNetworkError)
            assertTrue(viewModel.uiState.value.canRetry)
            assertEquals("Temporary network drop.", viewModel.uiState.value.bannerError)

            viewModel.retry()
            advanceUntilIdle()
            assertFalse(viewModel.uiState.value.isMarkingAllRead)
            assertNull(viewModel.uiState.value.bannerError)
            assertFalse(viewModel.uiState.value.canRetry)
            assertEquals(0, viewModel.uiState.value.unreadCount)
            assertFalse(viewModel.uiState.value.notifications.single().isUnread)
        }

    private fun sampleNotification(
        id: String,
        type: NotificationType = NotificationType.BOOKING_REQUESTED,
        title: String = "New booking request for Sunny Mission Loft",
        body: String = "Alex Guest requested Jun 10, 2027 - Jun 13, 2027 ($425 total).",
        referenceType: NotificationReferenceType = NotificationReferenceType.BOOKING,
        referenceId: String = bookingId,
        targetRole: NotificationTargetRole? = NotificationTargetRole.HOST,
        readAt: String? = null,
        createdAt: String = "2027-06-08T15:00:00.000Z"
    ): NotificationItem = NotificationItem(
        id = id,
        userId = userId,
        type = type,
        title = title,
        body = body,
        referenceType = referenceType,
        referenceId = referenceId,
        targetRole = targetRole,
        readAt = readAt,
        createdAt = createdAt
    )

    private class FakeNotificationRepository : NotificationRepository {
        val listResponses = ArrayDeque<NotificationResult<NotificationsPage>>()
        val unreadCountResponses = ArrayDeque<NotificationResult<Int>>()
        val markReadResponses = ArrayDeque<NotificationResult<MarkNotificationReadResult>>()
        val markAllReadResponses = ArrayDeque<NotificationResult<MarkAllNotificationsReadResult>>()

        var listHandler: (suspend (Boolean, Int) -> NotificationResult<NotificationsPage>)? = null
        var markReadHandler: (suspend (String) -> NotificationResult<MarkNotificationReadResult>)? = null
        var markAllReadHandler: (suspend () -> NotificationResult<MarkAllNotificationsReadResult>)? = null

        val listCalls = mutableListOf<Pair<Boolean, Int>>()
        var unreadCountCallCount = 0
        val markReadCalls = mutableListOf<String>()
        var markAllReadCallCount = 0

        override suspend fun fetchNotifications(
            unreadOnly: Boolean,
            limit: Int
        ): NotificationResult<NotificationsPage> {
            listCalls.add(unreadOnly to limit)
            listHandler?.let { return it(unreadOnly, limit) }
            return listResponses.removeFirstOrNull()
                ?: NotificationResult.NetworkError("Missing stubbed list response.")
        }

        override suspend fun fetchUnreadCount(): NotificationResult<Int> {
            unreadCountCallCount += 1
            return unreadCountResponses.removeFirstOrNull()
                ?: NotificationResult.NetworkError("Missing stubbed unread count response.")
        }

        override suspend fun markNotificationRead(
            notificationId: String
        ): NotificationResult<MarkNotificationReadResult> {
            markReadCalls.add(notificationId)
            markReadHandler?.let { return it(notificationId) }
            return markReadResponses.removeFirstOrNull()
                ?: NotificationResult.NetworkError("Missing stubbed mark-read response.")
        }

        override suspend fun markAllNotificationsRead(): NotificationResult<MarkAllNotificationsReadResult> {
            markAllReadCallCount += 1
            markAllReadHandler?.let { return it() }
            return markAllReadResponses.removeFirstOrNull()
                ?: NotificationResult.NetworkError("Missing stubbed mark-all-read response.")
        }
    }
}
