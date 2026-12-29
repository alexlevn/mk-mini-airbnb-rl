import nodemailer, { type Transporter } from "nodemailer";

export const DEFAULT_FROM_EMAIL = "no-reply@mini-airbnb.local";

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
