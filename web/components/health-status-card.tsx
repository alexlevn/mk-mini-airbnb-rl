"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchHealth,
  isAbortError,
  normalizeApiBaseUrl,
} from "@/lib/api/health";
import type { HealthResponse } from "@/types/api";

interface HealthStatusCardProps {
  apiBaseUrl: string;
}

type HealthCardState =
  | { kind: "loading" }
  | { kind: "connected"; health: HealthResponse }
  | {
      kind: "error";
      errorKind: "network" | "api";
      code?: string;
      message: string;
    };

async function fetchHealthState(
  apiBaseUrl: string,
  signal: AbortSignal,
): Promise<HealthCardState | null> {
  try {
    const result = await fetchHealth(apiBaseUrl, { signal });
    if (result.ok) {
      return { kind: "connected", health: result.health };
    }

    return {
      kind: "error",
      errorKind: result.kind,
      code: result.kind === "api" ? result.code : undefined,
      message: result.message,
    };
  } catch (error) {
    if (isAbortError(error, signal)) {
      return null;
    }

    return {
      kind: "error",
      errorKind: "network",
      message:
        "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
    };
  }
}

export function HealthStatusCard({ apiBaseUrl }: HealthStatusCardProps) {
  const normalizedApiBaseUrl = normalizeApiBaseUrl(apiBaseUrl);
  const [state, setState] = useState<HealthCardState>({ kind: "loading" });
  // Ref lock blocks same-render double clicks; state only drives disabled UI.
  const inFlightRef = useRef(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    requestIdRef.current += 1;
    const currentRequestId = requestIdRef.current;
    inFlightRef.current = true;

    async function loadInitialHealth() {
      try {
        const nextState = await fetchHealthState(
          normalizedApiBaseUrl,
          controller.signal,
        );
        if (nextState && requestIdRef.current === currentRequestId) {
          setState(nextState);
        }
      } finally {
        if (requestIdRef.current === currentRequestId) {
          inFlightRef.current = false;
        }
      }
    }

    void loadInitialHealth();

    return () => {
      // Abort the latest controller (including manual retries) and invalidate pending writes.
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
      inFlightRef.current = false;
    };
  }, [normalizedApiBaseUrl]);

  const handleRetry = useCallback(async () => {
    if (inFlightRef.current) {
      return;
    }

    inFlightRef.current = true;
    requestIdRef.current += 1;
    const currentRequestId = requestIdRef.current;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setState({ kind: "loading" });

    try {
      const nextState = await fetchHealthState(
        normalizedApiBaseUrl,
        controller.signal,
      );
      if (nextState && requestIdRef.current === currentRequestId) {
        setState(nextState);
      }
    } finally {
      if (requestIdRef.current === currentRequestId) {
        inFlightRef.current = false;
      }
    }
  }, [normalizedApiBaseUrl]);

  const isLoading = state.kind === "loading";
  const actionLabel =
    state.kind === "error"
      ? "Retry"
      : state.kind === "loading"
        ? "Checking..."
        : "Refresh status";

  return (
    <section
      aria-labelledby="api-health-heading"
      className="rounded-2xl border border-border bg-surface-elevated p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2
            id="api-health-heading"
            className="text-base font-semibold text-ink sm:text-lg"
          >
            Local API Connection
          </h2>
          <p className="break-all font-mono text-xs text-ink-muted">
            {normalizedApiBaseUrl}/health
          </p>
        </div>

        {state.kind === "connected" ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-success-border bg-success-surface px-3 py-1 text-xs font-semibold text-success">
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
              className="h-4 w-4"
            >
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.78-9.72a.75.75 0 0 0-1.06-1.06L9.25 10.69 7.28 8.72a.75.75 0 0 0-1.06 1.06l2.5 2.5a.75.75 0 0 0 1.06 0l4-4Z"
                clipRule="evenodd"
              />
            </svg>
            Connected
          </span>
        ) : state.kind === "error" ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-danger-border bg-danger-surface px-3 py-1 text-xs font-semibold text-danger">
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
              className="h-4 w-4"
            >
              <path
                fillRule="evenodd"
                d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-8-5a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-1.5 0v-4.5A.75.75 0 0 1 10 5Zm0 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
                clipRule="evenodd"
              />
            </svg>
            Disconnected
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-warning-border bg-warning-surface px-3 py-1 text-xs font-semibold text-warning">
            <span
              className="h-2.5 w-2.5 animate-pulse rounded-full bg-warning"
              aria-hidden="true"
            />
            Checking
          </span>
        )}
      </div>

      <div className="mt-5">
        {state.kind === "loading" ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-border bg-surface-subtle p-4 text-sm text-ink-muted"
          >
            Checking API, PostgreSQL, and Mailpit health status...
          </div>
        ) : null}

        {state.kind === "connected" ? (
          <div role="status" aria-live="polite" className="space-y-4">
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0 rounded-xl border border-border bg-surface-subtle p-3.5">
                <dt className="text-xs font-medium text-ink-muted">
                  API Status
                </dt>
                <dd className="mt-1 text-sm font-semibold uppercase text-success">
                  {state.health.status}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl border border-border bg-surface-subtle p-3.5">
                <dt className="text-xs font-medium text-ink-muted">
                  PostgreSQL
                </dt>
                <dd className="mt-1 text-sm font-semibold capitalize text-ink">
                  {state.health.database}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl border border-border bg-surface-subtle p-3.5">
                <dt className="text-xs font-medium text-ink-muted">
                  Mailpit SMTP
                </dt>
                <dd className="mt-1 break-all text-sm font-semibold text-ink">
                  {state.health.mailer.configured
                    ? `${state.health.mailer.host}:${state.health.mailer.port}`
                    : "Not configured"}
                </dd>
              </div>
            </dl>
            <p className="break-all font-mono text-xs text-ink-muted">
              Checked at {state.health.timestamp}
            </p>
          </div>
        ) : null}

        {state.kind === "error" ? (
          <div
            role="alert"
            className="rounded-xl border border-danger-border bg-danger-surface p-4 text-danger"
          >
            <div className="flex items-start gap-3">
              <svg
                viewBox="0 0 20 20"
                fill="currentColor"
                aria-hidden="true"
                className="mt-0.5 h-5 w-5 shrink-0"
              >
                <path
                  fillRule="evenodd"
                  d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 5Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
                  clipRule="evenodd"
                />
              </svg>
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold">
                  {state.errorKind === "network"
                    ? "Local API unavailable"
                    : "API health check failed"}
                </p>
                <p className="text-sm leading-relaxed">{state.message}</p>
                {state.code ? (
                  <p className="font-mono text-xs opacity-90">
                    Code: {state.code}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
        <button
          type="button"
          onClick={() => {
            void handleRetry();
          }}
          disabled={isLoading}
          className="inline-flex min-h-11 min-w-28 cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
        >
          {actionLabel}
        </button>
      </div>
    </section>
  );
}
