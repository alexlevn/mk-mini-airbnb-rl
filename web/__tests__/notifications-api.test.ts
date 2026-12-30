import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATIONS_LIMIT,
  MAX_NOTIFICATION_BADGE_COUNT,
  MAX_NOTIFICATION_BODY_LENGTH,
  MAX_NOTIFICATION_TITLE_LENGTH,
  MAX_NOTIFICATIONS_LIMIT,
  NOTIFICATIONS_UPDATED_EVENT,
  NOTIFICATION_POLL_INTERVAL_MS,
  NOTIFICATION_REFERENCE_TYPES,
  NOTIFICATION_TARGET_ROLES,
  NOTIFICATION_TYPES,
  NOTIFICATION_TYPE_LABELS,
  dispatchNotificationsUpdated,
  fetchNotifications,
  fetchUnreadNotificationCount,
  formatNotificationBadgeCount,
  getNotificationTargetHref,
  markAllNotificationsRead,
  markAllNotificationsReadResponseSchema,
  markNotificationRead,
  markNotificationReadResponseSchema,
  notificationItemSchema,
  notificationsListResponseSchema,
  unreadNotificationCountResponseSchema,
  type NotificationsUpdatedEventDetail,
} from "@/lib/api/notifications";
import type { NotificationItem } from "@/types/api";

const NOTIFICATION_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const BOOKING_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CONVERSATION_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const LISTING_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

interface CapturedRequest {
  url: string;
  init?: RequestInit;
}

function createMockFetch(
  responseFactory: (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => Response | Promise<Response>,
) {
  const calls: CapturedRequest[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return responseFactory(input, init);
  };
  return { calls, mockFetch };
}

function makeNotificationItem(
  overrides: Partial<NotificationItem> = {},
): NotificationItem {
  return {
    id: NOTIFICATION_ID,
    user_id: USER_ID,
    type: "booking_requested",
    title: "New booking request for Harbor View Loft",
    body: "Alex requested May 10, 2027 to May 13, 2027 ($420 total).",
    reference_type: "booking",
    reference_id: BOOKING_ID,
    target_role: "host",
    read_at: null,
    created_at: "2027-05-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("notification constants and strict schemas", () => {
  it("exports expected constants and English labels for all 8 notification types", () => {
    expect(NOTIFICATION_TYPES).toEqual([
      "booking_requested",
      "booking_confirmed",
      "booking_declined",
      "booking_cancelled",
      "booking_expired",
      "booking_completed",
      "new_message",
      "new_review",
    ]);
    expect(NOTIFICATION_REFERENCE_TYPES).toEqual([
      "booking",
      "conversation",
      "listing",
    ]);
    expect(NOTIFICATION_TARGET_ROLES).toEqual(["guest", "host"]);
    expect(MAX_NOTIFICATION_TITLE_LENGTH).toBe(160);
    expect(MAX_NOTIFICATION_BODY_LENGTH).toBe(500);
    expect(DEFAULT_NOTIFICATIONS_LIMIT).toBe(50);
    expect(MAX_NOTIFICATIONS_LIMIT).toBe(100);
    expect(MAX_NOTIFICATION_BADGE_COUNT).toBe(99);
    expect(NOTIFICATION_POLL_INTERVAL_MS).toBe(5000);
    expect(NOTIFICATIONS_UPDATED_EVENT).toBe(
      "mini-airbnb:notifications-updated",
    );

    for (const type of NOTIFICATION_TYPES) {
      expect(NOTIFICATION_TYPE_LABELS[type].length).toBeGreaterThan(0);
    }
  });

  it("parses valid notification items and all 4 response DTOs", () => {
    const unreadBooking = makeNotificationItem();
    const readMessage = makeNotificationItem({
      type: "new_message",
      title: "New message from Elena",
      body: "See you at check-in!",
      reference_type: "conversation",
      reference_id: CONVERSATION_ID,
      target_role: null,
      read_at: "2027-05-01T10:05:00.000Z",
    });

    expect(notificationItemSchema.safeParse(unreadBooking).success).toBe(true);
    expect(notificationItemSchema.safeParse(readMessage).success).toBe(true);

    expect(
      notificationsListResponseSchema.safeParse({
        notifications: [unreadBooking, readMessage],
        unread_count: 1,
      }).success,
    ).toBe(true);

    expect(
      unreadNotificationCountResponseSchema.safeParse({
        unread_count: 4,
      }).success,
    ).toBe(true);

    expect(
      markNotificationReadResponseSchema.safeParse({
        notification: readMessage,
        unread_count: 0,
      }).success,
    ).toBe(true);

    expect(
      markAllNotificationsReadResponseSchema.safeParse({
        marked_count: 3,
        unread_count: 0,
        read_at: "2027-05-01T10:10:00.000Z",
      }).success,
    ).toBe(true);
  });

  it("rejects unknown or private fields and invalid values via strict schemas", () => {
    const item = makeNotificationItem();

    expect(
      notificationItemSchema.safeParse({
        ...item,
        full_address: "123 Secret Street",
      }).success,
    ).toBe(false);

    expect(
      notificationItemSchema.safeParse({
        ...item,
        check_in_instructions: "Lockbox 1234",
      }).success,
    ).toBe(false);

    expect(
      notificationItemSchema.safeParse({
        ...item,
        email: "host@example.com",
      }).success,
    ).toBe(false);

    expect(
      notificationItemSchema.safeParse({
        ...item,
        phone: "+1-555-0199",
      }).success,
    ).toBe(false);

    expect(
      notificationsListResponseSchema.safeParse({
        notifications: [item],
        unread_count: 1,
        extra: "not-allowed",
      }).success,
    ).toBe(false);

    expect(
      unreadNotificationCountResponseSchema.safeParse({
        unread_count: 1,
        extra: true,
      }).success,
    ).toBe(false);

    expect(
      markNotificationReadResponseSchema.safeParse({
        notification: item,
        unread_count: 0,
        extra: "nope",
      }).success,
    ).toBe(false);

    expect(
      markAllNotificationsReadResponseSchema.safeParse({
        marked_count: 1,
        unread_count: 0,
        read_at: "2027-05-01T10:10:00.000Z",
        extra: 1,
      }).success,
    ).toBe(false);

    expect(
      notificationItemSchema.safeParse({
        ...item,
        type: "unknown_event",
      }).success,
    ).toBe(false);

    expect(
      notificationItemSchema.safeParse({
        ...item,
        title: "x".repeat(MAX_NOTIFICATION_TITLE_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      notificationItemSchema.safeParse({
        ...item,
        body: "x".repeat(MAX_NOTIFICATION_BODY_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      unreadNotificationCountResponseSchema.safeParse({
        unread_count: -1,
      }).success,
    ).toBe(false);
  });
});

describe("notification API client functions", () => {
  it("fetchNotifications sends query params, SSR headers, credentials, and AbortSignal", async () => {
    const item = makeNotificationItem();
    const controller = new AbortController();

    const { calls: defaultCalls, mockFetch: mockDefaultFetch } =
      createMockFetch(
        () =>
          new Response(
            JSON.stringify({ notifications: [item], unread_count: 1 }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
      );

    const defaultResult = await fetchNotifications({
      baseUrl: "http://127.0.0.1:23313/",
      fetchImpl: mockDefaultFetch,
      headers: { cookie: "mini_airbnb_session=tok-1" },
      signal: controller.signal,
    });

    expect(defaultResult).toEqual({
      ok: true,
      data: { notifications: [item], unread_count: 1 },
    });
    expect(defaultCalls).toHaveLength(1);
    expect(defaultCalls[0]?.url).toBe(
      "http://127.0.0.1:23313/api/v1/notifications",
    );
    expect(defaultCalls[0]?.init?.method).toBe("GET");
    expect(defaultCalls[0]?.init?.credentials).toBe("include");
    expect(defaultCalls[0]?.init?.cache).toBe("no-store");
    expect(defaultCalls[0]?.init?.signal).toBe(controller.signal);
    const reqHeaders = new Headers(defaultCalls[0]?.init?.headers);
    expect(reqHeaders.get("cookie")).toBe("mini_airbnb_session=tok-1");
    expect(reqHeaders.get("accept")).toBe("application/json");

    const { calls: filteredCalls, mockFetch: mockFilteredFetch } =
      createMockFetch(
        () =>
          new Response(
            JSON.stringify({ notifications: [item], unread_count: 5 }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
      );

    const filteredResult = await fetchNotifications({
      baseUrl: "http://localhost:23313",
      fetchImpl: mockFilteredFetch,
      unreadOnly: true,
      limit: 20,
    });

    expect(filteredResult).toEqual({
      ok: true,
      data: { notifications: [item], unread_count: 5 },
    });
    expect(filteredCalls[0]?.url).toBe(
      "http://localhost:23313/api/v1/notifications?unread_only=true&limit=20",
    );
  });

  it("fetchUnreadNotificationCount returns parsed unread_count and handles 401", async () => {
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ unread_count: 7 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await fetchUnreadNotificationCount({
      baseUrl: "http://localhost:23313",
      fetchImpl: mockFetch,
    });
    expect(okResult).toEqual({
      ok: true,
      data: { unread_count: 7 },
    });
    expect(calls[0]?.url).toBe(
      "http://localhost:23313/api/v1/notifications/unread-count",
    );
    expect(calls[0]?.init?.method).toBe("GET");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");

    const { mockFetch: mockUnauthFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "UNAUTHORIZED",
              message: "Authentication required.",
            },
          }),
          {
            status: 401,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const unauthResult = await fetchUnreadNotificationCount({
      fetchImpl: mockUnauthFetch,
    });
    expect(unauthResult).toEqual({
      ok: false,
      kind: "api",
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required.",
      details: undefined,
      fieldErrors: {},
    });
  });

  it("markNotificationRead parses 200 response and maps 403 FORBIDDEN and 404 NOTIFICATION_NOT_FOUND", async () => {
    const readItem = makeNotificationItem({
      read_at: "2027-05-01T10:15:00.000Z",
    });

    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({ notification: readItem, unread_count: 2 }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const okResult = await markNotificationRead(NOTIFICATION_ID, {
      baseUrl: "http://localhost:23313",
      fetchImpl: mockFetch,
    });
    expect(okResult).toEqual({
      ok: true,
      data: { notification: readItem, unread_count: 2 },
    });
    expect(calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/notifications/${NOTIFICATION_ID}/read`,
    );
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");

    const { mockFetch: mockForbiddenFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "FORBIDDEN",
              message: "You do not have access to this notification.",
            },
          }),
          {
            status: 403,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const forbiddenResult = await markNotificationRead(NOTIFICATION_ID, {
      fetchImpl: mockForbiddenFetch,
    });
    expect(forbiddenResult).toEqual({
      ok: false,
      kind: "api",
      status: 403,
      code: "FORBIDDEN",
      message: "You do not have access to this notification.",
      details: undefined,
      fieldErrors: {},
    });

    const { mockFetch: mockNotFoundFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "NOTIFICATION_NOT_FOUND",
              message: "Notification not found.",
            },
          }),
          {
            status: 404,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const notFoundResult = await markNotificationRead(NOTIFICATION_ID, {
      fetchImpl: mockNotFoundFetch,
    });
    expect(notFoundResult).toEqual({
      ok: false,
      kind: "api",
      status: 404,
      code: "NOTIFICATION_NOT_FOUND",
      message: "Notification not found.",
      details: undefined,
      fieldErrors: {},
    });
  });

  it("markAllNotificationsRead sends POST /read-all and parses 200 payload", async () => {
    const payload = {
      marked_count: 4,
      unread_count: 0,
      read_at: "2027-05-01T10:20:00.000Z",
    };

    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await markAllNotificationsRead({
      baseUrl: "http://localhost:23313",
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({
      ok: true,
      data: payload,
    });
    expect(calls[0]?.url).toBe(
      "http://localhost:23313/api/v1/notifications/read-all",
    );
    expect(calls[0]?.init?.method).toBe("POST");
  });

  it("returns network error on fetch failure, INVALID_RESPONSE on unexpected fields, and rethrows AbortError", async () => {
    const { mockFetch: failingFetch } = createMockFetch(() => {
      throw new TypeError("Failed to fetch");
    });

    const networkResults = await Promise.all([
      fetchNotifications({ fetchImpl: failingFetch }),
      fetchUnreadNotificationCount({ fetchImpl: failingFetch }),
      markNotificationRead(NOTIFICATION_ID, { fetchImpl: failingFetch }),
      markAllNotificationsRead({ fetchImpl: failingFetch }),
    ]);

    for (const result of networkResults) {
      expect(result).toEqual({
        ok: false,
        kind: "network",
        message:
          "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
      });
    }

    const { mockFetch: leakedFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            notifications: [
              {
                ...makeNotificationItem(),
                full_address: "999 Private Ave",
              },
            ],
            unread_count: 1,
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const leakedResult = await fetchNotifications({ fetchImpl: leakedFetch });
    expect(leakedResult).toEqual({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
      message: "The API returned an unexpected response.",
      fieldErrors: {},
    });

    const controller = new AbortController();
    const { mockFetch: abortingFetch } = createMockFetch(() => {
      controller.abort();
      throw new DOMException("The operation was aborted.", "AbortError");
    });

    await expect(
      fetchNotifications({
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toThrow("The operation was aborted.");

    await expect(
      fetchUnreadNotificationCount({
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toThrow("The operation was aborted.");

    await expect(
      markNotificationRead(NOTIFICATION_ID, {
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toThrow("The operation was aborted.");

    await expect(
      markAllNotificationsRead({
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toThrow("The operation was aborted.");

    const bodyAbortController = new AbortController();
    const { mockFetch: abortingBodyFetch } = createMockFetch(() => {
      const response = new Response(null, { status: 200 });
      response.json = async () => {
        bodyAbortController.abort();
        throw new DOMException("The body read was aborted.", "AbortError");
      };
      return response;
    });

    await expect(
      fetchNotifications({
        fetchImpl: abortingBodyFetch,
        signal: bodyAbortController.signal,
      }),
    ).rejects.toThrow("The body read was aborted.");
  });
});

describe("notification helper utilities", () => {
  it("formatNotificationBadgeCount formats 0, 1..99, and >99 counts", () => {
    expect(formatNotificationBadgeCount(-5)).toBeNull();
    expect(formatNotificationBadgeCount(0)).toBeNull();
    expect(formatNotificationBadgeCount(Number.NaN)).toBeNull();
    expect(formatNotificationBadgeCount(Number.POSITIVE_INFINITY)).toBeNull();
    expect(formatNotificationBadgeCount(1)).toBe("1");
    expect(formatNotificationBadgeCount(9)).toBe("9");
    expect(formatNotificationBadgeCount(99)).toBe("99");
    expect(formatNotificationBadgeCount(100)).toBe("99+");
    expect(formatNotificationBadgeCount(250)).toBe("99+");
  });

  it("getNotificationTargetHref resolves conversation, booking (guest/host/null), and listing targets", () => {
    expect(
      getNotificationTargetHref({
        reference_type: "conversation",
        reference_id: CONVERSATION_ID,
        target_role: null,
      }),
    ).toBe(`/inbox/${CONVERSATION_ID}`);

    expect(
      getNotificationTargetHref({
        reference_type: "booking",
        reference_id: BOOKING_ID,
        target_role: "host",
      }),
    ).toBe(`/host/bookings?booking=${BOOKING_ID}`);

    expect(
      getNotificationTargetHref({
        reference_type: "booking",
        reference_id: BOOKING_ID,
        target_role: "guest",
      }),
    ).toBe(`/trips/${BOOKING_ID}`);

    expect(
      getNotificationTargetHref({
        reference_type: "booking",
        reference_id: BOOKING_ID,
        target_role: null,
      }),
    ).toBe(`/trips/${BOOKING_ID}`);

    expect(
      getNotificationTargetHref({
        reference_type: "listing",
        reference_id: LISTING_ID,
        target_role: "host",
      }),
    ).toBe(`/listings/${LISTING_ID}`);
  });

  it("dispatchNotificationsUpdated is SSR-safe and dispatches CustomEvent on window", () => {
    // In Vitest's node environment, window is undefined by default — must not throw.
    expect(() => dispatchNotificationsUpdated(3)).not.toThrow();

    const fakeWindow = new EventTarget();
    const received: number[] = [];
    fakeWindow.addEventListener(NOTIFICATIONS_UPDATED_EVENT, (event) => {
      const customEvent =
        event as CustomEvent<NotificationsUpdatedEventDetail>;
      received.push(customEvent.detail.unreadCount);
    });

    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      value: fakeWindow,
      configurable: true,
      writable: true,
    });

    try {
      dispatchNotificationsUpdated(4);
      dispatchNotificationsUpdated(-2);
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }

    expect(received).toEqual([4, 0]);
  });
});
