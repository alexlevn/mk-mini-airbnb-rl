import type {
  BookingStatus,
  CancelPenaltyType,
  CancellationPolicy,
  ListingAmenity,
  ListingStatus,
  NotificationReferenceType,
  NotificationType,
  PropertyType,
} from "@mini-airbnb/core";
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export type UserMode = "guest" | "host";
export type UserRole = "user" | "admin";

// Shared UTC timestamptz columns reused by domain tables.
export const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    fullName: text("full_name").notNull(),
    phone: text("phone"),
    avatarUrl: text("avatar_url"),
    bio: text("bio"),
    activeMode: text("active_mode").$type<UserMode>().notNull().default("guest"),
    role: text("role").$type<UserRole>().notNull().default("user"),
    ...timestamps,
  },
  (table) => [
    check("users_active_mode_check", sql`${table.activeMode} IN ('guest', 'host')`),
    check("users_role_check", sql`${table.role} IN ('user', 'admin')`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("sessions_user_id_idx").on(table.userId),
    index("sessions_expires_at_idx").on(table.expiresAt),
  ],
);

export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("password_reset_tokens_user_id_idx").on(table.userId)],
);

export const listings = pgTable(
  "listings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    propertyType: text("property_type").$type<PropertyType>().notNull(),
    city: text("city").notNull(),
    neighborhood: text("neighborhood").notNull(),
    fullAddress: text("full_address").notNull().default(""),
    checkInInstructions: text("check_in_instructions"),
    houseRules: text("house_rules"),
    maxGuests: integer("max_guests").notNull(),
    bedrooms: integer("bedrooms").notNull(),
    beds: integer("beds").notNull(),
    bathrooms: numeric("bathrooms", { precision: 3, scale: 1 }).notNull(),
    amenities: text("amenities")
      .array()
      .$type<ListingAmenity[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    nightlyPriceCents: integer("nightly_price_cents").notNull(),
    cleaningFeeCents: integer("cleaning_fee_cents").notNull().default(0),
    minNights: integer("min_nights").notNull().default(1),
    cancellationPolicy: text("cancellation_policy")
      .$type<CancellationPolicy>()
      .notNull()
      .default("flexible"),
    status: text("status").$type<ListingStatus>().notNull().default("draft"),
    avgRating: numeric("avg_rating", { precision: 3, scale: 2 }),
    reviewCount: integer("review_count").notNull().default(0),
    ...timestamps,
  },
  (table) => [
    check(
      "listings_property_type_check",
      sql`${table.propertyType} IN ('apartment', 'house', 'villa', 'studio', 'private_room')`,
    ),
    check(
      "listings_cancellation_policy_check",
      sql`${table.cancellationPolicy} IN ('flexible', 'moderate', 'strict')`,
    ),
    check(
      "listings_status_check",
      sql`${table.status} IN ('draft', 'published', 'unlisted', 'suspended')`,
    ),
    check(
      "listings_max_guests_check",
      sql`${table.maxGuests} >= 1 AND ${table.maxGuests} <= 50`,
    ),
    check(
      "listings_bedrooms_check",
      sql`${table.bedrooms} >= 0 AND ${table.bedrooms} <= 50`,
    ),
    check("listings_beds_check", sql`${table.beds} >= 1 AND ${table.beds} <= 100`),
    check(
      "listings_bathrooms_check",
      sql`${table.bathrooms} >= 0.5 AND ${table.bathrooms} <= 50.0 AND (${table.bathrooms} * 2) = trunc(${table.bathrooms} * 2)`,
    ),
    check("listings_nightly_price_cents_check", sql`${table.nightlyPriceCents} >= 0`),
    check("listings_cleaning_fee_cents_check", sql`${table.cleaningFeeCents} >= 0`),
    check(
      "listings_min_nights_check",
      sql`${table.minNights} >= 1 AND ${table.minNights} <= 365`,
    ),
    check(
      "listings_avg_rating_check",
      sql`${table.avgRating} IS NULL OR (${table.avgRating} >= 1.00 AND ${table.avgRating} <= 5.00)`,
    ),
    check("listings_review_count_check", sql`${table.reviewCount} >= 0`),
    check(
      "listings_amenities_check",
      sql`${table.amenities} <@ ARRAY['wifi', 'kitchen', 'ac', 'washer', 'parking', 'pool', 'workspace', 'tv', 'pet_friendly', 'self_checkin']::text[]`,
    ),
    check(
      "listings_published_fields_check",
      sql`${table.status} <> 'published' OR (${table.nightlyPriceCents} > 0 AND length(btrim(${table.description})) > 0 AND length(btrim(${table.fullAddress})) > 0)`,
    ),
    index("listings_host_id_idx").on(table.hostId),
    index("listings_status_created_at_idx").on(table.status, table.createdAt),
  ],
);

export const listingPhotos = pgTable(
  "listing_photos",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    sortOrder: integer("sort_order").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check("listing_photos_sort_order_check", sql`${table.sortOrder} >= 0`),
    index("listing_photos_listing_sort_idx").on(table.listingId, table.sortOrder),
  ],
);

export const blockedDates = pgTable(
  "blocked_dates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    blockedDate: date("blocked_date", { mode: "string" }).notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("blocked_dates_listing_date_unique").on(table.listingId, table.blockedDate),
    check(
      "blocked_dates_reason_length_check",
      sql`${table.reason} IS NULL OR length(${table.reason}) <= 200`,
    ),
  ],
);

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    guestId: uuid("guest_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    checkIn: date("check_in", { mode: "string" }).notNull(),
    checkOut: date("check_out", { mode: "string" }).notNull(),
    nights: integer("nights").notNull(),
    guestsCount: integer("guests_count").notNull(),
    nightlyPriceSnapshotCents: integer("nightly_price_snapshot_cents").notNull(),
    cleaningFeeSnapshotCents: integer("cleaning_fee_snapshot_cents").notNull().default(0),
    // 64-bit integer required because 365 nights * MAX_LISTING_PRICE_CENTS exceeds int4 max.
    totalPriceCents: bigint("total_price_cents", { mode: "number" }).notNull(),
    cancellationPolicySnapshot: text("cancellation_policy_snapshot")
      .$type<CancellationPolicy>()
      .notNull(),
    status: text("status").$type<BookingStatus>().notNull().default("pending"),
    guestNote: text("guest_note"),
    hostDeclineReason: text("host_decline_reason"),
    cancelReason: text("cancel_reason"),
    cancelPenaltyType: text("cancel_penalty_type").$type<CancelPenaltyType>(),
    cancelPenaltyCents: bigint("cancel_penalty_cents", { mode: "number" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check("bookings_dates_order_check", sql`${table.checkOut} > ${table.checkIn}`),
    check(
      "bookings_nights_check",
      sql`${table.nights} >= 1 AND ${table.nights} <= 365 AND ${table.nights} = (${table.checkOut} - ${table.checkIn})`,
    ),
    check(
      "bookings_guests_count_check",
      sql`${table.guestsCount} >= 1 AND ${table.guestsCount} <= 50`,
    ),
    check(
      "bookings_nightly_price_snapshot_check",
      sql`${table.nightlyPriceSnapshotCents} > 0`,
    ),
    check(
      "bookings_cleaning_fee_snapshot_check",
      sql`${table.cleaningFeeSnapshotCents} >= 0`,
    ),
    check(
      "bookings_total_price_check",
      sql`${table.totalPriceCents} = (${table.nights}::bigint * ${table.nightlyPriceSnapshotCents}::bigint + ${table.cleaningFeeSnapshotCents}::bigint)`,
    ),
    check(
      "bookings_cancellation_policy_snapshot_check",
      sql`${table.cancellationPolicySnapshot} IN ('flexible', 'moderate', 'strict')`,
    ),
    check(
      "bookings_status_check",
      sql`${table.status} IN ('pending', 'confirmed', 'declined', 'cancelled_by_guest', 'cancelled_by_host', 'expired', 'completed')`,
    ),
    check(
      "bookings_cancel_penalty_type_check",
      sql`${table.cancelPenaltyType} IS NULL OR ${table.cancelPenaltyType} IN ('free_cancel', 'late_cancel')`,
    ),
    check(
      "bookings_cancel_penalty_cents_check",
      sql`${table.cancelPenaltyCents} IS NULL OR ${table.cancelPenaltyCents} >= 0`,
    ),
    check(
      "bookings_guest_note_length_check",
      sql`${table.guestNote} IS NULL OR length(${table.guestNote}) <= 500`,
    ),
    check(
      "bookings_host_decline_reason_length_check",
      sql`${table.hostDeclineReason} IS NULL OR length(${table.hostDeclineReason}) <= 500`,
    ),
    check(
      "bookings_cancel_reason_length_check",
      sql`${table.cancelReason} IS NULL OR length(${table.cancelReason}) <= 500`,
    ),
    index("bookings_listing_status_dates_idx").on(
      table.listingId,
      table.status,
      table.checkIn,
      table.checkOut,
    ),
    index("bookings_guest_created_idx").on(table.guestId, table.createdAt),
    index("bookings_status_expires_idx").on(table.status, table.expiresAt),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    bookingId: uuid("booking_id").references(() => bookings.id, {
      onDelete: "set null",
    }),
    guestId: uuid("guest_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("conversations_listing_guest_unique").on(
      table.listingId,
      table.guestId,
    ),
    check(
      "conversations_distinct_participants_check",
      sql`${table.guestId} <> ${table.hostId}`,
    ),
    index("conversations_guest_last_message_idx").on(
      table.guestId,
      table.lastMessageAt,
    ),
    index("conversations_host_last_message_idx").on(
      table.hostId,
      table.lastMessageAt,
    ),
    index("conversations_booking_idx").on(table.bookingId),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    senderId: uuid("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "messages_body_length_check",
      sql`length(btrim(${table.body})) >= 1 AND length(${table.body}) <= 2000`,
    ),
    index("messages_conversation_created_id_idx").on(
      table.conversationId,
      table.createdAt,
      table.id,
    ),
    index("messages_conversation_sender_read_idx").on(
      table.conversationId,
      table.senderId,
      table.readAt,
    ),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<NotificationType>().notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    referenceType: text("reference_type")
      .$type<NotificationReferenceType>()
      .notNull(),
    referenceId: uuid("reference_id").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "notifications_type_check",
      sql`${table.type} IN ('booking_requested', 'booking_confirmed', 'booking_declined', 'booking_cancelled', 'booking_expired', 'booking_completed', 'new_message', 'new_review')`,
    ),
    check(
      "notifications_title_length_check",
      sql`length(btrim(${table.title})) >= 1 AND length(${table.title}) <= 160`,
    ),
    check(
      "notifications_body_length_check",
      sql`length(btrim(${table.body})) >= 1 AND length(${table.body}) <= 500`,
    ),
    check(
      "notifications_reference_type_check",
      sql`${table.referenceType} IN ('booking', 'conversation', 'listing')`,
    ),
    index("notifications_user_created_id_idx").on(
      table.userId,
      table.createdAt,
      table.id,
    ),
    index("notifications_user_read_idx").on(table.userId, table.readAt),
  ],
);

export const favorites = pgTable(
  "favorites",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      name: "favorites_pkey",
      columns: [table.userId, table.listingId],
    }),
    index("favorites_user_created_idx").on(table.userId, table.createdAt),
    index("favorites_listing_idx").on(table.listingId),
  ],
);

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    guestId: uuid("guest_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    comment: text("comment").notNull(),
    hostReply: text("host_reply"),
    hostRepliedAt: timestamp("host_replied_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("reviews_booking_id_unique").on(table.bookingId),
    check(
      "reviews_rating_check",
      sql`${table.rating} >= 1 AND ${table.rating} <= 5`,
    ),
    check(
      "reviews_comment_length_check",
      sql`length(btrim(${table.comment})) >= 10 AND length(${table.comment}) <= 1500`,
    ),
    check(
      "reviews_host_reply_length_check",
      sql`${table.hostReply} IS NULL OR (length(btrim(${table.hostReply})) >= 1 AND length(${table.hostReply}) <= 1000)`,
    ),
    index("reviews_listing_created_id_idx").on(
      table.listingId,
      table.createdAt,
      table.id,
    ),
    index("reviews_guest_created_idx").on(table.guestId, table.createdAt),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type SessionRow = typeof sessions.$inferSelect;
export type NewSessionRow = typeof sessions.$inferInsert;
export type PasswordResetTokenRow = typeof passwordResetTokens.$inferSelect;
export type NewPasswordResetTokenRow = typeof passwordResetTokens.$inferInsert;
export type ListingRow = typeof listings.$inferSelect;
export type NewListingRow = typeof listings.$inferInsert;
export type ListingPhotoRow = typeof listingPhotos.$inferSelect;
export type NewListingPhotoRow = typeof listingPhotos.$inferInsert;
export type BlockedDateRow = typeof blockedDates.$inferSelect;
export type NewBlockedDateRow = typeof blockedDates.$inferInsert;
export type BookingRow = typeof bookings.$inferSelect;
export type NewBookingRow = typeof bookings.$inferInsert;
export type ConversationRow = typeof conversations.$inferSelect;
export type NewConversationRow = typeof conversations.$inferInsert;
export type MessageRow = typeof messages.$inferSelect;
export type NewMessageRow = typeof messages.$inferInsert;
export type NotificationRow = typeof notifications.$inferSelect;
export type NewNotificationRow = typeof notifications.$inferInsert;
export type FavoriteRow = typeof favorites.$inferSelect;
export type NewFavoriteRow = typeof favorites.$inferInsert;
export type ReviewRow = typeof reviews.$inferSelect;
export type NewReviewRow = typeof reviews.$inferInsert;
