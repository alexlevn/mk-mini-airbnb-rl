import nodemailer, { type Transporter } from "nodemailer";

export interface MailerConfig {
  readonly host: string;
  readonly port: number;
}

export interface MailerStatus {
  readonly configured: boolean;
  readonly host: string;
  readonly port: number;
}

export function createMailerTransport(config: MailerConfig): Transporter {
  // Mailpit accepts plain local SMTP and fails if STARTTLS is forced with self-signed certs.
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: false,
    ignoreTLS: true,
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
