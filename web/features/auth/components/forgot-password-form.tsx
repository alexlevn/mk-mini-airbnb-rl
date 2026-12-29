"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  extractZodFieldErrors,
  forgotPasswordInputSchema,
  requestPasswordReset,
} from "@/lib/api/auth";
import { isAbortError } from "@/lib/api/health";
import type { FieldErrors } from "@/types/api";

interface ForgotPasswordFormProps {
  apiBaseUrl: string;
}

interface FormAlert {
  kind: "network" | "api";
  message: string;
}

export function ForgotPasswordForm({ apiBaseUrl }: ForgotPasswordFormProps) {
  const [email, setEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formAlert, setFormAlert] = useState<FormAlert | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Ref lock prevents double submission within the same render; state drives UI.
  const submittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  const submitForgotPassword = useCallback(async () => {
    if (submittingRef.current) {
      return;
    }

    const parsed = forgotPasswordInputSchema.safeParse({ email });
    if (!parsed.success) {
      setFieldErrors(extractZodFieldErrors(parsed.error));
      setFormAlert(null);
      setSuccessMessage(null);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setFieldErrors({});
    setFormAlert(null);
    setSuccessMessage(null);

    requestIdRef.current += 1;
    const currentRequestId = requestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await requestPasswordReset(parsed.data, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (requestIdRef.current !== currentRequestId) {
        return;
      }

      if (result.ok) {
        setSuccessMessage(result.data.message);
        return;
      }

      if (result.kind === "network") {
        setFormAlert({ kind: "network", message: result.message });
        return;
      }

      const visibleFieldErrors: FieldErrors = {};
      if (result.fieldErrors.email) {
        visibleFieldErrors.email = result.fieldErrors.email;
      }

      if (Object.keys(visibleFieldErrors).length > 0) {
        setFieldErrors(visibleFieldErrors);
      } else {
        setFormAlert({ kind: "api", message: result.message });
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
  }, [apiBaseUrl, email]);

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submitForgotPassword();
      }}
      className="space-y-4"
    >
      {successMessage ? (
        <div
          role="status"
          className="space-y-3 rounded-xl border border-success-border bg-success-surface p-4 text-sm text-success"
        >
          <p className="font-medium leading-relaxed">{successMessage}</p>
          <p className="leading-relaxed text-ink-muted">
            Open the reset link from your email, or enter the reset code
            manually on the reset password page.
          </p>
          <div>
            <Link
              href="/auth/reset-password"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-success-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-success transition-colors hover:bg-success-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Enter reset code
            </Link>
          </div>
        </div>
      ) : null}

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
                  void submitForgotPassword();
                }}
                disabled={isSubmitting}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
              >
                Retry
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label
          htmlFor="forgot-email"
          className="block text-sm font-medium text-ink"
        >
          Email
        </label>
        <input
          id="forgot-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            if (fieldErrors.email) {
              setFieldErrors({});
            }
            setFormAlert(null);
            setSuccessMessage(null);
          }}
          aria-invalid={Boolean(fieldErrors.email)}
          aria-describedby={
            fieldErrors.email ? "forgot-email-error" : undefined
          }
          placeholder="you@example.com"
          className="block min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        {fieldErrors.email ? (
          <p
            id="forgot-email-error"
            role="alert"
            className="text-sm text-danger"
          >
            {fieldErrors.email}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSubmitting ? "Sending instructions..." : "Send reset instructions"}
      </button>
    </form>
  );
}
