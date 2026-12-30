"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  createOrOpenConversation,
  createOrOpenConversationInputSchema,
} from "@/lib/api/conversations";
import { isAbortError } from "@/lib/api/health";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { CreateOrOpenConversationInput } from "@/types/api";

interface MessageActionButtonProps {
  apiBaseUrl: string;
  label: string;
  input: CreateOrOpenConversationInput;
  variant?: "primary" | "secondary";
  className?: string;
}

interface ActionErrorState {
  targetKey: string;
  message: string;
}

const HTTP_UNAUTHORIZED = 401;

const OPEN_CONVERSATION_NETWORK_ERROR =
  "Unable to open this conversation because the local Mini-airbnb API could not be reached. Check that the server is running and try again.";

const VARIANT_CLASSES: Readonly<Record<"primary" | "secondary", string>> = {
  primary: "bg-accent text-accent-ink hover:bg-accent-hover",
  secondary:
    "border border-border bg-surface-elevated text-ink hover:bg-surface-subtle",
};

export function MessageActionButton({
  apiBaseUrl,
  label,
  input,
  variant = "secondary",
  className,
}: MessageActionButtonProps) {
  const router = useRouter();
  const isHydrated = useHydrated();
  const [openingTargetKey, setOpeningTargetKey] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<ActionErrorState | null>(null);

  const targetKey = `${input.booking_id ?? ""}|${input.listing_id ?? ""}`;

  // Ref lock keyed by target prevents same-render double clicks; sequence drops stale replies.
  const mountedRef = useRef(false);
  const inFlightKeyRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      inFlightKeyRef.current = null;
    };
  }, [targetKey]);

  const isOpening = openingTargetKey === targetKey;
  const errorMessage =
    errorState !== null && errorState.targetKey === targetKey
      ? errorState.message
      : null;

  async function handleOpenConversation(
    source: "trigger" | "retry",
  ): Promise<void> {
    if (inFlightKeyRef.current === targetKey) {
      return;
    }

    const parsedInput = createOrOpenConversationInputSchema.safeParse(input);
    if (!parsedInput.success) {
      setErrorState({
        targetKey,
        message:
          parsedInput.error.issues[0]?.message ??
          "Unable to open this conversation.",
      });
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    inFlightKeyRef.current = targetKey;
    const seq = ++requestSeqRef.current;

    setOpeningTargetKey(targetKey);
    // Keep the alert mounted while retrying from Retry so keyboard focus does not drop to body.
    if (source === "trigger") {
      setErrorState(null);
    }

    let didNavigate = false;
    try {
      const result = await createOrOpenConversation(parsedInput.data, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (!mountedRef.current || requestSeqRef.current !== seq) {
        return;
      }

      if (result.ok) {
        didNavigate = true;
        setErrorState(null);
        router.push(`/inbox/${result.data.conversation.id}`);
        return;
      }

      if (result.kind === "api" && result.status === HTTP_UNAUTHORIZED) {
        didNavigate = true;
        setErrorState(null);
        router.push("/auth/login");
        return;
      }

      setErrorState({
        targetKey,
        message: result.message,
      });
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        mountedRef.current &&
        requestSeqRef.current === seq
      ) {
        setErrorState({
          targetKey,
          message: OPEN_CONVERSATION_NETWORK_ERROR,
        });
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (
        mountedRef.current &&
        requestSeqRef.current === seq &&
        !didNavigate
      ) {
        inFlightKeyRef.current = null;
        setOpeningTargetKey((prev) => (prev === targetKey ? null : prev));
      }
    }
  }

  const buttonClassName = [
    "inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    VARIANT_CLASSES[variant],
    isOpening ? "cursor-not-allowed opacity-60" : "cursor-pointer",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="flex max-w-full flex-col items-start gap-2">
      <button
        type="button"
        onClick={() => {
          void handleOpenConversation("trigger");
        }}
        disabled={!isHydrated || isOpening}
        aria-busy={isOpening || undefined}
        className={buttonClassName}
      >
        {isOpening ? "Opening..." : label}
      </button>

      {errorMessage ? (
        <div
          role="alert"
          className="flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-danger-border bg-danger-surface px-3 py-2 text-xs text-danger"
        >
          <span className="min-w-0 flex-1 break-words leading-relaxed">
            {errorMessage}
          </span>
          <button
            type="button"
            onClick={() => {
              void handleOpenConversation("retry");
            }}
            disabled={!isHydrated || isOpening}
            className={`inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg border border-danger-border bg-surface-elevated px-3 py-1.5 text-xs font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isOpening ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
          >
            {isOpening ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
