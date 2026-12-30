import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import YAML from "yaml";
import {
  CONVERSATION_POLL_INTERVAL_MS,
  CONVERSATION_ROLES,
  DEFAULT_FROM_EMAIL,
  MAX_MESSAGE_BODY_LENGTH,
  MAX_NEW_MESSAGE_EMAIL_PREVIEW_LENGTH,
  buildNewMessageEmail,
  conversationIdParamSchema,
  conversationRoleSchema,
  createOrOpenConversationSchema,
  sendConversationMessageSchema,
  sendNewMessageEmail,
} from "./index.js";

const VALID_LISTING_ID = "11111111-1111-4111-8111-111111111111";
const VALID_BOOKING_ID = "22222222-2222-4222-8222-222222222222";
const VALID_CONVERSATION_ID = "33333333-3333-4333-8333-333333333333";

describe("conversation-schemas constants and validation", () => {
  it("exports expected conversation roles, body limit, and polling interval", () => {
    expect(CONVERSATION_ROLES).toEqual(["guest", "host"]);
    expect(MAX_MESSAGE_BODY_LENGTH).toBe(2000);
    expect(CONVERSATION_POLL_INTERVAL_MS).toBe(5_000);
    expect(conversationRoleSchema.safeParse("guest").success).toBe(true);
    expect(conversationRoleSchema.safeParse("host").success).toBe(true);
    expect(conversationRoleSchema.safeParse("admin").success).toBe(false);
  });

  it("validates conversationIdParamSchema UUIDs", () => {
    expect(conversationIdParamSchema.safeParse(VALID_CONVERSATION_ID).success).toBe(true);
    expect(conversationIdParamSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(conversationIdParamSchema.safeParse("").success).toBe(false);
  });

  it("validates createOrOpenConversationSchema boundary cases", () => {
    expect(createOrOpenConversationSchema.safeParse({}).success).toBe(false);
    expect(
      createOrOpenConversationSchema.safeParse({
        listing_id: null,
        booking_id: null,
      }).success,
    ).toBe(false);

    const listingOnly = createOrOpenConversationSchema.safeParse({
      listing_id: VALID_LISTING_ID,
      booking_id: null,
    });
    expect(listingOnly.success).toBe(true);
    if (listingOnly.success) {
      expect(listingOnly.data).toEqual({
        listing_id: VALID_LISTING_ID,
        booking_id: undefined,
      });
    }

    const bookingOnly = createOrOpenConversationSchema.safeParse({
      booking_id: VALID_BOOKING_ID,
    });
    expect(bookingOnly.success).toBe(true);
    if (bookingOnly.success) {
      expect(bookingOnly.data).toEqual({
        listing_id: undefined,
        booking_id: VALID_BOOKING_ID,
      });
    }

    const both = createOrOpenConversationSchema.safeParse({
      listing_id: VALID_LISTING_ID,
      booking_id: VALID_BOOKING_ID,
    });
    expect(both.success).toBe(true);
    if (both.success) {
      expect(both.data).toEqual({
        listing_id: VALID_LISTING_ID,
        booking_id: VALID_BOOKING_ID,
      });
    }

    expect(
      createOrOpenConversationSchema.safeParse({
        listing_id: "invalid-uuid",
      }).success,
    ).toBe(false);
    expect(
      createOrOpenConversationSchema.safeParse({
        booking_id: "invalid-uuid",
      }).success,
    ).toBe(false);
    expect(
      createOrOpenConversationSchema.safeParse({
        listing_id: VALID_LISTING_ID,
        extra: "unexpected",
      }).success,
    ).toBe(false);
  });

  it("validates sendConversationMessageSchema trimming, NUL bytes, length limits, and strict keys", () => {
    const trimmed = sendConversationMessageSchema.safeParse({
      body: "  Hi, what time is check-in?  ",
    });
    expect(trimmed.success).toBe(true);
    if (trimmed.success) {
      expect(trimmed.data).toEqual({ body: "Hi, what time is check-in?" });
    }

    const empty = sendConversationMessageSchema.safeParse({ body: "" });
    expect(empty.success).toBe(false);
    if (!empty.success) {
      expect(empty.error.issues[0]?.path).toEqual(["body"]);
    }

    const whitespaceOnly = sendConversationMessageSchema.safeParse({
      body: "   \n\t  ",
    });
    expect(whitespaceOnly.success).toBe(false);
    if (!whitespaceOnly.success) {
      expect(whitespaceOnly.error.issues[0]?.path).toEqual(["body"]);
    }

    const withNullByte = sendConversationMessageSchema.safeParse({
      body: "Hello\0world",
    });
    expect(withNullByte.success).toBe(false);
    if (!withNullByte.success) {
      expect(withNullByte.error.issues[0]?.path).toEqual(["body"]);
    }

    const exactMax = sendConversationMessageSchema.safeParse({
      body: "a".repeat(MAX_MESSAGE_BODY_LENGTH),
    });
    expect(exactMax.success).toBe(true);

    const overMax = sendConversationMessageSchema.safeParse({
      body: "a".repeat(MAX_MESSAGE_BODY_LENGTH + 1),
    });
    expect(overMax.success).toBe(false);
    if (!overMax.success) {
      expect(overMax.error.issues[0]?.path).toEqual(["body"]);
    }

    expect(
      sendConversationMessageSchema.safeParse({
        body: "Hello",
        extra: true,
      }).success,
    ).toBe(false);
  });
});

describe("buildNewMessageEmail and sendNewMessageEmail", () => {
  it("escapes HTML, truncates long previews to <= 300 chars, and links to /inbox/{id}", () => {
    const longBody = `<script>alert("xss")</script> ${"x".repeat(400)}`;
    const email = buildNewMessageEmail({
      to: "host@example.com",
      recipientName: "Alex <Host>",
      senderName: "Taylor\r\nGuest",
      senderRole: "guest",
      listingTitle: "Sunny Loft\nSuite",
      conversationId: VALID_CONVERSATION_ID,
      messageBody: longBody,
      sentAt: new Date("2027-06-10T14:30:00.000Z"),
      webBaseUrl: "http://localhost:3514/",
    });

    expect(email.from).toBe(DEFAULT_FROM_EMAIL);
    expect(email.to).toBe("host@example.com");
    expect(email.subject).not.toContain("\r");
    expect(email.subject).not.toContain("\n");
    expect(email.subject).toBe("New message from Taylor Guest: Sunny Loft Suite");
    expect(email.text).toContain(
      `http://localhost:3514/inbox/${VALID_CONVERSATION_ID}`,
    );
    expect(email.text).toContain("Jun 10, 2027");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).toContain("Alex &lt;Host&gt;");
    expect(email.html).toContain(
      `href="http://localhost:3514/inbox/${VALID_CONVERSATION_ID}"`,
    );

    const previewLine = email.text
      .split("\n")
      .find((line) => line.startsWith('Message: "'));
    expect(previewLine).toBeDefined();
    const extractedPreview = previewLine?.slice('Message: "'.length, -1) ?? "";
    expect(extractedPreview.length).toBeLessThanOrEqual(
      MAX_NEW_MESSAGE_EMAIL_PREVIEW_LENGTH,
    );
    expect(extractedPreview.endsWith("...")).toBe(true);
  });

  it("dispatches built email through the provided transport", async () => {
    const sendMail = vi.fn().mockResolvedValue(undefined);
    await sendNewMessageEmail(
      { sendMail },
      {
        to: "guest@example.com",
        recipientName: "Taylor",
        senderName: "Alex",
        senderRole: "host",
        listingTitle: "Harbor Studio",
        conversationId: VALID_CONVERSATION_ID,
        messageBody: "Early check-in at 2 PM works great.",
        sentAt: "2027-06-11T09:15:00.000Z",
        webBaseUrl: "http://localhost:3514",
      },
    );

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: DEFAULT_FROM_EMAIL,
        to: "guest@example.com",
        subject: "New message from Alex: Harbor Studio",
      }),
    );
  });
});

interface OpenApiDocument {
  paths: Record<
    string,
    Record<
      string,
      {
        operationId?: string;
        tags?: string[];
        responses?: Record<string, unknown>;
      }
    >
  >;
  components: {
    schemas: Record<
      string,
      {
        enum?: string[];
        additionalProperties?: boolean;
        required?: string[];
        properties?: Record<string, unknown>;
      }
    >;
  };
}

describe("OpenAPI conversation contract parity", () => {
  it("defines all 5 conversation endpoints and strict privacy-safe schemas in contracts/openapi.yaml", () => {
    const specPath = path.resolve(
      import.meta.dirname,
      "../../../../contracts/openapi.yaml",
    );
    const spec = YAML.parse(fs.readFileSync(specPath, "utf8")) as OpenApiDocument;

    const createOp = spec.paths["/api/v1/conversations"]?.post;
    expect(createOp?.operationId).toBe("createOrOpenConversation");
    for (const status of ["200", "201", "400", "401", "403", "404"]) {
      expect(createOp?.responses).toHaveProperty(status);
    }

    const listOp = spec.paths["/api/v1/conversations"]?.get;
    expect(listOp?.operationId).toBe("listConversations");
    for (const status of ["200", "401"]) {
      expect(listOp?.responses).toHaveProperty(status);
    }

    const detailOp = spec.paths["/api/v1/conversations/{conversationId}"]?.get;
    expect(detailOp?.operationId).toBe("getConversationDetail");
    for (const status of ["200", "400", "401", "403", "404"]) {
      expect(detailOp?.responses).toHaveProperty(status);
    }

    const sendOp = spec.paths["/api/v1/conversations/{conversationId}/messages"]?.post;
    expect(sendOp?.operationId).toBe("sendConversationMessage");
    for (const status of ["201", "400", "401", "403", "404"]) {
      expect(sendOp?.responses).toHaveProperty(status);
    }

    const readOp = spec.paths["/api/v1/conversations/{conversationId}/read"]?.post;
    expect(readOp?.operationId).toBe("markConversationRead");
    for (const status of ["200", "400", "401", "403", "404"]) {
      expect(readOp?.responses).toHaveProperty(status);
    }

    expect(spec.components.schemas.ConversationRole?.enum).toEqual([
      ...CONVERSATION_ROLES,
    ]);

    const objectSchemas = [
      "ConversationParticipant",
      "ConversationBookingSummary",
      "ConversationLastMessage",
      "ConversationSummary",
      "ConversationMessage",
      "CreateOrOpenConversationRequest",
      "SendConversationMessageRequest",
      "ConversationResponse",
      "ConversationsListResponse",
      "ConversationDetailResponse",
      "SendConversationMessageResponse",
      "MarkConversationReadResponse",
    ] as const;

    for (const name of objectSchemas) {
      expect(
        spec.components.schemas[name]?.additionalProperties,
        `${name} must forbid additionalProperties`,
      ).toBe(false);
    }

    const participantKeys = Object.keys(
      spec.components.schemas.ConversationParticipant?.properties ?? {},
    );
    expect(participantKeys).toEqual(["id", "full_name", "avatar_url"]);
    expect(participantKeys).not.toContain("email");
    expect(participantKeys).not.toContain("phone");

    const summaryKeys = Object.keys(
      spec.components.schemas.ConversationSummary?.properties ?? {},
    );
    expect(summaryKeys).not.toContain("full_address");
    expect(summaryKeys).not.toContain("check_in_instructions");
    expect(summaryKeys).not.toContain("email");
    expect(summaryKeys).not.toContain("phone");
    expect(spec.components.schemas.ConversationSummary?.required).toHaveLength(13);
  });
});
