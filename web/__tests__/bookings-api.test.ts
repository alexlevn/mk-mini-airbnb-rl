import { describe, expect, it } from "vitest";
import {
  BOOKING_STATUSES,
  BOOKING_STATUS_GROUPS,
  BOOKING_STATUS_GROUP_LABELS,
  BOOKING_STATUS_LABELS,
  CANCEL_PENALTY_TYPES,
  CANCEL_PENALTY_TYPE_LABELS,
  MAX_CANCEL_REASON_LENGTH,
  MAX_GUEST_NOTE_LENGTH,
  MAX_HOST_DECLINE_REASON_LENGTH,
  bookingGuestSummarySchema,
  bookingListingSummarySchema,
  bookingStatusGroupSchema,
  cancelBookingPreviewResponseSchema,
  cancelGuestBooking,
  cancelHostBooking,
  confirmHostBooking,
  confirmHostBookingResponseSchema,
  countBookingsByGroup,
  createBookingInputSchema,
  createBookingRequest,
  declineHostBooking,
  declineHostBookingInputSchema,
  extractUnavailableDates,
  fetchGuestBookingCancelPreview,
  fetchGuestBookingDetail,
  fetchGuestTrips,
  fetchHostBookingDetail,
  fetchHostBookings,
  findOverlappingPendingBookingIds,
  formatUtcDateTime,
  guestBookingDetailSchema,
  guestCancelBookingInputSchema,
  guestTripsResponseSchema,
  hostBookingDetailSchema,
  hostCancelBookingInputSchema,
  matchesBookingStatusGroup,
} from "@/lib/api/bookings";
import type {
  CancelBookingPreview,
  GuestBookingDetail,
  GuestBookingSummary,
  HostBookingDetail,
} from "@/types/api";

const BOOKING_ID = "44444444-4444-4444-8444-444444444444";
const BOOKING_ID_2 = "55555555-5555-4555-8555-555555555555";
const BOOKING_ID_3 = "66666666-6666-4666-8666-666666666666";
const LISTING_ID = "11111111-1111-4111-8111-111111111111";
const LISTING_ID_2 = "77777777-7777-4777-8777-777777777777";
const GUEST_ID = "33333333-3333-4333-8333-333333333333";
const HOST_ID = "22222222-2222-4222-8222-222222222222";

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

function makeGuestBookingSummary(
  overrides: Partial<GuestBookingSummary> = {},
): GuestBookingSummary {
  return {
    id: BOOKING_ID,
    listing_id: LISTING_ID,
    guest_id: GUEST_ID,
    check_in: "2027-06-10",
    check_out: "2027-06-13",
    nights: 3,
    guests_count: 2,
    nightly_price_snapshot_cents: 12000,
    cleaning_fee_snapshot_cents: 3500,
    total_price_cents: 39500,
    cancellation_policy_snapshot: "moderate",
    status: "pending",
    expires_at: "2027-06-09T14:05:00.000Z",
    created_at: "2027-06-08T14:05:00.000Z",
    has_review: false,
    listing: {
      id: LISTING_ID,
      title: "Harbor View Loft",
      property_type: "apartment",
      city: "Seattle",
      neighborhood: "Belltown",
      cover_photo_url: "/uploads/listings/cover.jpg",
    },
    host: {
      id: HOST_ID,
      full_name: "Elena Harbor",
      avatar_url: "/uploads/avatars/elena.jpg",
    },
    ...overrides,
  };
}

function makeGuestBookingDetail(
  overrides: Partial<GuestBookingDetail> = {},
): GuestBookingDetail {
  return {
    ...makeGuestBookingSummary(),
    guest_note: "Arriving around 4 PM.",
    host_decline_reason: null,
    cancel_reason: null,
    cancel_penalty_type: null,
    cancel_penalty_cents: null,
    confirmed_at: null,
    cancelled_at: null,
    updated_at: "2027-06-08T14:05:00.000Z",
    review: null,
    ...overrides,
  };
}

function makeHostBookingDetail(
  overrides: Partial<HostBookingDetail> = {},
): HostBookingDetail {
  return {
    id: BOOKING_ID,
    listing_id: LISTING_ID,
    guest_id: GUEST_ID,
    check_in: "2027-06-10",
    check_out: "2027-06-13",
    nights: 3,
    guests_count: 2,
    nightly_price_snapshot_cents: 12000,
    cleaning_fee_snapshot_cents: 3500,
    total_price_cents: 39500,
    cancellation_policy_snapshot: "moderate",
    status: "pending",
    guest_note: "Arriving around 4 PM.",
    host_decline_reason: null,
    cancel_reason: null,
    cancel_penalty_type: null,
    cancel_penalty_cents: null,
    expires_at: "2027-06-09T14:05:00.000Z",
    confirmed_at: null,
    cancelled_at: null,
    created_at: "2027-06-08T14:05:00.000Z",
    updated_at: "2027-06-08T14:05:00.000Z",
    listing: {
      id: LISTING_ID,
      title: "Harbor View Loft",
      property_type: "apartment",
      city: "Seattle",
      neighborhood: "Belltown",
      cover_photo_url: "/uploads/listings/cover.jpg",
    },
    guest: {
      id: GUEST_ID,
      full_name: "Jordan Guest",
      avatar_url: "/uploads/avatars/jordan.jpg",
    },
    ...overrides,
  };
}

function makeCancelBookingPreview(
  overrides: Partial<CancelBookingPreview> = {},
): CancelBookingPreview {
  return {
    booking_id: BOOKING_ID,
    status: "confirmed",
    cancellation_policy: "moderate",
    cancel_penalty_type: "free_cancel",
    cancel_penalty_cents: 0,
    total_price_cents: 39500,
    nightly_price_snapshot_cents: 12000,
    free_cancel_deadline: "2027-06-05T00:00:00.000Z",
    evaluated_at: "2027-06-01T12:00:00.000Z",
    ...overrides,
  };
}

describe("booking constants, formatters, and schemas", () => {
  it("exports expected booking statuses, groups, penalty types, and English labels", () => {
    expect(BOOKING_STATUSES).toEqual([
      "pending",
      "confirmed",
      "declined",
      "cancelled_by_guest",
      "cancelled_by_host",
      "expired",
      "completed",
    ]);
    expect(BOOKING_STATUS_GROUPS).toEqual([
      "pending",
      "upcoming",
      "completed",
      "cancelled",
    ]);
    expect(CANCEL_PENALTY_TYPES).toEqual(["free_cancel", "late_cancel"]);
    expect(MAX_GUEST_NOTE_LENGTH).toBe(500);
    expect(MAX_HOST_DECLINE_REASON_LENGTH).toBe(500);
    expect(MAX_CANCEL_REASON_LENGTH).toBe(500);
    expect(BOOKING_STATUS_LABELS).toEqual({
      pending: "Pending approval",
      confirmed: "Confirmed",
      declined: "Declined",
      cancelled_by_guest: "Cancelled by guest",
      cancelled_by_host: "Cancelled by host",
      expired: "Expired",
      completed: "Completed",
    });
    expect(BOOKING_STATUS_GROUP_LABELS).toEqual({
      pending: "Pending",
      upcoming: "Upcoming",
      completed: "Completed",
      cancelled: "Cancelled",
    });
    expect(CANCEL_PENALTY_TYPE_LABELS).toEqual({
      free_cancel: "Free cancellation",
      late_cancel: "Late cancellation",
    });
  });

  it("maps all 7 booking statuses to status groups and computes group counts", () => {
    expect(matchesBookingStatusGroup("pending", "pending")).toBe(true);
    expect(matchesBookingStatusGroup("pending", "upcoming")).toBe(false);
    expect(matchesBookingStatusGroup("pending", "completed")).toBe(false);
    expect(matchesBookingStatusGroup("pending", "cancelled")).toBe(false);

    expect(matchesBookingStatusGroup("confirmed", "upcoming")).toBe(true);
    expect(matchesBookingStatusGroup("confirmed", "pending")).toBe(false);
    expect(matchesBookingStatusGroup("confirmed", "completed")).toBe(false);
    expect(matchesBookingStatusGroup("confirmed", "cancelled")).toBe(false);

    expect(matchesBookingStatusGroup("completed", "completed")).toBe(true);
    expect(matchesBookingStatusGroup("completed", "upcoming")).toBe(false);

    for (const cancelledStatus of [
      "cancelled_by_guest",
      "cancelled_by_host",
      "declined",
      "expired",
    ] as const) {
      expect(matchesBookingStatusGroup(cancelledStatus, "cancelled")).toBe(
        true,
      );
      expect(matchesBookingStatusGroup(cancelledStatus, "pending")).toBe(false);
      expect(matchesBookingStatusGroup(cancelledStatus, "upcoming")).toBe(
        false,
      );
      expect(matchesBookingStatusGroup(cancelledStatus, "completed")).toBe(
        false,
      );
    }

    expect(countBookingsByGroup([])).toEqual({
      all: 0,
      pending: 0,
      upcoming: 0,
      completed: 0,
      cancelled: 0,
    });

    expect(
      countBookingsByGroup([
        { status: "pending" },
        { status: "confirmed" },
        { status: "confirmed" },
        { status: "completed" },
        { status: "cancelled_by_guest" },
        { status: "cancelled_by_host" },
        { status: "declined" },
        { status: "expired" },
      ]),
    ).toEqual({
      all: 8,
      pending: 1,
      upcoming: 2,
      completed: 1,
      cancelled: 4,
    });

    expect(bookingStatusGroupSchema.safeParse("upcoming").success).toBe(true);
    expect(bookingStatusGroupSchema.safeParse("active").success).toBe(false);
  });

  it("validates cancelBookingPreviewResponseSchema strictly and rejects invalid status or extra keys", () => {
    const confirmedPreview = makeCancelBookingPreview();
    expect(
      cancelBookingPreviewResponseSchema.safeParse({
        preview: confirmedPreview,
      }).success,
    ).toBe(true);

    const pendingPreview = makeCancelBookingPreview({
      status: "pending",
      free_cancel_deadline: null,
    });
    expect(
      cancelBookingPreviewResponseSchema.safeParse({
        preview: pendingPreview,
      }).success,
    ).toBe(true);

    const latePreview = makeCancelBookingPreview({
      cancellation_policy: "strict",
      cancel_penalty_type: "late_cancel",
      cancel_penalty_cents: 39500,
      free_cancel_deadline: null,
    });
    expect(
      cancelBookingPreviewResponseSchema.safeParse({
        preview: latePreview,
      }).success,
    ).toBe(true);

    // Terminal statuses cannot appear in a cancel preview.
    expect(
      cancelBookingPreviewResponseSchema.safeParse({
        preview: { ...confirmedPreview, status: "completed" },
      }).success,
    ).toBe(false);

    expect(
      cancelBookingPreviewResponseSchema.safeParse({
        preview: { ...confirmedPreview, status: "cancelled_by_guest" },
      }).success,
    ).toBe(false);

    // Extra keys must be rejected at both wrapper and preview levels.
    expect(
      cancelBookingPreviewResponseSchema.safeParse({
        preview: { ...confirmedPreview, unexpected_key: true },
      }).success,
    ).toBe(false);

    expect(
      cancelBookingPreviewResponseSchema.safeParse({
        preview: confirmedPreview,
        extra: "nope",
      }).success,
    ).toBe(false);

    expect(
      cancelBookingPreviewResponseSchema.safeParse({
        preview: { ...confirmedPreview, cancel_penalty_cents: -1 },
      }).success,
    ).toBe(false);
  });

  it("validates guestCancelBookingInputSchema and hostCancelBookingInputSchema", () => {
    const guestTrimmed = guestCancelBookingInputSchema.safeParse({
      cancel_reason: "  Flight rescheduled.  ",
    });
    expect(guestTrimmed.success).toBe(true);
    if (guestTrimmed.success) {
      expect(guestTrimmed.data.cancel_reason).toBe("Flight rescheduled.");
    }

    const guestBlank = guestCancelBookingInputSchema.safeParse({
      cancel_reason: "   ",
    });
    expect(guestBlank.success).toBe(true);
    if (guestBlank.success) {
      expect(guestBlank.data.cancel_reason).toBeNull();
    }

    const guestEmpty = guestCancelBookingInputSchema.safeParse({});
    expect(guestEmpty.success).toBe(true);
    if (guestEmpty.success) {
      expect(guestEmpty.data.cancel_reason).toBeNull();
    }

    const guestNull = guestCancelBookingInputSchema.safeParse({
      cancel_reason: null,
    });
    expect(guestNull.success).toBe(true);
    if (guestNull.success) {
      expect(guestNull.data.cancel_reason).toBeNull();
    }

    expect(
      guestCancelBookingInputSchema.safeParse({
        cancel_reason: "a".repeat(MAX_CANCEL_REASON_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(
      guestCancelBookingInputSchema.safeParse({
        cancel_reason: "Bad\0reason",
      }).success,
    ).toBe(false);
    expect(
      guestCancelBookingInputSchema.safeParse({
        cancel_reason: "Ok",
        unexpected: true,
      }).success,
    ).toBe(false);

    const hostValid = hostCancelBookingInputSchema.safeParse({
      cancel_reason: "  Emergency plumbing repair needed.  ",
    });
    expect(hostValid.success).toBe(true);
    if (hostValid.success) {
      expect(hostValid.data.cancel_reason).toBe(
        "Emergency plumbing repair needed.",
      );
    }

    const hostWhitespace = hostCancelBookingInputSchema.safeParse({
      cancel_reason: "   ",
    });
    expect(hostWhitespace.success).toBe(false);
    if (!hostWhitespace.success) {
      expect(hostWhitespace.error.issues[0]?.message).toBe(
        "Please provide a reason for cancelling this confirmed booking.",
      );
    }

    const hostMissing = hostCancelBookingInputSchema.safeParse({});
    expect(hostMissing.success).toBe(false);
    if (!hostMissing.success) {
      expect(hostMissing.error.issues[0]?.message).toBe(
        "Please provide a reason for cancelling this confirmed booking.",
      );
    }

    expect(
      hostCancelBookingInputSchema.safeParse({
        cancel_reason: "b".repeat(MAX_CANCEL_REASON_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(
      hostCancelBookingInputSchema.safeParse({
        cancel_reason: "Emergency\0repair",
      }).success,
    ).toBe(false);
    expect(
      hostCancelBookingInputSchema.safeParse({
        cancel_reason: "Valid reason",
        extra: true,
      }).success,
    ).toBe(false);
  });

  it("formats ISO UTC timestamps as MMM D, YYYY, HH:mm UTC including midnight", () => {
    expect(formatUtcDateTime("2027-06-09T14:05:00.000Z")).toBe(
      "Jun 9, 2027, 14:05 UTC",
    );
    expect(formatUtcDateTime("2027-06-10T00:00:00.000Z")).toBe(
      "Jun 10, 2027, 00:00 UTC",
    );
    expect(formatUtcDateTime("2027-12-31T23:59:00Z")).toBe(
      "Dec 31, 2027, 23:59 UTC",
    );
    expect(() => formatUtcDateTime("")).toThrow(RangeError);
    expect(() => formatUtcDateTime("not-a-date")).toThrow(RangeError);
  });

  it("extracts valid, deduplicated ISO unavailable_dates from 409 details", () => {
    expect(extractUnavailableDates(undefined)).toEqual([]);
    expect(extractUnavailableDates({})).toEqual([]);
    expect(
      extractUnavailableDates({
        unavailable_dates: [
          "2027-06-15",
          " 2027-06-16 ",
          "2027-06-15",
          "2027-02-29",
          123,
          "bad-date",
        ],
      }),
    ).toEqual(["2027-06-15", "2027-06-16"]);
  });

  it("validates createBookingInputSchema and normalizes blank guest notes to null", () => {
    const valid = createBookingInputSchema.safeParse({
      listing_id: LISTING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-13",
      guests_count: 2,
      guest_note: "  Arriving late evening.  ",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.guest_note).toBe("Arriving late evening.");
    }

    const blankNote = createBookingInputSchema.safeParse({
      listing_id: LISTING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-11",
      guests_count: 1,
      guest_note: "    ",
    });
    expect(blankNote.success).toBe(true);
    if (blankNote.success) {
      expect(blankNote.data.guest_note).toBeNull();
    }

    const omittedNote = createBookingInputSchema.safeParse({
      listing_id: LISTING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-11",
      guests_count: 1,
    });
    expect(omittedNote.success).toBe(true);
    if (omittedNote.success) {
      expect(omittedNote.data.guest_note).toBeNull();
    }

    expect(
      createBookingInputSchema.safeParse({
        listing_id: "not-a-uuid",
        check_in: "2027-06-10",
        check_out: "2027-06-12",
        guests_count: 2,
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-12",
        check_out: "2027-06-12",
        guests_count: 2,
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2028-06-11",
        guests_count: 2,
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-12",
        guests_count: 0,
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-12",
        guests_count: 51,
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-12",
        guests_count: 2,
        guest_note: "a".repeat(MAX_GUEST_NOTE_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-12",
        guests_count: 2,
        guest_note: "Hello\0World",
      }).success,
    ).toBe(false);
  });

  it("strictly rejects payloads leaking private address, check-in instructions, or host contact fields", () => {
    const validDetail = makeGuestBookingDetail();
    expect(guestBookingDetailSchema.safeParse(validDetail).success).toBe(true);
    expect(
      guestTripsResponseSchema.safeParse({
        trips: [makeGuestBookingSummary()],
      }).success,
    ).toBe(true);

    expect(
      bookingListingSummarySchema.safeParse({
        ...validDetail.listing,
        full_address: "123 Secret St",
      }).success,
    ).toBe(false);

    expect(
      bookingListingSummarySchema.safeParse({
        ...validDetail.listing,
        check_in_instructions: "Key under mat",
      }).success,
    ).toBe(false);

    expect(
      guestBookingDetailSchema.safeParse({
        ...validDetail,
        listing: {
          ...validDetail.listing,
          full_address: "123 Secret St",
        },
      }).success,
    ).toBe(false);

    expect(
      guestBookingDetailSchema.safeParse({
        ...validDetail,
        host: {
          ...validDetail.host,
          email: "host@example.com",
        },
      }).success,
    ).toBe(false);

    expect(
      guestBookingDetailSchema.safeParse({
        ...validDetail,
        host: {
          ...validDetail.host,
          phone: "+1-555-0100",
        },
      }).success,
    ).toBe(false);

    expect(
      guestTripsResponseSchema.safeParse({
        trips: [
          {
            ...makeGuestBookingSummary(),
            listing: {
              ...validDetail.listing,
              check_in_instructions: "Door code 1234",
            },
          },
        ],
      }).success,
    ).toBe(false);

    // Top-level private address fields must be rejected for unconfirmed statuses (AC-P0-4.3).
    for (const lockedStatus of [
      "pending",
      "declined",
      "expired",
      "cancelled_by_guest",
      "cancelled_by_host",
    ] as const) {
      expect(
        guestBookingDetailSchema.safeParse({
          ...makeGuestBookingDetail({ status: lockedStatus }),
          full_address: "123 Secret St",
        }).success,
      ).toBe(false);

      expect(
        guestBookingDetailSchema.safeParse({
          ...makeGuestBookingDetail({ status: lockedStatus }),
          check_in_instructions: "Door code 1234",
        }).success,
      ).toBe(false);

      expect(
        guestBookingDetailSchema.safeParse({
          ...makeGuestBookingDetail({ status: lockedStatus }),
          check_in_instructions: null,
        }).success,
      ).toBe(false);
    }

    // Confirmed and completed bookings accept unlocked top-level full_address and check_in_instructions.
    expect(
      guestBookingDetailSchema.safeParse(
        makeGuestBookingDetail({
          status: "confirmed",
          confirmed_at: "2027-06-08T15:00:00.000Z",
          full_address: "420 Bell St, Apt 702, Seattle, WA",
          check_in_instructions: "Keypad code 4812 at lobby.",
        }),
      ).success,
    ).toBe(true);

    expect(
      guestBookingDetailSchema.safeParse(
        makeGuestBookingDetail({
          status: "completed",
          confirmed_at: "2027-06-08T15:00:00.000Z",
          full_address: "420 Bell St, Apt 702, Seattle, WA",
          check_in_instructions: null,
        }),
      ).success,
    ).toBe(true);
  });

  it("validates declineHostBookingInputSchema and host booking schemas strictly", () => {
    const trimmed = declineHostBookingInputSchema.safeParse({
      host_decline_reason: "  Scheduled maintenance on those dates.  ",
    });
    expect(trimmed.success).toBe(true);
    if (trimmed.success) {
      expect(trimmed.data.host_decline_reason).toBe(
        "Scheduled maintenance on those dates.",
      );
    }

    const blank = declineHostBookingInputSchema.safeParse({
      host_decline_reason: "   ",
    });
    expect(blank.success).toBe(true);
    if (blank.success) {
      expect(blank.data.host_decline_reason).toBeNull();
    }

    const emptyObj = declineHostBookingInputSchema.safeParse({});
    expect(emptyObj.success).toBe(true);
    if (emptyObj.success) {
      expect(emptyObj.data.host_decline_reason).toBeNull();
    }

    const nullReason = declineHostBookingInputSchema.safeParse({
      host_decline_reason: null,
    });
    expect(nullReason.success).toBe(true);
    if (nullReason.success) {
      expect(nullReason.data.host_decline_reason).toBeNull();
    }

    expect(
      declineHostBookingInputSchema.safeParse({
        host_decline_reason: "x".repeat(MAX_HOST_DECLINE_REASON_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      declineHostBookingInputSchema.safeParse({
        host_decline_reason: "Bad\0reason",
      }).success,
    ).toBe(false);

    expect(
      declineHostBookingInputSchema.safeParse({
        host_decline_reason: "Ok",
        unexpected: true,
      }).success,
    ).toBe(false);

    const hostBooking = makeHostBookingDetail();
    expect(hostBookingDetailSchema.safeParse(hostBooking).success).toBe(true);
    expect(
      confirmHostBookingResponseSchema.safeParse({
        booking: makeHostBookingDetail({
          status: "confirmed",
          confirmed_at: "2027-06-08T15:00:00.000Z",
        }),
        auto_declined_count: 2,
      }).success,
    ).toBe(true);

    // Host booking schemas must reject private guest contact details or extra keys.
    expect(
      bookingGuestSummarySchema.safeParse({
        ...hostBooking.guest,
        email: "guest@example.com",
      }).success,
    ).toBe(false);
    expect(
      bookingGuestSummarySchema.safeParse({
        ...hostBooking.guest,
        phone: "+1-555-0199",
      }).success,
    ).toBe(false);
    expect(
      hostBookingDetailSchema.safeParse({
        ...hostBooking,
        listing: {
          ...hostBooking.listing,
          full_address: "123 Secret St",
        },
      }).success,
    ).toBe(false);
  });

  it("detects overlapping pending bookings on the same listing using half-open [check_in, check_out) ranges", () => {
    const overlapA = makeHostBookingDetail({
      id: BOOKING_ID,
      listing_id: LISTING_ID,
      status: "pending",
      check_in: "2027-06-10",
      check_out: "2027-06-12",
    });
    const overlapB = makeHostBookingDetail({
      id: BOOKING_ID_2,
      listing_id: LISTING_ID,
      status: "pending",
      check_in: "2027-06-11",
      check_out: "2027-06-13",
    });
    const adjacent = makeHostBookingDetail({
      id: BOOKING_ID_3,
      listing_id: LISTING_ID,
      status: "pending",
      check_in: "2027-06-12",
      check_out: "2027-06-14",
    });
    const otherListing = makeHostBookingDetail({
      id: "88888888-8888-4888-8888-888888888888",
      listing_id: LISTING_ID_2,
      status: "pending",
      check_in: "2027-06-10",
      check_out: "2027-06-12",
    });
    const nonPendingSameDates = makeHostBookingDetail({
      id: "99999999-9999-4999-8999-999999999999",
      listing_id: LISTING_ID,
      status: "declined",
      check_in: "2027-06-10",
      check_out: "2027-06-12",
    });

    // [10, 12) vs [11, 13) overlap; [10, 12) vs [12, 14) do NOT overlap;
    // [11, 13) vs [12, 14) overlap.
    expect(
      findOverlappingPendingBookingIds([overlapA, overlapB]),
    ).toEqual(new Set([BOOKING_ID, BOOKING_ID_2]));

    // Half-open boundary: [10, 12) and [12, 14) do not share a night.
    expect(
      findOverlappingPendingBookingIds([overlapA, adjacent]),
    ).toEqual(new Set());

    // Different listings or non-pending bookings never conflict with each other.
    expect(
      findOverlappingPendingBookingIds([
        overlapA,
        otherListing,
        nonPendingSameDates,
      ]),
    ).toEqual(new Set());
  });
});

describe("booking API clients", () => {
  it("submits POST /api/v1/bookings with credentials include and parses 201 detail", async () => {
    const booking = makeGuestBookingDetail();
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ booking }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await createBookingRequest(
      {
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-13",
        guests_count: 2,
        guest_note: "Arriving around 4 PM.",
      },
      {
        baseUrl: "http://127.0.0.1:23313/",
        fetchImpl: mockFetch,
      },
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://127.0.0.1:23313/api/v1/bookings");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(result).toEqual({
      ok: true,
      data: { booking },
    });
  });

  it("maps 400, 401, 403, 404, and 409 API errors on createBookingRequest", async () => {
    const errorCases = [
      {
        status: 400,
        code: "BELOW_MIN_NIGHTS",
        message: "This stay requires at least 2 nights.",
        details: { min_nights: 2, nights: 1 },
      },
      {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Authentication required.",
      },
      {
        status: 403,
        code: "SELF_BOOKING_NOT_ALLOWED",
        message: "Hosts cannot book their own listing.",
      },
      {
        status: 404,
        code: "NOT_FOUND",
        message: "Listing not found.",
      },
      {
        status: 409,
        code: "BOOKING_DATES_UNAVAILABLE",
        message: "Selected dates are no longer available.",
        details: { unavailable_dates: ["2027-06-15", "2027-06-16"] },
      },
    ];

    for (const testCase of errorCases) {
      const { mockFetch } = createMockFetch(
        () =>
          new Response(
            JSON.stringify({
              error: {
                code: testCase.code,
                message: testCase.message,
                ...(testCase.details ? { details: testCase.details } : {}),
              },
            }),
            {
              status: testCase.status,
              headers: { "Content-Type": "application/json" },
            },
          ),
      );

      const result = await createBookingRequest(
        {
          listing_id: LISTING_ID,
          check_in: "2027-06-15",
          check_out: "2027-06-17",
          guests_count: 2,
          guest_note: null,
        },
        {
          baseUrl: "http://127.0.0.1:23313",
          fetchImpl: mockFetch,
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok && result.kind === "api") {
        expect(result.status).toBe(testCase.status);
        expect(result.code).toBe(testCase.code);
        expect(result.message).toBe(testCase.message);
        if (testCase.status === 409) {
          expect(extractUnavailableDates(result.details)).toEqual([
            "2027-06-15",
            "2027-06-16",
          ]);
        }
      }
    }
  });

  it("fetches GET /api/v1/bookings/trips with SSR Cookie header forwarding", async () => {
    const trip = makeGuestBookingSummary();
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ trips: [trip] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await fetchGuestTrips({
      baseUrl: "http://127.0.0.1:23313",
      headers: { Cookie: "mini_airbnb_session=test-token" },
      fetchImpl: mockFetch,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://127.0.0.1:23313/api/v1/bookings/trips");
    expect(calls[0]?.init?.method).toBe("GET");
    expect(new Headers(calls[0]?.init?.headers).get("Cookie")).toBe(
      "mini_airbnb_session=test-token",
    );
    expect(result).toEqual({
      ok: true,
      data: { trips: [trip] },
    });
  });

  it("fetches GET /api/v1/bookings/:id and handles 401/403/404 and invalid response shape", async () => {
    const booking = makeGuestBookingDetail();
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ booking }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await fetchGuestBookingDetail(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: mockFetch,
    });

    expect(calls[0]?.url).toBe(
      `http://127.0.0.1:23313/api/v1/bookings/${BOOKING_ID}`,
    );
    expect(okResult).toEqual({
      ok: true,
      data: { booking },
    });

    const forbiddenFetch = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "FORBIDDEN",
              message: "You do not have access to this booking.",
            },
          }),
          {
            status: 403,
            headers: { "Content-Type": "application/json" },
          },
        ),
    ).mockFetch;

    const forbiddenResult = await fetchGuestBookingDetail(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: forbiddenFetch,
    });
    expect(forbiddenResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 403,
      code: "FORBIDDEN",
    });

    // Leaked private fields must be rejected as INVALID_RESPONSE.
    const leakedFetch = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            booking: {
              ...booking,
              listing: {
                ...booking.listing,
                full_address: "901 Secret Ave",
              },
            },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    ).mockFetch;

    const leakedResult = await fetchGuestBookingDetail(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: leakedFetch,
    });
    expect(leakedResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
    });
  });

  it("distinguishes network failures from intentional aborts", async () => {
    const offlineResult = await createBookingRequest(
      {
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-13",
        guests_count: 2,
      },
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: async () => {
          throw new TypeError("fetch failed");
        },
      },
    );

    expect(offlineResult).toEqual({
      ok: false,
      kind: "network",
      message:
        "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
    });

    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchGuestTrips({
        baseUrl: "http://127.0.0.1:23313",
        signal: controller.signal,
        fetchImpl: async () => {
          throw new DOMException("The operation was aborted.", "AbortError");
        },
      }),
    ).rejects.toThrow();
  });

  it("fetches GET /api/v1/host/bookings with optional status filter and SSR Cookie forwarding", async () => {
    const hostBooking = makeHostBookingDetail();
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ bookings: [hostBooking] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const allResult = await fetchHostBookings(undefined, {
      baseUrl: "http://127.0.0.1:23313",
      headers: { Cookie: "mini_airbnb_session=host-token" },
      fetchImpl: mockFetch,
    });
    expect(allResult).toEqual({
      ok: true,
      data: { bookings: [hostBooking] },
    });
    expect(calls[0]?.url).toBe("http://127.0.0.1:23313/api/v1/host/bookings");
    expect(calls[0]?.init?.method).toBe("GET");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(new Headers(calls[0]?.init?.headers).get("Cookie")).toBe(
      "mini_airbnb_session=host-token",
    );

    const filteredResult = await fetchHostBookings(
      { status: "pending" },
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: mockFetch,
      },
    );
    expect(filteredResult.ok).toBe(true);
    expect(calls[1]?.url).toBe(
      "http://127.0.0.1:23313/api/v1/host/bookings?status=pending",
    );
  });

  it("fetches GET /api/v1/host/bookings/:id and rejects leaked guest contact details", async () => {
    const hostBooking = makeHostBookingDetail();
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ booking: hostBooking }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await fetchHostBookingDetail(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: mockFetch,
    });
    expect(calls[0]?.url).toBe(
      `http://127.0.0.1:23313/api/v1/host/bookings/${BOOKING_ID}`,
    );
    expect(okResult).toEqual({ ok: true, data: { booking: hostBooking } });

    const leakedGuestFetch = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            booking: {
              ...hostBooking,
              guest: { ...hostBooking.guest, email: "secret@example.com" },
            },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    ).mockFetch;

    const leakedResult = await fetchHostBookingDetail(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: leakedGuestFetch,
    });
    expect(leakedResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
    });
  });

  it("submits POST /api/v1/host/bookings/:id/confirm and maps 200, 403, 409 conflict/expired, and network errors", async () => {
    const confirmedBooking = makeHostBookingDetail({
      status: "confirmed",
      confirmed_at: "2027-06-08T15:30:00.000Z",
    });
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            booking: confirmedBooking,
            auto_declined_count: 1,
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const okResult = await confirmHostBooking(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: mockFetch,
    });
    expect(calls[0]?.url).toBe(
      `http://127.0.0.1:23313/api/v1/host/bookings/${BOOKING_ID}/confirm`,
    );
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(okResult).toEqual({
      ok: true,
      data: {
        booking: confirmedBooking,
        auto_declined_count: 1,
      },
    });

    const errorCases = [
      {
        status: 403,
        code: "FORBIDDEN",
        message: "You do not own this listing.",
      },
      {
        status: 409,
        code: "BOOKING_CONFLICT",
        message: "Selected dates conflict with an already confirmed booking.",
      },
      {
        status: 409,
        code: "BOOKING_EXPIRED",
        message: "This booking request has expired.",
      },
    ];

    for (const testCase of errorCases) {
      const { mockFetch: errorFetch } = createMockFetch(
        () =>
          new Response(
            JSON.stringify({
              error: {
                code: testCase.code,
                message: testCase.message,
              },
            }),
            {
              status: testCase.status,
              headers: { "Content-Type": "application/json" },
            },
          ),
      );

      const errorResult = await confirmHostBooking(BOOKING_ID, {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: errorFetch,
      });
      expect(errorResult).toMatchObject({
        ok: false,
        kind: "api",
        status: testCase.status,
        code: testCase.code,
        message: testCase.message,
      });
    }

    const offlineResult = await confirmHostBooking(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(offlineResult).toEqual({
      ok: false,
      kind: "network",
      message:
        "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
    });
  });

  it("submits POST /api/v1/host/bookings/:id/decline with optional reason and maps 403/409/network errors", async () => {
    const declinedBooking = makeHostBookingDetail({
      status: "declined",
      host_decline_reason: "Property is undergoing repairs.",
    });
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ booking: declinedBooking }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const withReason = await declineHostBooking(
      BOOKING_ID,
      { host_decline_reason: "Property is undergoing repairs." },
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: mockFetch,
      },
    );
    expect(calls[0]?.url).toBe(
      `http://127.0.0.1:23313/api/v1/host/bookings/${BOOKING_ID}/decline`,
    );
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.body).toBe(
      JSON.stringify({
        host_decline_reason: "Property is undergoing repairs.",
      }),
    );
    expect(withReason).toEqual({
      ok: true,
      data: { booking: declinedBooking },
    });

    const withoutBody = await declineHostBooking(BOOKING_ID, undefined, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: mockFetch,
    });
    expect(calls[1]?.init?.body).toBeUndefined();
    expect(withoutBody.ok).toBe(true);

    const { mockFetch: expiredFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "BOOKING_EXPIRED",
              message: "This booking request has expired.",
            },
          }),
          {
            status: 409,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );
    const expiredResult = await declineHostBooking(BOOKING_ID, undefined, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: expiredFetch,
    });
    expect(expiredResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 409,
      code: "BOOKING_EXPIRED",
    });

    const offlineResult = await declineHostBooking(BOOKING_ID, undefined, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(offlineResult).toEqual({
      ok: false,
      kind: "network",
      message:
        "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
    });
  });

  it("supports group and status filters on fetchGuestTrips and fetchHostBookings", async () => {
    const trip = makeGuestBookingSummary({ status: "confirmed" });
    const { calls: tripCalls, mockFetch: tripFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ trips: [trip] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const groupedTrips = await fetchGuestTrips({
      baseUrl: "http://127.0.0.1:23313",
      group: "upcoming",
      fetchImpl: tripFetch,
    });
    expect(groupedTrips).toEqual({ ok: true, data: { trips: [trip] } });
    expect(tripCalls[0]?.url).toBe(
      "http://127.0.0.1:23313/api/v1/bookings/trips?group=upcoming",
    );

    const statusTrips = await fetchGuestTrips({
      baseUrl: "http://127.0.0.1:23313",
      status: "completed",
      fetchImpl: tripFetch,
    });
    expect(statusTrips.ok).toBe(true);
    expect(tripCalls[1]?.url).toBe(
      "http://127.0.0.1:23313/api/v1/bookings/trips?status=completed",
    );

    const hostBooking = makeHostBookingDetail({ status: "cancelled_by_host" });
    const { calls: hostCalls, mockFetch: hostFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ bookings: [hostBooking] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const groupedHostBookings = await fetchHostBookings(
      { group: "cancelled" },
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: hostFetch,
      },
    );
    expect(groupedHostBookings).toEqual({
      ok: true,
      data: { bookings: [hostBooking] },
    });
    expect(hostCalls[0]?.url).toBe(
      "http://127.0.0.1:23313/api/v1/host/bookings?group=cancelled",
    );
  });

  it("fetches GET /api/v1/bookings/:id/cancel-preview and handles 200, 409 states, and network errors", async () => {
    const preview = makeCancelBookingPreview();
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ preview }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await fetchGuestBookingCancelPreview(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: mockFetch,
    });
    expect(calls[0]?.url).toBe(
      `http://127.0.0.1:23313/api/v1/bookings/${BOOKING_ID}/cancel-preview`,
    );
    expect(calls[0]?.init?.method).toBe("GET");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(okResult).toEqual({
      ok: true,
      data: { preview },
    });

    const invalidStateFetch = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "BOOKING_INVALID_STATE",
              message: "This booking can no longer be cancelled.",
              details: { status: "completed" },
            },
          }),
          {
            status: 409,
            headers: { "Content-Type": "application/json" },
          },
        ),
    ).mockFetch;

    const invalidStateResult = await fetchGuestBookingCancelPreview(
      BOOKING_ID,
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: invalidStateFetch,
      },
    );
    expect(invalidStateResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 409,
      code: "BOOKING_INVALID_STATE",
      details: { status: "completed" },
    });

    const expiredFetch = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "BOOKING_EXPIRED",
              message: "This booking request has expired.",
            },
          }),
          {
            status: 409,
            headers: { "Content-Type": "application/json" },
          },
        ),
    ).mockFetch;

    const expiredResult = await fetchGuestBookingCancelPreview(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: expiredFetch,
    });
    expect(expiredResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 409,
      code: "BOOKING_EXPIRED",
    });

    const offlineResult = await fetchGuestBookingCancelPreview(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(offlineResult).toEqual({
      ok: false,
      kind: "network",
      message:
        "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
    });

    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchGuestBookingCancelPreview(BOOKING_ID, {
        baseUrl: "http://127.0.0.1:23313",
        signal: controller.signal,
        fetchImpl: async () => {
          throw new DOMException("The operation was aborted.", "AbortError");
        },
      }),
    ).rejects.toThrow();
  });

  it("submits POST /api/v1/bookings/:id/cancel and rejects leaked private address fields after cancellation", async () => {
    const cancelledBooking = makeGuestBookingDetail({
      status: "cancelled_by_guest",
      cancel_reason: "Plans changed.",
      cancel_penalty_type: "free_cancel",
      cancel_penalty_cents: 0,
      cancelled_at: "2027-06-01T12:05:00.000Z",
    });
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ booking: cancelledBooking }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const withReason = await cancelGuestBooking(
      BOOKING_ID,
      { cancel_reason: "Plans changed." },
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: mockFetch,
      },
    );
    expect(calls[0]?.url).toBe(
      `http://127.0.0.1:23313/api/v1/bookings/${BOOKING_ID}/cancel`,
    );
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(calls[0]?.init?.body).toBe(
      JSON.stringify({ cancel_reason: "Plans changed." }),
    );
    expect(withReason).toEqual({
      ok: true,
      data: { booking: cancelledBooking },
    });

    const withoutBody = await cancelGuestBooking(BOOKING_ID, undefined, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: mockFetch,
    });
    expect(calls[1]?.init?.body).toBeUndefined();
    expect(withoutBody.ok).toBe(true);

    // privacy guard: cancelled bookings must never expose full_address or check_in_instructions.
    const leakedAddressFetch = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            booking: {
              ...cancelledBooking,
              full_address: "420 Bell St, Apt 702, Seattle, WA",
            },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    ).mockFetch;

    const leakedResult = await cancelGuestBooking(BOOKING_ID, undefined, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: leakedAddressFetch,
    });
    expect(leakedResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
    });

    const offlineResult = await cancelGuestBooking(BOOKING_ID, undefined, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(offlineResult).toEqual({
      ok: false,
      kind: "network",
      message:
        "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
    });
  });

  it("submits POST /api/v1/host/bookings/:id/cancel and maps 200, 400, 409, and network errors", async () => {
    const cancelledByHost = makeHostBookingDetail({
      status: "cancelled_by_host",
      cancel_reason: "Urgent water leak repair.",
      cancel_penalty_type: null,
      cancel_penalty_cents: null,
      cancelled_at: "2027-06-02T09:30:00.000Z",
    });
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ booking: cancelledByHost }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await cancelHostBooking(
      BOOKING_ID,
      { cancel_reason: "Urgent water leak repair." },
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: mockFetch,
      },
    );
    expect(calls[0]?.url).toBe(
      `http://127.0.0.1:23313/api/v1/host/bookings/${BOOKING_ID}/cancel`,
    );
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(calls[0]?.init?.body).toBe(
      JSON.stringify({ cancel_reason: "Urgent water leak repair." }),
    );
    expect(okResult).toEqual({
      ok: true,
      data: { booking: cancelledByHost },
    });

    const validationFetch = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid request body.",
              details: {
                issues: [
                  {
                    path: "cancel_reason",
                    message: "Cancellation reason is required.",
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
    ).mockFetch;

    const validationResult = await cancelHostBooking(
      BOOKING_ID,
      { cancel_reason: "" },
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: validationFetch,
      },
    );
    expect(validationResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 400,
      code: "VALIDATION_ERROR",
      fieldErrors: {
        cancel_reason: "Cancellation reason is required.",
      },
    });

    const invalidStateFetch = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "BOOKING_INVALID_STATE",
              message: "Only confirmed bookings can be cancelled by the host.",
              details: { status: "pending" },
            },
          }),
          {
            status: 409,
            headers: { "Content-Type": "application/json" },
          },
        ),
    ).mockFetch;

    const invalidStateResult = await cancelHostBooking(
      BOOKING_ID,
      { cancel_reason: "Urgent water leak repair." },
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: invalidStateFetch,
      },
    );
    expect(invalidStateResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 409,
      code: "BOOKING_INVALID_STATE",
      details: { status: "pending" },
    });

    const offlineResult = await cancelHostBooking(
      BOOKING_ID,
      { cancel_reason: "Urgent water leak repair." },
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: async () => {
          throw new TypeError("fetch failed");
        },
      },
    );
    expect(offlineResult).toEqual({
      ok: false,
      kind: "network",
      message:
        "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
    });
  });
});
