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

export type UserActiveMode = "guest" | "host";

export type UserRole = "user" | "admin";

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  bio: string | null;
  active_mode: UserActiveMode;
  role: UserRole;
  created_at: string;
}

export interface AuthSessionResponse {
  user: AuthUser;
  token: string;
}

export interface AuthMeResponse {
  user: AuthUser;
}

export interface ProfileResponse {
  user: AuthUser;
}

export interface UpdateProfileInput {
  full_name?: string;
  phone?: string | null;
  bio?: string | null;
}

export interface UpdateModeInput {
  active_mode: UserActiveMode;
}

export interface MessageResponse {
  message: string;
}

export interface OkResponse {
  ok: true;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export type FieldErrors = Partial<Record<string, string>>;
