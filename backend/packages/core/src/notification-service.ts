import type { CancelPenaltyType } from "./booking-schemas.js";
import type { ConversationRole } from "./conversation-schemas.js";
import { formatDisplayDateUtc, formatUsdCents } from "./format.js";
import type {
  BookingCancelledEmailParams,
  BookingCompletedEmailParams,
  BookingConfirmedEmailParams,
  BookingDeclinedEmailParams,
  BookingExpiredEmailParams,
  BookingRequestEmailParams,
  NewMessageEmailParams,
  NewReviewEmailParams,
} from "./mailer.js";
import {
  MAX_NOTIFICATION_BODY_LENGTH,
  MAX_NOTIFICATION_TITLE_LENGTH,
  truncateNotificationText,
  type NotificationReferenceType,
  type NotificationType,
} from "./notification-schemas.js";

export interface CreateNotificationRecordInput {
  readonly userId: string;
  readonly type: NotificationType;
  readonly title: string;
  readonly body: string;
  readonly referenceType: NotificationReferenceType;
  readonly referenceId: string;
  readonly createdAt?: Date;
}

export interface BookingRequestedNotificationEvent {
  readonly type: "booking_requested";
  readonly recipientUserId: string;
  readonly recipientEmail: string;
  readonly hostName: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly bookingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly guestsCount: number;
  readonly totalPriceCents: number;
  readonly guestNote: string | null;
  readonly expiresAt: Date | string;
  readonly createdAt?: Date;
}

export interface BookingConfirmedNotificationEvent {
  readonly type: "booking_confirmed";
  readonly recipientUserId: string;
  readonly recipientEmail: string;
  readonly guestName: string;
  readonly hostName: string;
  readonly listingTitle: string;
  readonly bookingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly guestsCount: number;
  readonly totalPriceCents: number;
  // Passed only to the confirmed-booking email; never written into notifications.title/body.
  readonly fullAddress: string;
  readonly checkInInstructions: string | null;
  readonly createdAt?: Date;
}

export interface BookingDeclinedNotificationEvent {
  readonly type: "booking_declined";
  readonly recipientUserId: string;
  readonly recipientEmail: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly bookingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly declineReason: string | null;
  readonly createdAt?: Date;
}

export interface BookingCancelledNotificationEvent {
  readonly type: "booking_cancelled";
  readonly recipientUserId: string;
  readonly recipientEmail: string;
  readonly recipientName: string;
  readonly actorName: string;
  readonly cancelledBy: "guest" | "host";
  readonly listingTitle: string;
  readonly bookingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly cancelReason: string | null;
  readonly cancelPenaltyType: CancelPenaltyType | null;
  readonly cancelPenaltyCents: number | null;
  readonly createdAt?: Date;
}

export interface BookingExpiredNotificationEvent {
  readonly type: "booking_expired";
  readonly recipientUserId: string;
  readonly recipientEmail: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly bookingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly expiresAt: Date | string;
  readonly createdAt?: Date;
}

export interface BookingCompletedNotificationEvent {
  readonly type: "booking_completed";
  readonly recipientUserId: string;
  readonly recipientEmail: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly bookingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly createdAt?: Date;
}

export interface NewMessageNotificationEvent {
  readonly type: "new_message";
  readonly recipientUserId: string;
  readonly recipientEmail: string;
  readonly recipientName: string;
  readonly senderName: string;
  readonly senderRole: ConversationRole;
  readonly listingTitle: string;
  readonly conversationId: string;
  readonly messageBody: string;
  readonly sentAt: Date | string;
  readonly createdAt?: Date;
}

export interface NewReviewNotificationEvent {
  readonly type: "new_review";
  readonly recipientUserId: string;
  readonly recipientEmail: string;
  readonly hostName: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly listingId: string;
  readonly rating: number;
  readonly comment: string;
  readonly createdAt?: Date;
}

export type NotificationEvent =
  | BookingRequestedNotificationEvent
  | BookingConfirmedNotificationEvent
  | BookingDeclinedNotificationEvent
  | BookingCancelledNotificationEvent
  | BookingExpiredNotificationEvent
  | BookingCompletedNotificationEvent
  | NewMessageNotificationEvent
  | NewReviewNotificationEvent;

export interface NotificationEmailSenders {
  readonly sendBookingRequestEmail: (
    params: BookingRequestEmailParams,
  ) => Promise<void>;
  readonly sendBookingConfirmedEmail: (
    params: BookingConfirmedEmailParams,
  ) => Promise<void>;
  readonly sendBookingDeclinedEmail: (
    params: BookingDeclinedEmailParams,
  ) => Promise<void>;
  readonly sendBookingExpiredEmail: (
    params: BookingExpiredEmailParams,
  ) => Promise<void>;
  readonly sendBookingCancelledEmail: (
    params: BookingCancelledEmailParams,
  ) => Promise<void>;
  readonly sendBookingCompletedEmail: (
    params: BookingCompletedEmailParams,
  ) => Promise<void>;
  readonly sendNewMessageEmail: (params: NewMessageEmailParams) => Promise<void>;
  readonly sendNewReviewEmail: (params: NewReviewEmailParams) => Promise<void>;
}

export interface NotificationServiceDeps {
  readonly createNotification: (
    input: CreateNotificationRecordInput,
  ) => Promise<unknown>;
  readonly emailSenders: NotificationEmailSenders;
  readonly webBaseUrl: string;
}

export interface NotificationService {
  dispatch(event: NotificationEvent): Promise<void>;
  dispatchBatch(events: readonly NotificationEvent[]): Promise<void>;
}

function normalizeDisplayText(value: string, fallback: string): string {
  const cleaned = value.replaceAll("\0", "").replace(/\s+/g, " ").trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

function formatNightsLabel(nights: number): string {
  return `${nights} ${nights === 1 ? "night" : "nights"}`;
}

function formatGuestsLabel(guestsCount: number): string {
  return `${guestsCount} ${guestsCount === 1 ? "guest" : "guests"}`;
}

function formatStaySummary(checkIn: string, checkOut: string, nights: number): string {
  return `${formatDisplayDateUtc(checkIn)} - ${formatDisplayDateUtc(checkOut)} (${formatNightsLabel(nights)})`;
}

function formatCancellationPenaltySnippet(
  cancelPenaltyType: CancelPenaltyType | null,
  cancelPenaltyCents: number | null,
): string | null {
  if (cancelPenaltyType === null || cancelPenaltyCents === null) {
    return null;
  }

  const formatted = formatUsdCents(cancelPenaltyCents);
  return cancelPenaltyType === "free_cancel"
    ? `Free cancellation (${formatted}).`
    : `Late cancellation (${formatted}).`;
}

function assertNever(value: never): never {
  throw new Error(`Unhandled notification event: ${JSON.stringify(value)}`);
}

// Pure builder keeps notification copy privacy-safe and within DB CHECK lengths (160/500).
export function buildNotificationRecordInput(
  event: NotificationEvent,
): CreateNotificationRecordInput {
  const createdAtField =
    event.createdAt !== undefined ? { createdAt: event.createdAt } : {};

  switch (event.type) {
    case "booking_requested": {
      const listingTitle = normalizeDisplayText(event.listingTitle, "your listing");
      const guestName = normalizeDisplayText(event.guestName, "A guest");
      const staySummary = formatStaySummary(
        event.checkIn,
        event.checkOut,
        event.nights,
      );
      const guestsLabel = formatGuestsLabel(event.guestsCount);
      const total = formatUsdCents(event.totalPriceCents);

      return {
        userId: event.recipientUserId,
        type: event.type,
        title: truncateNotificationText(
          `New booking request: ${listingTitle}`,
          MAX_NOTIFICATION_TITLE_LENGTH,
        ),
        body: truncateNotificationText(
          `${guestName} requested ${listingTitle} for ${staySummary}, ${guestsLabel}, ${total}. Review and respond before it expires.`,
          MAX_NOTIFICATION_BODY_LENGTH,
        ),
        referenceType: "booking",
        referenceId: event.bookingId,
        ...createdAtField,
      };
    }

    case "booking_confirmed": {
      const listingTitle = normalizeDisplayText(event.listingTitle, "your stay");
      const hostName = normalizeDisplayText(event.hostName, "Your host");
      const staySummary = formatStaySummary(
        event.checkIn,
        event.checkOut,
        event.nights,
      );
      const total = formatUsdCents(event.totalPriceCents);

      // Keep full_address and check_in_instructions out of notification rows.
      return {
        userId: event.recipientUserId,
        type: event.type,
        title: truncateNotificationText(
          `Booking confirmed: ${listingTitle}`,
          MAX_NOTIFICATION_TITLE_LENGTH,
        ),
        body: truncateNotificationText(
          `${hostName} confirmed your stay at ${listingTitle} for ${staySummary}, ${total}. Open your trip details to view check-in instructions.`,
          MAX_NOTIFICATION_BODY_LENGTH,
        ),
        referenceType: "booking",
        referenceId: event.bookingId,
        ...createdAtField,
      };
    }

    case "booking_declined": {
      const listingTitle = normalizeDisplayText(event.listingTitle, "your stay");
      const staySummary = formatStaySummary(
        event.checkIn,
        event.checkOut,
        event.nights,
      );
      const reason = event.declineReason
        ? normalizeDisplayText(event.declineReason, "")
        : "";
      const bodyParts = [
        `Your booking request for ${listingTitle} for ${staySummary} was declined.`,
      ];
      if (reason.length > 0) {
        bodyParts.push(`Reason: ${reason}`);
      }

      return {
        userId: event.recipientUserId,
        type: event.type,
        title: truncateNotificationText(
          `Booking request declined: ${listingTitle}`,
          MAX_NOTIFICATION_TITLE_LENGTH,
        ),
        body: truncateNotificationText(
          bodyParts.join(" "),
          MAX_NOTIFICATION_BODY_LENGTH,
        ),
        referenceType: "booking",
        referenceId: event.bookingId,
        ...createdAtField,
      };
    }

    case "booking_cancelled": {
      const isGuestCancel = event.cancelledBy === "guest";
      const listingTitle = normalizeDisplayText(
        event.listingTitle,
        isGuestCancel ? "your listing" : "your stay",
      );
      const actorName = normalizeDisplayText(
        event.actorName,
        isGuestCancel ? "The guest" : "Your host",
      );
      const staySummary = formatStaySummary(
        event.checkIn,
        event.checkOut,
        event.nights,
      );
      const penaltySnippet = isGuestCancel
        ? formatCancellationPenaltySnippet(
            event.cancelPenaltyType,
            event.cancelPenaltyCents,
          )
        : null;
      const reason = event.cancelReason
        ? normalizeDisplayText(event.cancelReason, "")
        : "";

      const title = isGuestCancel
        ? `Booking cancelled by guest: ${listingTitle}`
        : `Booking cancelled by host: ${listingTitle}`;

      const bodyParts = [
        isGuestCancel
          ? `${actorName} cancelled their booking for ${listingTitle} for ${staySummary}.`
          : `${actorName} cancelled your confirmed booking for ${listingTitle} for ${staySummary}.`,
      ];
      if (penaltySnippet !== null) {
        bodyParts.push(penaltySnippet);
      }
      if (reason.length > 0) {
        bodyParts.push(`Reason: ${reason}`);
      }

      return {
        userId: event.recipientUserId,
        type: event.type,
        title: truncateNotificationText(title, MAX_NOTIFICATION_TITLE_LENGTH),
        body: truncateNotificationText(
          bodyParts.join(" "),
          MAX_NOTIFICATION_BODY_LENGTH,
        ),
        referenceType: "booking",
        referenceId: event.bookingId,
        ...createdAtField,
      };
    }

    case "booking_expired": {
      const listingTitle = normalizeDisplayText(event.listingTitle, "your stay");
      const staySummary = formatStaySummary(
        event.checkIn,
        event.checkOut,
        event.nights,
      );

      return {
        userId: event.recipientUserId,
        type: event.type,
        title: truncateNotificationText(
          `Booking request expired: ${listingTitle}`,
          MAX_NOTIFICATION_TITLE_LENGTH,
        ),
        body: truncateNotificationText(
          `Your pending booking request for ${listingTitle} for ${staySummary} expired before the host responded.`,
          MAX_NOTIFICATION_BODY_LENGTH,
        ),
        referenceType: "booking",
        referenceId: event.bookingId,
        ...createdAtField,
      };
    }

    case "booking_completed": {
      const listingTitle = normalizeDisplayText(event.listingTitle, "your stay");
      const staySummary = formatStaySummary(
        event.checkIn,
        event.checkOut,
        event.nights,
      );

      return {
        userId: event.recipientUserId,
        type: event.type,
        title: truncateNotificationText(
          `Stay completed: ${listingTitle}`,
          MAX_NOTIFICATION_TITLE_LENGTH,
        ),
        body: truncateNotificationText(
          `Your stay at ${listingTitle} for ${staySummary} is now completed. Open your trip details to review your stay.`,
          MAX_NOTIFICATION_BODY_LENGTH,
        ),
        referenceType: "booking",
        referenceId: event.bookingId,
        ...createdAtField,
      };
    }

    case "new_message": {
      const listingTitle = normalizeDisplayText(event.listingTitle, "your stay");
      const senderFallback = event.senderRole === "guest" ? "Guest" : "Host";
      const senderName = normalizeDisplayText(event.senderName, senderFallback);
      const messagePreview = normalizeDisplayText(event.messageBody, "");
      const bodyText =
        messagePreview.length > 0
          ? `${senderName} sent a message about ${listingTitle}: "${messagePreview}"`
          : `${senderName} sent a new message about ${listingTitle}.`;

      return {
        userId: event.recipientUserId,
        type: event.type,
        title: truncateNotificationText(
          `New message from ${senderName}: ${listingTitle}`,
          MAX_NOTIFICATION_TITLE_LENGTH,
        ),
        body: truncateNotificationText(bodyText, MAX_NOTIFICATION_BODY_LENGTH),
        referenceType: "conversation",
        referenceId: event.conversationId,
        ...createdAtField,
      };
    }

    case "new_review": {
      if (!Number.isInteger(event.rating) || event.rating < 1 || event.rating > 5) {
        throw new RangeError("Review rating must be an integer between 1 and 5.");
      }

      const listingTitle = normalizeDisplayText(event.listingTitle, "your listing");
      const guestName = normalizeDisplayText(event.guestName, "A guest");
      const commentPreview = normalizeDisplayText(event.comment, "");
      const bodyText =
        commentPreview.length > 0
          ? `${guestName} left a ${event.rating}-star review on ${listingTitle}: "${commentPreview}"`
          : `${guestName} left a ${event.rating}-star review on ${listingTitle}.`;

      return {
        userId: event.recipientUserId,
        type: event.type,
        title: truncateNotificationText(
          `New ${event.rating}-star review: ${listingTitle}`,
          MAX_NOTIFICATION_TITLE_LENGTH,
        ),
        body: truncateNotificationText(bodyText, MAX_NOTIFICATION_BODY_LENGTH),
        referenceType: "listing",
        referenceId: event.listingId,
        ...createdAtField,
      };
    }

    default:
      return assertNever(event);
  }
}

async function sendNotificationEmail(
  deps: NotificationServiceDeps,
  event: NotificationEvent,
): Promise<void> {
  switch (event.type) {
    case "booking_requested":
      await deps.emailSenders.sendBookingRequestEmail({
        to: event.recipientEmail,
        hostName: event.hostName,
        guestName: event.guestName,
        listingTitle: event.listingTitle,
        bookingId: event.bookingId,
        checkIn: event.checkIn,
        checkOut: event.checkOut,
        nights: event.nights,
        guestsCount: event.guestsCount,
        totalPriceCents: event.totalPriceCents,
        guestNote: event.guestNote,
        expiresAt: event.expiresAt,
        webBaseUrl: deps.webBaseUrl,
      });
      return;

    case "booking_confirmed":
      await deps.emailSenders.sendBookingConfirmedEmail({
        to: event.recipientEmail,
        guestName: event.guestName,
        hostName: event.hostName,
        listingTitle: event.listingTitle,
        bookingId: event.bookingId,
        checkIn: event.checkIn,
        checkOut: event.checkOut,
        nights: event.nights,
        guestsCount: event.guestsCount,
        totalPriceCents: event.totalPriceCents,
        fullAddress: event.fullAddress,
        checkInInstructions: event.checkInInstructions,
        webBaseUrl: deps.webBaseUrl,
      });
      return;

    case "booking_declined":
      await deps.emailSenders.sendBookingDeclinedEmail({
        to: event.recipientEmail,
        guestName: event.guestName,
        listingTitle: event.listingTitle,
        bookingId: event.bookingId,
        checkIn: event.checkIn,
        checkOut: event.checkOut,
        nights: event.nights,
        declineReason: event.declineReason,
        webBaseUrl: deps.webBaseUrl,
      });
      return;

    case "booking_cancelled":
      await deps.emailSenders.sendBookingCancelledEmail({
        to: event.recipientEmail,
        recipientName: event.recipientName,
        actorName: event.actorName,
        cancelledBy: event.cancelledBy,
        listingTitle: event.listingTitle,
        bookingId: event.bookingId,
        checkIn: event.checkIn,
        checkOut: event.checkOut,
        nights: event.nights,
        cancelReason: event.cancelReason,
        cancelPenaltyType: event.cancelPenaltyType,
        cancelPenaltyCents: event.cancelPenaltyCents,
        webBaseUrl: deps.webBaseUrl,
      });
      return;

    case "booking_expired":
      await deps.emailSenders.sendBookingExpiredEmail({
        to: event.recipientEmail,
        guestName: event.guestName,
        listingTitle: event.listingTitle,
        bookingId: event.bookingId,
        checkIn: event.checkIn,
        checkOut: event.checkOut,
        nights: event.nights,
        expiresAt: event.expiresAt,
        webBaseUrl: deps.webBaseUrl,
      });
      return;

    case "booking_completed":
      await deps.emailSenders.sendBookingCompletedEmail({
        to: event.recipientEmail,
        guestName: event.guestName,
        listingTitle: event.listingTitle,
        bookingId: event.bookingId,
        checkIn: event.checkIn,
        checkOut: event.checkOut,
        nights: event.nights,
        webBaseUrl: deps.webBaseUrl,
      });
      return;

    case "new_message":
      await deps.emailSenders.sendNewMessageEmail({
        to: event.recipientEmail,
        recipientName: event.recipientName,
        senderName: event.senderName,
        senderRole: event.senderRole,
        listingTitle: event.listingTitle,
        conversationId: event.conversationId,
        messageBody: event.messageBody,
        sentAt: event.sentAt,
        webBaseUrl: deps.webBaseUrl,
      });
      return;

    case "new_review":
      await deps.emailSenders.sendNewReviewEmail({
        to: event.recipientEmail,
        hostName: event.hostName,
        guestName: event.guestName,
        listingTitle: event.listingTitle,
        listingId: event.listingId,
        rating: event.rating,
        comment: event.comment,
        webBaseUrl: deps.webBaseUrl,
      });
      return;

    default:
      assertNever(event);
  }
}

export function createNotificationService(
  deps: NotificationServiceDeps,
): NotificationService {
  const dispatch = async (event: NotificationEvent): Promise<void> => {
    const record = buildNotificationRecordInput(event);
    await deps.createNotification(record);
    await sendNotificationEmail(deps, event);
  };

  // Attempt every event in a batch even when one fails so other recipients are not silently dropped.
  const dispatchBatch = async (
    events: readonly NotificationEvent[],
  ): Promise<void> => {
    let firstError: unknown = null;
    let hasError = false;

    for (const event of events) {
      try {
        await dispatch(event);
      } catch (error) {
        if (!hasError) {
          firstError = error;
          hasError = true;
        }
      }
    }

    if (hasError) {
      throw firstError;
    }
  };

  return {
    dispatch,
    dispatchBatch,
  };
}
