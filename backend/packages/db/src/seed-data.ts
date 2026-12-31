import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  formatUtcDate,
  hashPassword,
  resolveSafeUploadFilePath,
  validateAvatarBytes,
} from "@mini-airbnb/core";
import { inArray, sql } from "drizzle-orm";
import type { DbInstance } from "./client.js";
import {
  blockedDates,
  bookings,
  conversations,
  favorites,
  listingPhotos,
  listings,
  messages,
  notifications,
  reviews,
  users,
  type NewBlockedDateRow,
  type NewBookingRow,
  type NewConversationRow,
  type NewFavoriteRow,
  type NewListingPhotoRow,
  type NewListingRow,
  type NewMessageRow,
  type NewNotificationRow,
  type NewReviewRow,
  type NewUserRow,
  type UserMode,
  type UserRole,
} from "./schema.js";

export const SEED_DEMO_PASSWORD = "12345678";

// Deterministic RFC 4122 v4 UUIDs keep repeated seed runs strictly idempotent.
export const SEED_IDS = {
  users: {
    elena: "a1300000-0000-4000-8000-000000000001",
    liam: "a1300000-0000-4000-8000-000000000002",
    marcus: "a1300000-0000-4000-8000-000000000003",
    sofia: "a1300000-0000-4000-8000-000000000004",
  },
  listings: {
    austinLoft: "a1300000-0000-4000-8000-000000000011",
    portlandHouse: "a1300000-0000-4000-8000-000000000012",
    sanDiegoVilla: "a1300000-0000-4000-8000-000000000013",
    seattleStudio: "a1300000-0000-4000-8000-000000000014",
    austinDraft: "a1300000-0000-4000-8000-000000000015",
    seattleUnlisted: "a1300000-0000-4000-8000-000000000016",
  },
  photos: {
    austinLoft1: "a1300000-0000-4000-8000-000000000021",
    austinLoft2: "a1300000-0000-4000-8000-000000000022",
    austinLoft3: "a1300000-0000-4000-8000-000000000023",
    portlandHouse1: "a1300000-0000-4000-8000-000000000024",
    portlandHouse2: "a1300000-0000-4000-8000-000000000025",
    portlandHouse3: "a1300000-0000-4000-8000-000000000026",
    sanDiegoVilla1: "a1300000-0000-4000-8000-000000000027",
    sanDiegoVilla2: "a1300000-0000-4000-8000-000000000028",
    seattleStudio1: "a1300000-0000-4000-8000-000000000029",
    seattleStudio2: "a1300000-0000-4000-8000-00000000002a",
    seattleUnlisted1: "a1300000-0000-4000-8000-00000000002b",
  },
  blockedDates: {
    austinDay1: "a1300000-0000-4000-8000-000000000031",
    austinDay2: "a1300000-0000-4000-8000-000000000032",
    austinDay3: "a1300000-0000-4000-8000-000000000033",
    portlandDay1: "a1300000-0000-4000-8000-000000000034",
    portlandDay2: "a1300000-0000-4000-8000-000000000035",
  },
  bookings: {
    pendingMarcusAustin: "a1300000-0000-4000-8000-000000000041",
    confirmedMarcusPortland: "a1300000-0000-4000-8000-000000000042",
    completedMarcusAustin: "a1300000-0000-4000-8000-000000000043",
    completedSofiaSanDiego: "a1300000-0000-4000-8000-000000000044",
    cancelledByGuestMarcusAustin: "a1300000-0000-4000-8000-000000000045",
    cancelledByHostLiamSeattle: "a1300000-0000-4000-8000-000000000046",
    declinedSofiaPortland: "a1300000-0000-4000-8000-000000000047",
    expiredSofiaSeattle: "a1300000-0000-4000-8000-000000000048",
  },
  conversations: {
    marcusAustin: "a1300000-0000-4000-8000-000000000051",
    marcusPortland: "a1300000-0000-4000-8000-000000000052",
  },
  messages: {
    austinMsg1: "a1300000-0000-4000-8000-000000000061",
    austinMsg2: "a1300000-0000-4000-8000-000000000062",
    austinMsg3: "a1300000-0000-4000-8000-000000000063",
    portlandMsg1: "a1300000-0000-4000-8000-000000000064",
    portlandMsg2: "a1300000-0000-4000-8000-000000000065",
  },
  notifications: {
    elenaBookingRequested: "a1300000-0000-4000-8000-000000000071",
    marcusBookingConfirmed: "a1300000-0000-4000-8000-000000000072",
    elenaNewMessage: "a1300000-0000-4000-8000-000000000073",
    marcusBookingCompleted: "a1300000-0000-4000-8000-000000000074",
    liamNewReview: "a1300000-0000-4000-8000-000000000075",
  },
  reviews: {
    marcusAustin: "a1300000-0000-4000-8000-000000000081",
    sofiaSanDiego: "a1300000-0000-4000-8000-000000000082",
  },
} as const;

export interface SeedAccountDefinition {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
  readonly phone: string;
  readonly bio: string;
  readonly activeMode: UserMode;
  readonly role: UserRole;
  readonly avatarUrl: string;
}

export const SEED_ACCOUNTS: readonly SeedAccountDefinition[] = [
  {
    id: SEED_IDS.users.elena,
    email: "host1@demo.com",
    fullName: "Elena Vance",
    phone: "+1-512-555-0141",
    bio: "Architectural designer hosting sunlit homes in Austin and Portland with thoughtful self check-in.",
    activeMode: "host",
    role: "user",
    avatarUrl: "/uploads/avatars/seed-elena.jpg",
  },
  {
    id: SEED_IDS.users.liam,
    email: "host2@demo.com",
    fullName: "Liam Patel",
    phone: "+1-858-555-0182",
    bio: "Coastal property host in San Diego and Seattle focused on quiet workspaces and effortless stays.",
    activeMode: "host",
    role: "user",
    avatarUrl: "/uploads/avatars/seed-liam.jpg",
  },
  {
    id: SEED_IDS.users.marcus,
    email: "guest1@demo.com",
    fullName: "Marcus Chen",
    phone: "+1-415-555-0193",
    bio: "Product engineer who travels frequently for design sprints, coffee shops, and trail runs.",
    activeMode: "guest",
    role: "user",
    avatarUrl: "/uploads/avatars/seed-marcus.jpg",
  },
  {
    id: SEED_IDS.users.sofia,
    email: "guest2@demo.com",
    fullName: "Sofia Nguyen",
    phone: "+1-206-555-0164",
    bio: "Photographer planning coastal weekend escapes and quiet remote-work retreats.",
    activeMode: "guest",
    role: "user",
    avatarUrl: "/uploads/avatars/seed-sofia.jpg",
  },
] as const;

export interface SeedDatabaseOptions {
  readonly db: DbInstance;
  readonly uploadsDir: string;
  readonly now?: Date;
}

export interface SeedDatabaseSummary {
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
  readonly imageFilesWritten: number;
}

interface SeedImageAsset {
  readonly relativePath: string;
  readonly assetSubpath: string;
}

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

// Both src/ and dist/ sit one directory under packages/db/, so ../seed-assets works in dev and built runs.
const SEED_ASSETS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "seed-assets",
);

const SEED_IMAGE_ASSETS: readonly SeedImageAsset[] = [
  // Avatars
  { relativePath: "/uploads/avatars/seed-elena.jpg", assetSubpath: "avatars/seed-elena.jpg" },
  { relativePath: "/uploads/avatars/seed-liam.jpg", assetSubpath: "avatars/seed-liam.jpg" },
  { relativePath: "/uploads/avatars/seed-marcus.jpg", assetSubpath: "avatars/seed-marcus.jpg" },
  { relativePath: "/uploads/avatars/seed-sofia.jpg", assetSubpath: "avatars/seed-sofia.jpg" },
  // Austin Loft (3 photos)
  {
    relativePath: "/uploads/listings/seed-austin-loft-1.jpg",
    assetSubpath: "listings/seed-austin-loft-1.jpg",
  },
  {
    relativePath: "/uploads/listings/seed-austin-loft-2.jpg",
    assetSubpath: "listings/seed-austin-loft-2.jpg",
  },
  {
    relativePath: "/uploads/listings/seed-austin-loft-3.jpg",
    assetSubpath: "listings/seed-austin-loft-3.jpg",
  },
  // Portland House (3 photos)
  {
    relativePath: "/uploads/listings/seed-portland-house-1.jpg",
    assetSubpath: "listings/seed-portland-house-1.jpg",
  },
  {
    relativePath: "/uploads/listings/seed-portland-house-2.jpg",
    assetSubpath: "listings/seed-portland-house-2.jpg",
  },
  {
    relativePath: "/uploads/listings/seed-portland-house-3.jpg",
    assetSubpath: "listings/seed-portland-house-3.jpg",
  },
  // San Diego Villa (2 photos)
  {
    relativePath: "/uploads/listings/seed-sandiego-villa-1.jpg",
    assetSubpath: "listings/seed-sandiego-villa-1.jpg",
  },
  {
    relativePath: "/uploads/listings/seed-sandiego-villa-2.jpg",
    assetSubpath: "listings/seed-sandiego-villa-2.jpg",
  },
  // Seattle Studio (2 photos)
  {
    relativePath: "/uploads/listings/seed-seattle-studio-1.jpg",
    assetSubpath: "listings/seed-seattle-studio-1.jpg",
  },
  {
    relativePath: "/uploads/listings/seed-seattle-studio-2.jpg",
    assetSubpath: "listings/seed-seattle-studio-2.jpg",
  },
  // Seattle Unlisted Penthouse (1 photo)
  {
    relativePath: "/uploads/listings/seed-seattle-penthouse-1.jpg",
    assetSubpath: "listings/seed-seattle-penthouse-1.jpg",
  },
] as const;

async function writeSeedImagesAtomically(uploadsDir: string): Promise<number> {
  let filesWritten = 0;

  for (const asset of SEED_IMAGE_ASSETS) {
    const resolved = resolveSafeUploadFilePath(uploadsDir, asset.relativePath);
    if (!resolved) {
      throw new Error(`Invalid seed upload path: ${asset.relativePath}`);
    }

    const sourcePath = path.resolve(SEED_ASSETS_DIR, asset.assetSubpath);
    const imageBytes = await fs.readFile(sourcePath);
    // Validate magic bytes and size limit against the same guard used by user uploads.
    validateAvatarBytes(imageBytes);

    const parentDir = path.dirname(resolved.absolutePath);
    await fs.mkdir(parentDir, { recursive: true });

    const tempPath = path.join(
      parentDir,
      `.${path.basename(resolved.absolutePath)}.${randomUUID()}.tmp`,
    );

    try {
      await fs.writeFile(tempPath, imageBytes, { mode: 0o644 });
      await fs.rename(tempPath, resolved.absolutePath);
      filesWritten += 1;
    } catch (err) {
      await fs.unlink(tempPath).catch(() => {});
      throw err;
    }

    // Remove legacy placeholder PNGs if re-seeding an older local workspace.
    const legacyPngPath = resolved.absolutePath.replace(/\.jpg$/i, ".png");
    if (legacyPngPath !== resolved.absolutePath) {
      await fs.unlink(legacyPngPath).catch(() => {});
    }
  }

  return filesWritten;
}

function addUtcDaysToIsoDate(baseDate: Date, offsetDays: number): string {
  const utcMidnight = Date.UTC(
    baseDate.getUTCFullYear(),
    baseDate.getUTCMonth(),
    baseDate.getUTCDate() + offsetDays,
  );
  return formatUtcDate(new Date(utcMidnight));
}

function addMs(baseDate: Date, deltaMs: number): Date {
  return new Date(baseDate.getTime() + deltaMs);
}

function buildSeedListings(now: Date): readonly NewListingRow[] {
  return [
    {
      id: SEED_IDS.listings.austinLoft,
      hostId: SEED_IDS.users.elena,
      title: "Sunlit South Congress Loft",
      description:
        "Warm architectural loft with floor-to-ceiling windows, fast fiber Wi-Fi, a chef-ready kitchen, and effortless keypad entry steps from South Congress cafes.",
      propertyType: "apartment",
      city: "Austin",
      neighborhood: "South Congress",
      fullAddress: "1420 S Congress Ave, Apt 4B, Austin, TX 78704",
      checkInInstructions:
        "Smart lock keypad on the main door. Code 4829# activates at 3:00 PM on your check-in day.",
      houseRules: "No smoking indoors. Quiet hours from 10:00 PM to 8:00 AM.",
      maxGuests: 4,
      bedrooms: 1,
      beds: 2,
      bathrooms: "1.5",
      amenities: ["wifi", "kitchen", "ac", "workspace", "self_checkin"],
      nightlyPriceCents: 14_500,
      cleaningFeeCents: 3_500,
      minNights: 2,
      cancellationPolicy: "flexible",
      status: "published",
      createdAt: addMs(now, -45 * MS_PER_DAY),
      updatedAt: addMs(now, -2 * MS_PER_DAY),
    },
    {
      id: SEED_IDS.listings.portlandHouse,
      hostId: SEED_IDS.users.elena,
      title: "Cedar Porch Craftsman House",
      description:
        "Classic Hawthorne craftsman with a covered cedar porch, sunny dining room, private driveway parking, and a fenced backyard for pets.",
      propertyType: "house",
      city: "Portland",
      neighborhood: "Hawthorne",
      fullAddress: "3718 SE Hawthorne Blvd, Portland, OR 97214",
      checkInInstructions:
        "Lockbox mounted beside the cedar porch railing. Enter code 7315 to retrieve the brass front key.",
      houseRules: "Pets welcome on the main floor. Please remove shoes on the hardwood stairs.",
      maxGuests: 6,
      bedrooms: 3,
      beds: 4,
      bathrooms: "2.5",
      amenities: ["wifi", "kitchen", "washer", "parking", "tv", "pet_friendly"],
      nightlyPriceCents: 21_000,
      cleaningFeeCents: 5_000,
      minNights: 2,
      cancellationPolicy: "moderate",
      status: "published",
      createdAt: addMs(now, -40 * MS_PER_DAY),
      updatedAt: addMs(now, -3 * MS_PER_DAY),
    },
    {
      id: SEED_IDS.listings.sanDiegoVilla,
      hostId: SEED_IDS.users.liam,
      title: "Oceanview Cliffside Villa",
      description:
        "Breezy La Jolla coastal villa with a heated saltwater pool, panoramic Pacific sunset terrace, gourmet kitchen, and private two-car garage.",
      propertyType: "villa",
      city: "San Diego",
      neighborhood: "La Jolla",
      fullAddress: "824 Coast Walk Terrace, La Jolla, CA 92037",
      checkInInstructions:
        "Driveway gate opens with code #9041. House key fob rests on the foyer console inside the side door.",
      houseRules: "No glass containers near the pool deck. Maximum 8 overnight guests.",
      maxGuests: 8,
      bedrooms: 4,
      beds: 5,
      bathrooms: "3.5",
      amenities: ["wifi", "kitchen", "ac", "pool", "parking", "tv"],
      nightlyPriceCents: 36_000,
      cleaningFeeCents: 8_500,
      minNights: 3,
      cancellationPolicy: "strict",
      status: "published",
      createdAt: addMs(now, -35 * MS_PER_DAY),
      updatedAt: addMs(now, -4 * MS_PER_DAY),
    },
    {
      id: SEED_IDS.listings.seattleStudio,
      hostId: SEED_IDS.users.liam,
      title: "Quiet Garden Studio",
      description:
        "Calm cedar-lined studio tucked behind a Ballard garden with a standing desk, crisp air conditioning, and direct self check-in.",
      propertyType: "studio",
      city: "Seattle",
      neighborhood: "Ballard",
      fullAddress: "5412 NW Market St, Rear Cottage, Seattle, WA 98107",
      checkInInstructions:
        "Follow the slate walkway past the cedar gate. Keypad code 2610# unlocks the studio door.",
      houseRules: "Shoes off inside the studio. Please latch the garden gate after entering.",
      maxGuests: 2,
      bedrooms: 0,
      beds: 1,
      bathrooms: "1.0",
      amenities: ["wifi", "ac", "workspace", "self_checkin"],
      nightlyPriceCents: 9_800,
      cleaningFeeCents: 2_000,
      minNights: 1,
      cancellationPolicy: "flexible",
      status: "published",
      createdAt: addMs(now, -30 * MS_PER_DAY),
      updatedAt: addMs(now, -5 * MS_PER_DAY),
    },
    {
      id: SEED_IDS.listings.austinDraft,
      hostId: SEED_IDS.users.elena,
      title: "Hillside Private Guest Suite",
      description: "",
      propertyType: "private_room",
      city: "Austin",
      neighborhood: "Zilker",
      fullAddress: "",
      checkInInstructions: null,
      houseRules: null,
      maxGuests: 2,
      bedrooms: 1,
      beds: 1,
      bathrooms: "1.0",
      amenities: ["wifi", "ac"],
      nightlyPriceCents: 0,
      cleaningFeeCents: 0,
      minNights: 1,
      cancellationPolicy: "flexible",
      status: "draft",
      createdAt: addMs(now, -10 * MS_PER_DAY),
      updatedAt: addMs(now, -10 * MS_PER_DAY),
    },
    {
      id: SEED_IDS.listings.seattleUnlisted,
      hostId: SEED_IDS.users.liam,
      title: "Harborfront Penthouse Retreat",
      description:
        "Top-floor Belltown penthouse with wide Elliott Bay views, private terrace seating, and a quiet corner workspace.",
      propertyType: "apartment",
      city: "Seattle",
      neighborhood: "Belltown",
      fullAddress: "2401 Elliott Ave, Penthouse 12A, Seattle, WA 98121",
      checkInInstructions:
        "Check in with the front desk concierge and present your booking ID for elevator keycard access.",
      houseRules: "No parties or events. Quiet hours start at 10:00 PM.",
      maxGuests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: "2.0",
      amenities: ["wifi", "kitchen", "ac", "washer", "workspace", "tv"],
      nightlyPriceCents: 27_500,
      cleaningFeeCents: 6_000,
      minNights: 2,
      cancellationPolicy: "moderate",
      status: "unlisted",
      createdAt: addMs(now, -15 * MS_PER_DAY),
      updatedAt: addMs(now, -6 * MS_PER_DAY),
    },
  ];
}

function buildSeedPhotos(now: Date): readonly NewListingPhotoRow[] {
  const createdAt = addMs(now, -28 * MS_PER_DAY);
  return [
    {
      id: SEED_IDS.photos.austinLoft1,
      listingId: SEED_IDS.listings.austinLoft,
      url: "/uploads/listings/seed-austin-loft-1.jpg",
      sortOrder: 0,
      createdAt,
    },
    {
      id: SEED_IDS.photos.austinLoft2,
      listingId: SEED_IDS.listings.austinLoft,
      url: "/uploads/listings/seed-austin-loft-2.jpg",
      sortOrder: 1,
      createdAt,
    },
    {
      id: SEED_IDS.photos.austinLoft3,
      listingId: SEED_IDS.listings.austinLoft,
      url: "/uploads/listings/seed-austin-loft-3.jpg",
      sortOrder: 2,
      createdAt,
    },
    {
      id: SEED_IDS.photos.portlandHouse1,
      listingId: SEED_IDS.listings.portlandHouse,
      url: "/uploads/listings/seed-portland-house-1.jpg",
      sortOrder: 0,
      createdAt,
    },
    {
      id: SEED_IDS.photos.portlandHouse2,
      listingId: SEED_IDS.listings.portlandHouse,
      url: "/uploads/listings/seed-portland-house-2.jpg",
      sortOrder: 1,
      createdAt,
    },
    {
      id: SEED_IDS.photos.portlandHouse3,
      listingId: SEED_IDS.listings.portlandHouse,
      url: "/uploads/listings/seed-portland-house-3.jpg",
      sortOrder: 2,
      createdAt,
    },
    {
      id: SEED_IDS.photos.sanDiegoVilla1,
      listingId: SEED_IDS.listings.sanDiegoVilla,
      url: "/uploads/listings/seed-sandiego-villa-1.jpg",
      sortOrder: 0,
      createdAt,
    },
    {
      id: SEED_IDS.photos.sanDiegoVilla2,
      listingId: SEED_IDS.listings.sanDiegoVilla,
      url: "/uploads/listings/seed-sandiego-villa-2.jpg",
      sortOrder: 1,
      createdAt,
    },
    {
      id: SEED_IDS.photos.seattleStudio1,
      listingId: SEED_IDS.listings.seattleStudio,
      url: "/uploads/listings/seed-seattle-studio-1.jpg",
      sortOrder: 0,
      createdAt,
    },
    {
      id: SEED_IDS.photos.seattleStudio2,
      listingId: SEED_IDS.listings.seattleStudio,
      url: "/uploads/listings/seed-seattle-studio-2.jpg",
      sortOrder: 1,
      createdAt,
    },
    {
      id: SEED_IDS.photos.seattleUnlisted1,
      listingId: SEED_IDS.listings.seattleUnlisted,
      url: "/uploads/listings/seed-seattle-penthouse-1.jpg",
      sortOrder: 0,
      createdAt,
    },
  ];
}

function buildSeedBlockedDates(now: Date): readonly NewBlockedDateRow[] {
  const createdAt = addMs(now, -3 * MS_PER_DAY);
  return [
    {
      id: SEED_IDS.blockedDates.austinDay1,
      listingId: SEED_IDS.listings.austinLoft,
      blockedDate: addUtcDaysToIsoDate(now, 25),
      reason: "Seasonal deep maintenance",
      createdAt,
    },
    {
      id: SEED_IDS.blockedDates.austinDay2,
      listingId: SEED_IDS.listings.austinLoft,
      blockedDate: addUtcDaysToIsoDate(now, 26),
      reason: "Seasonal deep maintenance",
      createdAt,
    },
    {
      id: SEED_IDS.blockedDates.austinDay3,
      listingId: SEED_IDS.listings.austinLoft,
      blockedDate: addUtcDaysToIsoDate(now, 27),
      reason: "Seasonal deep maintenance",
      createdAt,
    },
    {
      id: SEED_IDS.blockedDates.portlandDay1,
      listingId: SEED_IDS.listings.portlandHouse,
      blockedDate: addUtcDaysToIsoDate(now, 28),
      reason: "Owner family stay",
      createdAt,
    },
    {
      id: SEED_IDS.blockedDates.portlandDay2,
      listingId: SEED_IDS.listings.portlandHouse,
      blockedDate: addUtcDaysToIsoDate(now, 29),
      reason: "Owner family stay",
      createdAt,
    },
  ];
}

function buildSeedBookings(now: Date): readonly NewBookingRow[] {
  return [
    // 1. Pending future booking (Marcus -> Austin Loft, Elena)
    {
      id: SEED_IDS.bookings.pendingMarcusAustin,
      listingId: SEED_IDS.listings.austinLoft,
      guestId: SEED_IDS.users.marcus,
      checkIn: addUtcDaysToIsoDate(now, 10),
      checkOut: addUtcDaysToIsoDate(now, 13),
      nights: 3,
      guestsCount: 2,
      nightlyPriceSnapshotCents: 14_500,
      cleaningFeeSnapshotCents: 3_500,
      totalPriceCents: 3 * 14_500 + 3_500,
      cancellationPolicySnapshot: "flexible",
      status: "pending",
      guestNote: "Arriving late afternoon for a weekend design meetup on South Congress.",
      hostDeclineReason: null,
      cancelReason: null,
      cancelPenaltyType: null,
      cancelPenaltyCents: null,
      expiresAt: addMs(now, 24 * MS_PER_HOUR),
      confirmedAt: null,
      cancelledAt: null,
      createdAt: addMs(now, -6 * MS_PER_HOUR),
      updatedAt: addMs(now, -6 * MS_PER_HOUR),
    },
    // 2. Confirmed future booking (Marcus -> Portland House, Elena)
    {
      id: SEED_IDS.bookings.confirmedMarcusPortland,
      listingId: SEED_IDS.listings.portlandHouse,
      guestId: SEED_IDS.users.marcus,
      checkIn: addUtcDaysToIsoDate(now, 16),
      checkOut: addUtcDaysToIsoDate(now, 19),
      nights: 3,
      guestsCount: 4,
      nightlyPriceSnapshotCents: 21_000,
      cleaningFeeSnapshotCents: 5_000,
      totalPriceCents: 3 * 21_000 + 5_000,
      cancellationPolicySnapshot: "moderate",
      status: "confirmed",
      guestNote: "Family weekend visiting Hawthorne cafes and Forest Park trails.",
      hostDeclineReason: null,
      cancelReason: null,
      cancelPenaltyType: null,
      cancelPenaltyCents: null,
      expiresAt: addMs(now, -24 * MS_PER_HOUR),
      confirmedAt: addMs(now, -36 * MS_PER_HOUR),
      cancelledAt: null,
      createdAt: addMs(now, -48 * MS_PER_HOUR),
      updatedAt: addMs(now, -36 * MS_PER_HOUR),
    },
    // 3. Completed past booking #1 (Marcus -> Austin Loft, Elena)
    {
      id: SEED_IDS.bookings.completedMarcusAustin,
      listingId: SEED_IDS.listings.austinLoft,
      guestId: SEED_IDS.users.marcus,
      checkIn: addUtcDaysToIsoDate(now, -18),
      checkOut: addUtcDaysToIsoDate(now, -15),
      nights: 3,
      guestsCount: 2,
      nightlyPriceSnapshotCents: 14_500,
      cleaningFeeSnapshotCents: 3_500,
      totalPriceCents: 3 * 14_500 + 3_500,
      cancellationPolicySnapshot: "flexible",
      status: "completed",
      guestNote: "Remote work week in Austin.",
      hostDeclineReason: null,
      cancelReason: null,
      cancelPenaltyType: null,
      cancelPenaltyCents: null,
      expiresAt: addMs(now, -24 * MS_PER_DAY),
      confirmedAt: addMs(now, -24 * MS_PER_DAY - 18 * MS_PER_HOUR),
      cancelledAt: null,
      createdAt: addMs(now, -25 * MS_PER_DAY),
      updatedAt: addMs(now, -14 * MS_PER_DAY),
    },
    // 4. Completed past booking #2 (Sofia -> San Diego Villa, Liam)
    {
      id: SEED_IDS.bookings.completedSofiaSanDiego,
      listingId: SEED_IDS.listings.sanDiegoVilla,
      guestId: SEED_IDS.users.sofia,
      checkIn: addUtcDaysToIsoDate(now, -12),
      checkOut: addUtcDaysToIsoDate(now, -9),
      nights: 3,
      guestsCount: 5,
      nightlyPriceSnapshotCents: 36_000,
      cleaningFeeSnapshotCents: 8_500,
      totalPriceCents: 3 * 36_000 + 8_500,
      cancellationPolicySnapshot: "strict",
      status: "completed",
      guestNote: "Coastal photography retreat with friends.",
      hostDeclineReason: null,
      cancelReason: null,
      cancelPenaltyType: null,
      cancelPenaltyCents: null,
      expiresAt: addMs(now, -21 * MS_PER_DAY),
      confirmedAt: addMs(now, -21 * MS_PER_DAY - 12 * MS_PER_HOUR),
      cancelledAt: null,
      createdAt: addMs(now, -22 * MS_PER_DAY),
      updatedAt: addMs(now, -8 * MS_PER_DAY),
    },
    // 5. Cancelled by guest (Marcus -> Austin Loft, free_cancel, 0)
    {
      id: SEED_IDS.bookings.cancelledByGuestMarcusAustin,
      listingId: SEED_IDS.listings.austinLoft,
      guestId: SEED_IDS.users.marcus,
      checkIn: addUtcDaysToIsoDate(now, 32),
      checkOut: addUtcDaysToIsoDate(now, 34),
      nights: 2,
      guestsCount: 2,
      nightlyPriceSnapshotCents: 14_500,
      cleaningFeeSnapshotCents: 3_500,
      totalPriceCents: 2 * 14_500 + 3_500,
      cancellationPolicySnapshot: "flexible",
      status: "cancelled_by_guest",
      guestNote: null,
      hostDeclineReason: null,
      cancelReason: "Flight schedule moved to the following month.",
      cancelPenaltyType: "free_cancel",
      cancelPenaltyCents: 0,
      expiresAt: addMs(now, -3 * MS_PER_DAY),
      confirmedAt: null,
      cancelledAt: addMs(now, -3 * MS_PER_DAY - 12 * MS_PER_HOUR),
      createdAt: addMs(now, -4 * MS_PER_DAY),
      updatedAt: addMs(now, -3 * MS_PER_DAY - 12 * MS_PER_HOUR),
    },
    // 6. Cancelled by host (Liam -> Seattle Studio for Sofia)
    {
      id: SEED_IDS.bookings.cancelledByHostLiamSeattle,
      listingId: SEED_IDS.listings.seattleStudio,
      guestId: SEED_IDS.users.sofia,
      checkIn: addUtcDaysToIsoDate(now, 36),
      checkOut: addUtcDaysToIsoDate(now, 39),
      nights: 3,
      guestsCount: 2,
      nightlyPriceSnapshotCents: 9_800,
      cleaningFeeSnapshotCents: 2_000,
      totalPriceCents: 3 * 9_800 + 2_000,
      cancellationPolicySnapshot: "flexible",
      status: "cancelled_by_host",
      guestNote: "Quiet reading getaway in Ballard.",
      hostDeclineReason: null,
      cancelReason: "Scheduled plumbing maintenance requires shutting off water to the garden studio.",
      cancelPenaltyType: null,
      cancelPenaltyCents: null,
      expiresAt: addMs(now, -5 * MS_PER_DAY),
      confirmedAt: addMs(now, -5 * MS_PER_DAY - 16 * MS_PER_HOUR),
      cancelledAt: addMs(now, -1 * MS_PER_DAY),
      createdAt: addMs(now, -6 * MS_PER_DAY),
      updatedAt: addMs(now, -1 * MS_PER_DAY),
    },
    // 7. Declined (Sofia -> Portland House, overlapping Marcus confirmed dates)
    {
      id: SEED_IDS.bookings.declinedSofiaPortland,
      listingId: SEED_IDS.listings.portlandHouse,
      guestId: SEED_IDS.users.sofia,
      checkIn: addUtcDaysToIsoDate(now, 16),
      checkOut: addUtcDaysToIsoDate(now, 19),
      nights: 3,
      guestsCount: 3,
      nightlyPriceSnapshotCents: 21_000,
      cleaningFeeSnapshotCents: 5_000,
      totalPriceCents: 3 * 21_000 + 5_000,
      cancellationPolicySnapshot: "moderate",
      status: "declined",
      guestNote: "Hoping to stay near Hawthorne for the weekend.",
      hostDeclineReason: "Another booking request for these dates was confirmed first.",
      cancelReason: null,
      cancelPenaltyType: null,
      cancelPenaltyCents: null,
      expiresAt: addMs(now, -22 * MS_PER_HOUR),
      confirmedAt: null,
      cancelledAt: null,
      createdAt: addMs(now, -46 * MS_PER_HOUR),
      updatedAt: addMs(now, -36 * MS_PER_HOUR),
    },
    // 8. Expired (Sofia -> Seattle Studio, expires_at in the past)
    {
      id: SEED_IDS.bookings.expiredSofiaSeattle,
      listingId: SEED_IDS.listings.seattleStudio,
      guestId: SEED_IDS.users.sofia,
      checkIn: addUtcDaysToIsoDate(now, -4),
      checkOut: addUtcDaysToIsoDate(now, -2),
      nights: 2,
      guestsCount: 1,
      nightlyPriceSnapshotCents: 9_800,
      cleaningFeeSnapshotCents: 2_000,
      totalPriceCents: 2 * 9_800 + 2_000,
      cancellationPolicySnapshot: "flexible",
      status: "expired",
      guestNote: "Short solo work stay.",
      hostDeclineReason: null,
      cancelReason: null,
      cancelPenaltyType: null,
      cancelPenaltyCents: null,
      expiresAt: addMs(now, -6 * MS_PER_DAY),
      confirmedAt: null,
      cancelledAt: null,
      createdAt: addMs(now, -7 * MS_PER_DAY),
      updatedAt: addMs(now, -6 * MS_PER_DAY),
    },
  ];
}

function buildSeedConversations(now: Date): readonly NewConversationRow[] {
  return [
    {
      id: SEED_IDS.conversations.marcusAustin,
      listingId: SEED_IDS.listings.austinLoft,
      bookingId: SEED_IDS.bookings.pendingMarcusAustin,
      guestId: SEED_IDS.users.marcus,
      hostId: SEED_IDS.users.elena,
      lastMessageAt: addMs(now, -1 * MS_PER_HOUR),
      createdAt: addMs(now, -6 * MS_PER_HOUR),
    },
    {
      id: SEED_IDS.conversations.marcusPortland,
      listingId: SEED_IDS.listings.portlandHouse,
      bookingId: SEED_IDS.bookings.confirmedMarcusPortland,
      guestId: SEED_IDS.users.marcus,
      hostId: SEED_IDS.users.elena,
      lastMessageAt: addMs(now, -33 * MS_PER_HOUR),
      createdAt: addMs(now, -35 * MS_PER_HOUR),
    },
  ];
}

function buildSeedMessages(now: Date): readonly NewMessageRow[] {
  return [
    {
      id: SEED_IDS.messages.austinMsg1,
      conversationId: SEED_IDS.conversations.marcusAustin,
      senderId: SEED_IDS.users.marcus,
      body: "Hi Elena! I just sent a booking request for the South Congress loft. Would an early luggage drop-off around 1 PM be possible?",
      readAt: addMs(now, -5 * MS_PER_HOUR),
      createdAt: addMs(now, -6 * MS_PER_HOUR),
    },
    {
      id: SEED_IDS.messages.austinMsg2,
      conversationId: SEED_IDS.conversations.marcusAustin,
      senderId: SEED_IDS.users.elena,
      body: "Hi Marcus, welcome back! You can drop your bags in the entryway closet anytime after 1 PM once turnover finishes.",
      readAt: addMs(now, -4 * MS_PER_HOUR),
      createdAt: addMs(now, -5 * MS_PER_HOUR),
    },
    {
      id: SEED_IDS.messages.austinMsg3,
      conversationId: SEED_IDS.conversations.marcusAustin,
      senderId: SEED_IDS.users.marcus,
      body: "That is super helpful, thank you! Looking forward to hearing back once you review the request.",
      readAt: null,
      createdAt: addMs(now, -1 * MS_PER_HOUR),
    },
    {
      id: SEED_IDS.messages.portlandMsg1,
      conversationId: SEED_IDS.conversations.marcusPortland,
      senderId: SEED_IDS.users.elena,
      body: "Your stay at Cedar Porch Craftsman House is confirmed! Open your trip details whenever you are ready to view check-in notes.",
      readAt: addMs(now, -34 * MS_PER_HOUR),
      createdAt: addMs(now, -35 * MS_PER_HOUR),
    },
    {
      id: SEED_IDS.messages.portlandMsg2,
      conversationId: SEED_IDS.conversations.marcusPortland,
      senderId: SEED_IDS.users.marcus,
      body: "Thanks Elena! Everything looks clear in our trip summary and we cannot wait to explore Hawthorne.",
      readAt: addMs(now, -32 * MS_PER_HOUR),
      createdAt: addMs(now, -33 * MS_PER_HOUR),
    },
  ];
}

function buildSeedNotifications(now: Date): readonly NewNotificationRow[] {
  // Never include full_address, check_in_instructions, email, or phone.
  return [
    {
      id: SEED_IDS.notifications.elenaBookingRequested,
      userId: SEED_IDS.users.elena,
      type: "booking_requested",
      title: "New booking request: Sunlit South Congress Loft",
      body: "Marcus Chen requested 3 nights at Sunlit South Congress Loft ($470 total). Review and respond before it expires.",
      referenceType: "booking",
      referenceId: SEED_IDS.bookings.pendingMarcusAustin,
      readAt: null,
      createdAt: addMs(now, -6 * MS_PER_HOUR),
    },
    {
      id: SEED_IDS.notifications.marcusBookingConfirmed,
      userId: SEED_IDS.users.marcus,
      type: "booking_confirmed",
      title: "Booking confirmed: Cedar Porch Craftsman House",
      body: "Elena Vance confirmed your 3-night stay at Cedar Porch Craftsman House ($680 total). Open your trip details for arrival info.",
      referenceType: "booking",
      referenceId: SEED_IDS.bookings.confirmedMarcusPortland,
      readAt: addMs(now, -30 * MS_PER_HOUR),
      createdAt: addMs(now, -36 * MS_PER_HOUR),
    },
    {
      id: SEED_IDS.notifications.elenaNewMessage,
      userId: SEED_IDS.users.elena,
      type: "new_message",
      title: "New message from Marcus Chen",
      body: "Marcus sent a new message about Sunlit South Congress Loft.",
      referenceType: "conversation",
      referenceId: SEED_IDS.conversations.marcusAustin,
      readAt: null,
      createdAt: addMs(now, -1 * MS_PER_HOUR),
    },
    {
      id: SEED_IDS.notifications.marcusBookingCompleted,
      userId: SEED_IDS.users.marcus,
      type: "booking_completed",
      title: "Stay completed: Sunlit South Congress Loft",
      body: "Your stay at Sunlit South Congress Loft is complete. Thank you for traveling with Mini-airbnb.",
      referenceType: "booking",
      referenceId: SEED_IDS.bookings.completedMarcusAustin,
      readAt: addMs(now, -13 * MS_PER_DAY),
      createdAt: addMs(now, -14 * MS_PER_DAY),
    },
    {
      id: SEED_IDS.notifications.liamNewReview,
      userId: SEED_IDS.users.liam,
      type: "new_review",
      title: "New 4-star review: Oceanview Cliffside Villa",
      body: "Sofia Nguyen left a 4-star review on Oceanview Cliffside Villa. Open your reviews tab to post a public reply.",
      referenceType: "listing",
      referenceId: SEED_IDS.listings.sanDiegoVilla,
      readAt: null,
      createdAt: addMs(now, -7 * MS_PER_DAY),
    },
  ];
}

function buildSeedFavorites(now: Date): readonly NewFavoriteRow[] {
  return [
    {
      userId: SEED_IDS.users.marcus,
      listingId: SEED_IDS.listings.austinLoft,
      createdAt: addMs(now, -12 * MS_PER_DAY),
    },
    {
      userId: SEED_IDS.users.marcus,
      listingId: SEED_IDS.listings.sanDiegoVilla,
      createdAt: addMs(now, -5 * MS_PER_DAY),
    },
    {
      userId: SEED_IDS.users.sofia,
      listingId: SEED_IDS.listings.seattleStudio,
      createdAt: addMs(now, -3 * MS_PER_DAY),
    },
  ];
}

function buildSeedReviews(now: Date): readonly NewReviewRow[] {
  return [
    {
      id: SEED_IDS.reviews.marcusAustin,
      bookingId: SEED_IDS.bookings.completedMarcusAustin,
      listingId: SEED_IDS.listings.austinLoft,
      guestId: SEED_IDS.users.marcus,
      rating: 5,
      comment:
        "Bright, spotless loft just steps from South Congress coffee shops. Self check-in was effortless and the workspace had fast Wi-Fi for remote calls.",
      hostReply:
        "Thank you for staying with us, Marcus! We would love to welcome you back to Austin anytime.",
      hostRepliedAt: addMs(now, -12 * MS_PER_DAY),
      createdAt: addMs(now, -13 * MS_PER_DAY),
    },
    {
      id: SEED_IDS.reviews.sofiaSanDiego,
      bookingId: SEED_IDS.bookings.completedSofiaSanDiego,
      listingId: SEED_IDS.listings.sanDiegoVilla,
      guestId: SEED_IDS.users.sofia,
      rating: 4,
      comment:
        "Stunning ocean views from the terrace and plenty of room for our group of five. The kitchen was well stocked and the pool deck felt peaceful.",
      hostReply: null,
      hostRepliedAt: null,
      createdAt: addMs(now, -7 * MS_PER_DAY),
    },
  ];
}

export async function seedDatabase(
  options: SeedDatabaseOptions,
): Promise<SeedDatabaseSummary> {
  const { db, uploadsDir } = options;
  const now = options.now ?? new Date();

  if (Number.isNaN(now.getTime())) {
    throw new RangeError("seedDatabase requires a valid Date for `now`.");
  }
  if (uploadsDir.trim().length === 0) {
    throw new RangeError("seedDatabase requires a non-empty `uploadsDir`.");
  }

  const seedUserIds = SEED_ACCOUNTS.map((account) => account.id);
  const seedListingIds = Object.values(SEED_IDS.listings);
  const seedPhotoIds = Object.values(SEED_IDS.photos);
  const seedBlockedDateIds = Object.values(SEED_IDS.blockedDates);
  const seedBookingIds = Object.values(SEED_IDS.bookings);
  const seedConversationIds = Object.values(SEED_IDS.conversations);
  const seedMessageIds = Object.values(SEED_IDS.messages);
  const seedNotificationIds = Object.values(SEED_IDS.notifications);
  const seedReviewIds = Object.values(SEED_IDS.reviews);

  // Hash demo password once outside the transaction so scrypt CPU work never holds DB locks.
  const sharedPasswordHash = await hashPassword(SEED_DEMO_PASSWORD);

  const userRows: readonly NewUserRow[] = SEED_ACCOUNTS.map((account) => ({
    id: account.id,
    email: account.email,
    passwordHash: sharedPasswordHash,
    fullName: account.fullName,
    phone: account.phone,
    avatarUrl: account.avatarUrl,
    bio: account.bio,
    activeMode: account.activeMode,
    role: account.role,
    createdAt: addMs(now, -60 * MS_PER_DAY),
    updatedAt: addMs(now, -5 * MS_PER_DAY),
  }));

  const listingRows = buildSeedListings(now);
  const photoRows = buildSeedPhotos(now);
  const blockedDateRows = buildSeedBlockedDates(now);
  const bookingRows = buildSeedBookings(now);
  const conversationRows = buildSeedConversations(now);
  const messageRows = buildSeedMessages(now);
  const notificationRows = buildSeedNotifications(now);
  const favoriteRows = buildSeedFavorites(now);
  const reviewRows = buildSeedReviews(now);

  const counts = await db.transaction(async (tx) => {
    // Upsert credentials and avatar URLs so re-seeding refreshes updated demo logins and photo paths.
    await tx
      .insert(users)
      .values([...userRows])
      .onConflictDoUpdate({
        target: users.id,
        set: {
          email: sql`excluded.email`,
          passwordHash: sql`excluded.password_hash`,
          avatarUrl: sql`excluded.avatar_url`,
          updatedAt: sql`excluded.updated_at`,
        },
      });

    await tx.insert(listings).values([...listingRows]).onConflictDoNothing();
    await tx
      .insert(listingPhotos)
      .values([...photoRows])
      .onConflictDoUpdate({
        target: listingPhotos.id,
        set: {
          url: sql`excluded.url`,
        },
      });

    // Skip already-seeded blocked dates and bookings by PK so re-seeding on a later day
    // never inserts shifted dates or triggers the confirmed-booking exclusion constraint.
    const existingBlocked = await tx
      .select({ id: blockedDates.id })
      .from(blockedDates)
      .where(inArray(blockedDates.id, seedBlockedDateIds));
    const existingBlockedSet = new Set(existingBlocked.map((row) => row.id));
    const missingBlockedDates = blockedDateRows.filter(
      (row) => row.id !== undefined && !existingBlockedSet.has(row.id),
    );
    if (missingBlockedDates.length > 0) {
      await tx.insert(blockedDates).values(missingBlockedDates).onConflictDoNothing();
    }

    const existingBookings = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(inArray(bookings.id, seedBookingIds));
    const existingBookingSet = new Set(existingBookings.map((row) => row.id));
    const missingBookings = bookingRows.filter(
      (row) => row.id !== undefined && !existingBookingSet.has(row.id),
    );
    if (missingBookings.length > 0) {
      await tx.insert(bookings).values(missingBookings).onConflictDoNothing();
    }

    await tx.insert(conversations).values([...conversationRows]).onConflictDoNothing();
    await tx.insert(messages).values([...messageRows]).onConflictDoNothing();
    await tx.insert(notifications).values([...notificationRows]).onConflictDoNothing();
    await tx.insert(favorites).values([...favoriteRows]).onConflictDoNothing();
    await tx.insert(reviews).values([...reviewRows]).onConflictDoNothing();

    // Recompute avg_rating and review_count atomically from reviews so repeated runs stay exact.
    const toUuidParams = (ids: readonly string[]) =>
      sql.join(
        ids.map((id) => sql`${id}::uuid`),
        sql`, `,
      );
    const userIdParams = toUuidParams(seedUserIds);
    const listingIdParams = toUuidParams(seedListingIds);
    const photoIdParams = toUuidParams(seedPhotoIds);
    const blockedDateIdParams = toUuidParams(seedBlockedDateIds);
    const bookingIdParams = toUuidParams(seedBookingIds);
    const conversationIdParams = toUuidParams(seedConversationIds);
    const messageIdParams = toUuidParams(seedMessageIds);
    const notificationIdParams = toUuidParams(seedNotificationIds);
    const reviewIdParams = toUuidParams(seedReviewIds);

    await tx.execute(sql`
      UPDATE listings AS l
      SET
        review_count = agg.review_count,
        avg_rating = agg.avg_rating
      FROM (
        SELECT
          l2.id AS listing_id,
          COUNT(r.id)::int AS review_count,
          ROUND(AVG(r.rating)::numeric, 2) AS avg_rating
        FROM listings AS l2
        LEFT JOIN reviews AS r ON r.listing_id = l2.id
        WHERE l2.id IN (${listingIdParams})
        GROUP BY l2.id
      ) AS agg
      WHERE l.id = agg.listing_id
    `);

    // Query all 10 table counts in one statement to avoid concurrent queries on a single pg transaction client.
    const [summaryRow] = await tx
      .select({
        users: sql<number>`(SELECT COUNT(*)::int FROM users WHERE id IN (${userIdParams}))`.mapWith(
          Number,
        ),
        listings:
          sql<number>`(SELECT COUNT(*)::int FROM listings WHERE id IN (${listingIdParams}))`.mapWith(
            Number,
          ),
        listingPhotos:
          sql<number>`(SELECT COUNT(*)::int FROM listing_photos WHERE id IN (${photoIdParams}))`.mapWith(
            Number,
          ),
        blockedDates:
          sql<number>`(SELECT COUNT(*)::int FROM blocked_dates WHERE id IN (${blockedDateIdParams}))`.mapWith(
            Number,
          ),
        bookings:
          sql<number>`(SELECT COUNT(*)::int FROM bookings WHERE id IN (${bookingIdParams}))`.mapWith(
            Number,
          ),
        conversations:
          sql<number>`(SELECT COUNT(*)::int FROM conversations WHERE id IN (${conversationIdParams}))`.mapWith(
            Number,
          ),
        messages:
          sql<number>`(SELECT COUNT(*)::int FROM messages WHERE id IN (${messageIdParams}))`.mapWith(
            Number,
          ),
        notifications:
          sql<number>`(SELECT COUNT(*)::int FROM notifications WHERE id IN (${notificationIdParams}))`.mapWith(
            Number,
          ),
        favorites:
          sql<number>`(SELECT COUNT(*)::int FROM favorites WHERE user_id IN (${userIdParams}))`.mapWith(
            Number,
          ),
        reviews:
          sql<number>`(SELECT COUNT(*)::int FROM reviews WHERE id IN (${reviewIdParams}))`.mapWith(
            Number,
          ),
      })
      .from(sql`(SELECT 1) AS _seed_counts`);

    return {
      users: summaryRow?.users ?? 0,
      listings: summaryRow?.listings ?? 0,
      listingPhotos: summaryRow?.listingPhotos ?? 0,
      blockedDates: summaryRow?.blockedDates ?? 0,
      bookings: summaryRow?.bookings ?? 0,
      conversations: summaryRow?.conversations ?? 0,
      messages: summaryRow?.messages ?? 0,
      notifications: summaryRow?.notifications ?? 0,
      favorites: summaryRow?.favorites ?? 0,
      reviews: summaryRow?.reviews ?? 0,
    };
  });

  const imageFilesWritten = await writeSeedImagesAtomically(uploadsDir);

  return {
    ...counts,
    imageFilesWritten,
  };
}
