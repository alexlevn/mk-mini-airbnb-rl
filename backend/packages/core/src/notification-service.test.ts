import { describe, expect, it, vi } from "vitest";
import {
  MAX_NOTIFICATION_BODY_LENGTH,
  MAX_NOTIFICATION_TITLE_LENGTH,
  buildNotificationRecordInput,
  createNotificationService,
  type NotificationEmailSenders,
  type NotificationEvent,
} from "./index.js";

const HOST_ID = "11111111-1111-4111-8111-111111111111";
const GUEST_ID = "22222222-2222-4222-8222-222222222222";
const BOOKING_ID = "33333333-3333-4333-8333-333333333333";
const CONVERSATION_ID = "44444444-4444-4444-8444-444444444444";
const LISTING_ID = "55555555-5555-4555-8555-555555555555";
const WEB_BASE_URL = "http://localhost:3514";

const PRIVATE_FULL_ADDRESS = "742 Evergreen Terrace Apt 4B, Secret District";
const PRIVATE_CHECKIN_CODE = "LOCKBOX-CODE-998877 behind the fern";

function createMockEmailSenders() {
  return {
    sendBookingRequestEmail: vi.fn().mockResolvedValue(undefined),
    sendBookingConfirmedEmail: vi.fn().mockResolvedValue(undefined),
    sendBookingDeclinedEmail: vi.fn().mockResolvedValue(undefined),
    sendBookingExpiredEmail: vi.fn().mockResolvedValue(undefined),
    sendBookingCancelledEmail: vi.fn().mockResolvedValue(undefined),
    sendBookingCompletedEmail: vi.fn().mockResolvedValue(undefined),
    sendNewMessageEmail: vi.fn().mockResolvedValue(undefined),
    sendNewReviewEmail: vi.fn().mockResolvedValue(undefined),
  } satisfies NotificationEmailSenders;
}

const ALL_NINE_EVENT_CASES: readonly {
  readonly label: string;
  readonly event: NotificationEvent;
  readonly expectedRefType: "booking" | "conversation" | "listing";
  readonly expectedRefId: string;
  readonly expectedSender: keyof NotificationEmailSenders;
}[] = [
  {
    label: "booking_requested",
    event: {
      type: "booking_requested",
      recipientUserId: HOST_ID,
      recipientEmail: "host-secret@example.com",
      hostName: "Alex Host",
      guestName: "Taylor Guest",
      listingTitle: "Sunny Loft Downtown",
      bookingId: BOOKING_ID,
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      nights: 2,
      guestsCount: 2,
      totalPriceCents: 26500,
      guestNote: "Arriving around 3 PM",
      expiresAt: "2027-06-05T12:00:00.000Z",
    },
    expectedRefType: "booking",
    expectedRefId: BOOKING_ID,
    expectedSender: "sendBookingRequestEmail",
  },
  {
    label: "booking_confirmed",
    event: {
      type: "booking_confirmed",
      recipientUserId: GUEST_ID,
      recipientEmail: "guest-secret@example.com",
      guestName: "Taylor Guest",
      hostName: "Alex Host",
      listingTitle: "Sunny Loft Downtown",
      bookingId: BOOKING_ID,
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      nights: 2,
      guestsCount: 2,
      totalPriceCents: 26500,
      fullAddress: PRIVATE_FULL_ADDRESS,
      checkInInstructions: PRIVATE_CHECKIN_CODE,
    },
    expectedRefType: "booking",
    expectedRefId: BOOKING_ID,
    expectedSender: "sendBookingConfirmedEmail",
  },
  {
    label: "booking_declined",
    event: {
      type: "booking_declined",
      recipientUserId: GUEST_ID,
      recipientEmail: "guest-secret@example.com",
      guestName: "Taylor Guest",
      listingTitle: "Sunny Loft Downtown",
      bookingId: BOOKING_ID,
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      nights: 2,
      declineReason: "Dates are no longer available.",
    },
    expectedRefType: "booking",
    expectedRefId: BOOKING_ID,
    expectedSender: "sendBookingDeclinedEmail",
  },
  {
    label: "booking_cancelled (by guest)",
    event: {
      type: "booking_cancelled",
      recipientUserId: HOST_ID,
      recipientEmail: "host-secret@example.com",
      recipientName: "Alex Host",
      actorName: "Taylor Guest",
      cancelledBy: "guest",
      listingTitle: "Sunny Loft Downtown",
      bookingId: BOOKING_ID,
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      nights: 2,
      cancelReason: "Flight rescheduled",
      cancelPenaltyType: "free_cancel",
      cancelPenaltyCents: 0,
    },
    expectedRefType: "booking",
    expectedRefId: BOOKING_ID,
    expectedSender: "sendBookingCancelledEmail",
  },
  {
    label: "booking_cancelled (by host)",
    event: {
      type: "booking_cancelled",
      recipientUserId: GUEST_ID,
      recipientEmail: "guest-secret@example.com",
      recipientName: "Taylor Guest",
      actorName: "Alex Host",
      cancelledBy: "host",
      listingTitle: "Sunny Loft Downtown",
      bookingId: BOOKING_ID,
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      nights: 2,
      cancelReason: "Urgent plumbing repair",
      cancelPenaltyType: null,
      cancelPenaltyCents: null,
    },
    expectedRefType: "booking",
    expectedRefId: BOOKING_ID,
    expectedSender: "sendBookingCancelledEmail",
  },
  {
    label: "booking_expired",
    event: {
      type: "booking_expired",
      recipientUserId: GUEST_ID,
      recipientEmail: "guest-secret@example.com",
      guestName: "Taylor Guest",
      listingTitle: "Sunny Loft Downtown",
      bookingId: BOOKING_ID,
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      nights: 2,
      expiresAt: "2027-06-05T12:00:00.000Z",
    },
    expectedRefType: "booking",
    expectedRefId: BOOKING_ID,
    expectedSender: "sendBookingExpiredEmail",
  },
  {
    label: "booking_completed",
    event: {
      type: "booking_completed",
      recipientUserId: GUEST_ID,
      recipientEmail: "guest-secret@example.com",
      guestName: "Taylor Guest",
      listingTitle: "Sunny Loft Downtown",
      bookingId: BOOKING_ID,
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      nights: 2,
    },
    expectedRefType: "booking",
    expectedRefId: BOOKING_ID,
    expectedSender: "sendBookingCompletedEmail",
  },
  {
    label: "new_message",
    event: {
      type: "new_message",
      recipientUserId: HOST_ID,
      recipientEmail: "host-secret@example.com",
      recipientName: "Alex Host",
      senderName: "Taylor Guest",
      senderRole: "guest",
      listingTitle: "Sunny Loft Downtown",
      conversationId: CONVERSATION_ID,
      messageBody: "Hi! Is early bag drop-off possible?",
      sentAt: "2027-06-08T10:00:00.000Z",
    },
    expectedRefType: "conversation",
    expectedRefId: CONVERSATION_ID,
    expectedSender: "sendNewMessageEmail",
  },
  {
    label: "new_review",
    event: {
      type: "new_review",
      recipientUserId: HOST_ID,
      recipientEmail: "host-secret@example.com",
      hostName: "Alex Host",
      guestName: "Taylor Guest",
      listingTitle: "Sunny Loft Downtown",
      listingId: LISTING_ID,
      rating: 5,
      comment: "Spotless loft with an amazing balcony view!",
    },
    expectedRefType: "listing",
    expectedRefId: LISTING_ID,
    expectedSender: "sendNewReviewEmail",
  },
];

describe("buildNotificationRecordInput", () => {
  it.each(ALL_NINE_EVENT_CASES)(
    "builds valid, privacy-safe record for $label",
    ({ event, expectedRefType, expectedRefId }) => {
      const record = buildNotificationRecordInput(event);

      expect(record.userId).toBe(event.recipientUserId);
      expect(record.type).toBe(event.type);
      expect(record.referenceType).toBe(expectedRefType);
      expect(record.referenceId).toBe(expectedRefId);
      expect(record.title.length).toBeGreaterThanOrEqual(1);
      expect(record.title.length).toBeLessThanOrEqual(MAX_NOTIFICATION_TITLE_LENGTH);
      expect(record.body.length).toBeGreaterThanOrEqual(1);
      expect(record.body.length).toBeLessThanOrEqual(MAX_NOTIFICATION_BODY_LENGTH);

      // Privacy: never include recipientEmail, fullAddress, or checkInInstructions in notifications.
      const combined = `${record.title} ${record.body}`;
      expect(combined).not.toContain(event.recipientEmail);
      expect(combined).not.toContain(PRIVATE_FULL_ADDRESS);
      expect(combined).not.toContain(PRIVATE_CHECKIN_CODE);
    },
  );

  it("formats USD cents and UTC display dates and clamps overly long titles/bodies", () => {
    const requested = buildNotificationRecordInput({
      type: "booking_requested",
      recipientUserId: HOST_ID,
      recipientEmail: "host@example.com",
      hostName: "Alex",
      guestName: "Taylor",
      listingTitle: `Super Long Title ${"X".repeat(220)}`,
      bookingId: BOOKING_ID,
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      nights: 2,
      guestsCount: 3,
      totalPriceCents: 31550,
      guestNote: null,
      expiresAt: "2027-06-05T00:00:00.000Z",
    });

    expect(requested.title.length).toBeLessThanOrEqual(MAX_NOTIFICATION_TITLE_LENGTH);
    expect(requested.title.endsWith("...")).toBe(true);
    expect(requested.body).toContain("Jun 10, 2027 - Jun 12, 2027 (2 nights)");
    expect(requested.body).toContain("$315.50");
    expect(requested.body.length).toBeLessThanOrEqual(MAX_NOTIFICATION_BODY_LENGTH);

    const longMessage = buildNotificationRecordInput({
      type: "new_message",
      recipientUserId: HOST_ID,
      recipientEmail: "host@example.com",
      recipientName: "Alex",
      senderName: "Taylor",
      senderRole: "guest",
      listingTitle: "Harbor Loft",
      conversationId: CONVERSATION_ID,
      messageBody: "word ".repeat(300),
      sentAt: "2027-06-08T10:00:00.000Z",
    });

    expect(longMessage.body.length).toBeLessThanOrEqual(MAX_NOTIFICATION_BODY_LENGTH);
    expect(longMessage.body.endsWith("...")).toBe(true);
  });

  it("directs guests to trip details on booking_confirmed without leaking address or check-in instructions", () => {
    const confirmed = buildNotificationRecordInput({
      type: "booking_confirmed",
      recipientUserId: GUEST_ID,
      recipientEmail: "guest@example.com",
      guestName: "Taylor",
      hostName: "Alex",
      listingTitle: "Harbor Loft",
      bookingId: BOOKING_ID,
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      nights: 2,
      guestsCount: 2,
      totalPriceCents: 24000,
      fullAddress: PRIVATE_FULL_ADDRESS,
      checkInInstructions: PRIVATE_CHECKIN_CODE,
    });

    expect(confirmed.body).toContain("trip details");
    expect(confirmed.body).toContain("Jun 10, 2027 - Jun 12, 2027");
    expect(confirmed.body).toContain("$240");
    expect(confirmed.body).not.toContain(PRIVATE_FULL_ADDRESS);
    expect(confirmed.body).not.toContain(PRIVATE_CHECKIN_CODE);
  });
});

describe("createNotificationService", () => {
  it.each(ALL_NINE_EVENT_CASES)(
    "dispatches both in-app notification creation and matching email sender for $label",
    async ({ event, expectedSender }) => {
      const createNotification = vi.fn().mockResolvedValue({ id: "notif-1" });
      const emailSenders = createMockEmailSenders();
      const service = createNotificationService({
        createNotification,
        emailSenders,
        webBaseUrl: WEB_BASE_URL,
      });

      await service.dispatch(event);

      expect(createNotification).toHaveBeenCalledTimes(1);
      expect(createNotification).toHaveBeenCalledWith(
        buildNotificationRecordInput(event),
      );

      for (const [senderKey, senderMock] of Object.entries(emailSenders)) {
        if (senderKey === expectedSender) {
          expect(senderMock).toHaveBeenCalledTimes(1);
          expect(senderMock).toHaveBeenCalledWith(
            expect.objectContaining({
              to: event.recipientEmail,
              webBaseUrl: WEB_BASE_URL,
            }),
          );
        } else {
          expect(senderMock).not.toHaveBeenCalled();
        }
      }
    },
  );

  it("still passes fullAddress and checkInInstructions to sendBookingConfirmedEmail while keeping them out of createNotification", async () => {
    const createNotification = vi.fn().mockResolvedValue({ id: "notif-2" });
    const emailSenders = createMockEmailSenders();
    const service = createNotificationService({
      createNotification,
      emailSenders,
      webBaseUrl: WEB_BASE_URL,
    });

    const confirmedEvent = ALL_NINE_EVENT_CASES[1]!.event;
    await service.dispatch(confirmedEvent);

    const createdPayload = createNotification.mock.calls[0]?.[0] as {
      title: string;
      body: string;
    };
    expect(createdPayload.body).not.toContain(PRIVATE_FULL_ADDRESS);
    expect(createdPayload.body).not.toContain(PRIVATE_CHECKIN_CODE);

    expect(emailSenders.sendBookingConfirmedEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        fullAddress: PRIVATE_FULL_ADDRESS,
        checkInInstructions: PRIVATE_CHECKIN_CODE,
      }),
    );
  });

  it("executes all remaining events in dispatchBatch when an earlier email fails and rethrows the first error", async () => {
    const createNotification = vi.fn().mockResolvedValue({ id: "notif-batch" });
    const emailSenders = createMockEmailSenders();
    const smtpFailure = new Error("Mailpit temporary timeout");
    const secondFailure = new Error("Second failure");

    emailSenders.sendBookingConfirmedEmail.mockRejectedValueOnce(smtpFailure);
    emailSenders.sendBookingDeclinedEmail
      .mockRejectedValueOnce(secondFailure)
      .mockResolvedValueOnce(undefined);

    const service = createNotificationService({
      createNotification,
      emailSenders,
      webBaseUrl: WEB_BASE_URL,
    });

    const confirmedEvent = ALL_NINE_EVENT_CASES[1]!.event;
    const declinedEvent1 = ALL_NINE_EVENT_CASES[2]!.event;
    const declinedEvent2: NotificationEvent = {
      type: "booking_declined",
      recipientUserId: "66666666-6666-4666-8666-666666666666",
      recipientEmail: "guest2@example.com",
      guestName: "Jordan",
      listingTitle: "Sunny Loft Downtown",
      bookingId: "77777777-7777-4777-8777-777777777777",
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      nights: 2,
      declineReason: "Overlapping booking confirmed",
    };

    await expect(
      service.dispatchBatch([confirmedEvent, declinedEvent1, declinedEvent2]),
    ).rejects.toThrow(smtpFailure);

    // Every event in the batch still persisted its notification and attempted its email.
    expect(createNotification).toHaveBeenCalledTimes(3);
    expect(emailSenders.sendBookingConfirmedEmail).toHaveBeenCalledTimes(1);
    expect(emailSenders.sendBookingDeclinedEmail).toHaveBeenCalledTimes(2);
  });
});
