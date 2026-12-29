"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  extractZodFieldErrors,
  loginInputSchema,
  loginUser,
} from "@/lib/api/auth";
import { isAbortError } from "@/lib/api/health";
import type { FieldErrors } from "@/types/api";

interface LoginFormProps {
  apiBaseUrl: string;
}

interface FormAlert {
  kind: "network" | "api";
  message: string;
}

export function LoginForm({ apiBaseUrl }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formAlert, setFormAlert] = useState<FormAlert | null>(null);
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

  const clearFieldError = useCallback((field: "email" | "password") => {
    setFieldErrors((current) => {
      if (!current[field]) {
        return current;
      }
      const next = { ...current };
      delete next[field];
      return next;
    });
    setFormAlert(null);
  }, []);

  const submitLogin = useCallback(async () => {
    if (submittingRef.current) {
      return;
    }

    const parsed = loginInputSchema.safeParse({
      email,
      password,
    });

    if (!parsed.success) {
      setFieldErrors(extractZodFieldErrors(parsed.error));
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

    let navigated = false;
    try {
      const result = await loginUser(parsed.data, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (requestIdRef.current !== currentRequestId) {
        return;
      }

      if (result.ok) {
        navigated = true;
        router.push("/");
        router.refresh();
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
      if (result.fieldErrors.password) {
        visibleFieldErrors.password = result.fieldErrors.password;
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
      if (!navigated && requestIdRef.current === currentRequestId) {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  }, [apiBaseUrl, email, password, router]);

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submitLogin();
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
                  void submitLogin();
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
          htmlFor="login-email"
          className="block text-sm font-medium text-ink"
        >
          Email
        </label>
        <input
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            clearFieldError("email");
          }}
          aria-invalid={Boolean(fieldErrors.email)}
          aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
          placeholder="you@example.com"
          className="block min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        {fieldErrors.email ? (
          <p id="login-email-error" role="alert" className="text-sm text-danger">
            {fieldErrors.email}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="login-password"
            className="block text-sm font-medium text-ink"
          >
            Password
          </label>
          <Link
            href="/auth/forgot-password"
            className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Forgot password?
          </Link>
        </div>
        <input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            clearFieldError("password");
          }}
          aria-invalid={Boolean(fieldErrors.password)}
          aria-describedby={
            fieldErrors.password ? "login-password-error" : undefined
          }
          placeholder="Enter your password"
          className="block min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        {fieldErrors.password ? (
          <p
            id="login-password-error"
            role="alert"
            className="text-sm text-danger"
          >
            {fieldErrors.password}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSubmitting ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
