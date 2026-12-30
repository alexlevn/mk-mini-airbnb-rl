import { describe, expect, it } from "vitest";
import {
  CONVERSATION_POLL_INTERVAL_MS,
  CONVERSATION_ROLES,
  CONVERSATION_ROLE_LABELS,
  MAX_MESSAGE_BODY_LENGTH,
  conversationDetailResponseSchema,
  conversationMessageSchema,
  conversationParticipantSchema,
  conversationResponseSchema,
  conversationSummarySchema,
  conversationsListResponseSchema,
  createOrOpenConversation,
  createOrOpenConversationInputSchema,
  fetchConversationDetail,
  fetchConversations,
  markConversationRead,
  markConversationReadResponseSchema,
  mergeConversationMessages,
  sendConversationMessage,
  sendConversationMessageInputSchema,
  sendConversationMessageResponseSchema,
  upsertConversationSummary,
} from "@/lib/api/conversations";
import type { ConversationMessage, ConversationSummary } from "@/types/api";

const CONVERSATION_ID = "88888888-8888-4888-8888-888888888888";
const CONVERSATION_ID_2 = "99999999-9999-4999-8999-999999999999";
const CONVERSATION_ID_3 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LISTING_ID = "11111111-1111-4111-8111-111111111111";
const BOOKING_ID = "44444444-4444-4444-8444-444444444444";
const GUEST_ID = "33333333-3333-4333-8333-333333333333";
const HOST_ID = "22222222-2222-4222-8222-222222222222";
const MESSAGE_ID_1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MESSAGE_ID_2 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const MESSAGE_ID_3 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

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

function makeConversationSummary(
  overrides: Partial<ConversationSummary> = {},
): ConversationSummary {
  return {
    id: CONVERSATION_ID,
    listing_id: LISTING_ID,
    booking_id: BOOKING_ID,
    guest_id: GUEST_ID,
    host_id: HOST_ID,
    viewer_role: "guest",
    listing: {
      id: LISTING_ID,
      title: "Harbor View Loft",
      property_type: "apartment",
      city: "Seattle",
      neighborhood: "Belltown",
      cover_photo_url: "/uploads/listings/cover.jpg",
    },
    booking: {
      id: BOOKING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-13",
      status: "confirmed",
    },
    counterpart: {
      id: HOST_ID,
      full_name: "Elena Harbor",
      avatar_url: "/uploads/avatars/elena.jpg",
    },
    last_message: {
      id: MESSAGE_ID_1,
      sender_id: GUEST_ID,
      body: "Hi Elena, is early bag drop-off possible?",
      created_at: "2027-06-08T15:00:00.000Z",
    },
    unread_count: 0,
    last_message_at: "2027-06-08T15:00:00.000Z",
    created_at: "2027-06-08T14:30:00.000Z",
    ...overrides,
  };
}

function makeConversationMessage(
  overrides: Partial<ConversationMessage> = {},
): ConversationMessage {
  return {
    id: MESSAGE_ID_1,
    conversation_id: CONVERSATION_ID,
    sender_id: GUEST_ID,
    body: "Hi Elena, is early bag drop-off possible?",
    read_at: null,
    created_at: "2027-06-08T15:00:00.000Z",
    ...overrides,
  };
}

describe("conversation constants and schemas", () => {
  it("exports expected constants and role labels", () => {
    expect(CONVERSATION_ROLES).toEqual(["guest", "host"]);
    expect(MAX_MESSAGE_BODY_LENGTH).toBe(2000);
    expect(CONVERSATION_POLL_INTERVAL_MS).toBe(5000);
    expect(CONVERSATION_ROLE_LABELS).toEqual({
      guest: "As Guest",
      host: "As Host",
    });
  });

  it("validates sendConversationMessageInputSchema trimming, NUL bytes, and 2000-char boundary", () => {
    const trimmed = sendConversationMessageInputSchema.safeParse({
      body: "  Hello, checking in around 3 PM!  ",
    });
    expect(trimmed.success).toBe(true);
    if (trimmed.success) {
      expect(trimmed.data.body).toBe("Hello, checking in around 3 PM!");
    }

    const empty = sendConversationMessageInputSchema.safeParse({ body: "" });
    expect(empty.success).toBe(false);

    const whitespaceOnly = sendConversationMessageInputSchema.safeParse({
      body: "   \n\t  ",
    });
    expect(whitespaceOnly.success).toBe(false);

    const withNul = sendConversationMessageInputSchema.safeParse({
      body: "Hello\0world",
    });
    expect(withNul.success).toBe(false);

    const exactLimit = sendConversationMessageInputSchema.safeParse({
      body: "a".repeat(MAX_MESSAGE_BODY_LENGTH),
    });
    expect(exactLimit.success).toBe(true);

    const overLimit = sendConversationMessageInputSchema.safeParse({
      body: "a".repeat(MAX_MESSAGE_BODY_LENGTH + 1),
    });
    expect(overLimit.success).toBe(false);

    const extraField = sendConversationMessageInputSchema.safeParse({
      body: "Valid message",
      extra: true,
    });
    expect(extraField.success).toBe(false);
  });

  it("validates createOrOpenConversationInputSchema combinations", () => {
    expect(
      createOrOpenConversationInputSchema.safeParse({
        listing_id: LISTING_ID,
      }).success,
    ).toBe(true);
    expect(
      createOrOpenConversationInputSchema.safeParse({
        listing_id: LISTING_ID,
        booking_id: null,
      }).success,
    ).toBe(true);
    expect(
      createOrOpenConversationInputSchema.safeParse({
        booking_id: BOOKING_ID,
      }).success,
    ).toBe(true);
    expect(
      createOrOpenConversationInputSchema.safeParse({
        listing_id: null,
        booking_id: null,
      }).success,
    ).toBe(false);
    expect(createOrOpenConversationInputSchema.safeParse({}).success).toBe(
      false,
    );
    expect(
      createOrOpenConversationInputSchema.safeParse({
        listing_id: "not-a-uuid",
      }).success,
    ).toBe(false);
  });

  it("parses valid response payloads and rejects leaked private fields", () => {
    const summary = makeConversationSummary();
    const message = makeConversationMessage();

    expect(conversationSummarySchema.safeParse(summary).success).toBe(true);
    expect(conversationMessageSchema.safeParse(message).success).toBe(true);
    expect(
      conversationResponseSchema.safeParse({ conversation: summary }).success,
    ).toBe(true);
    expect(
      conversationsListResponseSchema.safeParse({ conversations: [summary] })
        .success,
    ).toBe(true);
    expect(
      conversationDetailResponseSchema.safeParse({
        conversation: summary,
        messages: [message],
      }).success,
    ).toBe(true);
    expect(
      sendConversationMessageResponseSchema.safeParse({
        message,
        conversation: summary,
      }).success,
    ).toBe(true);
    expect(
      markConversationReadResponseSchema.safeParse({
        conversation_id: CONVERSATION_ID,
        marked_count: 1,
        read_at: "2027-06-08T15:05:00.000Z",
      }).success,
    ).toBe(true);

    // Reject full_address or check_in_instructions leaked onto listing or top-level summary.
    expect(
      conversationSummarySchema.safeParse({
        ...summary,
        listing: {
          ...summary.listing,
          full_address: "123 Private Way, Apt 4B",
        },
      }).success,
    ).toBe(false);

    expect(
      conversationSummarySchema.safeParse({
        ...summary,
        listing: {
          ...summary.listing,
          check_in_instructions: "Lockbox code 4321",
        },
      }).success,
    ).toBe(false);

    expect(
      conversationSummarySchema.safeParse({
        ...summary,
        full_address: "123 Private Way",
      }).success,
    ).toBe(false);

    // Reject email or phone leaked onto counterpart participant.
    expect(
      conversationParticipantSchema.safeParse({
        ...summary.counterpart,
        email: "elena@example.com",
      }).success,
    ).toBe(false);

    expect(
      conversationSummarySchema.safeParse({
        ...summary,
        counterpart: {
          ...summary.counterpart,
          phone: "+1-555-0100",
        },
      }).success,
    ).toBe(false);
  });
});

describe("conversation API client functions", () => {
  it("createOrOpenConversation accepts both 201 Created and 200 OK with credentials and headers", async () => {
    const createdSummary = makeConversationSummary({
      booking_id: null,
      booking: null,
      last_message: null,
      last_message_at: null,
    });
    const controller = new AbortController();

    const { calls: createdCalls, mockFetch: mockCreatedFetch } =
      createMockFetch(
        () =>
          new Response(JSON.stringify({ conversation: createdSummary }), {
            status: 201,
            headers: { "Content-Type": "application/json" },
          }),
      );

    const createdResult = await createOrOpenConversation(
      { listing_id: LISTING_ID },
      {
        baseUrl: "http://127.0.0.1:23313/",
        fetchImpl: mockCreatedFetch,
        headers: { cookie: "mini_airbnb_session=tok123" },
        signal: controller.signal,
      },
    );

    expect(createdResult).toEqual({
      ok: true,
      data: { conversation: createdSummary },
    });
    expect(createdCalls).toHaveLength(1);
    expect(createdCalls[0]?.url).toBe(
      "http://127.0.0.1:23313/api/v1/conversations",
    );
    expect(createdCalls[0]?.init?.method).toBe("POST");
    expect(createdCalls[0]?.init?.credentials).toBe("include");
    expect(createdCalls[0]?.init?.cache).toBe("no-store");
    expect(createdCalls[0]?.init?.signal).toBe(controller.signal);
    expect(createdCalls[0]?.init?.body).toBe(
      JSON.stringify({ listing_id: LISTING_ID }),
    );
    const reqHeaders = new Headers(createdCalls[0]?.init?.headers);
    expect(reqHeaders.get("cookie")).toBe("mini_airbnb_session=tok123");
    expect(reqHeaders.get("content-type")).toBe("application/json");
    expect(reqHeaders.get("accept")).toBe("application/json");

    const existingSummary = makeConversationSummary();
    const { mockFetch: mockExistingFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ conversation: existingSummary }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const existingResult = await createOrOpenConversation(
      { booking_id: BOOKING_ID },
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: mockExistingFetch,
      },
    );
    expect(existingResult).toEqual({
      ok: true,
      data: { conversation: existingSummary },
    });
  });

  it("maps 403 SELF_CONVERSATION_NOT_ALLOWED and 403 FORBIDDEN errors", async () => {
    const { mockFetch: mockSelfFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "SELF_CONVERSATION_NOT_ALLOWED",
              message: "You cannot start a conversation on your own listing.",
            },
          }),
          {
            status: 403,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const selfResult = await createOrOpenConversation(
      { listing_id: LISTING_ID },
      { fetchImpl: mockSelfFetch },
    );
    expect(selfResult).toEqual({
      ok: false,
      kind: "api",
      status: 403,
      code: "SELF_CONVERSATION_NOT_ALLOWED",
      message: "You cannot start a conversation on your own listing.",
      details: undefined,
      fieldErrors: {},
    });

    const { mockFetch: mockForbiddenFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "FORBIDDEN",
              message: "You do not have access to this conversation.",
            },
          }),
          {
            status: 403,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const forbiddenResult = await fetchConversationDetail(CONVERSATION_ID, {
      fetchImpl: mockForbiddenFetch,
    });
    expect(forbiddenResult).toEqual({
      ok: false,
      kind: "api",
      status: 403,
      code: "FORBIDDEN",
      message: "You do not have access to this conversation.",
      details: undefined,
      fieldErrors: {},
    });
  });

  it("fetchConversations and fetchConversationDetail forward SSR headers and AbortSignal", async () => {
    const summary = makeConversationSummary();
    const message = makeConversationMessage();
    const controller = new AbortController();

    const { calls: listCalls, mockFetch: mockListFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ conversations: [summary] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const listResult = await fetchConversations({
      baseUrl: "http://localhost:23313",
      fetchImpl: mockListFetch,
      headers: { cookie: "mini_airbnb_session=ssr-token" },
      signal: controller.signal,
    });
    expect(listResult).toEqual({
      ok: true,
      data: { conversations: [summary] },
    });
    expect(listCalls[0]?.url).toBe("http://localhost:23313/api/v1/conversations");
    expect(listCalls[0]?.init?.method).toBe("GET");
    expect(listCalls[0]?.init?.credentials).toBe("include");
    expect(listCalls[0]?.init?.cache).toBe("no-store");
    expect(listCalls[0]?.init?.signal).toBe(controller.signal);
    expect(new Headers(listCalls[0]?.init?.headers).get("cookie")).toBe(
      "mini_airbnb_session=ssr-token",
    );

    const { calls: detailCalls, mockFetch: mockDetailFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({ conversation: summary, messages: [message] }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const detailResult = await fetchConversationDetail(CONVERSATION_ID, {
      baseUrl: "http://localhost:23313",
      fetchImpl: mockDetailFetch,
      headers: { cookie: "mini_airbnb_session=ssr-token" },
      signal: controller.signal,
    });
    expect(detailResult).toEqual({
      ok: true,
      data: { conversation: summary, messages: [message] },
    });
    expect(detailCalls[0]?.url).toBe(
      `http://localhost:23313/api/v1/conversations/${CONVERSATION_ID}`,
    );
    expect(detailCalls[0]?.init?.signal).toBe(controller.signal);
  });

  it("sendConversationMessage parses 201 response and extracts fieldErrors.body on 400 VALIDATION_ERROR", async () => {
    const summary = makeConversationSummary();
    const message = makeConversationMessage({
      id: MESSAGE_ID_2,
      body: "Sounds great, see you then!",
      created_at: "2027-06-08T15:10:00.000Z",
    });

    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ message, conversation: summary }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const sentResult = await sendConversationMessage(
      CONVERSATION_ID,
      { body: "Sounds great, see you then!" },
      {
        baseUrl: "http://localhost:23313",
        fetchImpl: mockFetch,
      },
    );
    expect(sentResult).toEqual({
      ok: true,
      data: { message, conversation: summary },
    });
    expect(calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/conversations/${CONVERSATION_ID}/messages`,
    );
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.body).toBe(
      JSON.stringify({ body: "Sounds great, see you then!" }),
    );

    const { mockFetch: mockValidationFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Message body cannot be empty.",
              details: {
                field: "body",
                issues: [
                  {
                    path: "body",
                    message: "Message body cannot be empty.",
                  },
                ],
              },
            },
          }),
          {
            status: 400,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const invalidResult = await sendConversationMessage(
      CONVERSATION_ID,
      { body: "   " },
      { fetchImpl: mockValidationFetch },
    );
    expect(invalidResult).toEqual({
      ok: false,
      kind: "api",
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Message body cannot be empty.",
      details: {
        field: "body",
        issues: [
          {
            path: "body",
            message: "Message body cannot be empty.",
          },
        ],
      },
      fieldErrors: {
        body: "Message body cannot be empty.",
      },
    });
  });

  it("markConversationRead sends POST /read and parses 200 payload", async () => {
    const readPayload = {
      conversation_id: CONVERSATION_ID,
      marked_count: 2,
      read_at: "2027-06-08T15:15:00.000Z",
    };

    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify(readPayload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await markConversationRead(CONVERSATION_ID, {
      baseUrl: "http://localhost:23313",
      fetchImpl: mockFetch,
    });
    expect(result).toEqual({
      ok: true,
      data: readPayload,
    });
    expect(calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/conversations/${CONVERSATION_ID}/read`,
    );
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.body).toBeUndefined();
  });

  it("returns network error on fetch failure and rethrows AbortError", async () => {
    const { mockFetch: failingFetch } = createMockFetch(() => {
      throw new TypeError("Failed to fetch");
    });

    const networkResult = await fetchConversations({
      fetchImpl: failingFetch,
    });
    expect(networkResult).toEqual({
      ok: false,
      kind: "network",
      message:
        "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
    });

    const controller = new AbortController();
    const { mockFetch: abortingFetch } = createMockFetch(() => {
      controller.abort();
      throw new DOMException("The operation was aborted.", "AbortError");
    });

    await expect(
      fetchConversations({
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toThrow("The operation was aborted.");
  });

  it("returns INVALID_RESPONSE when a 200 payload leaks a private field", async () => {
    const leakedSummary = {
      ...makeConversationSummary(),
      listing: {
        ...makeConversationSummary().listing,
        full_address: "999 Secret St",
      },
    };
    const { mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ conversations: [leakedSummary] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await fetchConversations({ fetchImpl: mockFetch });
    expect(result).toEqual({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
      message: "The API returned an unexpected response.",
      fieldErrors: {},
    });
  });
});

describe("conversation list and message merge helpers", () => {
  it("upsertConversationSummary replaces or inserts and sorts by activity descending without mutating input", () => {
    const oldest = makeConversationSummary({
      id: CONVERSATION_ID,
      last_message_at: "2027-06-08T10:00:00.000Z",
      created_at: "2027-06-08T09:00:00.000Z",
      unread_count: 1,
    });
    const middle = makeConversationSummary({
      id: CONVERSATION_ID_2,
      last_message_at: null,
      last_message: null,
      created_at: "2027-06-08T12:00:00.000Z",
      unread_count: 0,
    });
    const original = [middle, oldest];

    // Insert a brand-new conversation with the latest activity.
    const newest = makeConversationSummary({
      id: CONVERSATION_ID_3,
      last_message_at: "2027-06-08T14:00:00.000Z",
      created_at: "2027-06-08T13:00:00.000Z",
    });
    const afterInsert = upsertConversationSummary(original, newest);
    expect(afterInsert.map((item) => item.id)).toEqual([
      CONVERSATION_ID_3,
      CONVERSATION_ID_2,
      CONVERSATION_ID,
    ]);
    expect(original.map((item) => item.id)).toEqual([
      CONVERSATION_ID_2,
      CONVERSATION_ID,
    ]);

    // Update the oldest conversation with a newer message so it bubbles to the top.
    const bumpedOldest = makeConversationSummary({
      ...oldest,
      last_message_at: "2027-06-08T16:00:00.000Z",
      unread_count: 0,
    });
    const afterUpdate = upsertConversationSummary(afterInsert, bumpedOldest);
    expect(afterUpdate.map((item) => item.id)).toEqual([
      CONVERSATION_ID,
      CONVERSATION_ID_3,
      CONVERSATION_ID_2,
    ]);
    expect(afterUpdate[0]?.unread_count).toBe(0);
  });

  it("mergeConversationMessages deduplicates by id, refreshes read_at, and preserves chronological order", () => {
    const first = makeConversationMessage({
      id: MESSAGE_ID_1,
      created_at: "2027-06-08T15:00:00.000Z",
      read_at: null,
    });
    const third = makeConversationMessage({
      id: MESSAGE_ID_3,
      sender_id: HOST_ID,
      body: "Yes, you can drop bags off after 11 AM.",
      created_at: "2027-06-08T15:05:00.000Z",
      read_at: null,
    });
    const second = makeConversationMessage({
      id: MESSAGE_ID_2,
      sender_id: GUEST_ID,
      body: "Thanks in advance!",
      created_at: "2027-06-08T15:02:00.000Z",
      read_at: null,
    });
    const firstRead = makeConversationMessage({
      ...first,
      read_at: "2027-06-08T15:04:00.000Z",
    });

    const existing = [first, third];
    const merged = mergeConversationMessages(existing, [firstRead, second]);

    expect(merged.map((message) => message.id)).toEqual([
      MESSAGE_ID_1,
      MESSAGE_ID_2,
      MESSAGE_ID_3,
    ]);
    expect(merged[0]?.read_at).toBe("2027-06-08T15:04:00.000Z");
    // Input arrays stay untouched.
    expect(existing[0]?.read_at).toBeNull();
  });

  it("tie-breaks equal timestamps with different ISO precision by id", () => {
    const msgB = makeConversationMessage({
      id: MESSAGE_ID_2,
      created_at: "2027-06-08T15:00:00Z",
    });
    const msgA = makeConversationMessage({
      id: MESSAGE_ID_1,
      created_at: "2027-06-08T15:00:00.000Z",
    });

    const merged = mergeConversationMessages([msgB], [msgA]);
    expect(merged.map((message) => message.id)).toEqual([
      MESSAGE_ID_1,
      MESSAGE_ID_2,
    ]);
  });

  it("encodes conversationId path parameters safely", async () => {
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid conversation identifier.",
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );

    await fetchConversationDetail("bad/id?x=1", {
      baseUrl: "http://localhost:23313",
      fetchImpl: mockFetch,
    });
    expect(calls[0]?.url).toBe(
      "http://localhost:23313/api/v1/conversations/bad%2Fid%3Fx%3D1",
    );
  });
});
