"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { extractZodFieldErrors } from "@/lib/api/auth";
import { isAbortError } from "@/lib/api/health";
import {
  MAX_REVIEW_COMMENT_LENGTH,
  MAX_REVIEW_RATING,
  MIN_REVIEW_COMMENT_LENGTH,
  MIN_REVIEW_RATING,
  createBookingReview,
  createBookingReviewInputSchema,
} from "@/lib/api/reviews";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { BookingStatus, ReviewItem } from "@/types/api";

export interface BookingReviewCardProps {
  apiBaseUrl: string;
  bookingId: string;
  bookingStatus: BookingStatus;
  initialReview: ReviewItem | null;
  onReviewSubmitted?: (review: ReviewItem) => void;
  onReviewConflict?: () => void;
}

interface SubmittedReviewOverride {
  baseBookingId: string;
  baseReview: ReviewItem | null;
  review: ReviewItem;
}

interface ReviewFieldErrors {
  rating?: string;
  comment?: string;
}

const STAR_OPTIONS: readonly number[] = [1, 2, 3, 4, 5];

const NETWORK_ERROR_MESSAGE =
  "Unable to submit your review to the local Mini-airbnb API. Check that the server is running and try again.";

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

function getTrimmedCodePointLength(value: string): number {
  return Array.from(value.trim()).length;
}

function formatStarLabel(star: number): string {
  return star === 1 ? "1 star" : `${star} stars`;
}

export function BookingReviewCard({
  apiBaseUrl,
  bookingId,
  bookingStatus,
  initialReview,
  onReviewSubmitted,
  onReviewConflict,
}: BookingReviewCardProps) {
  const router = useRouter();
  const isHydrated = useHydrated();

  const [submittedOverride, setSubmittedOverride] =
    useState<SubmittedReviewOverride | null>(null);
  const [selectedRating, setSelectedRating] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ReviewFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [publishedFocusCount, setPublishedFocusCount] = useState(0);

  // Ref lock prevents same-render double submissions; sequence number drops stale responses.
  const submitLockRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const submitSeqRef = useRef(0);
  const starButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const publishedSectionRef = useRef<HTMLElement | null>(null);

  const hasMatchingOverride =
    submittedOverride !== null &&
    submittedOverride.baseBookingId === bookingId &&
    submittedOverride.baseReview === initialReview;
  const review =
    initialReview ?? (hasMatchingOverride ? submittedOverride.review : null);

  useEffect(() => {
    return () => {
      submitSeqRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      submitLockRef.current = false;
    };
  }, [bookingId]);

  useEffect(() => {
    // Move focus explicitly when the review form unmounts after publishing.
    if (publishedFocusCount > 0) {
      publishedSectionRef.current?.focus();
    }
  }, [publishedFocusCount]);

  if (bookingStatus !== "completed") {
    return null;
  }

  const trimmedCommentLength = getTrimmedCodePointLength(comment);
  const isOverLimit = trimmedCommentLength > MAX_REVIEW_COMMENT_LENGTH;

  function handleSelectRating(star: number, focusButton = false): void {
    setSelectedRating(star);
    setFieldErrors((prev) =>
      prev.rating ? { ...prev, rating: undefined } : prev,
    );
    setSubmitError(null);
    if (focusButton) {
      starButtonRefs.current[star - 1]?.focus();
    }
  }

  function handleStarKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    star: number,
  ): void {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      const nextStar = star >= MAX_REVIEW_RATING ? MIN_REVIEW_RATING : star + 1;
      handleSelectRating(nextStar, true);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      const prevStar = star <= MIN_REVIEW_RATING ? MAX_REVIEW_RATING : star - 1;
      handleSelectRating(prevStar, true);
    }
  }

  async function submitReview(): Promise<void> {
    if (submitLockRef.current || review !== null) {
      return;
    }

    const nextFieldErrors: ReviewFieldErrors = {};
    if (selectedRating === null) {
      nextFieldErrors.rating = `Select a star rating between ${MIN_REVIEW_RATING} and ${MAX_REVIEW_RATING}.`;
    }

    const parsedInput = createBookingReviewInputSchema.safeParse({
      rating: selectedRating ?? MIN_REVIEW_RATING,
      comment,
    });

    if (!parsedInput.success) {
      const zodErrors = extractZodFieldErrors(parsedInput.error);
      if (zodErrors.comment) {
        nextFieldErrors.comment = zodErrors.comment;
      }
      if (selectedRating !== null && zodErrors.rating) {
        nextFieldErrors.rating = zodErrors.rating;
      }
    }

    if (
      selectedRating === null ||
      !parsedInput.success ||
      nextFieldErrors.rating ||
      nextFieldErrors.comment
    ) {
      setFieldErrors(nextFieldErrors);
      setSubmitError(null);
      return;
    }

    submitLockRef.current = true;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++submitSeqRef.current;

    setIsSubmitting(true);
    setFieldErrors({});
    setSubmitError(null);

    try {
      const result = await createBookingReview(bookingId, parsedInput.data, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (seq !== submitSeqRef.current) {
        return;
      }

      if (result.ok) {
        const createdReview = result.data.review;
        setSubmittedOverride({
          baseBookingId: bookingId,
          baseReview: initialReview,
          review: createdReview,
        });
        setComment("");
        setSelectedRating(null);
        setFieldErrors({});
        setSubmitError(null);
        setJustSubmitted(true);
        onReviewSubmitted?.(createdReview);
        setPublishedFocusCount((count) => count + 1);
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      if (result.kind === "api" && result.status === 400) {
        const apiFieldErrors: ReviewFieldErrors = {};
        if (result.fieldErrors.rating) {
          apiFieldErrors.rating = result.fieldErrors.rating;
        }
        if (result.fieldErrors.comment) {
          apiFieldErrors.comment = result.fieldErrors.comment;
        }
        setFieldErrors(apiFieldErrors);
      }

      if (result.kind === "api" && result.status === 409) {
        setSubmitError(result.message);
        // Re-sync booking state when another tab or device already reviewed or changed status.
        onReviewConflict?.();
        return;
      }

      setSubmitError(result.message);
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        seq === submitSeqRef.current
      ) {
        setSubmitError(NETWORK_ERROR_MESSAGE);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (seq === submitSeqRef.current) {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
    }
  }

  if (review !== null) {
    return (
      <section
        ref={publishedSectionRef}
        tabIndex={-1}
        aria-labelledby="booking-review-heading"
        className="space-y-4 rounded-2xl border border-border bg-surface-elevated p-5 shadow-2xs focus:outline-none sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">
              Stay Review
            </p>
            <h2
              id="booking-review-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Your review
            </h2>
          </div>

          <span className="inline-flex shrink-0 items-center rounded-full border border-success-border bg-success-surface px-3 py-1 text-xs font-semibold text-success">
            Reviewed
          </span>
        </div>

        {justSubmitted ? (
          <div
            role="status"
            className="rounded-xl border border-success-border bg-success-surface p-3.5 text-sm font-medium text-success"
          >
            Thank you! Your review has been published.
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span
            aria-label={`Rated ${review.rating} out of ${MAX_REVIEW_RATING} stars`}
            className="inline-flex items-center gap-1 font-semibold text-ink"
          >
            <span aria-hidden="true" className="tracking-tight text-accent">
              {"★".repeat(review.rating)}
              <span className="text-border">
                {"★".repeat(MAX_REVIEW_RATING - review.rating)}
              </span>
            </span>
            <span>
              {review.rating} / {MAX_REVIEW_RATING}
            </span>
          </span>
          <span className="text-xs text-ink-muted">
            Published {formatUtcReviewDate(review.created_at)}
          </span>
        </div>

        <p className="whitespace-pre-line break-words text-sm leading-relaxed text-ink">
          {review.comment}
        </p>

        {review.host_reply ? (
          <div className="space-y-1.5 rounded-xl border border-border border-l-4 border-l-accent bg-surface p-4">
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
        ) : null}
      </section>
    );
  }

  return (
    <section
      aria-labelledby="booking-review-heading"
      className="space-y-4 rounded-2xl border border-border bg-surface-elevated p-5 shadow-2xs sm:p-6"
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-accent">
          Completed Stay
        </p>
        <h2
          id="booking-review-heading"
          className="text-base font-semibold text-ink sm:text-lg"
        >
          Review your stay
        </h2>
        <p className="text-sm leading-relaxed text-ink-muted">
          Share an honest rating and public review to help future guests and
          give feedback to your host.
        </p>
      </div>

      {submitError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-border bg-danger-surface p-4 text-sm text-danger"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">Unable to submit review</p>
            <p className="leading-relaxed">{submitError}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              void submitReview();
            }}
            disabled={!isHydrated || isSubmitting}
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`}
          >
            {isSubmitting ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : null}

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submitReview();
        }}
        className="space-y-4"
      >
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              id="booking-review-rating-label"
              className="text-sm font-semibold text-ink"
            >
              Overall rating
            </span>
            <span className="text-xs font-medium text-ink-muted">
              {selectedRating !== null
                ? `${formatStarLabel(selectedRating)} selected`
                : "Select 1 to 5 stars"}
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="Star rating"
            aria-describedby={
              fieldErrors.rating ? "booking-review-rating-error" : undefined
            }
            className="flex flex-wrap items-center gap-2"
          >
            {STAR_OPTIONS.map((star, index) => {
              const isSelected = selectedRating === star;
              const isFilled =
                selectedRating !== null && star <= selectedRating;
              const isTabStop =
                selectedRating === null ? star === 1 : selectedRating === star;

              return (
                <button
                  key={star}
                  ref={(node) => {
                    starButtonRefs.current[index] = node;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={formatStarLabel(star)}
                  tabIndex={isTabStop ? 0 : -1}
                  disabled={!isHydrated || isSubmitting}
                  onClick={() => handleSelectRating(star)}
                  onKeyDown={(event) => handleStarKeyDown(event, star)}
                  className={
                    isSelected
                      ? `inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl border border-accent bg-accent px-3 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`
                      : isFilled
                        ? `inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl border border-accent bg-surface px-3 py-2 text-sm font-semibold text-accent transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`
                        : `inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`
                  }
                >
                  <span aria-hidden="true">★</span>
                  <span>{star}</span>
                </button>
              );
            })}
          </div>

          {fieldErrors.rating ? (
            <p
              id="booking-review-rating-error"
              role="alert"
              className="text-xs font-medium text-danger"
            >
              {fieldErrors.rating}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="booking-review-comment"
              className="text-sm font-semibold text-ink"
            >
              Public review
            </label>
            <span
              className={
                isOverLimit
                  ? "text-xs font-semibold text-danger"
                  : "text-xs text-ink-muted"
              }
            >
              {trimmedCommentLength} / {MAX_REVIEW_COMMENT_LENGTH}
            </span>
          </div>

          {/* Omit HTML maxLength so over-limit inline validation can be triggered and tested cleanly. */}
          <textarea
            id="booking-review-comment"
            name="comment"
            rows={4}
            value={comment}
            disabled={isSubmitting}
            onChange={(event) => {
              setComment(event.target.value);
              if (fieldErrors.comment) {
                setFieldErrors((prev) => ({ ...prev, comment: undefined }));
              }
              if (submitError) {
                setSubmitError(null);
              }
            }}
            placeholder="Describe cleanliness, check-in, location, and how your stay compared with the listing."
            aria-invalid={Boolean(fieldErrors.comment || isOverLimit)}
            aria-describedby={
              fieldErrors.comment
                ? "booking-review-comment-hint booking-review-comment-error"
                : "booking-review-comment-hint"
            }
            className="w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
          />

          <p
            id="booking-review-comment-hint"
            className="text-xs text-ink-muted"
          >
            Minimum {MIN_REVIEW_COMMENT_LENGTH} characters. Reviews are public
            and can only be submitted once per completed stay.
          </p>

          {fieldErrors.comment ? (
            <p
              id="booking-review-comment-error"
              role="alert"
              className="text-xs font-medium text-danger"
            >
              {fieldErrors.comment}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={!isHydrated || isSubmitting}
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`}
          >
            {isSubmitting ? "Submitting review..." : "Submit review"}
          </button>
        </div>
      </form>
    </section>
  );
}
