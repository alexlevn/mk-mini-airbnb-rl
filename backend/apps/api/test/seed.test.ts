import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { detectImageFormat, expandHalfOpenNights, parseConfig } from "@mini-airbnb/core";
import {
  SEED_ACCOUNTS,
  SEED_DEMO_PASSWORD,
  SEED_IDS,
  blockedDates,
  bookings,
  conversations,
  createDbPool,
  favorites,
  listingPhotos,
  listings,
  messages,
  notifications,
  pingDatabase,
  reviews,
  seedDatabase,
  users,
} from "@mini-airbnb/db";
import { createApp } from "../src/app.js";

const config = parseConfig();
const { pool, db } = createDbPool(config.testDatabaseUrl, { max: 4 });

const SEED_USER_IDS = SEED_ACCOUNTS.map((account) => account.id);
const SEED_LISTING_IDS = Object.values(SEED_IDS.listings);
const SEED_PUBLISHED_LISTING_IDS = [
  SEED_IDS.listings.austinLoft,
  SEED_IDS.listings.portlandHouse,
  SEED_IDS.listings.sanDiegoVilla,
  SEED_IDS.listings.seattleStudio,
] as const;

let tempUploadsDir = "";

interface TableCounts {
  readonly users: number;
  readonly listings: number;
  readonly listingPhotos: number;
  readonly blockedDates: number;
  readonly bookings: number;
  readonly conversations: number;
  readonly messages: number;
  readonly notifications: number;
  readonly favorites: number;
  readonly reviews: number;
}

async function querySeedTableCounts(): Promise<TableCounts> {
  const [
    usersCount,
    listingsCount,
    photosCount,
    blockedCount,
    bookingsCount,
    conversationsCount,
    messagesCount,
    notificationsCount,
    favoritesCount,
    reviewsCount,
  ] = await Promise.all([
    db
      .select({ count: sql<number>`COUNT(*)::int`.mapWith(Number) })
      .from(users)
      .where(inArray(users.id, SEED_USER_IDS)),
    db
      .select({ count: sql<number>`COUNT(*)::int`.mapWith(Number) })
      .from(listings)
      .where(inArray(listings.hostId, SEED_USER_IDS)),
    db
      .select({ count: sql<number>`COUNT(*)::int`.mapWith(Number) })
      .from(listingPhotos)
      .where(inArray(listingPhotos.listingId, SEED_LISTING_IDS)),
    db
      .select({ count: sql<number>`COUNT(*)::int`.mapWith(Number) })
      .from(blockedDates)
      .where(inArray(blockedDates.listingId, SEED_LISTING_IDS)),
    db
      .select({ count: sql<number>`COUNT(*)::int`.mapWith(Number) })
      .from(bookings)
      .where(inArray(bookings.listingId, SEED_LISTING_IDS)),
    db
      .select({ count: sql<number>`COUNT(*)::int`.mapWith(Number) })
      .from(conversations)
      .where(inArray(conversations.listingId, SEED_LISTING_IDS)),
    db
      .select({ count: sql<number>`COUNT(*)::int`.mapWith(Number) })
      .from(messages)
      .where(inArray(messages.senderId, SEED_USER_IDS)),
    db
      .select({ count: sql<number>`COUNT(*)::int`.mapWith(Number) })
      .from(notifications)
      .where(inArray(notifications.userId, SEED_USER_IDS)),
    db
      .select({ count: sql<number>`COUNT(*)::int`.mapWith(Number) })
      .from(favorites)
      .where(inArray(favorites.userId, SEED_USER_IDS)),
    db
      .select({ count: sql<number>`COUNT(*)::int`.mapWith(Number) })
      .from(reviews)
      .where(inArray(reviews.listingId, SEED_LISTING_IDS)),
  ]);

  return {
    users: usersCount[0]?.count ?? 0,
    listings: listingsCount[0]?.count ?? 0,
    listingPhotos: photosCount[0]?.count ?? 0,
    blockedDates: blockedCount[0]?.count ?? 0,
    bookings: bookingsCount[0]?.count ?? 0,
    conversations: conversationsCount[0]?.count ?? 0,
    messages: messagesCount[0]?.count ?? 0,
    notifications: notificationsCount[0]?.count ?? 0,
    favorites: favoritesCount[0]?.count ?? 0,
    reviews: reviewsCount[0]?.count ?? 0,
  };
}

async function cleanupSeedData(): Promise<void> {
  // Deleting seeded users cascades to all seeded listings, photos, blocked_dates, bookings,
  // conversations, messages, notifications, favorites, reviews, and sessions.
  await db.delete(users).where(inArray(users.id, SEED_USER_IDS));
}

function buildTestApp() {
  return createApp({
    db,
    pingDb: () => pingDatabase(db),
    mailerConfig: { host: config.smtpHost, port: config.smtpPort },
    corsOrigins: config.corsOrigins,
    uploadsDir: tempUploadsDir,
    nodeEnv: "test",
    sendResetEmail: () => Promise.resolve(),
    sendBookingRequestEmail: () => Promise.resolve(),
    sendBookingConfirmedEmail: () => Promise.resolve(),
    sendBookingDeclinedEmail: () => Promise.resolve(),
    sendBookingExpiredEmail: () => Promise.resolve(),
    sendBookingCancelledEmail: () => Promise.resolve(),
    sendBookingCompletedEmail: () => Promise.resolve(),
    sendNewMessageEmail: () => Promise.resolve(),
    sendNewReviewEmail: () => Promise.resolve(),
  });
}

async function loginSeedAccount(
  app: ReturnType<typeof buildTestApp>,
  email: string,
): Promise<{
  readonly token: string;
  readonly user: {
    readonly id: string;
    readonly email: string;
    readonly full_name: string;
    readonly active_mode: string;
    readonly avatar_url: string | null;
  };
}> {
  const response = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password: SEED_DEMO_PASSWORD,
    }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    readonly token: string;
    readonly user: {
      readonly id: string;
      readonly email: string;
      readonly full_name: string;
      readonly active_mode: string;
      readonly avatar_url: string | null;
    };
  };
}

beforeAll(async () => {
  await cleanupSeedData();
  tempUploadsDir = await fs.mkdtemp(path.join(os.tmpdir(), "mini-airbnb-seed-test-"));
});

afterAll(async () => {
  try {
    await cleanupSeedData();
  } finally {
    if (tempUploadsDir.length > 0) {
      await fs.rm(tempUploadsDir, { recursive: true, force: true });
    }
    await pool.end();
  }
});

describe("seedDatabase (idempotent local demo seed)", () => {
  it("seeds all P0 entities idempotently across repeated runs even when `now` advances by 2 days", async () => {
    // Anchor seed test dates in 2029 so parallel test files calling unscoped
    // /api/v1/internal/run-maintenance at 2027-2028 timestamps never sweep seeded bookings.
    const day1 = new Date("2029-06-15T10:00:00.000Z");
    const day3 = new Date("2029-06-17T10:00:00.000Z");

    const summary1 = await seedDatabase({
      db,
      uploadsDir: tempUploadsDir,
      now: day1,
    });
    const countsAfterRun1 = await querySeedTableCounts();

    expect(summary1).toEqual({
      users: 4,
      listings: 6,
      listingPhotos: 11,
      blockedDates: 5,
      bookings: 8,
      conversations: 2,
      messages: 5,
      notifications: 5,
      favorites: 3,
      reviews: 2,
      imageFilesWritten: 15,
    });
    expect(countsAfterRun1).toEqual({
      users: 4,
      listings: 6,
      listingPhotos: 11,
      blockedDates: 5,
      bookings: 8,
      conversations: 2,
      messages: 5,
      notifications: 5,
      favorites: 3,
      reviews: 2,
    });

    const summary2 = await seedDatabase({
      db,
      uploadsDir: tempUploadsDir,
      now: day3,
    });
    const countsAfterRun2 = await querySeedTableCounts();

    expect(summary2).toEqual(summary1);
    expect(countsAfterRun2).toEqual(countsAfterRun1);

    // Verify seeded blocked dates never overlap any confirmed booking night on the same listing.
    const seededBlocked = await db
      .select({
        listingId: blockedDates.listingId,
        blockedDate: blockedDates.blockedDate,
      })
      .from(blockedDates)
      .where(inArray(blockedDates.listingId, SEED_LISTING_IDS));

    const seededBookings = await db
      .select({
        listingId: bookings.listingId,
        checkIn: bookings.checkIn,
        checkOut: bookings.checkOut,
        status: bookings.status,
      })
      .from(bookings)
      .where(inArray(bookings.id, Object.values(SEED_IDS.bookings)));

    const confirmedNightsOnly = new Map<string, Set<string>>();
    for (const booking of seededBookings) {
      if (booking.status !== "confirmed") {
        continue;
      }
      const set = confirmedNightsOnly.get(booking.listingId) ?? new Set<string>();
      for (const night of expandHalfOpenNights(booking.checkIn, booking.checkOut)) {
        set.add(night);
      }
      confirmedNightsOnly.set(booking.listingId, set);
    }

    for (const blocked of seededBlocked) {
      const confirmedSet = confirmedNightsOnly.get(blocked.listingId);
      expect(confirmedSet?.has(blocked.blockedDate) ?? false).toBe(false);
    }

    // Verify all 7 booking statuses are represented.
    const statuses = new Set(seededBookings.map((row) => row.status));
    expect(statuses).toEqual(
      new Set([
        "pending",
        "confirmed",
        "completed",
        "cancelled_by_guest",
        "cancelled_by_host",
        "declined",
        "expired",
      ]),
    );

    // Verify seeded notifications have 3 unread, 2 read, and never leak private fields.
    const seededNotifications = await db
      .select()
      .from(notifications)
      .where(inArray(notifications.userId, SEED_USER_IDS));
    expect(seededNotifications).toHaveLength(5);
    expect(seededNotifications.filter((n) => n.readAt === null)).toHaveLength(3);
    expect(seededNotifications.filter((n) => n.readAt !== null)).toHaveLength(2);

    const seededListings = await db
      .select({
        fullAddress: listings.fullAddress,
        checkInInstructions: listings.checkInInstructions,
      })
      .from(listings)
      .where(inArray(listings.id, SEED_LISTING_IDS));

    const forbiddenFragments = [
      ...SEED_ACCOUNTS.map((a) => a.email),
      ...SEED_ACCOUNTS.map((a) => a.phone),
      ...seededListings.map((l) => l.fullAddress).filter((v) => v.length > 0),
      ...seededListings
        .map((l) => l.checkInInstructions)
        .filter((v): v is string => typeof v === "string" && v.length > 0),
    ];

    for (const notif of seededNotifications) {
      const combined = `${notif.title} ${notif.body}`;
      for (const fragment of forbiddenFragments) {
        expect(combined).not.toContain(fragment);
      }
    }
  });

  it("allows logging in with every seeded Host and Guest account using SEED_DEMO_PASSWORD", async () => {
    const app = buildTestApp();

    for (const account of SEED_ACCOUNTS) {
      const loginPayload = await loginSeedAccount(app, account.email);
      expect(loginPayload.token.length).toBeGreaterThan(20);
      expect(loginPayload.user.id).toBe(account.id);
      expect(loginPayload.user.email).toBe(account.email);
      expect(loginPayload.user.full_name).toBe(account.fullName);
      expect(loginPayload.user.active_mode).toBe(account.activeMode);
      expect(loginPayload.user.avatar_url).toBe(account.avatarUrl);
    }
  });

  it("serves every seeded avatar and listing photo via GET /uploads/... as valid PNG bytes", async () => {
    const app = buildTestApp();

    const photoRows = await db
      .select({
        listingId: listingPhotos.listingId,
        url: listingPhotos.url,
        sortOrder: listingPhotos.sortOrder,
      })
      .from(listingPhotos)
      .where(inArray(listingPhotos.listingId, SEED_LISTING_IDS));

    expect(photoRows).toHaveLength(11);

    // Verify sort_order is contiguous 0..N-1 for every seeded listing with photos.
    const sortOrdersByListing = new Map<string, number[]>();
    for (const row of photoRows) {
      const arr = sortOrdersByListing.get(row.listingId) ?? [];
      arr.push(row.sortOrder);
      sortOrdersByListing.set(row.listingId, arr);
    }
    for (const orders of sortOrdersByListing.values()) {
      const sorted = [...orders].sort((a, b) => a - b);
      expect(sorted).toEqual(sorted.map((_, index) => index));
    }

    const allUploadUrls = [
      ...SEED_ACCOUNTS.map((account) => account.avatarUrl),
      ...photoRows.map((photo) => photo.url),
    ];
    expect(allUploadUrls).toHaveLength(15);

    for (const url of allUploadUrls) {
      const response = await app.request(url);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/png");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");

      const bytes = new Uint8Array(await response.arrayBuffer());
      expect(detectImageFormat(bytes)).toEqual({
        ext: ".png",
        mimeType: "image/png",
      });
    }
  });

  it("exposes only published seeded listings publicly with accurate ratings, hides private fields, and unlocks address for confirmed bookings", async () => {
    const app = buildTestApp();

    const publicListResponse = await app.request("/api/v1/listings");
    expect(publicListResponse.status).toBe(200);
    const publicListBody = (await publicListResponse.json()) as {
      readonly listings: Array<Record<string, unknown>>;
    };

    const seedListingIdSet = new Set<string>(SEED_LISTING_IDS);
    const seededPublicItems = publicListBody.listings.filter(
      (item) => typeof item.id === "string" && seedListingIdSet.has(item.id),
    );

    const returnedIds = new Set(seededPublicItems.map((item) => item.id));
    expect(returnedIds).toEqual(new Set(SEED_PUBLISHED_LISTING_IDS));
    expect(returnedIds.has(SEED_IDS.listings.austinDraft)).toBe(false);
    expect(returnedIds.has(SEED_IDS.listings.seattleUnlisted)).toBe(false);

    for (const item of seededPublicItems) {
      expect(item).not.toHaveProperty("full_address");
      expect(item).not.toHaveProperty("check_in_instructions");
    }

    // Verify avg_rating and review_count match the reviews table for each published listing.
    const byId = new Map(seededPublicItems.map((item) => [item.id as string, item]));
    expect(byId.get(SEED_IDS.listings.austinLoft)?.avg_rating).toBe(5);
    expect(byId.get(SEED_IDS.listings.austinLoft)?.review_count).toBe(1);
    expect(byId.get(SEED_IDS.listings.sanDiegoVilla)?.avg_rating).toBe(4);
    expect(byId.get(SEED_IDS.listings.sanDiegoVilla)?.review_count).toBe(1);
    expect(byId.get(SEED_IDS.listings.portlandHouse)?.avg_rating).toBeNull();
    expect(byId.get(SEED_IDS.listings.portlandHouse)?.review_count).toBe(0);
    expect(byId.get(SEED_IDS.listings.seattleStudio)?.avg_rating).toBeNull();
    expect(byId.get(SEED_IDS.listings.seattleStudio)?.review_count).toBe(0);

    // Draft and unlisted listings must return 404 on the public detail endpoint.
    const draftDetailRes = await app.request(`/api/v1/listings/${SEED_IDS.listings.austinDraft}`);
    expect(draftDetailRes.status).toBe(404);
    const unlistedDetailRes = await app.request(
      `/api/v1/listings/${SEED_IDS.listings.seattleUnlisted}`,
    );
    expect(unlistedDetailRes.status).toBe(404);

    // Confirmed booking for Marcus unlocks full_address + check_in_instructions; pending hides them.
    const marcusLogin = await loginSeedAccount(app, "marcus.guest@mini-airbnb.local");
    const confirmedBookingRes = await app.request(
      `/api/v1/bookings/${SEED_IDS.bookings.confirmedMarcusPortland}`,
      {
        headers: { Authorization: `Bearer ${marcusLogin.token}` },
      },
    );
    expect(confirmedBookingRes.status).toBe(200);
    const confirmedBody = (await confirmedBookingRes.json()) as {
      readonly booking: Record<string, unknown>;
    };
    expect(confirmedBody.booking.status).toBe("confirmed");
    expect(confirmedBody.booking.full_address).toBe(
      "3718 SE Hawthorne Blvd, Portland, OR 97214",
    );
    expect(typeof confirmedBody.booking.check_in_instructions).toBe("string");
    expect((confirmedBody.booking.check_in_instructions as string).length).toBeGreaterThan(10);

    const pendingBookingRes = await app.request(
      `/api/v1/bookings/${SEED_IDS.bookings.pendingMarcusAustin}`,
      {
        headers: { Authorization: `Bearer ${marcusLogin.token}` },
      },
    );
    expect(pendingBookingRes.status).toBe(200);
    const pendingBody = (await pendingBookingRes.json()) as {
      readonly booking: Record<string, unknown>;
    };
    expect(pendingBody.booking.status).toBe("pending");
    expect(pendingBody.booking).not.toHaveProperty("full_address");
    expect(pendingBody.booking).not.toHaveProperty("check_in_instructions");

    // Verify Host Reviews screens have both a replied review (Elena) and a Needs-reply review (Liam).
    const elenaLogin = await loginSeedAccount(app, "elena.host@mini-airbnb.local");
    const elenaReviewsRes = await app.request("/api/v1/host/reviews", {
      headers: { Authorization: `Bearer ${elenaLogin.token}` },
    });
    expect(elenaReviewsRes.status).toBe(200);
    const elenaReviewsBody = (await elenaReviewsRes.json()) as {
      readonly reviews: Array<{ readonly id: string; readonly host_reply: string | null }>;
    };
    const marcusReview = elenaReviewsBody.reviews.find(
      (review) => review.id === SEED_IDS.reviews.marcusAustin,
    );
    expect(marcusReview).toBeDefined();
    expect(marcusReview?.host_reply).not.toBeNull();

    const liamLogin = await loginSeedAccount(app, "liam.host@mini-airbnb.local");
    const liamReviewsRes = await app.request("/api/v1/host/reviews", {
      headers: { Authorization: `Bearer ${liamLogin.token}` },
    });
    expect(liamReviewsRes.status).toBe(200);
    const liamReviewsBody = (await liamReviewsRes.json()) as {
      readonly reviews: Array<{ readonly id: string; readonly host_reply: string | null }>;
    };
    const sofiaReview = liamReviewsBody.reviews.find(
      (review) => review.id === SEED_IDS.reviews.sofiaSanDiego,
    );
    expect(sofiaReview).toBeDefined();
    expect(sofiaReview?.host_reply).toBeNull();
  });
});
