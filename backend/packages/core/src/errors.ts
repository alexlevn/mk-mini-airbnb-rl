export type ErrorDetails = Record<string, unknown>;

export interface ErrorDetail {
  readonly code: string;
  readonly message: string;
  readonly details: ErrorDetails;
}

export interface ErrorEnvelope {
  readonly error: ErrorDetail;
}

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: ErrorDetails;

  constructor(statusCode: number, code: string, message: string, details: ErrorDetails = {}) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

export function toErrorEnvelope(
  code: string,
  message: string,
  details: ErrorDetails = {},
): ErrorEnvelope {
  return {
    error: {
      code,
      message,
      details,
    },
  };
}
