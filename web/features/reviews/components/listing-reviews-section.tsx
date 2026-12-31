"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { UserAvatar } from "@/components/user-avatar";
import { extractZodFieldErrors } from "@/lib/api/auth";
import { isAbortError } from "@/lib/api/health";
import {
  MAX_HOST_REPLY_LENGTH,
  MAX_REVIEW_RATING,
  replyToReview,
  replyToReviewInputSchema,
} from "@/lib/api/reviews";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { ReviewItem } from "@/types/api";

export interface ListingReviewsSectionProps {
  apiBaseUrl: string;
  avgRating: number | null;
  reviewCount: number;
  reviews: ReviewItem[];
  canHostReply: boolean;
  onReviewUpdated?: (updatedReview: ReviewItem) => void;
  onReplyConflict?: () => void;
}

const NETWORK_ERROR_MESSAGE =
  "Unable to post your public reply to the local Mini-airbnb API. Check that the server is running and try again.";

const UTC_DISPLAY_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function formatUtcReviewDate(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp;
  }

  return UTC_DISPLAY_DATE_FORMATTER.format(parsed);
}

function formatPlural(count: number, singular: string, plural: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

function getTrimmedCodePointLength(value: string): number {
  return Array.from(value.trim()).length;
}

export function ListingReviewsSection({
  apiBaseUrl,
  avgRating,
  reviewCount,
  reviews,
  canHostReply,
  onReviewUpdated,
  onReplyConflict,
}: ListingReviewsSectionProps) {
  const router = useRouter();
  const isHydrated = useHydrated();

  const [openReplyIds, setOpenReplyIds] = useState<
    Readonly<Record<string, true>>
  >({});
  const [replyDrafts, setReplyDrafts] = useState<
    Readonly<Record<string, string>>
  >({});
  const [validationErrors, setValidationErrors] = useState<
    Readonly<Record<string, string>>
  >({});
  const [submitErrors, setSubmitErrors] = useState<
    Readonly<Record<string, string>>
  >({});
  const [submittingIds, setSubmittingIds] = useState<
    Readonly<Record<string, true>>
  >({});

  // Keyed ref locks and abort controllers isolate concurrent replies across review cards.
  const submitLocksRef = useRef<Set<string>>(new Set());
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const submitSeqRef = useRef<Map<string, number>>(new Map());
  const articleRefs = useRef<Map<string, HTMLElement>>(new Map());
  const replyTriggerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  useEffect(() => {
    const controllers = abortControllersRef.current;
    const locks = submitLocksRef.current;
    const seqs = submitSeqRef.current;
    return () => {
      for (const controller of controllers.values()) {
        controller.abort();
      }
      controllers.clear();
      locks.clear();
      seqs.clear();
    };
  }, []);

  function openReplyForm(reviewId: string): void {
    setOpenReplyIds((prev) =>
      prev[reviewId] ? prev : { ...prev, [reviewId]: true },
    );
    setSubmitErrors((prev) => {
      if (!(reviewId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[reviewId];
      return next;
    });
  }

  function closeReplyForm(reviewId: string): void {
    if (submitLocksRef.current.has(reviewId)) {
      return;
    }

    setOpenReplyIds((prev) => {
      if (!(reviewId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[reviewId];
      return next;
    });
    setValidationErrors((prev) => {
      if (!(reviewId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[reviewId];
      return next;
    });
    setSubmitErrors((prev) => {
      if (!(reviewId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[reviewId];
      return next;
    });

    requestAnimationFrame(() => {
      replyTriggerRefs.current.get(reviewId)?.focus();
    });
  }

  async function submitReply(reviewId: string): Promise<void> {
    if (submitLocksRef.current.has(reviewId)) {
      return;
    }

    const rawReply = replyDrafts[reviewId] ?? "";
    const parsedInput = replyToReviewInputSchema.safeParse({
      host_reply: rawReply,
    });

    if (!parsedInput.success) {
      const zodErrors = extractZodFieldErrors(parsedInput.error);
      const message =
        zodErrors.host_reply ??
        parsedInput.error.issues[0]?.message ??
        "Enter a valid public reply.";
      setValidationErrors((prev) => ({ ...prev, [reviewId]: message }));
      setSubmitErrors((prev) => {
        if (!(reviewId in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[reviewId];
        return next;
      });
      return;
    }

    submitLocksRef.current.add(reviewId);
    abortControllersRef.current.get(reviewId)?.abort();
    const controller = new AbortController();
    abortControllersRef.current.set(reviewId, controller);
    const nextSeq = (submitSeqRef.current.get(reviewId) ?? 0) + 1;
    submitSeqRef.current.set(reviewId, nextSeq);

    setSubmittingIds((prev) => ({ ...prev, [reviewId]: true }));
    setValidationErrors((prev) => {
      if (!(reviewId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[reviewId];
      return next;
    });
    setSubmitErrors((prev) => {
      if (!(reviewId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[reviewId];
      return next;
    });

    try {
      const result = await replyToReview(reviewId, parsedInput.data, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (submitSeqRef.current.get(reviewId) !== nextSeq) {
        return;
      }

      if (result.ok) {
        setOpenReplyIds((prev) => {
          if (!(reviewId in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[reviewId];
          return next;
        });
        setReplyDrafts((prev) => {
          if (!(reviewId in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[reviewId];
          return next;
        });
        onReviewUpdated?.(result.data.review);
        // Move focus explicitly to the review card when the reply form unmounts.
        requestAnimationFrame(() => {
          articleRefs.current.get(reviewId)?.focus();
        });
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      if (result.kind === "api" && result.status === 400) {
        const hostReplyFieldError = result.fieldErrors.host_reply;
        if (hostReplyFieldError) {
          setValidationErrors((prev) => ({
            ...prev,
            [reviewId]: hostReplyFieldError,
          }));
        }
      }

      if (result.kind === "api" && result.status === 409) {
        setSubmitErrors((prev) => ({ ...prev, [reviewId]: result.message }));
        // Re-sync listing reviews when another tab or device already posted the public reply.
        onReplyConflict?.();
        return;
      }

      setSubmitErrors((prev) => ({ ...prev, [reviewId]: result.message }));
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        submitSeqRef.current.get(reviewId) === nextSeq
      ) {
        setSubmitErrors((prev) => ({
          ...prev,
          [reviewId]: NETWORK_ERROR_MESSAGE,
        }));
      }
    } finally {
      if (abortControllersRef.current.get(reviewId) === controller) {
        abortControllersRef.current.delete(reviewId);
      }
      if (submitSeqRef.current.get(reviewId) === nextSeq) {
        submitLocksRef.current.delete(reviewId);
        setSubmittingIds((prev) => {
          if (!(reviewId in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[reviewId];
          return next;
        });
      }
    }
  }

  return (
    <section
      aria-labelledby="listing-reviews-heading"
      className="space-y-4 rounded-2xl border border-border bg-surface-elevated p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-4">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Guest Reviews
          </p>
          <h2
            id="listing-reviews-heading"
            className="text-base font-semibold text-ink sm:text-lg"
          >
            {avgRating !== null ? (
              <>
                <span aria-hidden="true" className="mr-1.5 text-accent">
                  ★
                </span>
                {avgRating.toFixed(1)} ·{" "}
                {formatPlural(reviewCount, "review", "reviews")}
              </>
            ) : (
              "New stay"
            )}
          </h2>
        </div>

        <p className="text-xs text-ink-muted">
          {avgRating !== null
            ? `Based on ${formatPlural(reviewCount, "completed stay", "completed stays")}`
            : "No guest reviews yet"}
        </p>
      </div>

      {reviews.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-surface p-4 text-sm leading-relaxed text-ink-muted">
          No guest reviews yet. Guests can leave a rating and review after
          completing a stay.
        </p>
      ) : (
        <ul className="space-y-4">
          {reviews.map((review) => {
            const isFormOpen = Boolean(openReplyIds[review.id]);
            const draft = replyDrafts[review.id] ?? "";
            const trimmedLength = getTrimmedCodePointLength(draft);
            const isOverLimit = trimmedLength > MAX_HOST_REPLY_LENGTH;
            const validationError = validationErrors[review.id] ?? null;
            const submitError = submitErrors[review.id] ?? null;
            const isSubmitting = Boolean(submittingIds[review.id]);
            const textareaId = `listing-review-reply-${review.id}`;
            const errorId = `listing-review-reply-error-${review.id}`;

            return (
              <li key={review.id} className="min-w-0">
                <article
                  ref={(node) => {
                    if (node) {
                      articleRefs.current.set(review.id, node);
                    } else {
                      articleRefs.current.delete(review.id);
                    }
                  }}
                  tabIndex={-1}
                  aria-label={`Review by ${review.guest.full_name}`}
                  className="space-y-3 rounded-xl border border-border bg-surface p-4 focus:outline-none"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <UserAvatar
                        fullName={review.guest.full_name}
                        avatarUrl={review.guest.avatar_url}
                        apiBaseUrl={apiBaseUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-ink">
                          {review.guest.full_name}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {formatUtcReviewDate(review.created_at)}
                        </p>
                      </div>
                    </div>

                    <span
                      aria-label={`Rated ${review.rating} out of ${MAX_REVIEW_RATING} stars`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-surface-elevated px-2.5 py-1 text-xs font-semibold text-ink"
                    >
                      <span aria-hidden="true" className="text-accent">
                        {"★".repeat(review.rating)}
                      </span>
                      <span>
                        {review.rating} / {MAX_REVIEW_RATING}
                      </span>
                    </span>
                  </div>

                  <p className="whitespace-pre-line break-words text-sm leading-relaxed text-ink">
                    {review.comment}
                  </p>

                  {review.host_reply ? (
                    <div className="space-y-1.5 rounded-xl border border-border border-l-4 border-l-accent bg-surface-elevated p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                          Host response
                        </p>
                        {review.host_replied_at ? (
                          <p className="text-xs text-ink-muted">
                            {formatUtcReviewDate(review.host_replied_at)}
                          </p>
                        ) : null}
                      </div>
                      <p className="whitespace-pre-line break-words text-sm leading-relaxed text-ink">
                        {review.host_reply}
                      </p>
                    </div>
                  ) : canHostReply ? (
                    <div className="border-t border-border pt-3">
                      {!isFormOpen ? (
                        <button
                          ref={(node) => {
                            if (node) {
                              replyTriggerRefs.current.set(review.id, node);
                            } else {
                              replyTriggerRefs.current.delete(review.id);
                            }
                          }}
                          type="button"
                          disabled={!isHydrated}
                          onClick={() => openReplyForm(review.id)}
                          className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          Reply to review
                        </button>
                      ) : (
                        <form
                          noValidate
                          onSubmit={(event) => {
                            event.preventDefault();
                            void submitReply(review.id);
                          }}
                          className="space-y-3"
                        >
                          {submitError ? (
                            <div
                              role="alert"
                              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-border bg-danger-surface p-3.5 text-xs text-danger"
                            >
                              <p className="min-w-0 flex-1 leading-relaxed">
                                {submitError}
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  void submitReply(review.id);
                                }}
                                disabled={!isHydrated || isSubmitting}
                                className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`}
                              >
                                {isSubmitting ? "Retrying..." : "Retry"}
                              </button>
                            </div>
                          ) : null}

                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label
                                htmlFor={textareaId}
                                className="text-xs font-semibold text-ink"
                              >
                                Reply to review
                              </label>
                              <span
                                className={
                                  isOverLimit
                                    ? "text-xs font-semibold text-danger"
                                    : "text-xs text-ink-muted"
                                }
                              >
                                {trimmedLength} / {MAX_HOST_REPLY_LENGTH}
                              </span>
                            </div>

                            {/* Omit HTML maxLength so over-limit inline validation can be verified cleanly. */}
                            <textarea
                              id={textareaId}
                              name="host_reply"
                              rows={3}
                              value={draft}
                              disabled={isSubmitting}
                              onChange={(event) => {
                                const nextValue = event.target.value;
                                setReplyDrafts((prev) => ({
                                  ...prev,
                                  [review.id]: nextValue,
                                }));
                                if (validationErrors[review.id]) {
                                  setValidationErrors((prev) => {
                                    const next = { ...prev };
                                    delete next[review.id];
                                    return next;
                                  });
                                }
                                if (submitErrors[review.id]) {
                                  setSubmitErrors((prev) => {
                                    const next = { ...prev };
                                    delete next[review.id];
                                    return next;
                                  });
                                }
                              }}
                              placeholder="Write a public response to this guest review."
                              aria-invalid={Boolean(
                                validationError || isOverLimit,
                              )}
                              aria-describedby={
                                validationError ? errorId : undefined
                              }
                              className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                            />

                            {validationError ? (
                              <p
                                id={errorId}
                                role="alert"
                                className="text-xs font-medium text-danger"
                              >
                                {validationError}
                              </p>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="submit"
                              disabled={!isHydrated || isSubmitting}
                              className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`}
                            >
                              {isSubmitting
                                ? "Posting reply..."
                                : "Post public reply"}
                            </button>
                            <button
                              type="button"
                              disabled={!isHydrated || isSubmitting}
                              onClick={() => closeReplyForm(review.id)}
                              className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  ) : null}
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
