import { Hono, type Context } from "hono";
import {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
  type NotificationReferenceType,
  type NotificationTargetRole,
  type NotificationType,
} from "@mini-airbnb/core";
import {
  countUnreadNotifications,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type DbInstance,
  type NotificationRecord,
} from "@mini-airbnb/db";
import { requireUser, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";

export interface NotificationItemDto {
  readonly id: string;
  readonly user_id: string;
  readonly type: NotificationType;
  readonly title: string;
  readonly body: string;
  readonly reference_type: NotificationReferenceType;
  readonly reference_id: string;
  readonly target_role: NotificationTargetRole | null;
  readonly read_at: string | null;
  readonly created_at: string;
}

export interface NotificationsListResponseDto {
  readonly notifications: NotificationItemDto[];
  readonly unread_count: number;
}

export interface UnreadNotificationCountResponseDto {
  readonly unread_count: number;
}

export interface MarkNotificationReadResponseDto {
  readonly notification: NotificationItemDto;
  readonly unread_count: number;
}

export interface MarkAllNotificationsReadResponseDto {
  readonly marked_count: number;
  readonly unread_count: number;
  readonly read_at: string;
}

export interface NotificationRouteDeps {
  readonly db: DbInstance;
  readonly now?: () => Date;
}

// Explicit projection enforces the strict OpenAPI NotificationItem contract (additionalProperties: false).
export function toNotificationItemDto(record: NotificationRecord): NotificationItemDto {
  const { notification } = record;
  return {
    id: notification.id,
    user_id: notification.userId,
    type: notification.type,
    title: notification.title,
    body: notification.body,
    reference_type: notification.referenceType,
    reference_id: notification.referenceId,
    target_role: record.targetRole,
    read_at: notification.readAt ? notification.readAt.toISOString() : null,
    created_at: notification.createdAt.toISOString(),
  };
}

function parseNotificationIdParam(
  c: Context<AppEnv>,
): { readonly ok: true; readonly id: string } | { readonly ok: false; readonly response: Response } {
  const parsed = notificationIdParamSchema.safeParse(c.req.param("notificationId"));
  if (!parsed.success) {
    return {
      ok: false,
      response: jsonError(c, 400, "VALIDATION_ERROR", "Invalid notification identifier.", {
        issues: parsed.error.issues.map((issue) => ({
          path: "notificationId",
          message: issue.message,
        })),
      }),
    };
  }

  return { ok: true, id: parsed.data };
}

export function notificationRoutes(deps: NotificationRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const getNow = deps.now ?? (() => new Date());

  router.use("*", async (c, next) => {
    // Set before and after next() so error responses built by app.onError also carry no-store.
    c.header("Cache-Control", "no-store");
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.get("/", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const parsedQuery = listNotificationsQuerySchema.safeParse({
      unread_only: c.req.query("unread_only"),
      limit: c.req.query("limit"),
    });
    if (!parsedQuery.success) {
      return jsonError(c, 400, "VALIDATION_ERROR", "Invalid notifications filter.", {
        issues: parsedQuery.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const result = await listUserNotifications(deps.db, {
      userId: authUser.id,
      unreadOnly: parsedQuery.data.unread_only,
      limit: parsedQuery.data.limit,
    });

    const response: NotificationsListResponseDto = {
      notifications: result.notifications.map(toNotificationItemDto),
      unread_count: result.unreadCount,
    };
    return c.json(response, 200);
  });

  // Register static routes before /:notificationId/read so path literals are never parsed as UUIDs.
  router.get("/unread-count", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const unreadCount = await countUnreadNotifications(deps.db, authUser.id);
    const response: UnreadNotificationCountResponseDto = {
      unread_count: unreadCount,
    };
    return c.json(response, 200);
  });

  router.post("/read-all", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const result = await markAllNotificationsRead(deps.db, {
      userId: authUser.id,
      now: getNow(),
    });

    const response: MarkAllNotificationsReadResponseDto = {
      marked_count: result.markedCount,
      unread_count: result.unreadCount,
      read_at: result.readAt.toISOString(),
    };
    return c.json(response, 200);
  });

  router.post("/:notificationId/read", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const idResult = parseNotificationIdParam(c);
    if (!idResult.ok) {
      return idResult.response;
    }

    const result = await markNotificationRead(deps.db, {
      notificationId: idResult.id,
      userId: authUser.id,
      now: getNow(),
    });

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOTIFICATION_NOT_FOUND", "Notification not found.", {});
      case "forbidden":
        return jsonError(
          c,
          403,
          "FORBIDDEN",
          "You do not have permission to access this notification.",
          {},
        );
      case "ok": {
        const response: MarkNotificationReadResponseDto = {
          notification: toNotificationItemDto(result.notification),
          unread_count: result.unreadCount,
        };
        return c.json(response, 200);
      }
    }
  });

  return router;
}
