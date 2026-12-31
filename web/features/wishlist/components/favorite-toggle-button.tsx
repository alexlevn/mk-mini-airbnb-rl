"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FAVORITES_UPDATED_EVENT,
  addFavorite,
  dispatchFavoritesUpdated,
  removeFavorite,
  type FavoritesUpdatedEventDetail,
} from "@/lib/api/favorites";
import { isAbortError } from "@/lib/api/health";
import { useHydrated } from "@/lib/hooks/use-hydrated";

export interface FavoriteToggleButtonProps {
  apiBaseUrl: string;
  listingId: string;
  initialIsFavorited: boolean;
  isAuthenticated: boolean;
  variant?: "icon" | "pill";
  onToggleChange?: (nextIsFavorited: boolean) => void;
  className?: string;
}

interface FavoriteOverride {
  baseListingId: string;
  baseFavorited: boolean;
  isFavorited: boolean;
}

interface ToggleErrorState {
  listingId: string;
  message: string;
  targetFavorited: boolean;
}

const TOGGLE_NETWORK_ERROR_MESSAGE =
  "Unable to update wishlist. Check that the local server is running and try again.";

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-5 w-5 shrink-0"
    >
      <path d="M12 20.25c-4.97-3.4-8.25-6.64-8.25-10.45 0-2.66 2.02-4.8 4.55-4.8 1.54 0 2.95.77 3.7 1.98.75-1.21 2.16-1.98 3.7-1.98 2.53 0 4.55 2.14 4.55 4.8 0 3.81-3.28 7.05-8.25 10.45Z" />
    </svg>
  );
}

export function FavoriteToggleButton({
  apiBaseUrl,
  listingId,
  initialIsFavorited,
  isAuthenticated,
  variant = "icon",
  onToggleChange,
  className = "",
}: FavoriteToggleButtonProps) {
  const router = useRouter();
  const isHydrated = useHydrated();
  const [override, setOverride] = useState<FavoriteOverride | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toggleError, setToggleError] = useState<ToggleErrorState | null>(null);

  // Ref lock prevents same-render double clicks; sequence number drops superseded responses.
  const submitLockRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  const isFavorited =
    override !== null &&
    override.baseListingId === listingId &&
    override.baseFavorited === initialIsFavorited
      ? override.isFavorited
      : initialIsFavorited;

  const activeToggleError =
    toggleError !== null && toggleError.listingId === listingId
      ? toggleError
      : null;

  useEffect(() => {
    return () => {
      seqRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      submitLockRef.current = false;
    };
  }, []);

  useEffect(() => {
    function handleFavoritesUpdated(event: Event): void {
      const customEvent = event as CustomEvent<FavoritesUpdatedEventDetail>;
      const detail = customEvent.detail;
      if (
        !detail ||
        detail.listingId !== listingId ||
        typeof detail.isFavorited !== "boolean"
      ) {
        return;
      }

      setOverride({
        baseListingId: listingId,
        baseFavorited: initialIsFavorited,
        isFavorited: detail.isFavorited,
      });
      setToggleError(null);
    }

    window.addEventListener(FAVORITES_UPDATED_EVENT, handleFavoritesUpdated);
    return () => {
      window.removeEventListener(
        FAVORITES_UPDATED_EVENT,
        handleFavoritesUpdated,
      );
    };
  }, [initialIsFavorited, listingId]);

  async function executeToggle(targetFavorited: boolean): Promise<void> {
    if (submitLockRef.current) {
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    setToggleError(null);

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++seqRef.current;

    try {
      const result = targetFavorited
        ? await addFavorite(listingId, {
            baseUrl: apiBaseUrl,
            signal: controller.signal,
          })
        : await removeFavorite(listingId, {
            baseUrl: apiBaseUrl,
            signal: controller.signal,
          });

      if (seq !== seqRef.current) {
        return;
      }

      if (result.ok) {
        const nextValue = result.data.is_favorited;
        setOverride({
          baseListingId: listingId,
          baseFavorited: initialIsFavorited,
          isFavorited: nextValue,
        });
        setToggleError(null);
        onToggleChange?.(nextValue);
        dispatchFavoritesUpdated(listingId, nextValue);
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        setToggleError({
          listingId,
          message: "Your session expired. Sign in to save stays.",
          targetFavorited,
        });
        router.refresh();
        return;
      }

      setToggleError({
        listingId,
        message: result.message,
        targetFavorited,
      });
    } catch (error) {
      if (!isAbortError(error, controller.signal) && seq === seqRef.current) {
        setToggleError({
          listingId,
          message: TOGGLE_NETWORK_ERROR_MESSAGE,
          targetFavorited,
        });
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (seq === seqRef.current) {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
    }
  }

  if (!isAuthenticated) {
    const guestLinkClasses =
      variant === "pill"
        ? "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        : "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-border bg-surface-elevated/95 text-ink shadow-xs transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

    return (
      <Link
        href="/auth/login"
        aria-label="Sign in to save stay"
        className={`${guestLinkClasses} ${className}`.trim()}
      >
        <HeartIcon filled={false} />
        {variant === "pill" ? <span aria-hidden="true">Save</span> : null}
      </Link>
    );
  }

  const buttonClasses =
    variant === "pill"
      ? isFavorited
        ? "inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-accent/40 bg-surface-elevated px-4 py-2 text-sm font-semibold text-accent transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        : "inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      : isFavorited
        ? "inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-accent/40 bg-surface-elevated/95 text-accent shadow-xs transition-colors hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        : "inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-surface-elevated/95 text-ink shadow-xs transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  const wrapperClasses =
    variant === "pill"
      ? "inline-flex flex-col items-start gap-1.5 sm:items-end"
      : "inline-flex flex-col items-end gap-1.5";

  return (
    <div className={`${wrapperClasses} ${className}`.trim()}>
      <button
        type="button"
        aria-pressed={isFavorited}
        aria-label={
          isFavorited ? "Remove from wishlist" : "Save to wishlist"
        }
        aria-busy={isSubmitting || undefined}
        disabled={!isHydrated || isSubmitting}
        onClick={() => {
          void executeToggle(!isFavorited);
        }}
        className={`${buttonClasses} ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`.trim()}
      >
        <HeartIcon filled={isFavorited} />
        {variant === "pill" ? (
          <span aria-hidden="true">{isFavorited ? "Saved" : "Save"}</span>
        ) : null}
      </button>

      {activeToggleError ? (
        <div
          role="alert"
          className="flex max-w-64 items-center justify-between gap-2 rounded-xl border border-danger-border bg-danger-surface px-2.5 py-1.5 text-xs text-danger shadow-xs"
        >
          <span className="min-w-0 flex-1 break-words leading-snug">
            {activeToggleError.message}
          </span>
          <button
            type="button"
            disabled={!isHydrated || isSubmitting}
            onClick={() => {
              void executeToggle(activeToggleError.targetFavorited);
            }}
            className={`inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-danger-border bg-surface-elevated px-2.5 py-1 text-xs font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`}
          >
            Retry
          </button>
        </div>
      ) : null}
    </div>
  );
}
