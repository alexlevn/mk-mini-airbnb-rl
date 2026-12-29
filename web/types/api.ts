// Shared API contract types mirrored from contracts/openapi.yaml.

export interface MailerStatus {
  configured: boolean;
  host: string;
  port: number;
}

export interface HealthResponse {
  status: "ok";
  database: "connected";
  mailer: MailerStatus;
  timestamp: string;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiErrorEnvelope {
  error: ApiErrorDetail;
}
