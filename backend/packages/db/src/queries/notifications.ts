import {
  DEFAULT_NOTIFICATIONS_LIMIT,
  MAX_NOTIFICATIONS_LIMIT,
  type CreateNotificationRecordInput,
  type NotificationTargetRole,
} from "@mini-airbnb/core";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "../client.js";
import { bookings, notifications, type NotificationRow } from "../schema.js";

export interface NotificationRecord {
  readonly notification: NotificationRow;
  readonly targetRole: NotificationTargetRole | null;
}

export interface ListUserNotificationsInput {
  readonly userId: string;
  readonly unreadOnly?: boolean;
  readonly limit?: number;
}

export interface ListUserNotificationsResult {
  readonly notifications: NotificationRecord[];
  readonly unreadCount: number;
}

export interface MarkNotificationReadInput {
  readonly notificationId: string;
  readonly userId: string;
  readonly now?: Date;
}

export type MarkNotificationReadResult =
  | {
      readonly kind: "ok";
      readonly notification: NotificationRecord;
      readonly unreadCount: number;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" };

export interface MarkAllNotificationsReadInput {
  readonly userId: string;
  readonly now?: Date;
}

export interface MarkAllNotificationsReadResult {
  readonly markedCount: number;
  readonly unreadCount: number;
  readonly readAt: Date;
}

function assertValidDate(value: Date, label: string): void {
  if (Number.isNaN(value.getTime())) {
    throw new Error(`${label} must be a valid Date.`);
  }
}

export async function resolveNotificationTargetRoles(
  db: Database,
  rows: readonly NotificationRow[],
): Promise<NotificationRecord[]> {
  if (rows.length === 0) {
    return [];
  }

  const cancelledBookingIds = Array.from(
    new Set(
      rows
        .filter(
          (row) =>
            row.type === "booking_cancelled" &&
            row.referenceType === "booking",
        )
        .map((row) => row.referenceId),
    ),
  );

  // Batch lookup avoids N+1 queries when listing cancelled booking notifications.
  const bookingGuestById = new Map<string, string>();
  if (cancelledBookingIds.length > 0) {
    const bookingRows = await db
      .select({
        id: bookings.id,
        guestId: bookings.guestId,
      })
      .from(bookings)
      .where(inArray(bookings.id, cancelledBookingIds));

    for (const bookingRow of bookingRows) {
      bookingGuestById.set(bookingRow.id, bookingRow.guestId);
    }
  }

  return rows.map((row) => {
    let targetRole: NotificationTargetRole | null;

    switch (row.type) {
      case "booking_requested":
      case "new_review":
        targetRole = "host";
        break;
      case "booking_confirmed":
      case "booking_declined":
      case "booking_expired":
      case "booking_completed":
        targetRole = "guest";
        break;
      case "new_message":
        targetRole = null;
        break;
      case "booking_cancelled": {
        const bookingGuestId = bookingGuestById.get(row.referenceId);
        // Fall back to null if the referenced booking was deleted so the list never breaks.
        if (bookingGuestId === undefined) {
          targetRole = null;
        } else {
          targetRole = bookingGuestId === row.userId ? "guest" : "host";
        }
        break;
      }
      default: {
        const exhaustiveCheck: never = row.type;
        throw new Error(`Unhandled notification type: ${String(exhaustiveCheck)}`);
      }
    }

    return {
      notification: row,
      targetRole,
    };
  });
}

export async function createNotification(
  db: Database,
  input: CreateNotificationRecordInput,
): Promise<NotificationRow> {
  if (input.createdAt !== undefined) {
    assertValidDate(input.createdAt, "Notification createdAt");
  }

  const [created] = await db
    .insert(notifications)
    .values({
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      ...(input.createdAt !== undefined ? { createdAt: input.createdAt } : {}),
    })
    .returning();

  if (!created) {
    throw new Error("Failed to insert notification record.");
  }

  return created;
}

export async function countUnreadNotifications(
  db: Database,
  userId: string,
): Promise<number> {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`.mapWith(Number),
    })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));

  return row?.count ?? 0;
}

export async function listUserNotifications(
  db: Database,
  input: ListUserNotificationsInput,
): Promise<ListUserNotificationsResult> {
  const rawLimit = input.limit ?? DEFAULT_NOTIFICATIONS_LIMIT;
  if (
    !Number.isSafeInteger(rawLimit) ||
    rawLimit < 1 ||
    rawLimit > MAX_NOTIFICATIONS_LIMIT
  ) {
    throw new RangeError(
      `Notifications limit must be an integer between 1 and ${MAX_NOTIFICATIONS_LIMIT}.`,
    );
  }

  const conditions = [eq(notifications.userId, input.userId)];
  if (input.unreadOnly === true) {
    conditions.push(isNull(notifications.readAt));
  }

  // Run sequentially because `db` may be a single-client transaction where concurrent queries warn in `pg`.
  const rows = await db
    .select()
    .from(notifications)
    .where(and(...conditions))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(rawLimit);

  const records = await resolveNotificationTargetRoles(db, rows);
  const unreadCount = await countUnreadNotifications(db, input.userId);

  return {
    notifications: records,
    unreadCount,
  };
}

export async function markNotificationRead(
  db: Database,
  input: MarkNotificationReadInput,
): Promise<MarkNotificationReadResult> {
  const effectiveNow = input.now ?? new Date();
  assertValidDate(effectiveNow, "Notification read timestamp");

  const [existing] = await db
    .select()
    .from(notifications)
    .where(eq(notifications.id, input.notificationId))
    .limit(1);

  if (!existing) {
    return { kind: "not_found" };
  }

  if (existing.userId !== input.userId) {
    return { kind: "forbidden" };
  }

  let finalRow: NotificationRow = existing;
  if (existing.readAt === null) {
    const [updated] = await db
      .update(notifications)
      .set({ readAt: effectiveNow })
      .where(
        and(
          eq(notifications.id, existing.id),
          eq(notifications.userId, input.userId),
          isNull(notifications.readAt),
        ),
      )
      .returning();

    if (updated) {
      finalRow = updated;
    } else {
      // Another concurrent call already set read_at (or deleted the row); reload to preserve read_at.
      const [refetched] = await db
        .select()
        .from(notifications)
        .where(eq(notifications.id, existing.id))
        .limit(1);

      if (!refetched) {
        return { kind: "not_found" };
      }

      finalRow = refetched;
    }
  }

  const [resolved] = await resolveNotificationTargetRoles(db, [finalRow]);
  if (!resolved) {
    throw new Error("Failed to resolve notification target role.");
  }

  const unreadCount = await countUnreadNotifications(db, input.userId);

  return {
    kind: "ok",
    notification: resolved,
    unreadCount,
  };
}

export async function markAllNotificationsRead(
  db: Database,
  input: MarkAllNotificationsReadInput,
): Promise<MarkAllNotificationsReadResult> {
  const effectiveNow = input.now ?? new Date();
  assertValidDate(effectiveNow, "Notification read-all timestamp");

  const updatedRows = await db
    .update(notifications)
    .set({ readAt: effectiveNow })
    .where(
      and(eq(notifications.userId, input.userId), isNull(notifications.readAt)),
    )
    .returning({ id: notifications.id });

  const unreadCount = await countUnreadNotifications(db, input.userId);

  return {
    markedCount: updatedRows.length,
    unreadCount,
    readAt: effectiveNow,
  };
}
