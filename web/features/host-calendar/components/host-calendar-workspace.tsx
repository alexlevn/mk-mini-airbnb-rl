"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CALENDAR_DAY_STATUS_LABELS,
  CALENDAR_WEEKDAY_LABELS,
  MAX_BLOCK_REASON_LENGTH,
  blockDatesInputSchema,
  blockHostListingDates,
  buildCalendarMonthGrid,
  extractConflictingDates,
  fetchHostListingCalendar,
  formatCalendarMonthHeading,
  getCurrentUtcMonth,
  isValidIsoDate,
  shiftCalendarMonth,
  unblockDatesRangeSchema,
  unblockHostListingDates,
} from "@/lib/api/calendar";
import { isAbortError } from "@/lib/api/health";
import { LISTING_STATUS_LABELS } from "@/lib/api/listings";
import { formatIsoDate } from "@/lib/format";
import type {
  CalendarDay,
  CalendarDayStatus,
  FieldErrors,
  HostCalendarMonthResponse,
  HostListing,
  ListingStatus,
} from "@/types/api";

interface HostCalendarWorkspaceProps {
  apiBaseUrl: string;
  listing: HostListing;
  initialCalendar: HostCalendarMonthResponse | null;
  initialMonth: string;
  initialError: string | null;
}

type SelectionStep = "idle" | "start" | "range";
type CalendarActionKind = "block" | "unblock";

interface ActionAlert {
  kind: "api" | "conflict" | "network";
  message: string;
  conflictingDates: string[];
  retryAction?: {
    kind: CalendarActionKind;
    startDate: string;
    endDate: string;
    reason: string | null;
  };
}

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

const LISTING_STATUS_BADGE_CLASSES: Readonly<Record<ListingStatus, string>> = {
  draft: "border-border bg-surface-subtle text-ink-muted",
  published: "border-success-border bg-success-surface text-success",
  unlisted: "border-warning-border bg-warning-surface text-warning",
  suspended: "border-danger-border bg-danger-surface text-danger",
};

const DAY_CELL_STATUS_CLASSES: Readonly<Record<CalendarDayStatus, string>> = {
  available:
    "border-border bg-surface-elevated text-ink hover:bg-surface-subtle",
  blocked:
    "border-warning-border bg-warning-surface text-warning hover:bg-warning-surface/80",
  confirmed: "border-accent bg-accent/10 text-accent hover:bg-accent/15",
};

const DAY_SHORT_STATUS_LABELS: Readonly<Record<CalendarDayStatus, string>> = {
  available: "Open",
  blocked: "Blk",
  confirmed: "Conf",
};

function safeFormatIsoDate(isoDate: string): string {
  try {
    return formatIsoDate(isoDate);
  } catch {
    return isoDate;
  }
}

function formatSelectedRange(startDate: string, endDate: string): string {
  if (!startDate && !endDate) {
    return "No dates selected";
  }

  if (startDate && (!endDate || startDate === endDate)) {
    return safeFormatIsoDate(startDate);
  }

  if (!startDate && endDate) {
    return safeFormatIsoDate(endDate);
  }

  return `${safeFormatIsoDate(startDate)} – ${safeFormatIsoDate(endDate)}`;
}

function buildDayAriaLabel(day: CalendarDay): string {
  const formattedDate = safeFormatIsoDate(day.date);
  const statusLabel = CALENDAR_DAY_STATUS_LABELS[day.status];
  if (day.status === "blocked" && day.reason) {
    return `${formattedDate} — ${statusLabel}: ${day.reason}`;
  }
  return `${formattedDate} — ${statusLabel}`;
}

function countPlural(count: number, singular: string, plural: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

function collectZodFieldErrors(
  issues: ReadonlyArray<{ path: (string | number)[]; message: string }>,
): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of issues) {
    const key = issue.path[0] ? String(issue.path[0]) : "_form";
    if (!errors[key]) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

export function HostCalendarWorkspace({
  apiBaseUrl,
  listing,
  initialCalendar,
  initialMonth,
  initialError,
}: HostCalendarWorkspaceProps) {
  const router = useRouter();

  const [currentMonth, setCurrentMonth] = useState(initialMonth);
  const [calendar, setCalendar] = useState<HostCalendarMonthResponse | null>(
    initialCalendar,
  );
  const [isLoadingMonth, setIsLoadingMonth] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(initialError);

  const [selectedStart, setSelectedStart] = useState("");
  const [selectedEnd, setSelectedEnd] = useState("");
  const [selectionStep, setSelectionStep] = useState<SelectionStep>("idle");
  const [reason, setReason] = useState("");

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionAlert, setActionAlert] = useState<ActionAlert | null>(null);
  const [submittingAction, setSubmittingAction] =
    useState<CalendarActionKind | null>(null);

  const monthRequestIdRef = useRef(0);
  const monthAbortRef = useRef<AbortController | null>(null);
  const actionLockRef = useRef(false);
  const actionRequestIdRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);

  const todayUtcMonth = useMemo(() => getCurrentUtcMonth(), []);

  useEffect(() => {
    return () => {
      monthRequestIdRef.current += 1;
      monthAbortRef.current?.abort();
      actionRequestIdRef.current += 1;
      actionAbortRef.current?.abort();
    };
  }, []);

  const loadMonth = useCallback(
    async (
      targetMonth: string,
      options?: { preserveNotice?: boolean },
    ): Promise<boolean> => {
      monthRequestIdRef.current += 1;
      const currentRequestId = monthRequestIdRef.current;
      monthAbortRef.current?.abort();
      const controller = new AbortController();
      monthAbortRef.current = controller;

      setCurrentMonth(targetMonth);
      setIsLoadingMonth(true);
      setLoadError(null);
      if (!options?.preserveNotice) {
        setActionNotice(null);
      }

      try {
        const result = await fetchHostListingCalendar(listing.id, targetMonth, {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (monthRequestIdRef.current !== currentRequestId) {
          return false;
        }

        if (result.ok) {
          setCalendar(result.data);
          setCurrentMonth(result.data.month);
          setLoadError(null);
          return true;
        }

        setCalendar(null);
        setLoadError(result.message);
        if (result.kind === "api" && result.status === 401) {
          router.refresh();
        }
        return false;
      } catch (error) {
        if (
          !isAbortError(error, controller.signal) &&
          monthRequestIdRef.current === currentRequestId
        ) {
          setCalendar(null);
          setLoadError(NETWORK_ERROR_MESSAGE);
        }
        return false;
      } finally {
        if (monthRequestIdRef.current === currentRequestId) {
          setIsLoadingMonth(false);
        }
      }
    },
    [apiBaseUrl, listing.id, router],
  );

  const handleShiftMonth = useCallback(
    (deltaMonths: number) => {
      const nextMonth = shiftCalendarMonth(currentMonth, deltaMonths);
      void loadMonth(nextMonth);
    },
    [currentMonth, loadMonth],
  );

  const handleJumpCurrentMonth = useCallback(() => {
    void loadMonth(getCurrentUtcMonth());
  }, [loadMonth]);

  const handleDayClick = useCallback(
    (date: string) => {
      setFieldErrors({});
      setActionAlert(null);
      setActionNotice(null);

      if (selectionStep === "start" && isValidIsoDate(selectedStart)) {
        if (date < selectedStart) {
          setSelectedStart(date);
          setSelectedEnd(selectedStart);
        } else {
          setSelectedEnd(date);
        }
        setSelectionStep("range");
        return;
      }

      setSelectedStart(date);
      setSelectedEnd(date);
      setSelectionStep("start");
    },
    [selectedStart, selectionStep],
  );

  const handleStartDateInputChange = useCallback(
    (value: string) => {
      setFieldErrors({});
      setActionAlert(null);
      setActionNotice(null);
      setSelectedStart(value);
      if (value && !selectedStart && !selectedEnd) {
        setSelectedEnd(value);
        setSelectionStep("start");
      } else if (value && selectedEnd) {
        setSelectionStep("range");
      } else if (!value && !selectedEnd) {
        setSelectionStep("idle");
      }
    },
    [selectedEnd, selectedStart],
  );

  const handleEndDateInputChange = useCallback(
    (value: string) => {
      setFieldErrors({});
      setActionAlert(null);
      setActionNotice(null);
      setSelectedEnd(value);
      if (selectedStart && value) {
        setSelectionStep("range");
      } else if (!selectedStart && !value) {
        setSelectionStep("idle");
      }
    },
    [selectedStart],
  );

  const handleClearSelection = useCallback(() => {
    setSelectedStart("");
    setSelectedEnd("");
    setSelectionStep("idle");
    setReason("");
    setFieldErrors({});
    setActionAlert(null);
    setActionNotice(null);
  }, []);

  const executeCalendarAction = useCallback(
    async (params: {
      kind: CalendarActionKind;
      startDate: string;
      endDate: string;
      reason: string | null;
    }) => {
      if (actionLockRef.current) {
        return;
      }

      actionLockRef.current = true;
      setSubmittingAction(params.kind);
      setFieldErrors({});
      setActionNotice(null);
      setActionAlert(null);

      actionRequestIdRef.current += 1;
      const currentRequestId = actionRequestIdRef.current;
      actionAbortRef.current?.abort();
      const controller = new AbortController();
      actionAbortRef.current = controller;

      try {
        if (params.kind === "block") {
          const result = await blockHostListingDates(
            listing.id,
            {
              start_date: params.startDate,
              end_date: params.endDate,
              reason: params.reason,
            },
            {
              baseUrl: apiBaseUrl,
              signal: controller.signal,
            },
          );

          if (actionRequestIdRef.current !== currentRequestId) {
            return;
          }

          if (result.ok) {
            const count = result.data.blocked_dates.length;
            const rangeSummary = formatSelectedRange(
              params.startDate,
              params.endDate,
            );
            setSelectedStart("");
            setSelectedEnd("");
            setSelectionStep("idle");
            setReason("");
            setActionNotice(
              `Blocked ${countPlural(count, "date", "dates")} (${rangeSummary}).`,
            );
            await loadMonth(currentMonth, { preserveNotice: true });
            return;
          }

          if (result.kind === "api" && result.status === 401) {
            setActionAlert({
              kind: "api",
              message: result.message,
              conflictingDates: [],
            });
            router.refresh();
            return;
          }

          if (
            result.kind === "api" &&
            (result.status === 409 || result.code === "CALENDAR_DATE_CONFIRMED")
          ) {
            setActionAlert({
              kind: "conflict",
              message: result.message,
              conflictingDates: extractConflictingDates(result.details),
            });
            return;
          }

          if (result.kind === "network") {
            setActionAlert({
              kind: "network",
              message: result.message,
              conflictingDates: [],
              retryAction: params,
            });
            return;
          }

          setFieldErrors(result.fieldErrors);
          setActionAlert({
            kind: "api",
            message: result.message,
            conflictingDates: [],
          });
          return;
        }

        const result = await unblockHostListingDates(
          listing.id,
          {
            start_date: params.startDate,
            end_date: params.endDate,
          },
          {
            baseUrl: apiBaseUrl,
            signal: controller.signal,
          },
        );

        if (actionRequestIdRef.current !== currentRequestId) {
          return;
        }

        if (result.ok) {
          const count = result.data.unblocked_dates.length;
          const rangeSummary = formatSelectedRange(
            params.startDate,
            params.endDate,
          );
          setSelectedStart("");
          setSelectedEnd("");
          setSelectionStep("idle");
          setReason("");
          setActionNotice(
            count > 0
              ? `Unblocked ${countPlural(count, "date", "dates")} (${rangeSummary}).`
              : `No manually blocked dates were found in ${rangeSummary}; those dates are already available.`,
          );
          await loadMonth(currentMonth, { preserveNotice: true });
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          setActionAlert({
            kind: "api",
            message: result.message,
            conflictingDates: [],
          });
          router.refresh();
          return;
        }

        if (
          result.kind === "api" &&
          (result.status === 409 || result.code === "CALENDAR_DATE_CONFIRMED")
        ) {
          setActionAlert({
            kind: "conflict",
            message: result.message,
            conflictingDates: extractConflictingDates(result.details),
          });
          return;
        }

        if (result.kind === "network") {
          setActionAlert({
            kind: "network",
            message: result.message,
            conflictingDates: [],
            retryAction: params,
          });
          return;
        }

        setFieldErrors(result.fieldErrors);
        setActionAlert({
          kind: "api",
          message: result.message,
          conflictingDates: [],
        });
      } catch (error) {
        if (
          !isAbortError(error, controller.signal) &&
          actionRequestIdRef.current === currentRequestId
        ) {
          setActionAlert({
            kind: "network",
            message: NETWORK_ERROR_MESSAGE,
            conflictingDates: [],
            retryAction: params,
          });
        }
      } finally {
        if (actionRequestIdRef.current === currentRequestId) {
          actionLockRef.current = false;
          setSubmittingAction(null);
        }
      }
    },
    [apiBaseUrl, currentMonth, listing.id, loadMonth, router],
  );

  const handleBlockDates = useCallback(() => {
    const parsed = blockDatesInputSchema.safeParse({
      start_date: selectedStart,
      end_date: selectedEnd,
      reason,
    });

    if (!parsed.success) {
      setFieldErrors(collectZodFieldErrors(parsed.error.issues));
      setActionNotice(null);
      setActionAlert({
        kind: "api",
        message:
          parsed.error.issues[0]?.message ??
          "Select a valid date range before blocking dates.",
        conflictingDates: [],
      });
      return;
    }

    void executeCalendarAction({
      kind: "block",
      startDate: parsed.data.start_date,
      endDate: parsed.data.end_date,
      reason: parsed.data.reason ?? null,
    });
  }, [executeCalendarAction, reason, selectedEnd, selectedStart]);

  const handleUnblockDates = useCallback(() => {
    const parsed = unblockDatesRangeSchema.safeParse({
      start_date: selectedStart,
      end_date: selectedEnd,
    });

    if (!parsed.success) {
      setFieldErrors(collectZodFieldErrors(parsed.error.issues));
      setActionNotice(null);
      setActionAlert({
        kind: "api",
        message:
          parsed.error.issues[0]?.message ??
          "Select a valid date range before unblocking dates.",
        conflictingDates: [],
      });
      return;
    }

    void executeCalendarAction({
      kind: "unblock",
      startDate: parsed.data.start_date,
      endDate: parsed.data.end_date,
      reason: null,
    });
  }, [executeCalendarAction, selectedEnd, selectedStart]);

  const visibleCalendar =
    calendar && calendar.month === currentMonth ? calendar : null;

  const monthHeading = useMemo(() => {
    try {
      return formatCalendarMonthHeading(currentMonth);
    } catch {
      return currentMonth;
    }
  }, [currentMonth]);

  const monthGrid = useMemo(() => {
    if (!visibleCalendar) {
      return [];
    }
    return buildCalendarMonthGrid(visibleCalendar.month, visibleCalendar.days);
  }, [visibleCalendar]);

  const monthSummary = useMemo(() => {
    if (!visibleCalendar) {
      return null;
    }
    let available = 0;
    let blocked = 0;
    let confirmed = 0;
    for (const day of visibleCalendar.days) {
      if (day.status === "blocked") {
        blocked += 1;
      } else if (day.status === "confirmed") {
        confirmed += 1;
      } else {
        available += 1;
      }
    }
    return { available, blocked, confirmed };
  }, [visibleCalendar]);

  const hasValidRange =
    isValidIsoDate(selectedStart) &&
    isValidIsoDate(selectedEnd) &&
    selectedStart <= selectedEnd;

  const selectedVisibleDays = useMemo(() => {
    if (!visibleCalendar || !hasValidRange) {
      return [];
    }
    return visibleCalendar.days.filter(
      (day) => day.date >= selectedStart && day.date <= selectedEnd,
    );
  }, [hasValidRange, selectedEnd, selectedStart, visibleCalendar]);

  const selectedConfirmedDates = useMemo(
    () =>
      selectedVisibleDays
        .filter((day) => day.status === "confirmed")
        .map((day) => day.date),
    [selectedVisibleDays],
  );

  const selectedBlockedWithReason = useMemo(
    () =>
      selectedVisibleDays.filter(
        (day) => day.status === "blocked" && day.reason !== null,
      ),
    [selectedVisibleDays],
  );

  const hasAnySelection = selectedStart.length > 0 || selectedEnd.length > 0;
  const isSubmitting = submittingAction !== null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/host"
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Back to Host Workspace
        </Link>
        <Link
          href={`/host/listings/${listing.id}/edit`}
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Edit listing
        </Link>
      </div>

      <section
        aria-label="Listing calendar overview"
        className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="break-words text-lg font-semibold text-ink sm:text-xl">
                {listing.title}
              </h2>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${LISTING_STATUS_BADGE_CLASSES[listing.status]}`}
              >
                {LISTING_STATUS_LABELS[listing.status]}
              </span>
            </div>
            <p className="break-words text-sm text-ink-muted">
              {listing.neighborhood}, {listing.city}
            </p>
          </div>

          {monthSummary ? (
            <p className="shrink-0 text-xs font-medium text-ink-muted sm:text-sm">
              {monthSummary.available} available · {monthSummary.blocked}{" "}
              blocked · {monthSummary.confirmed} confirmed
            </p>
          ) : null}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section
          aria-label="Monthly availability calendar"
          aria-busy={isLoadingMonth}
          className="min-w-0 rounded-2xl border border-border bg-surface-elevated p-3 sm:p-6 lg:col-span-8"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => handleShiftMonth(-1)}
                className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Prev
              </button>
              <h3
                aria-live="polite"
                className="min-w-0 flex-1 text-center text-base font-semibold text-ink sm:min-w-40 sm:flex-none sm:text-lg"
              >
                {monthHeading}
              </h3>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => handleShiftMonth(1)}
                className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Next
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 sm:justify-end">
              {isLoadingMonth ? (
                <span
                  role="status"
                  aria-live="polite"
                  className="text-xs font-medium text-ink-muted"
                >
                  Loading month...
                </span>
              ) : null}
              <button
                type="button"
                onClick={handleJumpCurrentMonth}
                disabled={
                  !isLoadingMonth &&
                  currentMonth === todayUtcMonth &&
                  visibleCalendar !== null &&
                  loadError === null
                }
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                Current month
              </button>
            </div>
          </div>

          <div
            aria-label="Calendar status legend"
            className="mt-4 flex flex-wrap items-center gap-3 border-y border-border py-3 text-xs font-medium"
          >
            <span className="inline-flex items-center gap-1.5 text-ink">
              <span
                aria-hidden="true"
                className="inline-block h-3.5 w-3.5 rounded border border-border bg-surface-elevated"
              />
              <span>Available (Open)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-warning">
              <span
                aria-hidden="true"
                className="inline-block h-3.5 w-3.5 rounded border border-warning-border bg-warning-surface"
              />
              <span>Blocked (Blk)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-accent">
              <span
                aria-hidden="true"
                className="inline-block h-3.5 w-3.5 rounded border border-accent bg-accent/10"
              />
              <span>Confirmed (Conf)</span>
            </span>
          </div>

          {visibleCalendar === null ? (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-danger-border bg-danger-surface p-4 text-sm text-danger"
            >
              <p className="font-semibold leading-relaxed">
                {loadError ?? "Unable to load this month's availability."}
              </p>
              <div className="mt-3">
                <button
                  type="button"
                  disabled={isLoadingMonth}
                  onClick={() => {
                    void loadMonth(currentMonth);
                  }}
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isLoadingMonth ? "Retrying..." : "Retry"}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4">
              <div className="grid grid-cols-7 gap-1 text-center sm:gap-2">
                {CALENDAR_WEEKDAY_LABELS.map((weekday) => (
                  <div
                    key={weekday}
                    className="min-w-0 py-1 text-xs font-semibold uppercase tracking-wide text-ink-muted"
                  >
                    {weekday}
                  </div>
                ))}
              </div>

              <div
                role="grid"
                aria-label={`${monthHeading} availability grid`}
                className="mt-1 grid grid-cols-7 gap-1 sm:gap-2"
              >
                {monthGrid.map((day, index) => {
                  if (!day) {
                    return (
                      <div
                        key={`empty-${index}`}
                        aria-hidden="true"
                        className="min-h-12 rounded-xl border border-transparent sm:min-h-16"
                      />
                    );
                  }

                  const dayNumber = Number.parseInt(day.date.slice(8, 10), 10);
                  const isSelected = hasValidRange
                    ? day.date >= selectedStart && day.date <= selectedEnd
                    : day.date === selectedStart || day.date === selectedEnd;

                  return (
                    <button
                      key={day.date}
                      type="button"
                      data-date={day.date}
                      data-status={day.status}
                      aria-label={buildDayAriaLabel(day)}
                      aria-pressed={isSelected}
                      onClick={() => handleDayClick(day.date)}
                      className={`flex min-h-12 min-w-0 cursor-pointer flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-16 sm:px-2 sm:py-2 ${DAY_CELL_STATUS_CLASSES[day.status]} ${
                        isSelected
                          ? "ring-2 ring-inset ring-ink font-semibold"
                          : ""
                      }`}
                    >
                      <span className="text-sm font-semibold leading-none sm:text-base">
                        {dayNumber}
                      </span>
                      <span
                        aria-hidden="true"
                        className="mt-1 max-w-full truncate text-[10px] font-medium leading-tight sm:hidden"
                      >
                        {DAY_SHORT_STATUS_LABELS[day.status]}
                      </span>
                      <span
                        aria-hidden="true"
                        className="mt-1 hidden max-w-full truncate text-xs font-medium leading-tight sm:inline"
                      >
                        {CALENDAR_DAY_STATUS_LABELS[day.status]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <section
          aria-label="Manage selected dates"
          className="min-w-0 rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6 lg:col-span-4"
        >
          <h3 className="text-base font-semibold text-ink sm:text-lg">
            Manage selected dates
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            Click a start date and end date on the calendar (including across
            months), or enter dates directly below.
          </p>

          <div className="mt-4 rounded-xl border border-border bg-surface p-3.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Selected range
            </p>
            <p className="mt-1 break-words text-sm font-semibold text-ink">
              {formatSelectedRange(selectedStart, selectedEnd)}
            </p>
            {selectedBlockedWithReason.length > 0 ? (
              <div className="mt-2.5 border-t border-border pt-2.5">
                <p className="text-xs font-semibold text-warning">
                  Existing block reasons in view
                </p>
                <ul className="mt-1 space-y-1 text-xs text-ink-muted">
                  {selectedBlockedWithReason.slice(0, 5).map((day) => (
                    <li key={day.date} className="break-words">
                      <span className="font-medium text-ink">
                        {safeFormatIsoDate(day.date)}:
                      </span>{" "}
                      {day.reason}
                    </li>
                  ))}
                  {selectedBlockedWithReason.length > 5 ? (
                    <li>
                      +{selectedBlockedWithReason.length - 5} more blocked dates
                      with reasons
                    </li>
                  ) : null}
                </ul>
              </div>
            ) : null}
          </div>

          {selectedConfirmedDates.length > 0 ? (
            <div
              role="note"
              className="mt-4 rounded-xl border border-warning-border bg-warning-surface p-3.5 text-sm text-warning"
            >
              <p className="font-semibold">
                Confirmed booking dates cannot be overwritten
              </p>
              <p className="mt-1 leading-relaxed">
                Your selection includes confirmed dates (
                {selectedConfirmedDates.map(safeFormatIsoDate).join(", ")}).
                Confirmed bookings cannot be manually blocked or unblocked.
              </p>
            </div>
          ) : null}

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <div>
              <label
                htmlFor="calendar-start-date"
                className="block text-sm font-medium text-ink"
              >
                Start date
              </label>
              <input
                id="calendar-start-date"
                name="start_date"
                type="date"
                value={selectedStart}
                onChange={(event) =>
                  handleStartDateInputChange(event.target.value)
                }
                aria-invalid={Boolean(fieldErrors.start_date)}
                className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
              {fieldErrors.start_date ? (
                <p className="mt-1 text-xs font-medium text-danger">
                  {fieldErrors.start_date}
                </p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="calendar-end-date"
                className="block text-sm font-medium text-ink"
              >
                End date
              </label>
              <input
                id="calendar-end-date"
                name="end_date"
                type="date"
                value={selectedEnd}
                onChange={(event) =>
                  handleEndDateInputChange(event.target.value)
                }
                aria-invalid={Boolean(fieldErrors.end_date)}
                className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
              {fieldErrors.end_date ? (
                <p className="mt-1 text-xs font-medium text-danger">
                  {fieldErrors.end_date}
                </p>
              ) : null}
            </div>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="calendar-block-reason"
                className="block text-sm font-medium text-ink"
              >
                Reason (optional)
              </label>
              <span className="text-xs text-ink-muted">
                {reason.length}/{MAX_BLOCK_REASON_LENGTH}
              </span>
            </div>
            <textarea
              id="calendar-block-reason"
              name="reason"
              rows={3}
              maxLength={MAX_BLOCK_REASON_LENGTH}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setFieldErrors((prev) =>
                  prev.reason ? { ...prev, reason: undefined } : prev,
                );
              }}
              placeholder="Owner maintenance, family visit, or renovation"
              aria-invalid={Boolean(fieldErrors.reason)}
              className="mt-1.5 w-full rounded-xl border border-border bg-surface-elevated px-3 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            {fieldErrors.reason ? (
              <p className="mt-1 text-xs font-medium text-danger">
                {fieldErrors.reason}
              </p>
            ) : null}
          </div>

          <div className="mt-4 flex flex-col gap-2.5">
            <button
              type="button"
              disabled={isSubmitting || !hasAnySelection}
              onClick={handleBlockDates}
              className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submittingAction === "block" ? "Blocking..." : "Block dates"}
            </button>

            <button
              type="button"
              disabled={isSubmitting || !hasAnySelection}
              onClick={handleUnblockDates}
              className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submittingAction === "unblock"
                ? "Unblocking..."
                : "Unblock dates"}
            </button>

            <button
              type="button"
              disabled={isSubmitting || (!hasAnySelection && reason.length === 0)}
              onClick={handleClearSelection}
              className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              Clear selection
            </button>
          </div>

          {actionNotice ? (
            <div
              role="status"
              aria-live="polite"
              className="mt-4 rounded-xl border border-success-border bg-success-surface p-3.5 text-sm font-medium text-success"
            >
              {actionNotice}
            </div>
          ) : null}

          {actionAlert ? (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-danger-border bg-danger-surface p-3.5 text-sm text-danger"
            >
              <p className="font-semibold leading-relaxed">
                {actionAlert.message}
              </p>
              {actionAlert.conflictingDates.length > 0 ? (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {actionAlert.conflictingDates.map((date) => (
                    <li key={date}>{safeFormatIsoDate(date)}</li>
                  ))}
                </ul>
              ) : null}
              {actionAlert.kind === "network" && actionAlert.retryAction ? (
                <div className="mt-3">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      if (actionAlert.retryAction) {
                        void executeCalendarAction(actionAlert.retryAction);
                      }
                    }}
                    className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Retry
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
