import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import YAML from "yaml";
import {
  DEFAULT_FROM_EMAIL,
  DEFAULT_NOTIFICATIONS_LIMIT,
  MAX_NOTIFICATIONS_LIMIT,
  MAX_NOTIFICATION_BODY_LENGTH,
  MAX_NOTIFICATION_TITLE_LENGTH,
  NOTIFICATION_POLL_INTERVAL_MS,
  NOTIFICATION_REFERENCE_TYPES,
  NOTIFICATION_TARGET_ROLES,
  NOTIFICATION_TYPES,
  buildNewReviewEmail,
  listNotificationsQuerySchema,
  notificationIdParamSchema,
  notificationReferenceTypeSchema,
  notificationTargetRoleSchema,
  notificationTypeSchema,
  sendNewReviewEmail,
  truncateNotificationText,
} from "./index.js";

const VALID_NOTIFICATION_ID = "11111111-1111-4111-8111-111111111111";
const VALID_LISTING_ID = "22222222-2222-4222-8222-222222222222";

describe("notification-schemas constants and enum validation", () => {
  it("exports expected notification enums, limits, and polling interval", () => {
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
    expect(NOTIFICATION_POLL_INTERVAL_MS).toBe(5_000);

    for (const type of NOTIFICATION_TYPES) {
      expect(notificationTypeSchema.safeParse(type).success).toBe(true);
    }
    expect(notificationTypeSchema.safeParse("unknown_type").success).toBe(false);

    for (const refType of NOTIFICATION_REFERENCE_TYPES) {
      expect(notificationReferenceTypeSchema.safeParse(refType).success).toBe(true);
    }
    expect(notificationReferenceTypeSchema.safeParse("review").success).toBe(false);

    expect(notificationTargetRoleSchema.safeParse("guest").success).toBe(true);
    expect(notificationTargetRoleSchema.safeParse("host").success).toBe(true);
    expect(notificationTargetRoleSchema.safeParse("admin").success).toBe(false);
  });

  it("validates notificationIdParamSchema UUIDs", () => {
    expect(notificationIdParamSchema.safeParse(VALID_NOTIFICATION_ID).success).toBe(true);
    expect(notificationIdParamSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(notificationIdParamSchema.safeParse("").success).toBe(false);
  });
});

describe("listNotificationsQuerySchema", () => {
  it("applies default values when query parameters are omitted", () => {
    const parsed = listNotificationsQuerySchema.safeParse({});
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        unread_only: false,
        limit: 50,
      });
    }
  });

  it("parses valid unread_only and limit boundary values", () => {
    const unreadTrueMin = listNotificationsQuerySchema.safeParse({
      unread_only: "true",
      limit: "1",
    });
    expect(unreadTrueMin.success).toBe(true);
    if (unreadTrueMin.success) {
      expect(unreadTrueMin.data).toEqual({
        unread_only: true,
        limit: 1,
      });
    }

    const unreadFalseMax = listNotificationsQuerySchema.safeParse({
      unread_only: "false",
      limit: "100",
    });
    expect(unreadFalseMax.success).toBe(true);
    if (unreadFalseMax.success) {
      expect(unreadFalseMax.data).toEqual({
        unread_only: false,
        limit: 100,
      });
    }
  });

  it("rejects invalid unread_only and out-of-range or malformed limit values", () => {
    for (const invalidUnread of ["yes", "1", "0", "TRUE", ""]) {
      const result = listNotificationsQuerySchema.safeParse({
        unread_only: invalidUnread,
      });
      expect(result.success, `unread_only=${invalidUnread} should fail`).toBe(false);
    }

    for (const invalidLimit of ["0", "-1", "101", "abc", "12.5", "", "   "]) {
      const result = listNotificationsQuerySchema.safeParse({
        limit: invalidLimit,
      });
      expect(result.success, `limit=${invalidLimit} should fail`).toBe(false);
    }
  });
});

describe("truncateNotificationText", () => {
  it("trims whitespace, collapses newlines/tabs, and removes NUL bytes", () => {
    expect(
      truncateNotificationText("  Hello\r\n\n  world\t\0from   Mini-airbnb  ", 160),
    ).toBe("Hello world from Mini-airbnb");
  });

  it("keeps text untouched at exact 160 and 500 boundaries and truncates with ellipsis when exceeding", () => {
    const exactTitle = "a".repeat(MAX_NOTIFICATION_TITLE_LENGTH);
    expect(
      truncateNotificationText(exactTitle, MAX_NOTIFICATION_TITLE_LENGTH),
    ).toBe(exactTitle);

    const overTitle = "b".repeat(MAX_NOTIFICATION_TITLE_LENGTH + 25);
    const truncatedTitle = truncateNotificationText(
      overTitle,
      MAX_NOTIFICATION_TITLE_LENGTH,
    );
    expect(truncatedTitle.length).toBe(MAX_NOTIFICATION_TITLE_LENGTH);
    expect(truncatedTitle.endsWith("...")).toBe(true);

    const exactBody = "c".repeat(MAX_NOTIFICATION_BODY_LENGTH);
    expect(
      truncateNotificationText(exactBody, MAX_NOTIFICATION_BODY_LENGTH),
    ).toBe(exactBody);

    const overBody = `Intro line\n\n${"d".repeat(MAX_NOTIFICATION_BODY_LENGTH + 40)}`;
    const truncatedBody = truncateNotificationText(
      overBody,
      MAX_NOTIFICATION_BODY_LENGTH,
    );
    expect(truncatedBody.length).toBeLessThanOrEqual(MAX_NOTIFICATION_BODY_LENGTH);
    expect(truncatedBody.endsWith("...")).toBe(true);
    expect(truncatedBody).not.toContain("\n");
  });

  it("handles very small maxLength, avoids splitting surrogate pairs, and rejects invalid maxLength", () => {
    expect(truncateNotificationText("Hello", 3)).toBe("Hel");
    expect(truncateNotificationText("Hello", 1)).toBe("H");
    expect(truncateNotificationText("   ", 160)).toBe("");

    // Emoji occupies 2 UTF-16 code units; cutting mid-pair at index 3 must drop the lone high surrogate.
    const emojiTruncated = truncateNotificationText("ab🏠cde", 6);
    expect(emojiTruncated).toBe("ab...");
    expect(emojiTruncated.length).toBeLessThanOrEqual(6);

    expect(() => truncateNotificationText("Hello", 0)).toThrow(RangeError);
    expect(() => truncateNotificationText("Hello", -5)).toThrow(RangeError);
  });
});

describe("buildNewReviewEmail and sendNewReviewEmail", () => {
  it("escapes HTML, sanitizes subject headers, and links to /listings/{listingId}", () => {
    const email = buildNewReviewEmail({
      to: "host@example.com",
      hostName: "Alex <Host>",
      guestName: "Taylor\r\nGuest",
      listingTitle: "Harbor Loft\nView",
      listingId: VALID_LISTING_ID,
      rating: 5,
      comment: '<script>alert("xss")</script> Sparkling clean & super cozy!',
      webBaseUrl: "http://localhost:3514/",
    });

    expect(email.from).toBe(DEFAULT_FROM_EMAIL);
    expect(email.to).toBe("host@example.com");
    expect(email.subject).toBe("New 5-star review: Harbor Loft View");
    expect(email.subject).not.toContain("\r");
    expect(email.subject).not.toContain("\n");
    expect(email.text).toContain(`http://localhost:3514/listings/${VALID_LISTING_ID}`);
    expect(email.text).toContain("5/5 stars");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).toContain("Alex &lt;Host&gt;");
    expect(email.html).toContain(
      `href="http://localhost:3514/listings/${VALID_LISTING_ID}"`,
    );
  });

  it("dispatches built review email through transport and rejects out-of-range ratings", async () => {
    const sendMail = vi.fn().mockResolvedValue(undefined);
    await sendNewReviewEmail(
      { sendMail },
      {
        to: "host@example.com",
        hostName: "Alex",
        guestName: "Taylor",
        listingTitle: "Harbor Loft",
        listingId: VALID_LISTING_ID,
        rating: 4,
        comment: "Great communication and spotless kitchen.",
        webBaseUrl: "http://localhost:3514",
      },
    );

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: DEFAULT_FROM_EMAIL,
        to: "host@example.com",
        subject: "New 4-star review: Harbor Loft",
      }),
    );

    expect(() =>
      buildNewReviewEmail({
        to: "host@example.com",
        hostName: "Alex",
        guestName: "Taylor",
        listingTitle: "Harbor Loft",
        listingId: VALID_LISTING_ID,
        rating: 6,
        comment: "Invalid rating",
        webBaseUrl: "http://localhost:3514",
      }),
    ).toThrow(RangeError);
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

describe("OpenAPI notification contract parity", () => {
  it("defines all 4 notification endpoints and strict schemas in contracts/openapi.yaml", () => {
    const specPath = path.resolve(
      import.meta.dirname,
      "../../../../contracts/openapi.yaml",
    );
    const spec = YAML.parse(fs.readFileSync(specPath, "utf8")) as OpenApiDocument;

    const listOp = spec.paths["/api/v1/notifications"]?.get;
    expect(listOp?.operationId).toBe("listNotifications");
    expect(listOp?.tags).toEqual(["Notifications"]);
    for (const status of ["200", "400", "401"]) {
      expect(listOp?.responses).toHaveProperty(status);
    }

    const unreadCountOp = spec.paths["/api/v1/notifications/unread-count"]?.get;
    expect(unreadCountOp?.operationId).toBe("getUnreadNotificationCount");
    expect(unreadCountOp?.tags).toEqual(["Notifications"]);
    for (const status of ["200", "401"]) {
      expect(unreadCountOp?.responses).toHaveProperty(status);
    }

    const readAllOp = spec.paths["/api/v1/notifications/read-all"]?.post;
    expect(readAllOp?.operationId).toBe("markAllNotificationsRead");
    expect(readAllOp?.tags).toEqual(["Notifications"]);
    for (const status of ["200", "401"]) {
      expect(readAllOp?.responses).toHaveProperty(status);
    }

    const readOneOp = spec.paths["/api/v1/notifications/{notificationId}/read"]?.post;
    expect(readOneOp?.operationId).toBe("markNotificationRead");
    expect(readOneOp?.tags).toEqual(["Notifications"]);
    for (const status of ["200", "400", "401", "403", "404"]) {
      expect(readOneOp?.responses).toHaveProperty(status);
    }

    expect(spec.components.schemas.NotificationType?.enum).toEqual([
      ...NOTIFICATION_TYPES,
    ]);
    expect(spec.components.schemas.NotificationReferenceType?.enum).toEqual([
      ...NOTIFICATION_REFERENCE_TYPES,
    ]);
    expect(spec.components.schemas.NotificationTargetRole?.enum).toEqual([
      ...NOTIFICATION_TARGET_ROLES,
    ]);

    const objectSchemas = [
      "NotificationItem",
      "NotificationsListResponse",
      "UnreadNotificationCountResponse",
      "MarkNotificationReadResponse",
      "MarkAllNotificationsReadResponse",
    ] as const;

    for (const name of objectSchemas) {
      expect(
        spec.components.schemas[name]?.additionalProperties,
        `${name} must forbid additionalProperties`,
      ).toBe(false);
    }

    const itemKeys = Object.keys(
      spec.components.schemas.NotificationItem?.properties ?? {},
    );
    expect(itemKeys).toEqual([
      "id",
      "user_id",
      "type",
      "title",
      "body",
      "reference_type",
      "reference_id",
      "target_role",
      "read_at",
      "created_at",
    ]);
    expect(spec.components.schemas.NotificationItem?.required).toEqual(itemKeys);
  });
});
