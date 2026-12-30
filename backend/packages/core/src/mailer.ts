import nodemailer, { type Transporter } from "nodemailer";
import type { CancelPenaltyType } from "./booking-schemas.js";
import type { ConversationRole } from "./conversation-schemas.js";
import { formatDisplayDateUtc, formatUsdCents } from "./format.js";

export const DEFAULT_FROM_EMAIL = "no-reply@mini-airbnb.local";

const UTC_EMAIL_TIMESTAMP_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

export interface MailerConfig {
  readonly host: string;
  readonly port: number;
}

export interface MailerStatus {
  readonly configured: boolean;
  readonly host: string;
  readonly port: number;
}

export interface PasswordResetEmailParams {
  readonly to: string;
  readonly fullName: string;
  readonly token: string;
  readonly webBaseUrl: string;
  readonly expiresInMinutes?: number;
}

export interface PasswordResetEmailMessage {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly resetUrl: string;
  readonly text: string;
  readonly html: string;
}

export interface BookingRequestEmailParams {
  readonly to: string;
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
  readonly webBaseUrl: string;
}

export interface BookingRequestEmailMessage {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

export interface BookingConfirmedEmailParams {
  readonly to: string;
  readonly guestName: string;
  readonly hostName: string;
  readonly listingTitle: string;
  readonly bookingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly guestsCount: number;
  readonly totalPriceCents: number;
  readonly fullAddress: string;
  readonly checkInInstructions: string | null;
  readonly webBaseUrl: string;
}

export type BookingConfirmedEmailMessage = BookingRequestEmailMessage;

export interface BookingDeclinedEmailParams {
  readonly to: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly bookingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly declineReason: string | null;
  readonly webBaseUrl: string;
}

export type BookingDeclinedEmailMessage = BookingRequestEmailMessage;

export interface BookingExpiredEmailParams {
  readonly to: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly bookingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly expiresAt: Date | string;
  readonly webBaseUrl: string;
}

export type BookingExpiredEmailMessage = BookingRequestEmailMessage;

export interface BookingCancelledEmailParams {
  readonly to: string;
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
  readonly webBaseUrl: string;
}

export type BookingCancelledEmailMessage = BookingRequestEmailMessage;

export interface BookingCompletedEmailParams {
  readonly to: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly bookingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly webBaseUrl: string;
}

export type BookingCompletedEmailMessage = BookingRequestEmailMessage;

export const MAX_NEW_MESSAGE_EMAIL_PREVIEW_LENGTH = 300;

export interface NewMessageEmailParams {
  readonly to: string;
  readonly recipientName: string;
  readonly senderName: string;
  readonly senderRole: ConversationRole;
  readonly listingTitle: string;
  readonly conversationId: string;
  readonly messageBody: string;
  readonly sentAt: Date | string;
  readonly webBaseUrl: string;
}

export type NewMessageEmailMessage = BookingRequestEmailMessage;

export interface NewReviewEmailParams {
  readonly to: string;
  readonly hostName: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly listingId: string;
  readonly rating: number;
  readonly comment: string;
  readonly webBaseUrl: string;
}

export type NewReviewEmailMessage = BookingRequestEmailMessage;

function formatUtcTimestampForEmail(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new RangeError("Email timestamp must be a valid Date.");
  }
  return `${UTC_EMAIL_TIMESTAMP_FORMATTER.format(date)} UTC`;
}

// Strip CR/LF so user-entered listing titles cannot inject SMTP headers into the Subject line.
function sanitizeHeaderText(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function createMailerTransport(config: MailerConfig): Transporter {
  // Mailpit accepts plain local SMTP and fails if STARTTLS is forced with self-signed certs;
  // bound SMTP timeouts so auth endpoints fail fast instead of hanging if Mailpit is down.
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: false,
    ignoreTLS: true,
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 10_000,
  });
}

export function getMailerStatus(config: MailerConfig): MailerStatus {
  const host = config.host.trim();
  const configured =
    host.length > 0 && Number.isInteger(config.port) && config.port >= 1 && config.port <= 65535;

  return {
    configured,
    host,
    port: config.port,
  };
}

export function buildPasswordResetEmail(
  params: PasswordResetEmailParams,
): PasswordResetEmailMessage {
  const normalizedBaseUrl = params.webBaseUrl.replace(/\/+$/, "");
  const resetUrl = `${normalizedBaseUrl}/auth/reset-password?token=${encodeURIComponent(params.token)}`;
  const expiresInMinutes = params.expiresInMinutes ?? 60;
  const greetingName = params.fullName.trim() || "there";
  const subject = "Reset your Mini-airbnb password";

  // Include both a manual code (for iOS/Android) and a direct link (for Web).
  const text = [
    `Hi ${greetingName},`,
    "",
    "We received a request to reset your Mini-airbnb password.",
    "",
    `Reset code: ${params.token}`,
    `Reset link: ${resetUrl}`,
    "",
    `This code expires in ${expiresInMinutes} minutes and can only be used once.`,
    "If you did not request a password reset, you can safely ignore this email.",
  ].join("\n");

  const safeName = escapeHtml(greetingName);
  const safeToken = escapeHtml(params.token);
  const safeResetUrl = escapeHtml(resetUrl);

  const html = [
    `<p>Hi ${safeName},</p>`,
    "<p>We received a request to reset your Mini-airbnb password.</p>",
    `<p><strong>Reset code:</strong> <code>${safeToken}</code></p>`,
    `<p><a href="${safeResetUrl}">Reset your password</a></p>`,
    `<p>Or open this link in your browser: <a href="${safeResetUrl}">${safeResetUrl}</a></p>`,
    `<p>This code expires in ${expiresInMinutes} minutes and can only be used once.</p>`,
    "<p>If you did not request a password reset, you can safely ignore this email.</p>",
  ].join("");

  return {
    from: DEFAULT_FROM_EMAIL,
    to: params.to,
    subject,
    resetUrl,
    text,
    html,
  };
}

export async function sendPasswordResetEmail(
  transport: Pick<Transporter, "sendMail">,
  params: PasswordResetEmailParams,
): Promise<void> {
  const message = buildPasswordResetEmail(params);
  await transport.sendMail({
    from: message.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

export function buildBookingRequestEmail(
  params: BookingRequestEmailParams,
): BookingRequestEmailMessage {
  const normalizedBaseUrl = params.webBaseUrl.replace(/\/+$/, "");
  const hostDashboardUrl = `${normalizedBaseUrl}/host`;
  const hostGreeting = params.hostName.trim() || "Host";
  const guestDisplayName = params.guestName.trim() || "A guest";
  const listingTitle = sanitizeHeaderText(params.listingTitle) || "your listing";
  const checkInDisplay = formatDisplayDateUtc(params.checkIn);
  const checkOutDisplay = formatDisplayDateUtc(params.checkOut);
  const totalPriceFormatted = formatUsdCents(params.totalPriceCents);
  const expiresAtFormatted = formatUtcTimestampForEmail(params.expiresAt);
  const nightsLabel = `${params.nights} ${params.nights === 1 ? "night" : "nights"}`;
  const guestsLabel = `${params.guestsCount} ${params.guestsCount === 1 ? "guest" : "guests"}`;
  const trimmedNote = params.guestNote?.trim() ?? "";

  const subject = `New booking request: ${listingTitle}`;

  const textLines = [
    `Hi ${hostGreeting},`,
    "",
    `${guestDisplayName} sent a booking request for "${listingTitle}".`,
    "",
    `Dates: ${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`,
    `Guests: ${guestsLabel}`,
    `Total price: ${totalPriceFormatted}`,
    `Request expires: ${expiresAtFormatted}`,
    `Booking reference: ${params.bookingId}`,
  ];

  if (trimmedNote.length > 0) {
    textLines.push("", `Guest note: ${trimmedNote}`);
  }

  textLines.push("", `Review your host dashboard: ${hostDashboardUrl}`);

  const safeHostGreeting = escapeHtml(hostGreeting);
  const safeGuestName = escapeHtml(guestDisplayName);
  const safeListingTitle = escapeHtml(listingTitle);
  const safeDates = escapeHtml(`${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`);
  const safeGuests = escapeHtml(guestsLabel);
  const safeTotal = escapeHtml(totalPriceFormatted);
  const safeExpiresAt = escapeHtml(expiresAtFormatted);
  const safeBookingId = escapeHtml(params.bookingId);
  const safeDashboardUrl = escapeHtml(hostDashboardUrl);

  const htmlParts = [
    `<p>Hi ${safeHostGreeting},</p>`,
    `<p><strong>${safeGuestName}</strong> sent a booking request for <strong>${safeListingTitle}</strong>.</p>`,
    "<ul>",
    `<li><strong>Dates:</strong> ${safeDates}</li>`,
    `<li><strong>Guests:</strong> ${safeGuests}</li>`,
    `<li><strong>Total price:</strong> ${safeTotal}</li>`,
    `<li><strong>Request expires:</strong> ${safeExpiresAt}</li>`,
    `<li><strong>Booking reference:</strong> <code>${safeBookingId}</code></li>`,
    "</ul>",
  ];

  if (trimmedNote.length > 0) {
    htmlParts.push(`<p><strong>Guest note:</strong> ${escapeHtml(trimmedNote)}</p>`);
  }

  htmlParts.push(
    `<p><a href="${safeDashboardUrl}">Open your host dashboard</a></p>`,
  );

  return {
    from: DEFAULT_FROM_EMAIL,
    to: params.to,
    subject,
    text: textLines.join("\n"),
    html: htmlParts.join(""),
  };
}

export async function sendBookingRequestEmail(
  transport: Pick<Transporter, "sendMail">,
  params: BookingRequestEmailParams,
): Promise<void> {
  const message = buildBookingRequestEmail(params);
  await transport.sendMail({
    from: message.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

export function buildBookingConfirmedEmail(
  params: BookingConfirmedEmailParams,
): BookingConfirmedEmailMessage {
  const normalizedBaseUrl = params.webBaseUrl.replace(/\/+$/, "");
  const tripUrl = `${normalizedBaseUrl}/trips/${encodeURIComponent(params.bookingId)}`;
  const guestGreeting = params.guestName.trim() || "Guest";
  const hostDisplayName = params.hostName.trim() || "Your host";
  const listingTitle = sanitizeHeaderText(params.listingTitle) || "your stay";
  const checkInDisplay = formatDisplayDateUtc(params.checkIn);
  const checkOutDisplay = formatDisplayDateUtc(params.checkOut);
  const totalPriceFormatted = formatUsdCents(params.totalPriceCents);
  const nightsLabel = `${params.nights} ${params.nights === 1 ? "night" : "nights"}`;
  const guestsLabel = `${params.guestsCount} ${params.guestsCount === 1 ? "guest" : "guests"}`;
  const trimmedAddress = params.fullAddress.trim();
  const trimmedInstructions = params.checkInInstructions?.trim() ?? "";

  const subject = `Booking confirmed: ${listingTitle}`;

  const textLines = [
    `Hi ${guestGreeting},`,
    "",
    `${hostDisplayName} confirmed your booking for "${listingTitle}".`,
    "",
    `Dates: ${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`,
    `Guests: ${guestsLabel}`,
    `Total price: ${totalPriceFormatted}`,
    `Full address: ${trimmedAddress}`,
  ];

  if (trimmedInstructions.length > 0) {
    textLines.push(`Check-in instructions: ${trimmedInstructions}`);
  }

  textLines.push(
    `Booking reference: ${params.bookingId}`,
    "",
    `View your trip details: ${tripUrl}`,
  );

  const htmlParts = [
    `<p>Hi ${escapeHtml(guestGreeting)},</p>`,
    `<p><strong>${escapeHtml(hostDisplayName)}</strong> confirmed your booking for <strong>${escapeHtml(listingTitle)}</strong>.</p>`,
    "<ul>",
    `<li><strong>Dates:</strong> ${escapeHtml(`${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`)}</li>`,
    `<li><strong>Guests:</strong> ${escapeHtml(guestsLabel)}</li>`,
    `<li><strong>Total price:</strong> ${escapeHtml(totalPriceFormatted)}</li>`,
    `<li><strong>Full address:</strong> ${escapeHtml(trimmedAddress)}</li>`,
  ];

  if (trimmedInstructions.length > 0) {
    htmlParts.push(
      `<li><strong>Check-in instructions:</strong> ${escapeHtml(trimmedInstructions)}</li>`,
    );
  }

  htmlParts.push(
    `<li><strong>Booking reference:</strong> <code>${escapeHtml(params.bookingId)}</code></li>`,
    "</ul>",
    `<p><a href="${escapeHtml(tripUrl)}">View your trip details</a></p>`,
  );

  return {
    from: DEFAULT_FROM_EMAIL,
    to: params.to,
    subject,
    text: textLines.join("\n"),
    html: htmlParts.join(""),
  };
}

export async function sendBookingConfirmedEmail(
  transport: Pick<Transporter, "sendMail">,
  params: BookingConfirmedEmailParams,
): Promise<void> {
  const message = buildBookingConfirmedEmail(params);
  await transport.sendMail({
    from: message.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

export function buildBookingDeclinedEmail(
  params: BookingDeclinedEmailParams,
): BookingDeclinedEmailMessage {
  const normalizedBaseUrl = params.webBaseUrl.replace(/\/+$/, "");
  const tripUrl = `${normalizedBaseUrl}/trips/${encodeURIComponent(params.bookingId)}`;
  const guestGreeting = params.guestName.trim() || "Guest";
  const listingTitle = sanitizeHeaderText(params.listingTitle) || "your stay";
  const checkInDisplay = formatDisplayDateUtc(params.checkIn);
  const checkOutDisplay = formatDisplayDateUtc(params.checkOut);
  const nightsLabel = `${params.nights} ${params.nights === 1 ? "night" : "nights"}`;
  const trimmedReason = params.declineReason?.trim() ?? "";

  const subject = `Booking request declined: ${listingTitle}`;

  const textLines = [
    `Hi ${guestGreeting},`,
    "",
    `Your booking request for "${listingTitle}" was declined.`,
    "",
    `Dates: ${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`,
    `Booking reference: ${params.bookingId}`,
  ];

  if (trimmedReason.length > 0) {
    textLines.push("", `Reason: ${trimmedReason}`);
  }

  textLines.push("", `View your trip details: ${tripUrl}`);

  const htmlParts = [
    `<p>Hi ${escapeHtml(guestGreeting)},</p>`,
    `<p>Your booking request for <strong>${escapeHtml(listingTitle)}</strong> was declined.</p>`,
    "<ul>",
    `<li><strong>Dates:</strong> ${escapeHtml(`${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`)}</li>`,
    `<li><strong>Booking reference:</strong> <code>${escapeHtml(params.bookingId)}</code></li>`,
    "</ul>",
  ];

  if (trimmedReason.length > 0) {
    htmlParts.push(`<p><strong>Reason:</strong> ${escapeHtml(trimmedReason)}</p>`);
  }

  htmlParts.push(`<p><a href="${escapeHtml(tripUrl)}">View your trip details</a></p>`);

  return {
    from: DEFAULT_FROM_EMAIL,
    to: params.to,
    subject,
    text: textLines.join("\n"),
    html: htmlParts.join(""),
  };
}

export async function sendBookingDeclinedEmail(
  transport: Pick<Transporter, "sendMail">,
  params: BookingDeclinedEmailParams,
): Promise<void> {
  const message = buildBookingDeclinedEmail(params);
  await transport.sendMail({
    from: message.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

export function buildBookingExpiredEmail(
  params: BookingExpiredEmailParams,
): BookingExpiredEmailMessage {
  const normalizedBaseUrl = params.webBaseUrl.replace(/\/+$/, "");
  const tripUrl = `${normalizedBaseUrl}/trips/${encodeURIComponent(params.bookingId)}`;
  const guestGreeting = params.guestName.trim() || "Guest";
  const listingTitle = sanitizeHeaderText(params.listingTitle) || "your stay";
  const checkInDisplay = formatDisplayDateUtc(params.checkIn);
  const checkOutDisplay = formatDisplayDateUtc(params.checkOut);
  const nightsLabel = `${params.nights} ${params.nights === 1 ? "night" : "nights"}`;
  const expiresAtFormatted = formatUtcTimestampForEmail(params.expiresAt);

  const subject = `Booking request expired: ${listingTitle}`;

  const textLines = [
    `Hi ${guestGreeting},`,
    "",
    `Your pending booking request for "${listingTitle}" expired because the host did not respond in time.`,
    "",
    `Dates: ${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`,
    `Expired at: ${expiresAtFormatted}`,
    `Booking reference: ${params.bookingId}`,
    "",
    `View your trip details: ${tripUrl}`,
  ];

  const htmlParts = [
    `<p>Hi ${escapeHtml(guestGreeting)},</p>`,
    `<p>Your pending booking request for <strong>${escapeHtml(listingTitle)}</strong> expired because the host did not respond in time.</p>`,
    "<ul>",
    `<li><strong>Dates:</strong> ${escapeHtml(`${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`)}</li>`,
    `<li><strong>Expired at:</strong> ${escapeHtml(expiresAtFormatted)}</li>`,
    `<li><strong>Booking reference:</strong> <code>${escapeHtml(params.bookingId)}</code></li>`,
    "</ul>",
    `<p><a href="${escapeHtml(tripUrl)}">View your trip details</a></p>`,
  ];

  return {
    from: DEFAULT_FROM_EMAIL,
    to: params.to,
    subject,
    text: textLines.join("\n"),
    html: htmlParts.join(""),
  };
}

export async function sendBookingExpiredEmail(
  transport: Pick<Transporter, "sendMail">,
  params: BookingExpiredEmailParams,
): Promise<void> {
  const message = buildBookingExpiredEmail(params);
  await transport.sendMail({
    from: message.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

function formatCancellationPenaltySummary(
  cancelPenaltyType: CancelPenaltyType | null,
  cancelPenaltyCents: number | null,
): string | null {
  if (cancelPenaltyType === null || cancelPenaltyCents === null) {
    return null;
  }

  const formattedAmount = formatUsdCents(cancelPenaltyCents);
  return cancelPenaltyType === "free_cancel"
    ? `Free cancellation (${formattedAmount})`
    : `Late cancellation (${formattedAmount})`;
}

export function buildBookingCancelledEmail(
  params: BookingCancelledEmailParams,
): BookingCancelledEmailMessage {
  const normalizedBaseUrl = params.webBaseUrl.replace(/\/+$/, "");
  const isGuestCancel = params.cancelledBy === "guest";
  const recipientGreeting =
    params.recipientName.trim() || (isGuestCancel ? "Host" : "Guest");
  const actorDisplayName =
    params.actorName.trim() || (isGuestCancel ? "The guest" : "Your host");
  const listingTitle =
    sanitizeHeaderText(params.listingTitle) || (isGuestCancel ? "your listing" : "your stay");
  const checkInDisplay = formatDisplayDateUtc(params.checkIn);
  const checkOutDisplay = formatDisplayDateUtc(params.checkOut);
  const nightsLabel = `${params.nights} ${params.nights === 1 ? "night" : "nights"}`;
  const trimmedReason = params.cancelReason?.trim() ?? "";
  const penaltySummary = isGuestCancel
    ? formatCancellationPenaltySummary(params.cancelPenaltyType, params.cancelPenaltyCents)
    : null;
  const actionUrl = isGuestCancel
    ? `${normalizedBaseUrl}/host/bookings`
    : `${normalizedBaseUrl}/trips/${encodeURIComponent(params.bookingId)}`;
  const actionLabel = isGuestCancel ? "View host bookings" : "View your trip details";

  const subject = isGuestCancel
    ? `Booking cancelled by guest: ${listingTitle}`
    : `Booking cancelled by host: ${listingTitle}`;

  const summaryLine = isGuestCancel
    ? `${actorDisplayName} cancelled their booking for "${listingTitle}".`
    : `${actorDisplayName} cancelled your confirmed booking for "${listingTitle}".`;

  const textLines = [
    `Hi ${recipientGreeting},`,
    "",
    summaryLine,
    "",
    `Dates: ${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`,
    `Booking reference: ${params.bookingId}`,
  ];

  if (penaltySummary !== null) {
    textLines.push(`Cancellation policy result: ${penaltySummary}`);
  }

  if (trimmedReason.length > 0) {
    textLines.push(`Cancellation reason: ${trimmedReason}`);
  }

  textLines.push("", `${actionLabel}: ${actionUrl}`);

  const summaryHtml = isGuestCancel
    ? `<p><strong>${escapeHtml(actorDisplayName)}</strong> cancelled their booking for <strong>${escapeHtml(listingTitle)}</strong>.</p>`
    : `<p><strong>${escapeHtml(actorDisplayName)}</strong> cancelled your confirmed booking for <strong>${escapeHtml(listingTitle)}</strong>.</p>`;

  const htmlParts = [
    `<p>Hi ${escapeHtml(recipientGreeting)},</p>`,
    summaryHtml,
    "<ul>",
    `<li><strong>Dates:</strong> ${escapeHtml(`${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`)}</li>`,
    `<li><strong>Booking reference:</strong> <code>${escapeHtml(params.bookingId)}</code></li>`,
  ];

  if (penaltySummary !== null) {
    htmlParts.push(
      `<li><strong>Cancellation policy result:</strong> ${escapeHtml(penaltySummary)}</li>`,
    );
  }

  htmlParts.push("</ul>");

  if (trimmedReason.length > 0) {
    htmlParts.push(`<p><strong>Cancellation reason:</strong> ${escapeHtml(trimmedReason)}</p>`);
  }

  htmlParts.push(`<p><a href="${escapeHtml(actionUrl)}">${escapeHtml(actionLabel)}</a></p>`);

  return {
    from: DEFAULT_FROM_EMAIL,
    to: params.to,
    subject,
    text: textLines.join("\n"),
    html: htmlParts.join(""),
  };
}

export async function sendBookingCancelledEmail(
  transport: Pick<Transporter, "sendMail">,
  params: BookingCancelledEmailParams,
): Promise<void> {
  const message = buildBookingCancelledEmail(params);
  await transport.sendMail({
    from: message.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

export function buildBookingCompletedEmail(
  params: BookingCompletedEmailParams,
): BookingCompletedEmailMessage {
  const normalizedBaseUrl = params.webBaseUrl.replace(/\/+$/, "");
  const tripUrl = `${normalizedBaseUrl}/trips/${encodeURIComponent(params.bookingId)}`;
  const guestGreeting = params.guestName.trim() || "Guest";
  const listingTitle = sanitizeHeaderText(params.listingTitle) || "your stay";
  const checkInDisplay = formatDisplayDateUtc(params.checkIn);
  const checkOutDisplay = formatDisplayDateUtc(params.checkOut);
  const nightsLabel = `${params.nights} ${params.nights === 1 ? "night" : "nights"}`;

  const subject = `Stay completed: ${listingTitle}`;

  const textLines = [
    `Hi ${guestGreeting},`,
    "",
    `Your stay at "${listingTitle}" is now marked as completed.`,
    "",
    `Dates: ${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`,
    `Booking reference: ${params.bookingId}`,
    "",
    `View your trip details: ${tripUrl}`,
  ];

  const htmlParts = [
    `<p>Hi ${escapeHtml(guestGreeting)},</p>`,
    `<p>Your stay at <strong>${escapeHtml(listingTitle)}</strong> is now marked as completed.</p>`,
    "<ul>",
    `<li><strong>Dates:</strong> ${escapeHtml(`${checkInDisplay} - ${checkOutDisplay} (${nightsLabel})`)}</li>`,
    `<li><strong>Booking reference:</strong> <code>${escapeHtml(params.bookingId)}</code></li>`,
    "</ul>",
    `<p><a href="${escapeHtml(tripUrl)}">View your trip details</a></p>`,
  ];

  return {
    from: DEFAULT_FROM_EMAIL,
    to: params.to,
    subject,
    text: textLines.join("\n"),
    html: htmlParts.join(""),
  };
}

export async function sendBookingCompletedEmail(
  transport: Pick<Transporter, "sendMail">,
  params: BookingCompletedEmailParams,
): Promise<void> {
  const message = buildBookingCompletedEmail(params);
  await transport.sendMail({
    from: message.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

function buildMessagePreviewExcerpt(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length <= MAX_NEW_MESSAGE_EMAIL_PREVIEW_LENGTH) {
    return trimmed;
  }
  const truncated = trimmed
    .slice(0, MAX_NEW_MESSAGE_EMAIL_PREVIEW_LENGTH - 3)
    .trimEnd();
  return `${truncated}...`;
}

export function buildNewMessageEmail(
  params: NewMessageEmailParams,
): NewMessageEmailMessage {
  const normalizedBaseUrl = params.webBaseUrl.replace(/\/+$/, "");
  const conversationUrl = `${normalizedBaseUrl}/inbox/${encodeURIComponent(params.conversationId)}`;
  const recipientFallback = params.senderRole === "guest" ? "Host" : "Guest";
  const senderFallback = params.senderRole === "guest" ? "Guest" : "Host";
  const recipientGreeting = params.recipientName.trim() || recipientFallback;
  const senderDisplayName = sanitizeHeaderText(params.senderName) || senderFallback;
  const senderRoleLabel = params.senderRole === "guest" ? "Guest" : "Host";
  const listingTitle = sanitizeHeaderText(params.listingTitle) || "your stay";
  const sentAtDisplay = formatUtcTimestampForEmail(params.sentAt);
  const preview = buildMessagePreviewExcerpt(params.messageBody);

  const subject = `New message from ${senderDisplayName}: ${listingTitle}`;

  const textLines = [
    `Hi ${recipientGreeting},`,
    "",
    `You received a new message from ${senderDisplayName} (${senderRoleLabel}) about "${listingTitle}".`,
    "",
    `Sent: ${sentAtDisplay}`,
    `Message: "${preview}"`,
    "",
    `Reply in Inbox: ${conversationUrl}`,
  ];

  const htmlParts = [
    `<p>Hi ${escapeHtml(recipientGreeting)},</p>`,
    `<p>You received a new message from <strong>${escapeHtml(senderDisplayName)}</strong> (${escapeHtml(senderRoleLabel)}) about <strong>${escapeHtml(listingTitle)}</strong>.</p>`,
    `<p><strong>Sent:</strong> ${escapeHtml(sentAtDisplay)}</p>`,
    `<blockquote>${escapeHtml(preview)}</blockquote>`,
    `<p><a href="${escapeHtml(conversationUrl)}">Reply in Inbox</a></p>`,
  ];

  return {
    from: DEFAULT_FROM_EMAIL,
    to: params.to,
    subject,
    text: textLines.join("\n"),
    html: htmlParts.join(""),
  };
}

export async function sendNewMessageEmail(
  transport: Pick<Transporter, "sendMail">,
  params: NewMessageEmailParams,
): Promise<void> {
  const message = buildNewMessageEmail(params);
  await transport.sendMail({
    from: message.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

export function buildNewReviewEmail(
  params: NewReviewEmailParams,
): NewReviewEmailMessage {
  if (!Number.isInteger(params.rating) || params.rating < 1 || params.rating > 5) {
    throw new RangeError("Review rating must be an integer between 1 and 5.");
  }

  const normalizedBaseUrl = params.webBaseUrl.replace(/\/+$/, "");
  const listingUrl = `${normalizedBaseUrl}/listings/${encodeURIComponent(params.listingId)}`;
  const hostGreeting = params.hostName.trim() || "Host";
  const guestDisplayName = sanitizeHeaderText(params.guestName) || "A guest";
  const listingTitle = sanitizeHeaderText(params.listingTitle) || "your listing";
  const ratingLabel = `${params.rating}/5 ${params.rating === 1 ? "star" : "stars"}`;
  const trimmedComment = params.comment.trim();

  const subject = `New ${params.rating}-star review: ${listingTitle}`;

  const textLines = [
    `Hi ${hostGreeting},`,
    "",
    `${guestDisplayName} left a ${ratingLabel} review for "${listingTitle}".`,
    "",
    `Rating: ${ratingLabel}`,
  ];

  if (trimmedComment.length > 0) {
    textLines.push(`Comment: "${trimmedComment}"`);
  }

  textLines.push("", `View your listing reviews: ${listingUrl}`);

  const htmlParts = [
    `<p>Hi ${escapeHtml(hostGreeting)},</p>`,
    `<p><strong>${escapeHtml(guestDisplayName)}</strong> left a <strong>${escapeHtml(ratingLabel)}</strong> review for <strong>${escapeHtml(listingTitle)}</strong>.</p>`,
    `<p><strong>Rating:</strong> ${escapeHtml(ratingLabel)}</p>`,
  ];

  if (trimmedComment.length > 0) {
    htmlParts.push(`<blockquote>${escapeHtml(trimmedComment)}</blockquote>`);
  }

  htmlParts.push(
    `<p><a href="${escapeHtml(listingUrl)}">View your listing reviews</a></p>`,
  );

  return {
    from: DEFAULT_FROM_EMAIL,
    to: params.to,
    subject,
    text: textLines.join("\n"),
    html: htmlParts.join(""),
  };
}

export async function sendNewReviewEmail(
  transport: Pick<Transporter, "sendMail">,
  params: NewReviewEmailParams,
): Promise<void> {
  const message = buildNewReviewEmail(params);
  await transport.sendMail({
    from: message.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}
