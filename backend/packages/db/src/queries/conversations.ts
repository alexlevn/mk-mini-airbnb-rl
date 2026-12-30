import type { BookingStatus, ConversationRole } from "@mini-airbnb/core";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { Database } from "../client.js";
import {
  bookings,
  conversations,
  listingPhotos,
  listings,
  messages,
  users,
  type ConversationRow,
  type MessageRow,
} from "../schema.js";
import type { BookingListingSummaryRecord } from "./bookings.js";

export interface ConversationParticipantRecord {
  readonly id: string;
  readonly fullName: string;
  readonly avatarUrl: string | null;
}

export interface ConversationBookingSummaryRecord {
  readonly id: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly status: BookingStatus;
}

export interface ConversationLastMessageRecord {
  readonly id: string;
  readonly senderId: string;
  readonly body: string;
  readonly createdAt: Date;
}

export interface ConversationSummaryRecord {
  readonly conversation: ConversationRow;
  readonly viewerRole: ConversationRole;
  readonly listing: BookingListingSummaryRecord;
  readonly booking: ConversationBookingSummaryRecord | null;
  readonly counterpart: ConversationParticipantRecord;
  readonly lastMessage: ConversationLastMessageRecord | null;
  readonly unreadCount: number;
}

export interface ConversationEmailNotificationRecord {
  readonly recipientUserId: string;
  readonly recipientEmail: string;
  readonly recipientName: string;
  readonly senderName: string;
  readonly senderRole: ConversationRole;
  readonly listingTitle: string;
  readonly conversationId: string;
  readonly messageBody: string;
  readonly sentAt: Date;
}

export interface CreateOrOpenConversationDbInput {
  readonly actorUserId: string;
  readonly listingId?: string;
  readonly bookingId?: string;
  readonly now?: Date;
}

export type CreateOrOpenConversationResult =
  | {
      readonly kind: "created" | "existing";
      readonly conversation: ConversationSummaryRecord;
    }
  | { readonly kind: "listing_not_found" }
  | { readonly kind: "booking_not_found" }
  | { readonly kind: "listing_mismatch" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "self_conversation" }
  | { readonly kind: "listing_not_messageable" };

export interface GetConversationDetailDbInput {
  readonly conversationId: string;
  readonly userId: string;
}

export type GetConversationDetailResult =
  | {
      readonly kind: "ok";
      readonly conversation: ConversationSummaryRecord;
      readonly messages: MessageRow[];
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" };

export interface SendMessageInConversationDbInput {
  readonly conversationId: string;
  readonly senderId: string;
  readonly body: string;
  readonly now?: Date;
}

export type SendMessageInConversationResult =
  | {
      readonly kind: "sent";
      readonly message: MessageRow;
      readonly conversation: ConversationSummaryRecord;
      readonly emailNotification: ConversationEmailNotificationRecord;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" };

export interface MarkConversationMessagesReadDbInput {
  readonly conversationId: string;
  readonly userId: string;
  readonly now?: Date;
}

export type MarkConversationMessagesReadResult =
  | {
      readonly kind: "ok";
      readonly conversationId: string;
      readonly markedCount: number;
      readonly readAt: Date;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" };

async function fetchCoverPhotoUrlsByListingIds(
  db: Database,
  listingIds: readonly string[],
): Promise<Map<string, string>> {
  const coverByListingId = new Map<string, string>();
  if (listingIds.length === 0) {
    return coverByListingId;
  }

  const uniqueListingIds = Array.from(new Set(listingIds));
  const photos = await db
    .select({
      listingId: listingPhotos.listingId,
      url: listingPhotos.url,
    })
    .from(listingPhotos)
    .where(inArray(listingPhotos.listingId, uniqueListingIds))
    .orderBy(
      asc(listingPhotos.sortOrder),
      asc(listingPhotos.createdAt),
      asc(listingPhotos.id),
    );

  for (const photo of photos) {
    if (!coverByListingId.has(photo.listingId)) {
      coverByListingId.set(photo.listingId, photo.url);
    }
  }

  return coverByListingId;
}

async function hydrateConversationSummaries(
  db: Database,
  rows: readonly ConversationRow[],
  viewerUserId: string,
): Promise<ConversationSummaryRecord[]> {
  if (rows.length === 0) {
    return [];
  }

  const conversationIds = rows.map((row) => row.id);
  const listingIds = Array.from(new Set(rows.map((row) => row.listingId)));
  const bookingIds = Array.from(
    new Set(
      rows
        .map((row) => row.bookingId)
        .filter((id): id is string => id !== null),
    ),
  );
  const counterpartIds = Array.from(
    new Set(
      rows.map((row) =>
        row.guestId === viewerUserId ? row.hostId : row.guestId,
      ),
    ),
  );

  // Project only privacy-safe listing and user columns so full_address, check_in_instructions,
  // email, and phone never leave PostgreSQL in conversation DTOs.
  // Run sequentially so callers can safely pass a single-client DbTransaction without pg concurrent-query warnings.
  const listingRows = await db
    .select({
      id: listings.id,
      title: listings.title,
      propertyType: listings.propertyType,
      city: listings.city,
      neighborhood: listings.neighborhood,
    })
    .from(listings)
    .where(inArray(listings.id, listingIds));

  const coverByListingId = await fetchCoverPhotoUrlsByListingIds(db, listingIds);

  const bookingRows =
    bookingIds.length > 0
      ? await db
          .select({
            id: bookings.id,
            checkIn: bookings.checkIn,
            checkOut: bookings.checkOut,
            status: bookings.status,
          })
          .from(bookings)
          .where(inArray(bookings.id, bookingIds))
      : [];

  const counterpartRows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(inArray(users.id, counterpartIds));

  const lastMessageRows = await db
    .selectDistinctOn([messages.conversationId], {
      id: messages.id,
      conversationId: messages.conversationId,
      senderId: messages.senderId,
      body: messages.body,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(inArray(messages.conversationId, conversationIds))
    .orderBy(
      messages.conversationId,
      desc(messages.createdAt),
      desc(messages.id),
    );

  const unreadRows = await db
    .select({
      conversationId: messages.conversationId,
      unreadCount: sql<number>`count(*)::int`.mapWith(Number),
    })
    .from(messages)
    .where(
      and(
        inArray(messages.conversationId, conversationIds),
        ne(messages.senderId, viewerUserId),
        isNull(messages.readAt),
      ),
    )
    .groupBy(messages.conversationId);

  const listingMap = new Map<string, BookingListingSummaryRecord>();
  for (const listing of listingRows) {
    listingMap.set(listing.id, {
      ...listing,
      coverPhotoUrl: coverByListingId.get(listing.id) ?? null,
    });
  }

  const bookingMap = new Map<string, ConversationBookingSummaryRecord>();
  for (const booking of bookingRows) {
    bookingMap.set(booking.id, booking);
  }

  const counterpartMap = new Map<string, ConversationParticipantRecord>();
  for (const user of counterpartRows) {
    counterpartMap.set(user.id, user);
  }

  const lastMessageMap = new Map<string, ConversationLastMessageRecord>();
  for (const message of lastMessageRows) {
    lastMessageMap.set(message.conversationId, {
      id: message.id,
      senderId: message.senderId,
      body: message.body,
      createdAt: message.createdAt,
    });
  }

  const unreadCountMap = new Map<string, number>();
  for (const row of unreadRows) {
    unreadCountMap.set(row.conversationId, row.unreadCount);
  }

  return rows.map((row) => {
    const viewerRole: ConversationRole =
      row.guestId === viewerUserId ? "guest" : "host";
    const counterpartId = viewerRole === "guest" ? row.hostId : row.guestId;
    const listing = listingMap.get(row.listingId);
    const counterpart = counterpartMap.get(counterpartId);

    if (!listing || !counterpart) {
      throw new Error("Conversation listing or participant record not found.");
    }

    return {
      conversation: row,
      viewerRole,
      listing,
      booking:
        row.bookingId !== null ? (bookingMap.get(row.bookingId) ?? null) : null,
      counterpart,
      lastMessage: lastMessageMap.get(row.id) ?? null,
      unreadCount: unreadCountMap.get(row.id) ?? 0,
    };
  });
}

async function upsertConversationAtomically(
  tx: Database,
  params: {
    readonly listingId: string;
    readonly bookingId: string | null;
    readonly guestId: string;
    readonly hostId: string;
    readonly now: Date;
  },
): Promise<{ readonly row: ConversationRow; readonly isInserted: boolean }> {
  // Rely on PostgreSQL xmax=0 in ON CONFLICT DO UPDATE so concurrent openers
  // atomically distinguish 201 (inserted) from 200 (existing) without 23505 races.
  const [upserted] = await tx
    .insert(conversations)
    .values({
      listingId: params.listingId,
      bookingId: params.bookingId,
      guestId: params.guestId,
      hostId: params.hostId,
      createdAt: params.now,
    })
    .onConflictDoUpdate({
      target: [conversations.listingId, conversations.guestId],
      set: {
        bookingId: sql`COALESCE(excluded.booking_id, ${conversations.bookingId})`,
      },
    })
    .returning({
      id: conversations.id,
      listingId: conversations.listingId,
      bookingId: conversations.bookingId,
      guestId: conversations.guestId,
      hostId: conversations.hostId,
      lastMessageAt: conversations.lastMessageAt,
      createdAt: conversations.createdAt,
      isInserted: sql<boolean>`(xmax = 0)`.mapWith(Boolean),
    });

  if (!upserted) {
    throw new Error("Failed to upsert conversation row.");
  }

  return {
    row: {
      id: upserted.id,
      listingId: upserted.listingId,
      bookingId: upserted.bookingId,
      guestId: upserted.guestId,
      hostId: upserted.hostId,
      lastMessageAt: upserted.lastMessageAt,
      createdAt: upserted.createdAt,
    },
    isInserted: upserted.isInserted,
  };
}

export async function createOrOpenConversation(
  db: Database,
  input: CreateOrOpenConversationDbInput,
): Promise<CreateOrOpenConversationResult> {
  if (input.listingId === undefined && input.bookingId === undefined) {
    throw new RangeError("Either listingId or bookingId must be provided.");
  }

  const now = input.now ?? new Date();

  return db.transaction(async (tx) => {
    if (input.bookingId !== undefined) {
      const [bookingRow] = await tx
        .select({
          bookingId: bookings.id,
          listingId: bookings.listingId,
          guestId: bookings.guestId,
          hostId: listings.hostId,
        })
        .from(bookings)
        .innerJoin(listings, eq(bookings.listingId, listings.id))
        .where(eq(bookings.id, input.bookingId))
        .limit(1);

      if (!bookingRow) {
        return { kind: "booking_not_found" };
      }

      if (
        input.listingId !== undefined &&
        input.listingId !== bookingRow.listingId
      ) {
        return { kind: "listing_mismatch" };
      }

      if (
        input.actorUserId !== bookingRow.guestId &&
        input.actorUserId !== bookingRow.hostId
      ) {
        return { kind: "forbidden" };
      }

      if (bookingRow.guestId === bookingRow.hostId) {
        return { kind: "self_conversation" };
      }

      const { row, isInserted } = await upsertConversationAtomically(tx, {
        listingId: bookingRow.listingId,
        bookingId: bookingRow.bookingId,
        guestId: bookingRow.guestId,
        hostId: bookingRow.hostId,
        now,
      });

      const [summary] = await hydrateConversationSummaries(
        tx,
        [row],
        input.actorUserId,
      );
      if (!summary) {
        throw new Error("Failed to hydrate conversation summary.");
      }

      return {
        kind: isInserted ? "created" : "existing",
        conversation: summary,
      };
    }

    // Listing-only branch: caller is initiating or reopening as the guest for this listing.
    const targetListingId = input.listingId;
    if (targetListingId === undefined) {
      throw new RangeError("Either listingId or bookingId must be provided.");
    }
    const [listing] = await tx
      .select({
        id: listings.id,
        hostId: listings.hostId,
        status: listings.status,
      })
      .from(listings)
      .where(eq(listings.id, targetListingId))
      .limit(1);

    if (!listing) {
      return { kind: "listing_not_found" };
    }

    if (listing.hostId === input.actorUserId) {
      return { kind: "self_conversation" };
    }

    const [existing] = await tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(
        and(
          eq(conversations.listingId, listing.id),
          eq(conversations.guestId, input.actorUserId),
        ),
      )
      .limit(1);

    if (!existing && listing.status !== "published") {
      return { kind: "listing_not_messageable" };
    }

    const [latestBooking] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.listingId, listing.id),
          eq(bookings.guestId, input.actorUserId),
        ),
      )
      .orderBy(desc(bookings.createdAt), desc(bookings.id))
      .limit(1);

    const { row, isInserted } = await upsertConversationAtomically(tx, {
      listingId: listing.id,
      bookingId: latestBooking?.id ?? null,
      guestId: input.actorUserId,
      hostId: listing.hostId,
      now,
    });

    const [summary] = await hydrateConversationSummaries(
      tx,
      [row],
      input.actorUserId,
    );
    if (!summary) {
      throw new Error("Failed to hydrate conversation summary.");
    }

    return {
      kind: isInserted ? "created" : "existing",
      conversation: summary,
    };
  });
}

export async function listUserConversations(
  db: Database,
  userId: string,
): Promise<ConversationSummaryRecord[]> {
  const rows = await db
    .select()
    .from(conversations)
    .where(
      or(eq(conversations.guestId, userId), eq(conversations.hostId, userId)),
    )
    .orderBy(
      desc(
        sql`COALESCE(${conversations.lastMessageAt}, ${conversations.createdAt})`,
      ),
      desc(conversations.createdAt),
      desc(conversations.id),
    );

  return hydrateConversationSummaries(db, rows, userId);
}

export async function getConversationDetailForUser(
  db: Database,
  input: GetConversationDetailDbInput,
): Promise<GetConversationDetailResult> {
  const [conv] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, input.conversationId))
    .limit(1);

  if (!conv) {
    return { kind: "not_found" };
  }

  if (conv.guestId !== input.userId && conv.hostId !== input.userId) {
    return { kind: "forbidden" };
  }

  const summaries = await hydrateConversationSummaries(db, [conv], input.userId);
  const messageRows = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conv.id))
    .orderBy(asc(messages.createdAt), asc(messages.id));

  const summary = summaries[0];
  if (!summary) {
    throw new Error("Failed to hydrate conversation detail summary.");
  }

  return {
    kind: "ok",
    conversation: summary,
    messages: messageRows,
  };
}

export async function sendMessageInConversation(
  db: Database,
  input: SendMessageInConversationDbInput,
): Promise<SendMessageInConversationResult> {
  const effectiveNow = input.now ?? new Date();

  return db.transaction(async (tx) => {
    // Lock the conversation row so concurrent message sends update last_message_at serially.
    const [conv] = await tx
      .select()
      .from(conversations)
      .where(eq(conversations.id, input.conversationId))
      .for("update");

    if (!conv) {
      return { kind: "not_found" };
    }

    if (conv.guestId !== input.senderId && conv.hostId !== input.senderId) {
      return { kind: "forbidden" };
    }

    const [createdMessage] = await tx
      .insert(messages)
      .values({
        conversationId: conv.id,
        senderId: input.senderId,
        body: input.body,
        readAt: null,
        createdAt: effectiveNow,
      })
      .returning();

    if (!createdMessage) {
      throw new Error("Failed to insert message row.");
    }

    const nextLastMessageAt =
      conv.lastMessageAt !== null &&
      conv.lastMessageAt.getTime() > effectiveNow.getTime()
        ? conv.lastMessageAt
        : effectiveNow;

    const [updatedConv] = await tx
      .update(conversations)
      .set({ lastMessageAt: nextLastMessageAt })
      .where(eq(conversations.id, conv.id))
      .returning();

    if (!updatedConv) {
      throw new Error("Failed to update conversation last_message_at.");
    }

    const senderRole: ConversationRole =
      conv.guestId === input.senderId ? "guest" : "host";
    const recipientId = senderRole === "guest" ? conv.hostId : conv.guestId;

    // Fetch participant emails strictly for outbound Mailpit dispatch; never placed in ConversationSummaryRecord.
    const participantRows = await tx
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
      })
      .from(users)
      .where(inArray(users.id, [input.senderId, recipientId]));

    const summaries = await hydrateConversationSummaries(
      tx,
      [updatedConv],
      input.senderId,
    );

    const senderRow = participantRows.find((row) => row.id === input.senderId);
    const recipientRow = participantRows.find((row) => row.id === recipientId);
    const summary = summaries[0];

    if (!senderRow || !recipientRow || !summary) {
      throw new Error("Failed to load conversation message notification context.");
    }

    return {
      kind: "sent",
      message: createdMessage,
      conversation: summary,
      emailNotification: {
        recipientUserId: recipientRow.id,
        recipientEmail: recipientRow.email,
        recipientName: recipientRow.fullName,
        senderName: senderRow.fullName,
        senderRole,
        listingTitle: summary.listing.title,
        conversationId: conv.id,
        messageBody: createdMessage.body,
        sentAt: createdMessage.createdAt,
      },
    };
  });
}

export async function markConversationMessagesRead(
  db: Database,
  input: MarkConversationMessagesReadDbInput,
): Promise<MarkConversationMessagesReadResult> {
  const effectiveNow = input.now ?? new Date();

  return db.transaction(async (tx) => {
    const [conv] = await tx
      .select({
        id: conversations.id,
        guestId: conversations.guestId,
        hostId: conversations.hostId,
      })
      .from(conversations)
      .where(eq(conversations.id, input.conversationId))
      .limit(1);

    if (!conv) {
      return { kind: "not_found" };
    }

    if (conv.guestId !== input.userId && conv.hostId !== input.userId) {
      return { kind: "forbidden" };
    }

    const updatedRows = await tx
      .update(messages)
      .set({ readAt: effectiveNow })
      .where(
        and(
          eq(messages.conversationId, conv.id),
          ne(messages.senderId, input.userId),
          isNull(messages.readAt),
        ),
      )
      .returning({ id: messages.id });

    return {
      kind: "ok",
      conversationId: conv.id,
      markedCount: updatedRows.length,
      readAt: effectiveNow,
    };
  });
}
