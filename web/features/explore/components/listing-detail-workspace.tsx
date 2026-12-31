"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { MessageActionButton } from "@/features/inbox";
import { ListingReviewsSection } from "@/features/reviews";
import { FavoriteToggleButton } from "@/features/wishlist";
import { extractZodFieldErrors } from "@/lib/api/auth";
import {
  MAX_GUEST_NOTE_LENGTH,
  createBookingInputSchema,
  createBookingRequest,
  extractUnavailableDates,
} from "@/lib/api/bookings";
import { CALENDAR_WEEKDAY_LABELS } from "@/lib/api/calendar";
import { isAbortError } from "@/lib/api/health";
import {
  AMENITY_LABELS,
  CANCELLATION_POLICY_LABELS,
  PROPERTY_TYPE_LABELS,
  resolveListingPhotoSrc,
} from "@/lib/api/listings";
import {
  CANCELLATION_POLICY_DESCRIPTIONS,
  MAX_SEARCH_GUESTS,
  MAX_STAY_NIGHTS,
  buildPublicCalendarMonthGrid,
  calculateStayNights,
  fetchListingQuote,
  fetchPublicListingDetail,
  formatCalendarMonthHeading,
  isValidIsoDate,
  shiftCalendarMonth,
} from "@/lib/api/search";
import { formatIsoDate, formatNightlyRate, formatUsdCents } from "@/lib/format";
import type {
  AuthUser,
  ListingQuote,
  PublicListingCalendarMonth,
  PublicListingDetail,
  ReviewItem,
} from "@/types/api";

interface ListingDetailWorkspaceProps {
  apiBaseUrl: string;
  listing: PublicListingDetail;
  initialCalendar: PublicListingCalendarMonth;
  initialReviews?: ReviewItem[];
  initialCheckIn: string;
  initialCheckOut: string;
  initialGuests: number;
  initialQuote: ListingQuote | null;
  initialQuoteError: string | null;
  currentUser?: AuthUser | null;
}

interface ReviewsOverride {
  baseListingId: string;
  baseReviews: ReviewItem[];
  baseAvgRating: number | null;
  baseReviewCount: number;
  reviews: ReviewItem[];
  avgRating: number | null;
  reviewCount: number;
}

interface BookingSubmitErrorState {
  message: string;
  isNetwork: boolean;
  isUnauthorized: boolean;
  unavailableDates: string[];
}

interface CalendarOverride {
  baseCalendar: PublicListingCalendarMonth;
  calendar: PublicListingCalendarMonth;
  requestedMonth: string;
  error: string | null;
}

interface QuoteDraft {
  checkIn: string;
  checkOut: string;
  guests: string;
}

interface QuoteDraftOverride {
  baseKey: string;
  draft: QuoteDraft;
}

interface QuoteResultOverride {
  baseKey: string;
  baseQuote: ListingQuote | null;
  baseError: string | null;
  quote: ListingQuote | null;
  error: string | null;
}

interface QuoteValidationErrors {
  dates?: string;
  guests?: string;
}

const STRICT_INT_RE = /^\d+$/;

const CALENDAR_ERROR_MESSAGE =
  "Unable to load monthly availability. Check that the local server is running and try again.";

const QUOTE_ERROR_MESSAGE =
  "Unable to calculate the stay price. Check that the local server is running and try again.";

const BOOKING_SUBMIT_ERROR_MESSAGE =
  "Unable to send your booking request. Check that the local server is running and try again.";

function safeFormatIsoDate(isoDate: string): string {
  try {
    return formatIsoDate(isoDate);
  } catch {
    return isoDate;
  }
}

function formatPlural(count: number, singular: string, plural: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

function formatBathrooms(bathrooms: number): string {
  return bathrooms === 1 ? "1 bath" : `${bathrooms} baths`;
}

function validateQuoteDraft(draft: QuoteDraft): {
  params: { check_in: string; check_out: string; guests: number } | null;
  errors: QuoteValidationErrors;
} {
  const errors: QuoteValidationErrors = {};
  const checkIn = draft.checkIn.trim();
  const checkOut = draft.checkOut.trim();
  const guestsRaw = draft.guests.trim();

  let validDates = false;
  if (!checkIn || !checkOut) {
    errors.dates = "Select both check-in and check-out dates.";
  } else if (!isValidIsoDate(checkIn) || !isValidIsoDate(checkOut)) {
    errors.dates = "Enter valid check-in and check-out dates.";
  } else {
    const nights = calculateStayNights(checkIn, checkOut);
    if (nights === null) {
      errors.dates = "Check-out date must be after check-in date.";
    } else if (nights > MAX_STAY_NIGHTS) {
      errors.dates = `Stay length cannot exceed ${MAX_STAY_NIGHTS} nights.`;
    } else {
      validDates = true;
    }
  }

  let validGuests: number | null = null;
  if (!STRICT_INT_RE.test(guestsRaw)) {
    errors.guests = `Guests must be a whole number between 1 and ${MAX_SEARCH_GUESTS}.`;
  } else {
    const parsed = Number.parseInt(guestsRaw, 10);
    if (
      !Number.isSafeInteger(parsed) ||
      parsed < 1 ||
      parsed > MAX_SEARCH_GUESTS
    ) {
      errors.guests = `Guests must be a whole number between 1 and ${MAX_SEARCH_GUESTS}.`;
    } else {
      validGuests = parsed;
    }
  }

  if (!validDates || validGuests === null) {
    return { params: null, errors };
  }

  return {
    params: {
      check_in: checkIn,
      check_out: checkOut,
      guests: validGuests,
    },
    errors: {},
  };
}

const EMPTY_REVIEWS: ReviewItem[] = [];

export function ListingDetailWorkspace({
  apiBaseUrl,
  listing,
  initialCalendar,
  initialReviews = EMPTY_REVIEWS,
  initialCheckIn,
  initialCheckOut,
  initialGuests,
  initialQuote,
  initialQuoteError,
  currentUser = null,
}: ListingDetailWorkspaceProps) {
  const router = useRouter();
  const sortedPhotos = useMemo(
    () =>
      [...listing.photos].sort(
        (left, right) => left.sort_order - right.sort_order,
      ),
    [listing.photos],
  );

  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [failedImageUrls, setFailedImageUrls] = useState<
    Readonly<Record<string, true>>
  >({});

  const activePhotoIndex = useMemo(() => {
    if (sortedPhotos.length === 0) {
      return -1;
    }
    if (selectedPhotoId) {
      const idx = sortedPhotos.findIndex(
        (photo) => photo.id === selectedPhotoId,
      );
      if (idx >= 0) {
        return idx;
      }
    }
    return 0;
  }, [selectedPhotoId, sortedPhotos]);

  const activePhoto =
    activePhotoIndex >= 0 ? (sortedPhotos[activePhotoIndex] ?? null) : null;
  const activePhotoSrc = resolveListingPhotoSrc(activePhoto?.url, apiBaseUrl);
  const showActivePhoto =
    activePhotoSrc !== null && !failedImageUrls[activePhotoSrc];

  // Calendar state derived from server prop unless navigated client-side.
  const [calendarOverride, setCalendarOverride] =
    useState<CalendarOverride | null>(null);
  const [reviewsOverride, setReviewsOverride] =
    useState<ReviewsOverride | null>(null);
  const [isLoadingCalendar, setIsLoadingCalendar] = useState(false);

  const hasMatchingCalendar =
    calendarOverride !== null &&
    calendarOverride.baseCalendar === initialCalendar;
  const calendar = hasMatchingCalendar
    ? calendarOverride.calendar
    : initialCalendar;
  const displayedMonth = hasMatchingCalendar
    ? calendarOverride.requestedMonth
    : initialCalendar.month;
  const calendarError = hasMatchingCalendar ? calendarOverride.error : null;

  const hasMatchingReviews =
    reviewsOverride !== null &&
    reviewsOverride.baseListingId === listing.id &&
    reviewsOverride.baseReviews === initialReviews &&
    reviewsOverride.baseAvgRating === listing.avg_rating &&
    reviewsOverride.baseReviewCount === listing.review_count;
  const reviews = hasMatchingReviews ? reviewsOverride.reviews : initialReviews;
  const avgRating = hasMatchingReviews
    ? reviewsOverride.avgRating
    : listing.avg_rating;
  const reviewCount = hasMatchingReviews
    ? reviewsOverride.reviewCount
    : listing.review_count;

  const calendarAbortRef = useRef<AbortController | null>(null);
  const calendarSeqRef = useRef(0);
  const calendarRetryLockRef = useRef(false);

  // Quote state derived from initial URL params unless edited client-side.
  const quoteBaseKey = `${listing.id}|${initialCheckIn}|${initialCheckOut}|${initialGuests}`;
  const [quoteDraftOverride, setQuoteDraftOverride] =
    useState<QuoteDraftOverride | null>(null);
  const [quoteResultOverride, setQuoteResultOverride] =
    useState<QuoteResultOverride | null>(null);
  const [quoteValidationErrors, setQuoteValidationErrors] =
    useState<QuoteValidationErrors>({});
  const [isCalculatingQuote, setIsCalculatingQuote] = useState(false);

  const hasMatchingDraft =
    quoteDraftOverride !== null && quoteDraftOverride.baseKey === quoteBaseKey;
  const quoteDraft: QuoteDraft = hasMatchingDraft
    ? quoteDraftOverride.draft
    : {
        checkIn: initialCheckIn,
        checkOut: initialCheckOut,
        guests: String(initialGuests),
      };

  const hasMatchingQuoteResult =
    quoteResultOverride !== null &&
    quoteResultOverride.baseKey === quoteBaseKey &&
    quoteResultOverride.baseQuote === initialQuote &&
    quoteResultOverride.baseError === initialQuoteError;
  const quote = hasMatchingQuoteResult
    ? quoteResultOverride.quote
    : initialQuote;
  const quoteError = hasMatchingQuoteResult
    ? quoteResultOverride.error
    : initialQuoteError;

  const quoteAbortRef = useRef<AbortController | null>(null);
  const quoteSeqRef = useRef(0);
  const quoteRetryLockRef = useRef(false);
  const inFlightQuoteKeyRef = useRef<string | null>(null);

  const [guestNote, setGuestNote] = useState("");
  const [guestNoteError, setGuestNoteError] = useState<string | null>(null);
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);
  const [bookingSubmitError, setBookingSubmitError] =
    useState<BookingSubmitErrorState | null>(null);

  const bookingAbortRef = useRef<AbortController | null>(null);
  const bookingSeqRef = useRef(0);
  const bookingSubmitLockRef = useRef(false);

  useEffect(() => {
    return () => {
      calendarAbortRef.current?.abort();
      quoteAbortRef.current?.abort();
      bookingAbortRef.current?.abort();
    };
  }, []);

  const calendarGrid = useMemo(
    () =>
      buildPublicCalendarMonthGrid(calendar.month, calendar.unavailable_dates),
    [calendar.month, calendar.unavailable_dates],
  );

  async function loadCalendarMonth(
    targetMonth: string,
    isRetry = false,
  ): Promise<void> {
    calendarAbortRef.current?.abort();
    const controller = new AbortController();
    calendarAbortRef.current = controller;
    const seq = ++calendarSeqRef.current;
    calendarRetryLockRef.current = isRetry;

    setIsLoadingCalendar(true);
    setCalendarOverride((prev) => {
      const currentCalendar =
        prev && prev.baseCalendar === initialCalendar
          ? prev.calendar
          : initialCalendar;
      return {
        baseCalendar: initialCalendar,
        calendar: currentCalendar,
        requestedMonth: targetMonth,
        error: null,
      };
    });

    try {
      const result = await fetchPublicListingDetail(listing.id, targetMonth, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (seq !== calendarSeqRef.current) {
        return;
      }

      if (result.ok) {
        setCalendarOverride({
          baseCalendar: initialCalendar,
          calendar: result.data.calendar,
          requestedMonth: result.data.calendar.month,
          error: null,
        });
        setReviewsOverride((prev) => {
          // Preserve any one-time host reply posted while an earlier calendar request was in flight.
          const existingReplies = new Map<string, ReviewItem>();
          if (
            prev !== null &&
            prev.baseListingId === listing.id &&
            prev.baseReviews === initialReviews
          ) {
            for (const item of prev.reviews) {
              if (item.host_reply !== null) {
                existingReplies.set(item.id, item);
              }
            }
          }
          const mergedReviews = result.data.reviews.map((item) =>
            item.host_reply === null
              ? (existingReplies.get(item.id) ?? item)
              : item,
          );
          return {
            baseListingId: listing.id,
            baseReviews: initialReviews,
            baseAvgRating: listing.avg_rating,
            baseReviewCount: listing.review_count,
            reviews: mergedReviews,
            avgRating: result.data.listing.avg_rating,
            reviewCount: result.data.listing.review_count,
          };
        });
        return;
      }

      setCalendarOverride((prev) => {
        const currentCalendar =
          prev && prev.baseCalendar === initialCalendar
            ? prev.calendar
            : initialCalendar;
        return {
          baseCalendar: initialCalendar,
          calendar: currentCalendar,
          requestedMonth: targetMonth,
          error: result.message,
        };
      });
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        seq === calendarSeqRef.current
      ) {
        setCalendarOverride((prev) => {
          const currentCalendar =
            prev && prev.baseCalendar === initialCalendar
              ? prev.calendar
              : initialCalendar;
          return {
            baseCalendar: initialCalendar,
            calendar: currentCalendar,
            requestedMonth: targetMonth,
            error: CALENDAR_ERROR_MESSAGE,
          };
        });
      }
    } finally {
      if (calendarAbortRef.current === controller) {
        calendarAbortRef.current = null;
      }
      if (seq === calendarSeqRef.current) {
        calendarRetryLockRef.current = false;
        setIsLoadingCalendar(false);
      }
    }
  }

  function handleShiftMonth(deltaMonths: number): void {
    try {
      const nextMonth = shiftCalendarMonth(displayedMonth, deltaMonths);
      void loadCalendarMonth(nextMonth);
    } catch {
      // Ignore shifts outside supported calendar year boundaries.
    }
  }

  function handleRetryCalendar(): void {
    if (calendarRetryLockRef.current) {
      return;
    }
    void loadCalendarMonth(displayedMonth, true);
  }

  function handleReviewUpdated(updatedReview: ReviewItem): void {
    setReviewsOverride((prev) => {
      const hasPrev =
        prev !== null &&
        prev.baseListingId === listing.id &&
        prev.baseReviews === initialReviews &&
        prev.baseAvgRating === listing.avg_rating &&
        prev.baseReviewCount === listing.review_count;
      const currentReviews = hasPrev ? prev.reviews : initialReviews;
      const currentAvgRating = hasPrev ? prev.avgRating : listing.avg_rating;
      const currentReviewCount = hasPrev
        ? prev.reviewCount
        : listing.review_count;

      return {
        baseListingId: listing.id,
        baseReviews: initialReviews,
        baseAvgRating: listing.avg_rating,
        baseReviewCount: listing.review_count,
        reviews: currentReviews.map((review) =>
          review.id === updatedReview.id ? updatedReview : review,
        ),
        avgRating: currentAvgRating,
        reviewCount: currentReviewCount,
      };
    });
  }

  async function requestQuote(
    params: { check_in: string; check_out: string; guests: number },
    isRetry = false,
  ): Promise<void> {
    quoteAbortRef.current?.abort();
    const controller = new AbortController();
    quoteAbortRef.current = controller;
    const seq = ++quoteSeqRef.current;
    quoteRetryLockRef.current = isRetry;
    inFlightQuoteKeyRef.current = `${params.check_in}|${params.check_out}|${params.guests}`;

    setIsCalculatingQuote(true);

    try {
      const result = await fetchListingQuote(listing.id, params, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (seq !== quoteSeqRef.current) {
        return;
      }

      if (result.ok) {
        setQuoteResultOverride({
          baseKey: quoteBaseKey,
          baseQuote: initialQuote,
          baseError: initialQuoteError,
          quote: result.data.quote,
          error: null,
        });
        return;
      }

      setQuoteResultOverride({
        baseKey: quoteBaseKey,
        baseQuote: initialQuote,
        baseError: initialQuoteError,
        quote: null,
        error: result.message,
      });
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        seq === quoteSeqRef.current
      ) {
        setQuoteResultOverride({
          baseKey: quoteBaseKey,
          baseQuote: initialQuote,
          baseError: initialQuoteError,
          quote: null,
          error: QUOTE_ERROR_MESSAGE,
        });
      }
    } finally {
      if (quoteAbortRef.current === controller) {
        quoteAbortRef.current = null;
      }
      if (seq === quoteSeqRef.current) {
        quoteRetryLockRef.current = false;
        inFlightQuoteKeyRef.current = null;
        setIsCalculatingQuote(false);
      }
    }
  }

  function handleQuoteFieldChange(nextDraft: QuoteDraft): void {
    setBookingSubmitError(null);
    setQuoteDraftOverride({
      baseKey: quoteBaseKey,
      draft: nextDraft,
    });

    const { params } = validateQuoteDraft(nextDraft);
    if (params) {
      setQuoteValidationErrors({});
      void requestQuote(params);
      return;
    }

    // Abort in-flight calculation and clear stale quote while inputs are incomplete/invalid.
    quoteAbortRef.current?.abort();
    quoteSeqRef.current += 1;
    inFlightQuoteKeyRef.current = null;
    setIsCalculatingQuote(false);
    setQuoteResultOverride({
      baseKey: quoteBaseKey,
      baseQuote: initialQuote,
      baseError: initialQuoteError,
      quote: null,
      error: null,
    });
  }

  function handleQuoteSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setBookingSubmitError(null);
    const { params, errors } = validateQuoteDraft(quoteDraft);
    setQuoteValidationErrors(errors);
    if (!params) {
      quoteAbortRef.current?.abort();
      quoteSeqRef.current += 1;
      inFlightQuoteKeyRef.current = null;
      setIsCalculatingQuote(false);
      setQuoteResultOverride({
        baseKey: quoteBaseKey,
        baseQuote: initialQuote,
        baseError: initialQuoteError,
        quote: null,
        error: null,
      });
      return;
    }

    const requestKey = `${params.check_in}|${params.check_out}|${params.guests}`;
    if (inFlightQuoteKeyRef.current === requestKey) {
      return;
    }

    void requestQuote(params);
  }

  function handleRetryQuote(): void {
    if (quoteRetryLockRef.current) {
      return;
    }

    setBookingSubmitError(null);
    const { params, errors } = validateQuoteDraft(quoteDraft);
    setQuoteValidationErrors(errors);
    if (!params) {
      return;
    }

    void requestQuote(params, true);
  }

  async function submitBookingRequest(): Promise<void> {
    if (
      bookingSubmitLockRef.current ||
      currentUser === null ||
      currentUser.id === listing.host.id
    ) {
      return;
    }

    const { params, errors } = validateQuoteDraft(quoteDraft);
    setQuoteValidationErrors(errors);
    if (!params) {
      return;
    }

    const parsedInput = createBookingInputSchema.safeParse({
      listing_id: listing.id,
      check_in: params.check_in,
      check_out: params.check_out,
      guests_count: params.guests,
      guest_note: guestNote,
    });

    if (!parsedInput.success) {
      const fieldErrors = extractZodFieldErrors(parsedInput.error);
      if (fieldErrors.guest_note) {
        setGuestNoteError(fieldErrors.guest_note);
      }
      if (fieldErrors.check_in || fieldErrors.check_out) {
        setQuoteValidationErrors((prev) => ({
          ...prev,
          dates: fieldErrors.check_out ?? fieldErrors.check_in,
        }));
      }
      if (fieldErrors.guests_count) {
        setQuoteValidationErrors((prev) => ({
          ...prev,
          guests: fieldErrors.guests_count,
        }));
      }
      return;
    }

    bookingSubmitLockRef.current = true;
    bookingAbortRef.current?.abort();
    const controller = new AbortController();
    bookingAbortRef.current = controller;
    const seq = ++bookingSeqRef.current;

    setIsSubmittingBooking(true);
    setGuestNoteError(null);
    setBookingSubmitError(null);

    let didNavigate = false;
    try {
      const result = await createBookingRequest(parsedInput.data, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (seq !== bookingSeqRef.current) {
        return;
      }

      if (result.ok) {
        didNavigate = true;
        router.push(`/trips/${result.data.booking.id}?created=1`);
        return;
      }

      if (result.kind === "network") {
        setBookingSubmitError({
          message: result.message,
          isNetwork: true,
          isUnauthorized: false,
          unavailableDates: [],
        });
        return;
      }

      if (result.fieldErrors.guest_note) {
        setGuestNoteError(result.fieldErrors.guest_note);
      }

      const unavailableDates =
        result.status === 409 && result.code === "BOOKING_DATES_UNAVAILABLE"
          ? extractUnavailableDates(result.details)
          : [];

      setBookingSubmitError({
        message: result.message,
        isNetwork: false,
        isUnauthorized: result.status === 401,
        unavailableDates,
      });
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        seq === bookingSeqRef.current
      ) {
        setBookingSubmitError({
          message: BOOKING_SUBMIT_ERROR_MESSAGE,
          isNetwork: true,
          isUnauthorized: false,
          unavailableDates: [],
        });
      }
    } finally {
      if (bookingAbortRef.current === controller) {
        bookingAbortRef.current = null;
      }
      if (seq === bookingSeqRef.current && !didNavigate) {
        bookingSubmitLockRef.current = false;
        setIsSubmittingBooking(false);
      }
    }
  }

  const parsedQuoteDraft = validateQuoteDraft(quoteDraft);
  const hasValidBookingInputs = parsedQuoteDraft.params !== null;
  const noteOverLimit = guestNote.trim().length > MAX_GUEST_NOTE_LENGTH;
  const displayedGuestNoteError = noteOverLimit
    ? `Message for host must be at most ${MAX_GUEST_NOTE_LENGTH} characters.`
    : guestNoteError;
  const isBookingDisabled =
    isSubmittingBooking ||
    isCalculatingQuote ||
    !hasValidBookingInputs ||
    (quote !== null && !quote.available);
  const isCurrentUserHost =
    currentUser !== null && currentUser.id === listing.host.id;

  const displayedMonthHeading = useMemo(() => {
    try {
      return formatCalendarMonthHeading(displayedMonth);
    } catch {
      return displayedMonth;
    }
  }, [displayedMonth]);

  const loadedCalendarMonthHeading = useMemo(() => {
    try {
      return formatCalendarMonthHeading(calendar.month);
    } catch {
      return calendar.month;
    }
  }, [calendar.month]);

  const showCalendarGrid =
    calendarError === null || calendar.month === displayedMonth;

  return (
    <article className="space-y-6">
      <div className="space-y-3">
        <div>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Back to Explore
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full border border-border bg-surface-elevated px-3 py-1 text-xs font-semibold text-ink">
            {PROPERTY_TYPE_LABELS[listing.property_type]}
          </span>
          <span className="inline-flex items-center rounded-full border border-border bg-surface-elevated px-3 py-1 text-xs font-semibold text-ink">
            {avgRating !== null ? (
              <>
                <span aria-hidden="true" className="mr-1 text-accent">
                  ★
                </span>
                {avgRating.toFixed(1)} (
                {formatPlural(reviewCount, "review", "reviews")})
              </>
            ) : (
              "New stay"
            )}
          </span>
          {listing.min_nights > 1 ? (
            <span className="inline-flex items-center rounded-full border border-warning-border bg-warning-surface px-3 py-1 text-xs font-semibold text-warning">
              Min {formatPlural(listing.min_nights, "night", "nights")}
            </span>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1.5">
              <h1 className="break-words text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                {listing.title}
              </h1>
              <p className="break-words text-sm font-medium text-ink-muted sm:text-base">
                {listing.neighborhood}, {listing.city}
              </p>
            </div>
            <div className="shrink-0">
              <FavoriteToggleButton
                apiBaseUrl={apiBaseUrl}
                listingId={listing.id}
                initialIsFavorited={listing.is_favorited}
                isAuthenticated={currentUser !== null}
                variant="pill"
              />
            </div>
          </div>
          {listing.full_address ? (
            <section
              aria-labelledby="listing-address-heading"
              className="mt-3 space-y-3 rounded-2xl border border-success-border bg-success-surface p-4 sm:p-5"
            >
              <h2
                id="listing-address-heading"
                className="text-sm font-semibold text-success"
              >
                Address &amp; check-in details
              </h2>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="min-w-0 space-y-1">
                  <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    Exact street address
                  </dt>
                  <dd className="break-words font-semibold text-ink">
                    {listing.full_address}
                  </dd>
                </div>
                {listing.check_in_instructions?.trim() ? (
                  <div className="min-w-0 space-y-1">
                    <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Check-in instructions
                    </dt>
                    <dd className="whitespace-pre-line break-words leading-relaxed text-ink">
                      {listing.check_in_instructions}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </section>
          ) : (
            <p className="text-xs leading-relaxed text-ink-muted">
              Exact street address and check-in instructions are shared after a
              booking is confirmed.
            </p>
          )}
        </div>
      </div>

      {/* Photo gallery ordered by sort_order */}
      <section aria-label="Listing photo gallery" className="space-y-3">
        <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-border bg-surface-subtle sm:max-h-104">
          {showActivePhoto ? (
            <Image
              src={activePhotoSrc}
              alt={`${listing.title} — photo ${activePhotoIndex + 1} of ${sortedPhotos.length}`}
              width={960}
              height={600}
              unoptimized
              className="h-full w-full object-cover"
              onError={() => {
                setFailedImageUrls((prev) =>
                  prev[activePhotoSrc]
                    ? prev
                    : { ...prev, [activePhotoSrc]: true },
                );
              }}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center px-4 text-center">
              <span className="text-sm font-semibold text-ink-muted">
                Photo unavailable
              </span>
            </div>
          )}

          {sortedPhotos.length > 0 ? (
            <span className="absolute bottom-3 right-3 rounded-full border border-border bg-surface-elevated/95 px-3 py-1 text-xs font-semibold text-ink">
              {activePhotoIndex + 1} / {sortedPhotos.length}
            </span>
          ) : null}
        </div>

        {sortedPhotos.length > 1 ? (
          <div
            role="group"
            aria-label="Choose listing photo"
            className="flex flex-wrap gap-2.5"
          >
            {sortedPhotos.map((photo, index) => {
              const thumbSrc = resolveListingPhotoSrc(photo.url, apiBaseUrl);
              const showThumb =
                thumbSrc !== null && !failedImageUrls[thumbSrc];
              const isSelected = index === activePhotoIndex;

              return (
                <button
                  key={photo.id}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`View photo ${index + 1} of ${sortedPhotos.length}`}
                  onClick={() => setSelectedPhotoId(photo.id)}
                  className={
                    isSelected
                      ? "relative h-16 min-h-11 w-22 shrink-0 cursor-pointer overflow-hidden rounded-xl border-2 border-accent bg-surface-subtle ring-2 ring-accent/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      : "relative h-16 min-h-11 w-22 shrink-0 cursor-pointer overflow-hidden rounded-xl border border-border bg-surface-subtle opacity-85 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  }
                >
                  {showThumb ? (
                    <Image
                      src={thumbSrc}
                      alt={`${listing.title} thumbnail ${index + 1}`}
                      width={176}
                      height={128}
                      unoptimized
                      className="h-full w-full object-cover"
                      onError={() => {
                        setFailedImageUrls((prev) =>
                          prev[thumbSrc] ? prev : { ...prev, [thumbSrc]: true },
                        );
                      }}
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center px-1 text-center text-xs font-medium text-ink-muted">
                      Photo {index + 1}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : null}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Main details and monthly availability */}
        <div className="min-w-0 space-y-6 lg:col-span-7">
          {/* Host summary & stay capacity */}
          <section
            aria-labelledby="host-and-specs-heading"
            className="space-y-4 rounded-2xl border border-border bg-surface-elevated p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3.5">
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <UserAvatar
                  fullName={listing.host.full_name}
                  avatarUrl={listing.host.avatar_url}
                  apiBaseUrl={apiBaseUrl}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                    Host
                  </p>
                  <h2
                    id="host-and-specs-heading"
                    className="break-words text-base font-semibold text-ink sm:text-lg"
                  >
                    Hosted by {listing.host.full_name}
                  </h2>
                </div>
              </div>

              {currentUser === null ? (
                <Link
                  href="/auth/login"
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Message Host
                </Link>
              ) : !isCurrentUserHost ? (
                <MessageActionButton
                  apiBaseUrl={apiBaseUrl}
                  label="Message Host"
                  input={{ listing_id: listing.id }}
                  variant="secondary"
                />
              ) : null}
            </div>

            <dl className="grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-3">
              <div className="min-w-0 rounded-xl border border-border bg-surface p-3">
                <dt className="text-xs font-medium text-ink-muted">Guests</dt>
                <dd className="mt-0.5 text-sm font-semibold text-ink">
                  Up to {formatPlural(listing.max_guests, "guest", "guests")}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl border border-border bg-surface p-3">
                <dt className="text-xs font-medium text-ink-muted">Bedrooms</dt>
                <dd className="mt-0.5 text-sm font-semibold text-ink">
                  {formatPlural(listing.bedrooms, "bedroom", "bedrooms")}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl border border-border bg-surface p-3">
                <dt className="text-xs font-medium text-ink-muted">Beds</dt>
                <dd className="mt-0.5 text-sm font-semibold text-ink">
                  {formatPlural(listing.beds, "bed", "beds")}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl border border-border bg-surface p-3">
                <dt className="text-xs font-medium text-ink-muted">
                  Bathrooms
                </dt>
                <dd className="mt-0.5 text-sm font-semibold text-ink">
                  {formatBathrooms(listing.bathrooms)}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl border border-border bg-surface p-3">
                <dt className="text-xs font-medium text-ink-muted">
                  Minimum stay
                </dt>
                <dd className="mt-0.5 text-sm font-semibold text-ink">
                  {formatPlural(listing.min_nights, "night", "nights")}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl border border-border bg-surface p-3">
                <dt className="text-xs font-medium text-ink-muted">
                  Cleaning fee
                </dt>
                <dd className="mt-0.5 text-sm font-semibold text-ink">
                  {formatUsdCents(listing.cleaning_fee_cents)}
                </dd>
              </div>
            </dl>
          </section>

          {/* Description */}
          <section
            aria-labelledby="about-stay-heading"
            className="space-y-2.5 rounded-2xl border border-border bg-surface-elevated p-5"
          >
            <h2
              id="about-stay-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              About this stay
            </h2>
            <p className="whitespace-pre-line break-words text-sm leading-relaxed text-ink-muted">
              {listing.description}
            </p>
          </section>

          {/* Amenities */}
          <section
            aria-labelledby="amenities-heading"
            className="space-y-3 rounded-2xl border border-border bg-surface-elevated p-5"
          >
            <h2
              id="amenities-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Amenities
            </h2>
            {listing.amenities.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {listing.amenities.map((amenity) => (
                  <li
                    key={amenity}
                    className="inline-flex items-center rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink"
                  >
                    {AMENITY_LABELS[amenity]}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-muted">
                No specific amenities listed for this stay.
              </p>
            )}
          </section>

          {/* House rules (when present) */}
          {listing.house_rules && listing.house_rules.trim().length > 0 ? (
            <section
              aria-labelledby="house-rules-heading"
              className="space-y-2.5 rounded-2xl border border-border bg-surface-elevated p-5"
            >
              <h2
                id="house-rules-heading"
                className="text-base font-semibold text-ink sm:text-lg"
              >
                House rules
              </h2>
              <p className="whitespace-pre-line break-words text-sm leading-relaxed text-ink-muted">
                {listing.house_rules}
              </p>
            </section>
          ) : null}

          {/* Cancellation policy */}
          <section
            aria-labelledby="policies-and-reviews-heading"
            className="space-y-1.5 rounded-2xl border border-border bg-surface-elevated p-5"
          >
            <h2
              id="policies-and-reviews-heading"
              className="text-base font-semibold text-ink"
            >
              Cancellation policy
            </h2>
            <p className="text-sm font-semibold text-ink">
              {CANCELLATION_POLICY_LABELS[listing.cancellation_policy]}
            </p>
            <p className="text-xs leading-relaxed text-ink-muted">
              {CANCELLATION_POLICY_DESCRIPTIONS[listing.cancellation_policy]}
            </p>
          </section>

          {/* Guest reviews & inline host reply */}
          <ListingReviewsSection
            apiBaseUrl={apiBaseUrl}
            avgRating={avgRating}
            reviewCount={reviewCount}
            reviews={reviews}
            canHostReply={isCurrentUserHost}
            onReviewUpdated={handleReviewUpdated}
            onReplyConflict={() => {
              void loadCalendarMonth(displayedMonth);
            }}
          />

          {/* Monthly public availability calendar */}
          <section
            aria-labelledby="availability-calendar-heading"
            className="space-y-4 rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                  Availability
                </p>
                <h2
                  id="availability-calendar-heading"
                  className="text-base font-semibold text-ink sm:text-lg"
                >
                  {displayedMonthHeading}
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleShiftMonth(-1)}
                  disabled={isLoadingCalendar}
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Previous month
                </button>
                <button
                  type="button"
                  onClick={() => handleShiftMonth(1)}
                  disabled={isLoadingCalendar}
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Next month
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-success-border bg-success-surface px-2.5 py-1 font-semibold text-success">
                <span aria-hidden="true">✓</span>
                Available
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-danger-border bg-danger-surface px-2.5 py-1 font-semibold text-danger">
                <span aria-hidden="true">×</span>
                Unavailable
              </span>
            </div>

            {isLoadingCalendar ? (
              <p
                role="status"
                aria-live="polite"
                className="text-xs font-medium text-ink-muted"
              >
                Loading availability for {displayedMonthHeading}...
              </p>
            ) : null}

            {calendarError !== null ? (
              <div
                role="alert"
                className="rounded-xl border border-danger-border bg-danger-surface p-4 text-sm text-danger"
              >
                <p className="font-semibold">
                  Unable to load monthly availability
                </p>
                <p className="mt-1 text-xs leading-relaxed">{calendarError}</p>
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={handleRetryCalendar}
                    disabled={isLoadingCalendar}
                    className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-danger transition-colors hover:bg-danger-surface disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    Retry
                  </button>
                </div>
              </div>
            ) : null}

            {showCalendarGrid ? (
              <div
                role="grid"
                aria-label={`Availability for ${loadedCalendarMonthHeading}`}
                className="space-y-1.5"
              >
                <div role="row" className="grid grid-cols-7 gap-1 sm:gap-1.5">
                  {CALENDAR_WEEKDAY_LABELS.map((weekday) => (
                    <div
                      key={weekday}
                      role="columnheader"
                      className="py-1 text-center text-xs font-semibold text-ink-muted"
                    >
                      {weekday}
                    </div>
                  ))}
                </div>

                <div
                  role="rowgroup"
                  className="grid grid-cols-7 gap-1 sm:gap-1.5"
                >
                  {calendarGrid.map((day, index) => {
                    if (day === null) {
                      return (
                        <div
                          key={`empty-${calendar.month}-${index}`}
                          aria-hidden="true"
                          className="min-h-12 rounded-lg bg-surface-subtle/50"
                        />
                      );
                    }

                    const dayNumber = Number.parseInt(
                      day.date.split("-")[2] ?? "0",
                      10,
                    );
                    const isUnavailable = day.status === "unavailable";
                    const statusLabel = isUnavailable
                      ? "Unavailable"
                      : "Available";

                    return (
                      <div
                        key={day.date}
                        role="gridcell"
                        data-date={day.date}
                        data-availability={day.status}
                        aria-label={`${safeFormatIsoDate(day.date)} — ${statusLabel}`}
                        className={
                          isUnavailable
                            ? "flex min-h-12 flex-col items-center justify-center rounded-lg border border-danger-border bg-danger-surface px-1 py-1.5 text-center text-danger"
                            : "flex min-h-12 flex-col items-center justify-center rounded-lg border border-success-border bg-success-surface/60 px-1 py-1.5 text-center text-ink"
                        }
                      >
                        <span
                          className={
                            isUnavailable
                              ? "text-xs font-semibold line-through sm:text-sm"
                              : "text-xs font-semibold sm:text-sm"
                          }
                        >
                          {dayNumber}
                        </span>
                        <span
                          aria-hidden="true"
                          className={
                            isUnavailable
                              ? "mt-0.5 text-[10px] font-semibold leading-none text-danger"
                              : "mt-0.5 text-[10px] font-semibold leading-none text-success"
                          }
                        >
                          {isUnavailable ? "× Busy" : "✓ Open"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>
        </div>

        {/* Price calculator / Quote card */}
        <aside
          aria-labelledby="price-calculator-heading"
          className="min-w-0 space-y-4 rounded-2xl border border-border bg-surface-elevated p-5 lg:sticky lg:top-6 lg:col-span-5"
        >
          <div className="space-y-1 border-b border-border pb-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">
              Price Breakdown
            </p>
            <h2
              id="price-calculator-heading"
              className="text-xl font-bold tracking-tight text-ink"
            >
              {formatNightlyRate(listing.nightly_price_cents)}
            </h2>
            <p className="text-xs text-ink-muted">
              Min {formatPlural(listing.min_nights, "night", "nights")} · Up to{" "}
              {formatPlural(listing.max_guests, "guest", "guests")}
            </p>
          </div>

          <form onSubmit={handleQuoteSubmit} noValidate className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label
                  htmlFor="quote-check-in"
                  className="block text-xs font-semibold text-ink"
                >
                  Check-in
                </label>
                <input
                  id="quote-check-in"
                  name="check_in"
                  type="date"
                  disabled={isSubmittingBooking}
                  value={quoteDraft.checkIn}
                  onChange={(event) => {
                    handleQuoteFieldChange({
                      ...quoteDraft,
                      checkIn: event.target.value,
                    });
                  }}
                  aria-invalid={Boolean(quoteValidationErrors.dates)}
                  aria-describedby={
                    quoteValidationErrors.dates
                      ? "quote-dates-error"
                      : undefined
                  }
                  className="mt-1.5 min-h-11 w-full min-w-0 rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="quote-check-out"
                  className="block text-xs font-semibold text-ink"
                >
                  Check-out
                </label>
                <input
                  id="quote-check-out"
                  name="check_out"
                  type="date"
                  disabled={isSubmittingBooking}
                  value={quoteDraft.checkOut}
                  min={quoteDraft.checkIn || undefined}
                  onChange={(event) => {
                    handleQuoteFieldChange({
                      ...quoteDraft,
                      checkOut: event.target.value,
                    });
                  }}
                  aria-invalid={Boolean(quoteValidationErrors.dates)}
                  aria-describedby={
                    quoteValidationErrors.dates
                      ? "quote-dates-error"
                      : undefined
                  }
                  className="mt-1.5 min-h-11 w-full min-w-0 rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
              </div>
            </div>

            {quoteValidationErrors.dates ? (
              <p
                id="quote-dates-error"
                role="alert"
                className="text-xs font-medium text-danger"
              >
                {quoteValidationErrors.dates}
              </p>
            ) : null}

            <div className="min-w-0">
              <label
                htmlFor="quote-guests"
                className="block text-xs font-semibold text-ink"
              >
                Guests
              </label>
              <input
                id="quote-guests"
                name="guests"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_SEARCH_GUESTS}
                step={1}
                disabled={isSubmittingBooking}
                value={quoteDraft.guests}
                onChange={(event) => {
                  handleQuoteFieldChange({
                    ...quoteDraft,
                    guests: event.target.value,
                  });
                }}
                aria-invalid={Boolean(quoteValidationErrors.guests)}
                aria-describedby={
                  quoteValidationErrors.guests
                    ? "quote-guests-error"
                    : undefined
                }
                className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
              {quoteValidationErrors.guests ? (
                <p
                  id="quote-guests-error"
                  role="alert"
                  className="mt-1 text-xs font-medium text-danger"
                >
                  {quoteValidationErrors.guests}
                </p>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={isCalculatingQuote || isSubmittingBooking}
              className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {isCalculatingQuote ? "Calculating..." : "Calculate price"}
            </button>
          </form>

          {isCalculatingQuote ? (
            <p
              role="status"
              aria-live="polite"
              className="text-xs font-medium text-ink-muted"
            >
              Calculating total price and checking availability...
            </p>
          ) : null}

          {quoteError !== null ? (
            <div
              role="alert"
              className="rounded-xl border border-danger-border bg-danger-surface p-4 text-sm text-danger"
            >
              <p className="font-semibold">Unable to calculate stay price</p>
              <p className="mt-1 text-xs leading-relaxed">{quoteError}</p>
              <div className="mt-3">
                <button
                  type="button"
                  onClick={handleRetryQuote}
                  disabled={isCalculatingQuote}
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-danger transition-colors hover:bg-danger-surface disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Retry
                </button>
              </div>
            </div>
          ) : quote !== null ? (
            <div className="space-y-4">
              {quote.available ? (
                <div
                  role="status"
                  className="rounded-xl border border-success-border bg-success-surface p-3.5 text-success"
                >
                  <p className="text-sm font-semibold">
                    Available for your dates
                  </p>
                  <p className="mt-0.5 text-xs">
                    {safeFormatIsoDate(quote.check_in)} –{" "}
                    {safeFormatIsoDate(quote.check_out)} ·{" "}
                    {formatPlural(quote.nights, "night", "nights")} ·{" "}
                    {formatPlural(quote.guests, "guest", "guests")}
                  </p>
                </div>
              ) : (
                <div
                  role="alert"
                  className="space-y-2 rounded-xl border border-danger-border bg-danger-surface p-3.5 text-danger"
                >
                  <p className="text-sm font-semibold">
                    Not available for your selection
                  </p>
                  {quote.reasons.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed">
                      {quote.reasons.map((reason) => (
                        <li key={reason.code}>{reason.message}</li>
                      ))}
                    </ul>
                  ) : null}
                  {quote.unavailable_dates.length > 0 ? (
                    <p className="text-xs leading-relaxed">
                      <span className="font-semibold">Unavailable dates: </span>
                      {quote.unavailable_dates
                        .map((isoDate) => safeFormatIsoDate(isoDate))
                        .join(", ")}
                    </p>
                  ) : null}
                </div>
              )}

              <dl className="space-y-2.5 rounded-xl border border-border bg-surface p-4 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">
                    {formatUsdCents(quote.nightly_price_cents)} ×{" "}
                    {formatPlural(quote.nights, "night", "nights")}
                  </dt>
                  <dd className="font-medium text-ink">
                    {formatUsdCents(quote.subtotal_cents)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">Cleaning fee</dt>
                  <dd className="font-medium text-ink">
                    {formatUsdCents(quote.cleaning_fee_cents)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-border pt-2.5 text-base font-bold text-ink">
                  <dt>Total</dt>
                  <dd>{formatUsdCents(quote.total_price_cents)}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-border bg-surface p-4 text-xs leading-relaxed text-ink-muted">
              Select check-in and check-out dates to see the full USD price
              breakdown and live availability.
            </p>
          )}

          {currentUser === null ? (
            <div className="space-y-3 border-t border-border pt-4">
              <p className="text-xs leading-relaxed text-ink-muted">
                Sign in to send a booking request to {listing.host.full_name}.
                Your price and cancellation policy will be locked in once you
                submit.
              </p>
              <Link
                href="/auth/login"
                className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Sign in to request booking
              </Link>
            </div>
          ) : isCurrentUserHost ? (
            <div className="border-t border-border pt-4">
              <div className="rounded-xl border border-border bg-surface p-3.5 text-xs leading-relaxed text-ink-muted">
                You are the host of this stay and cannot request a booking for
                your own listing.
              </div>
            </div>
          ) : (
            <div className="space-y-3.5 border-t border-border pt-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="booking-guest-note"
                    className="block text-xs font-semibold text-ink"
                  >
                    Message for host (optional)
                  </label>
                  <span
                    className={
                      noteOverLimit
                        ? "text-xs font-semibold text-danger"
                        : "text-xs text-ink-muted"
                    }
                  >
                    {guestNote.trim().length} / {MAX_GUEST_NOTE_LENGTH}
                  </span>
                </div>
                <textarea
                  id="booking-guest-note"
                  name="guest_note"
                  rows={3}
                  disabled={isSubmittingBooking}
                  value={guestNote}
                  onChange={(event) => {
                    setGuestNote(event.target.value);
                    setGuestNoteError(null);
                    setBookingSubmitError(null);
                  }}
                  placeholder="Share your arrival window or any questions for the host"
                  aria-invalid={Boolean(displayedGuestNoteError)}
                  aria-describedby={
                    displayedGuestNoteError
                      ? "booking-guest-note-error"
                      : undefined
                  }
                  className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                {displayedGuestNoteError ? (
                  <p
                    id="booking-guest-note-error"
                    role="alert"
                    className="text-xs font-medium text-danger"
                  >
                    {displayedGuestNoteError}
                  </p>
                ) : null}
              </div>

              {bookingSubmitError !== null ? (
                <div
                  role="alert"
                  className="space-y-2 rounded-xl border border-danger-border bg-danger-surface p-3.5 text-danger"
                >
                  <p className="text-sm font-semibold">
                    Unable to send booking request
                  </p>
                  <p className="text-xs leading-relaxed">
                    {bookingSubmitError.message}
                  </p>
                  {bookingSubmitError.unavailableDates.length > 0 ? (
                    <p className="text-xs leading-relaxed">
                      <span className="font-semibold">
                        Unavailable dates:{" "}
                      </span>
                      {bookingSubmitError.unavailableDates
                        .map((isoDate) => safeFormatIsoDate(isoDate))
                        .join(", ")}
                    </p>
                  ) : null}
                  {bookingSubmitError.isNetwork ? (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          void submitBookingRequest();
                        }}
                        disabled={isBookingDisabled}
                        className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-danger transition-colors hover:bg-danger-surface disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        Retry
                      </button>
                    </div>
                  ) : bookingSubmitError.isUnauthorized ? (
                    <div className="pt-1">
                      <Link
                        href="/auth/login"
                        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        Sign in
                      </Link>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  void submitBookingRequest();
                }}
                disabled={isBookingDisabled}
                className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {isSubmittingBooking ? "Sending request..." : "Request to book"}
              </button>

              <p className="text-xs leading-relaxed text-ink-muted">
                Your request stays pending until the host responds. Pricing and
                cancellation policy are locked in when you submit.
              </p>
            </div>
          )}
        </aside>
      </div>
    </article>
  );
}
