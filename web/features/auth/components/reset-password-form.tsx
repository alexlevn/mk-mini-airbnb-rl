"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  confirmPasswordReset,
  extractZodFieldErrors,
  resetPasswordInputSchema,
} from "@/lib/api/auth";
import { isAbortError } from "@/lib/api/health";
import type { FieldErrors } from "@/types/api";

interface ResetPasswordFormProps {
  apiBaseUrl: string;
  initialToken: string;
}

interface FormAlert {
  kind: "network" | "api";
  message: string;
  showRequestNewCodeLink?: boolean;
}

interface TokenOverride {
  base: string;
  value: string;
}

interface ResetSuccessState {
  baseToken: string;
  message: string;
}

function mapResetApiError(
  code: string,
  fallbackMessage: string,
): { message: string; showRequestNewCodeLink: boolean } {
  switch (code) {
    case "INVALID_RESET_TOKEN":
      return {
        message:
          "This reset code is invalid. Check the code from your email or request a new one.",
        showRequestNewCodeLink: true,
      };
    case "RESET_TOKEN_EXPIRED":
      return {
        message:
          "This password reset code has expired. Request a new reset code to continue.",
        showRequestNewCodeLink: true,
      };
    case "RESET_TOKEN_ALREADY_USED":
      return {
        message:
          "This password reset code has already been used. Request a new reset code if you still need to change your password.",
        showRequestNewCodeLink: true,
      };
    default:
      return {
        message: fallbackMessage,
        showRequestNewCodeLink: false,
      };
  }
}

export function ResetPasswordForm({
  apiBaseUrl,
  initialToken,
}: ResetPasswordFormProps) {
  const [tokenOverride, setTokenOverride] = useState<TokenOverride | null>(
    null,
  );
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formAlert, setFormAlert] = useState<FormAlert | null>(null);
  const [successState, setSuccessState] = useState<ResetSuccessState | null>(
    null,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sync with URL query changes without remounting the input or calling setState in an effect.
  const token =
    tokenOverride && tokenOverride.base === initialToken
      ? tokenOverride.value
      : initialToken;
  const successMessage =
    successState && successState.baseToken === initialToken
      ? successState.message
      : null;

  // Ref lock prevents double submission within the same render; state drives UI.
  const submittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const signInLinkRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (successMessage) {
      // Move focus explicitly when the form swaps to the completion card so focus does not drop to body.
      signInLinkRef.current?.focus();
    }
  }, [successMessage]);

  const clearFieldError = useCallback(
    (field: "token" | "new_password" | "confirm_password") => {
      setFieldErrors((current) => {
        const clearConfirmToo =
          field === "new_password" && Boolean(current.confirm_password);
        if (!current[field] && !clearConfirmToo) {
          return current;
        }
        const next = { ...current };
        delete next[field];
        if (clearConfirmToo) {
          delete next.confirm_password;
        }
        return next;
      });
      setFormAlert(null);
    },
    [],
  );

  const submitPasswordReset = useCallback(async () => {
    if (submittingRef.current) {
      return;
    }

    const parsed = resetPasswordInputSchema.safeParse({
      token,
      new_password: newPassword,
    });

    const nextFieldErrors: FieldErrors = parsed.success
      ? {}
      : extractZodFieldErrors(parsed.error);

    if (confirmPassword.length === 0) {
      nextFieldErrors.confirm_password = "Please confirm your new password.";
    } else if (confirmPassword !== newPassword) {
      nextFieldErrors.confirm_password = "Passwords do not match.";
    }

    if (!parsed.success || Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setFormAlert(null);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setFieldErrors({});
    setFormAlert(null);

    requestIdRef.current += 1;
    const currentRequestId = requestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await confirmPasswordReset(parsed.data, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (requestIdRef.current !== currentRequestId) {
        return;
      }

      if (result.ok) {
        setSuccessState({
          baseToken: initialToken,
          message: result.data.message,
        });
        return;
      }

      if (result.kind === "network") {
        setFormAlert({ kind: "network", message: result.message });
        return;
      }

      const visibleFieldErrors: FieldErrors = {};
      if (result.fieldErrors.token) {
        visibleFieldErrors.token = result.fieldErrors.token;
      }
      if (result.fieldErrors.new_password) {
        visibleFieldErrors.new_password = result.fieldErrors.new_password;
      }

      if (Object.keys(visibleFieldErrors).length > 0) {
        setFieldErrors(visibleFieldErrors);
      } else {
        const mapped = mapResetApiError(result.code, result.message);
        setFormAlert({
          kind: "api",
          message: mapped.message,
          showRequestNewCodeLink: mapped.showRequestNewCodeLink,
        });
      }
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        requestIdRef.current === currentRequestId
      ) {
        setFormAlert({
          kind: "network",
          message:
            "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
        });
      }
    } finally {
      if (requestIdRef.current === currentRequestId) {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  }, [apiBaseUrl, confirmPassword, initialToken, newPassword, token]);

  if (successMessage) {
    return (
      <div
        role="status"
        className="space-y-4 rounded-xl border border-success-border bg-success-surface p-4 text-sm text-success"
      >
        <p className="font-medium leading-relaxed">{successMessage}</p>
        <Link
          ref={signInLinkRef}
          href="/auth/login"
          className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submitPasswordReset();
      }}
      className="space-y-4"
    >
      {formAlert ? (
        <div
          role="alert"
          className="rounded-xl border border-danger-border bg-danger-surface p-3.5 text-sm text-danger"
        >
          <p className="leading-relaxed">{formAlert.message}</p>
          {formAlert.kind === "network" ? (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => {
                  void submitPasswordReset();
                }}
                disabled={isSubmitting}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
              >
                Retry
              </button>
            </div>
          ) : null}
          {formAlert.showRequestNewCodeLink ? (
            <div className="mt-3">
              <Link
                href="/auth/forgot-password"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Request a new reset code
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label
          htmlFor="reset-token"
          className="block text-sm font-medium text-ink"
        >
          Reset code
        </label>
        <input
          id="reset-token"
          name="token"
          type="text"
          autoComplete="one-time-code"
          spellCheck={false}
          required
          value={token}
          onChange={(event) => {
            setTokenOverride({
              base: initialToken,
              value: event.target.value,
            });
            clearFieldError("token");
          }}
          aria-invalid={Boolean(fieldErrors.token)}
          aria-describedby={
            fieldErrors.token
              ? "reset-token-hint reset-token-error"
              : "reset-token-hint"
          }
          placeholder="Paste the 32-character code from your email"
          className="block min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 font-mono text-sm text-ink placeholder:font-sans placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        <p id="reset-token-hint" className="text-xs text-ink-muted">
          Pre-filled when opened from your email link, or paste your reset code
          manually.
        </p>
        {fieldErrors.token ? (
          <p
            id="reset-token-error"
            role="alert"
            className="text-sm text-danger"
          >
            {fieldErrors.token}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="reset-new-password"
          className="block text-sm font-medium text-ink"
        >
          New password
        </label>
        <input
          id="reset-new-password"
          name="new_password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={newPassword}
          onChange={(event) => {
            setNewPassword(event.target.value);
            clearFieldError("new_password");
          }}
          aria-invalid={Boolean(fieldErrors.new_password)}
          aria-describedby={
            fieldErrors.new_password
              ? "reset-new-password-hint reset-new-password-error"
              : "reset-new-password-hint"
          }
          placeholder="At least 8 characters"
          className="block min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        <p id="reset-new-password-hint" className="text-xs text-ink-muted">
          Use at least 8 characters.
        </p>
        {fieldErrors.new_password ? (
          <p
            id="reset-new-password-error"
            role="alert"
            className="text-sm text-danger"
          >
            {fieldErrors.new_password}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="reset-confirm-password"
          className="block text-sm font-medium text-ink"
        >
          Confirm new password
        </label>
        <input
          id="reset-confirm-password"
          name="confirm_password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={confirmPassword}
          onChange={(event) => {
            setConfirmPassword(event.target.value);
            clearFieldError("confirm_password");
          }}
          aria-invalid={Boolean(fieldErrors.confirm_password)}
          aria-describedby={
            fieldErrors.confirm_password
              ? "reset-confirm-password-error"
              : undefined
          }
          placeholder="Re-enter your new password"
          className="block min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        {fieldErrors.confirm_password ? (
          <p
            id="reset-confirm-password-error"
            role="alert"
            className="text-sm text-danger"
          >
            {fieldErrors.confirm_password}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSubmitting ? "Resetting password..." : "Reset password"}
      </button>
    </form>
  );
}
