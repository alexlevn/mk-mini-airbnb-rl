import { Hono, type Context } from "hono";
import {
  conversationIdParamSchema,
  createOrOpenConversationSchema,
  sendConversationMessageSchema,
  type BookingStatus,
  type ConversationRole,
  type NewMessageEmailParams,
  type NotificationService,
} from "@mini-airbnb/core";
import {
  createOrOpenConversation,
  getConversationDetailForUser,
  listUserConversations,
  markConversationMessagesRead,
  sendMessageInConversation,
  type ConversationBookingSummaryRecord,
  type ConversationLastMessageRecord,
  type ConversationParticipantRecord,
  type ConversationSummaryRecord,
  type DbInstance,
  type MessageRow,
} from "@mini-airbnb/db";
import { parseBody, type ParseBodyResult } from "../lib/parse-body.js";
import { requireUser, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";
import {
  toBookingListingSummaryDto,
  type BookingListingSummaryDto,
} from "./bookings.js";

export type SendNewMessageEmailFn = (params: NewMessageEmailParams) => Promise<void>;

export interface ConversationParticipantDto {
  readonly id: string;
  readonly full_name: string;
  readonly avatar_url: string | null;
}

export interface ConversationBookingSummaryDto {
  readonly id: string;
  readonly check_in: string;
  readonly check_out: string;
  readonly status: BookingStatus;
}

export interface ConversationLastMessageDto {
  readonly id: string;
  readonly sender_id: string;
  readonly body: string;
  readonly created_at: string;
}

export interface ConversationSummaryDto {
  readonly id: string;
  readonly listing_id: string;
  readonly booking_id: string | null;
  readonly guest_id: string;
  readonly host_id: string;
  readonly viewer_role: ConversationRole;
  readonly listing: BookingListingSummaryDto;
  readonly booking: ConversationBookingSummaryDto | null;
  readonly counterpart: ConversationParticipantDto;
  readonly last_message: ConversationLastMessageDto | null;
  readonly unread_count: number;
  readonly last_message_at: string | null;
  readonly created_at: string;
}

export interface ConversationMessageDto {
  readonly id: string;
  readonly conversation_id: string;
  readonly sender_id: string;
  readonly body: string;
  readonly read_at: string | null;
  readonly created_at: string;
}

export interface ConversationResponseDto {
  readonly conversation: ConversationSummaryDto;
}

export interface ConversationsListResponseDto {
  readonly conversations: ConversationSummaryDto[];
}

export interface ConversationDetailResponseDto {
  readonly conversation: ConversationSummaryDto;
  readonly messages: ConversationMessageDto[];
}

export interface SendConversationMessageResponseDto {
  readonly message: ConversationMessageDto;
  readonly conversation: ConversationSummaryDto;
}

export interface MarkConversationReadResponseDto {
  readonly conversation_id: string;
  readonly marked_count: number;
  readonly read_at: string;
}

export interface ConversationRouteDeps {
  readonly db: DbInstance;
  readonly notificationService: NotificationService;
  readonly now?: () => Date;
}

// Explicitly project only public profile and stay fields so full_address,
// check_in_instructions, email, and phone never enter conversation DTOs.
function toConversationParticipantDto(
  participant: ConversationParticipantRecord,
): ConversationParticipantDto {
  return {
    id: participant.id,
    full_name: participant.fullName,
    avatar_url: participant.avatarUrl,
  };
}

function toConversationBookingSummaryDto(
  booking: ConversationBookingSummaryRecord,
): ConversationBookingSummaryDto {
  return {
    id: booking.id,
    check_in: booking.checkIn,
    check_out: booking.checkOut,
    status: booking.status,
  };
}

function toConversationLastMessageDto(
  lastMessage: ConversationLastMessageRecord,
): ConversationLastMessageDto {
  return {
    id: lastMessage.id,
    sender_id: lastMessage.senderId,
    body: lastMessage.body,
    created_at: lastMessage.createdAt.toISOString(),
  };
}

export function toConversationSummaryDto(
  record: ConversationSummaryRecord,
): ConversationSummaryDto {
  const { conversation } = record;
  return {
    id: conversation.id,
    listing_id: conversation.listingId,
    booking_id: conversation.bookingId,
    guest_id: conversation.guestId,
    host_id: conversation.hostId,
    viewer_role: record.viewerRole,
    listing: toBookingListingSummaryDto(record.listing),
    booking: record.booking ? toConversationBookingSummaryDto(record.booking) : null,
    counterpart: toConversationParticipantDto(record.counterpart),
    last_message: record.lastMessage ? toConversationLastMessageDto(record.lastMessage) : null,
    unread_count: record.unreadCount,
    last_message_at: conversation.lastMessageAt ? conversation.lastMessageAt.toISOString() : null,
    created_at: conversation.createdAt.toISOString(),
  };
}

export function toConversationMessageDto(message: MessageRow): ConversationMessageDto {
  return {
    id: message.id,
    conversation_id: message.conversationId,
    sender_id: message.senderId,
    body: message.body,
    read_at: message.readAt ? message.readAt.toISOString() : null,
    created_at: message.createdAt.toISOString(),
  };
}

function parseConversationIdParam(
  c: Context<AppEnv>,
): { readonly ok: true; readonly id: string } | { readonly ok: false; readonly response: Response } {
  const parsed = conversationIdParamSchema.safeParse(c.req.param("conversationId"));
  if (!parsed.success) {
    return {
      ok: false,
      response: jsonError(c, 400, "VALIDATION_ERROR", "Invalid conversation identifier.", {
        issues: parsed.error.issues.map((issue) => ({
          path: "conversationId",
          message: issue.message,
        })),
      }),
    };
  }
  return { ok: true, id: parsed.data };
}

function mapParseBodyError<T>(
  c: Context<AppEnv>,
  result: Extract<ParseBodyResult<T>, { readonly ok: false }>,
  defaultField?: string,
): Response {
  if (result.reason === "too_large") {
    return jsonError(c, 413, "PAYLOAD_TOO_LARGE", result.message, {});
  }

  const baseDetails = result.details ?? {};
  if (defaultField !== undefined && result.reason === "schema") {
    const issues = Array.isArray(baseDetails.issues) ? baseDetails.issues : [];
    const hasFieldIssue = issues.some(
      (issue): issue is { readonly path: string } =>
        typeof issue === "object" &&
        issue !== null &&
        "path" in issue &&
        (issue as { readonly path?: unknown }).path === defaultField,
    );
    if (hasFieldIssue) {
      return jsonError(c, 400, "VALIDATION_ERROR", result.message, {
        ...baseDetails,
        field: defaultField,
      });
    }
  }

  return jsonError(c, 400, "VALIDATION_ERROR", result.message, baseDetails);
}

export function conversationRoutes(deps: ConversationRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const getNow = deps.now ?? (() => new Date());

  router.use("*", async (c, next) => {
    // Set before and after next() so error responses built by app.onError also carry no-store.
    c.header("Cache-Control", "no-store");
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.post("/", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const parsed = await parseBody(c.req.raw, createOrOpenConversationSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const result = await createOrOpenConversation(deps.db, {
      actorUserId: authUser.id,
      listingId: parsed.data.listing_id ?? undefined,
      bookingId: parsed.data.booking_id ?? undefined,
      now: getNow(),
    });

    switch (result.kind) {
      case "listing_not_found":
        return jsonError(c, 404, "LISTING_NOT_FOUND", "Listing not found.", {});
      case "booking_not_found":
        return jsonError(c, 404, "BOOKING_NOT_FOUND", "Booking not found.", {});
      case "listing_mismatch":
        return jsonError(
          c,
          400,
          "VALIDATION_ERROR",
          "Listing ID does not match the specified booking.",
          {
            field: "listing_id",
            issues: [
              {
                path: "listing_id",
                message: "Listing ID does not match the specified booking.",
              },
            ],
          },
        );
      case "forbidden":
        return jsonError(
          c,
          403,
          "FORBIDDEN",
          "You do not have permission to access this conversation.",
          {},
        );
      case "self_conversation":
        return jsonError(
          c,
          403,
          "SELF_CONVERSATION_NOT_ALLOWED",
          "Hosts cannot start a conversation on their own listing.",
          {},
        );
      case "listing_not_messageable":
        return jsonError(
          c,
          400,
          "LISTING_NOT_MESSAGEABLE",
          "This listing is not currently accepting new messages.",
          {},
        );
      case "created": {
        const response: ConversationResponseDto = {
          conversation: toConversationSummaryDto(result.conversation),
        };
        return c.json(response, 201);
      }
      case "existing": {
        const response: ConversationResponseDto = {
          conversation: toConversationSummaryDto(result.conversation),
        };
        return c.json(response, 200);
      }
    }
  });

  router.get("/", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const conversations = await listUserConversations(deps.db, authUser.id);
    const response: ConversationsListResponseDto = {
      conversations: conversations.map(toConversationSummaryDto),
    };
    return c.json(response, 200);
  });

  router.get("/:conversationId", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const idResult = parseConversationIdParam(c);
    if (!idResult.ok) {
      return idResult.response;
    }

    const result = await getConversationDetailForUser(deps.db, {
      conversationId: idResult.id,
      userId: authUser.id,
    });

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "CONVERSATION_NOT_FOUND", "Conversation not found.", {});
      case "forbidden":
        return jsonError(
          c,
          403,
          "FORBIDDEN",
          "You do not have permission to access this conversation.",
          {},
        );
      case "ok": {
        const response: ConversationDetailResponseDto = {
          conversation: toConversationSummaryDto(result.conversation),
          messages: result.messages.map(toConversationMessageDto),
        };
        return c.json(response, 200);
      }
    }
  });

  router.post("/:conversationId/messages", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const idResult = parseConversationIdParam(c);
    if (!idResult.ok) {
      return idResult.response;
    }

    const parsed = await parseBody(c.req.raw, sendConversationMessageSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed, "body");
    }

    const result = await sendMessageInConversation(deps.db, {
      conversationId: idResult.id,
      senderId: authUser.id,
      body: parsed.data.body,
      now: getNow(),
    });

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "CONVERSATION_NOT_FOUND", "Conversation not found.", {});
      case "forbidden":
        return jsonError(
          c,
          403,
          "FORBIDDEN",
          "You do not have permission to send messages in this conversation.",
          {},
        );
      case "sent": {
        const { emailNotification } = result;
        await deps.notificationService.dispatch({
          type: "new_message",
          recipientUserId: emailNotification.recipientUserId,
          recipientEmail: emailNotification.recipientEmail,
          recipientName: emailNotification.recipientName,
          senderName: emailNotification.senderName,
          senderRole: emailNotification.senderRole,
          listingTitle: emailNotification.listingTitle,
          conversationId: emailNotification.conversationId,
          messageBody: emailNotification.messageBody,
          sentAt: emailNotification.sentAt,
          createdAt: emailNotification.sentAt,
        });

        const response: SendConversationMessageResponseDto = {
          message: toConversationMessageDto(result.message),
          conversation: toConversationSummaryDto(result.conversation),
        };
        return c.json(response, 201);
      }
    }
  });

  router.post("/:conversationId/read", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const idResult = parseConversationIdParam(c);
    if (!idResult.ok) {
      return idResult.response;
    }

    const result = await markConversationMessagesRead(deps.db, {
      conversationId: idResult.id,
      userId: authUser.id,
      now: getNow(),
    });

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "CONVERSATION_NOT_FOUND", "Conversation not found.", {});
      case "forbidden":
        return jsonError(
          c,
          403,
          "FORBIDDEN",
          "You do not have permission to access this conversation.",
          {},
        );
      case "ok": {
        const response: MarkConversationReadResponseDto = {
          conversation_id: result.conversationId,
          marked_count: result.markedCount,
          read_at: result.readAt.toISOString(),
        };
        return c.json(response, 200);
      }
    }
  });

  return router;
}
