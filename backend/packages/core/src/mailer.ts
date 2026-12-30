import nodemailer, { type Transporter } from "nodemailer";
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
