"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FavoriteToggleButton } from "@/features/wishlist";
import {
  FAVORITES_UPDATED_EVENT,
  type FavoritesUpdatedEventDetail,
} from "@/lib/api/favorites";
import { isAbortError } from "@/lib/api/health";
import {
  AMENITY_LABELS,
  LISTING_AMENITIES,
  MAX_LISTING_PRICE_CENTS,
  PROPERTY_TYPES,
  PROPERTY_TYPE_LABELS,
  formatCentsForInput,
  parseUsdDollarsToCents,
  resolveListingPhotoSrc,
} from "@/lib/api/listings";
import {
  MAX_SEARCH_GUESTS,
  MAX_SEARCH_QUERY_LENGTH,
  MAX_STAY_NIGHTS,
  PUBLIC_LISTING_SORTS,
  PUBLIC_LISTING_SORT_LABELS,
  buildListingDetailHref,
  buildPublicListingsQueryString,
  calculateStayNights,
  isValidIsoDate,
  searchPublicListings,
} from "@/lib/api/search";
import { formatNightlyRate } from "@/lib/format";
import type {
  ListingAmenity,
  PropertyType,
  PublicListingSearchFilters,
  PublicListingSort,
  PublicListingSummary,
} from "@/types/api";

interface ExploreStaysWorkspaceProps {
  apiBaseUrl: string;
  initialListings: PublicListingSummary[];
  initialFilters: PublicListingSearchFilters;
  initialError: string | null;
  isAuthenticated?: boolean;
}

interface FavoriteOverridesState {
  baseListings: PublicListingSummary[];
  values: Readonly<Record<string, boolean>>;
}

interface FilterDraft {
  q: string;
  checkIn: string;
  checkOut: string;
  guests: string;
  minPrice: string;
  maxPrice: string;
  propertyType: "" | PropertyType;
  amenities: ListingAmenity[];
  sort: PublicListingSort;
}

interface DraftOverride {
  baseFiltersKey: string;
  draft: FilterDraft;
}

interface ResultsOverride {
  baseListings: PublicListingSummary[];
  baseError: string | null;
  baseFiltersKey: string;
  listings: PublicListingSummary[];
  error: string | null;
  appliedFilters: PublicListingSearchFilters;
}

interface ValidationErrors {
  q?: string;
  dates?: string;
  guests?: string;
  minPrice?: string;
  maxPrice?: string;
  priceRange?: string;
}

const STRICT_INT_RE = /^\d+$/;
const MAX_CARD_AMENITY_CHIPS = 3;

const EMPTY_DRAFT: FilterDraft = {
  q: "",
  checkIn: "",
  checkOut: "",
  guests: "",
  minPrice: "",
  maxPrice: "",
  propertyType: "",
  amenities: [],
  sort: "newest",
};

function filtersToDraft(filters: PublicListingSearchFilters): FilterDraft {
  return {
    q: filters.q ?? "",
    checkIn: filters.check_in ?? "",
    checkOut: filters.check_out ?? "",
    guests:
      typeof filters.guests === "number" ? String(filters.guests) : "",
    minPrice:
      typeof filters.min_price_cents === "number"
        ? formatCentsForInput(filters.min_price_cents)
        : "",
    maxPrice:
      typeof filters.max_price_cents === "number"
        ? formatCentsForInput(filters.max_price_cents)
        : "",
    propertyType: filters.property_type ?? "",
    amenities: filters.amenities ? [...filters.amenities] : [],
    sort: filters.sort ?? "newest",
  };
}

function validateDraft(draft: FilterDraft): {
  filters: PublicListingSearchFilters | null;
  errors: ValidationErrors;
} {
  const errors: ValidationErrors = {};
  const filters: PublicListingSearchFilters = {};

  const trimmedQ = draft.q.trim();
  if (trimmedQ.length > 0) {
    if (trimmedQ.includes("\0")) {
      errors.q = "Search query contains invalid characters.";
    } else if (trimmedQ.length > MAX_SEARCH_QUERY_LENGTH) {
      errors.q = `Search query must be at most ${MAX_SEARCH_QUERY_LENGTH} characters.`;
    } else {
      filters.q = trimmedQ;
    }
  }

  const trimmedCheckIn = draft.checkIn.trim();
  const trimmedCheckOut = draft.checkOut.trim();
  if ((trimmedCheckIn.length > 0) !== (trimmedCheckOut.length > 0)) {
    errors.dates =
      "Select both check-in and check-out dates to filter by availability.";
  } else if (trimmedCheckIn.length > 0 && trimmedCheckOut.length > 0) {
    if (!isValidIsoDate(trimmedCheckIn) || !isValidIsoDate(trimmedCheckOut)) {
      errors.dates = "Enter valid check-in and check-out dates.";
    } else {
      const nights = calculateStayNights(trimmedCheckIn, trimmedCheckOut);
      if (nights === null) {
        errors.dates = "Check-out date must be after check-in date.";
      } else if (nights > MAX_STAY_NIGHTS) {
        errors.dates = `Stay length cannot exceed ${MAX_STAY_NIGHTS} nights.`;
      } else {
        filters.check_in = trimmedCheckIn;
        filters.check_out = trimmedCheckOut;
      }
    }
  }

  const trimmedGuests = draft.guests.trim();
  if (trimmedGuests.length > 0) {
    if (!STRICT_INT_RE.test(trimmedGuests)) {
      errors.guests = `Guests must be a whole number between 1 and ${MAX_SEARCH_GUESTS}.`;
    } else {
      const parsedGuests = Number.parseInt(trimmedGuests, 10);
      if (
        !Number.isSafeInteger(parsedGuests) ||
        parsedGuests < 1 ||
        parsedGuests > MAX_SEARCH_GUESTS
      ) {
        errors.guests = `Guests must be a whole number between 1 and ${MAX_SEARCH_GUESTS}.`;
      } else {
        filters.guests = parsedGuests;
      }
    }
  }

  const trimmedMinPrice = draft.minPrice.trim();
  let parsedMinCents: number | undefined;
  if (trimmedMinPrice.length > 0) {
    const cents = parseUsdDollarsToCents(trimmedMinPrice);
    if (cents === null || cents > MAX_LISTING_PRICE_CENTS) {
      errors.minPrice = "Minimum price must be a valid non-negative USD amount.";
    } else {
      parsedMinCents = cents;
    }
  }

  const trimmedMaxPrice = draft.maxPrice.trim();
  let parsedMaxCents: number | undefined;
  if (trimmedMaxPrice.length > 0) {
    const cents = parseUsdDollarsToCents(trimmedMaxPrice);
    if (cents === null || cents > MAX_LISTING_PRICE_CENTS) {
      errors.maxPrice = "Maximum price must be a valid non-negative USD amount.";
    } else {
      parsedMaxCents = cents;
    }
  }

  if (
    parsedMinCents !== undefined &&
    parsedMaxCents !== undefined &&
    parsedMinCents > parsedMaxCents
  ) {
    errors.priceRange = "Minimum price cannot exceed maximum price.";
  } else {
    if (parsedMinCents !== undefined) {
      filters.min_price_cents = parsedMinCents;
    }
    if (parsedMaxCents !== undefined) {
      filters.max_price_cents = parsedMaxCents;
    }
  }

  if (draft.propertyType !== "") {
    filters.property_type = draft.propertyType;
  }

  if (draft.amenities.length > 0) {
    filters.amenities = [...draft.amenities];
  }

  if (draft.sort !== "newest") {
    filters.sort = draft.sort;
  }

  if (Object.keys(errors).length > 0) {
    return { filters: null, errors };
  }

  return { filters, errors: {} };
}

function hasActiveFilters(filters: PublicListingSearchFilters): boolean {
  return buildPublicListingsQueryString(filters).length > 0;
}

function formatStayCount(count: number): string {
  return count === 1 ? "1 stay" : `${count} stays`;
}

function formatGuestCapacity(maxGuests: number): string {
  return maxGuests === 1 ? "Up to 1 guest" : `Up to ${maxGuests} guests`;
}

function formatRatingSummary(
  avgRating: number | null,
  reviewCount: number,
): string {
  if (avgRating === null) {
    return "New";
  }

  const rounded = avgRating.toFixed(1);
  if (reviewCount > 0) {
    return `${rounded} (${reviewCount})`;
  }
  return rounded;
}

function syncBrowserUrl(filters: PublicListingSearchFilters): void {
  if (typeof window === "undefined") {
    return;
  }

  const query = buildPublicListingsQueryString(filters);
  const nextUrl =
    query.length > 0
      ? `${window.location.pathname}?${query}`
      : window.location.pathname;
  window.history.replaceState(window.history.state, "", nextUrl);
}

export function ExploreStaysWorkspace({
  apiBaseUrl,
  initialListings,
  initialFilters,
  initialError,
  isAuthenticated = false,
}: ExploreStaysWorkspaceProps) {
  const initialFiltersKey = buildPublicListingsQueryString(initialFilters);

  const [draftOverride, setDraftOverride] = useState<DraftOverride | null>(
    null,
  );
  const [resultsOverride, setResultsOverride] =
    useState<ResultsOverride | null>(null);
  const [favoriteOverridesState, setFavoriteOverridesState] =
    useState<FavoriteOverridesState | null>(null);
  const [validationErrors, setValidationErrors] = useState<ValidationErrors>(
    {},
  );
  const [isSearching, setIsSearching] = useState(false);
  const [failedImageUrls, setFailedImageUrls] = useState<
    Readonly<Record<string, true>>
  >({});

  const requestAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const retryInFlightRef = useRef(false);

  const hasMatchingDraft =
    draftOverride !== null && draftOverride.baseFiltersKey === initialFiltersKey;
  const draft = hasMatchingDraft
    ? draftOverride.draft
    : filtersToDraft(initialFilters);

  const hasMatchingResults =
    resultsOverride !== null &&
    resultsOverride.baseListings === initialListings &&
    resultsOverride.baseError === initialError &&
    resultsOverride.baseFiltersKey === initialFiltersKey;
  const listings = hasMatchingResults
    ? resultsOverride.listings
    : initialListings;
  const loadError = hasMatchingResults ? resultsOverride.error : initialError;
  const appliedFilters = hasMatchingResults
    ? resultsOverride.appliedFilters
    : initialFilters;
  const favoriteOverrides =
    favoriteOverridesState !== null &&
    favoriteOverridesState.baseListings === listings
      ? favoriteOverridesState.values
      : {};

  useEffect(() => {
    return () => {
      requestAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    function handleFavoritesUpdated(event: Event): void {
      const customEvent = event as CustomEvent<FavoritesUpdatedEventDetail>;
      const detail = customEvent.detail;
      if (
        !detail ||
        typeof detail.listingId !== "string" ||
        typeof detail.isFavorited !== "boolean"
      ) {
        return;
      }

      setFavoriteOverridesState((prev) => {
        const currentValues =
          prev !== null && prev.baseListings === listings ? prev.values : {};
        if (currentValues[detail.listingId] === detail.isFavorited) {
          return prev;
        }
        return {
          baseListings: listings,
          values: {
            ...currentValues,
            [detail.listingId]: detail.isFavorited,
          },
        };
      });
    }

    window.addEventListener(FAVORITES_UPDATED_EVENT, handleFavoritesUpdated);
    return () => {
      window.removeEventListener(
        FAVORITES_UPDATED_EVENT,
        handleFavoritesUpdated,
      );
    };
  }, [listings]);

  function handleFavoriteToggle(listingId: string, nextValue: boolean): void {
    setFavoriteOverridesState((prev) => {
      const currentValues =
        prev !== null && prev.baseListings === listings ? prev.values : {};
      return {
        baseListings: listings,
        values: {
          ...currentValues,
          [listingId]: nextValue,
        },
      };
    });
  }

  function updateDraft(updater: (current: FilterDraft) => FilterDraft): void {
    setDraftOverride((prev) => {
      const current =
        prev !== null && prev.baseFiltersKey === initialFiltersKey
          ? prev.draft
          : filtersToDraft(initialFilters);
      return {
        baseFiltersKey: initialFiltersKey,
        draft: updater(current),
      };
    });
  }

  async function runSearch(
    nextFilters: PublicListingSearchFilters,
    syncUrl: boolean,
    isRetry = false,
  ): Promise<void> {
    if (syncUrl) {
      syncBrowserUrl(nextFilters);
    }

    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;
    const seq = ++requestSeqRef.current;
    retryInFlightRef.current = isRetry;

    setIsSearching(true);

    try {
      const result = await searchPublicListings(nextFilters, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      // Drop superseded responses so slow requests never overwrite newer searches.
      if (seq !== requestSeqRef.current) {
        return;
      }

      if (result.ok) {
        setResultsOverride({
          baseListings: initialListings,
          baseError: initialError,
          baseFiltersKey: initialFiltersKey,
          listings: result.data.listings,
          error: null,
          appliedFilters: nextFilters,
        });
        return;
      }

      setResultsOverride((prev) => {
        const currentListings =
          prev &&
          prev.baseListings === initialListings &&
          prev.baseError === initialError &&
          prev.baseFiltersKey === initialFiltersKey
            ? prev.listings
            : initialListings;
        return {
          baseListings: initialListings,
          baseError: initialError,
          baseFiltersKey: initialFiltersKey,
          listings: currentListings,
          error: result.message,
          appliedFilters: nextFilters,
        };
      });
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        seq === requestSeqRef.current
      ) {
        setResultsOverride((prev) => {
          const currentListings =
            prev &&
            prev.baseListings === initialListings &&
            prev.baseError === initialError &&
            prev.baseFiltersKey === initialFiltersKey
              ? prev.listings
              : initialListings;
          return {
            baseListings: initialListings,
            baseError: initialError,
            baseFiltersKey: initialFiltersKey,
            listings: currentListings,
            error: "Unable to load published stays. Please try again.",
            appliedFilters: nextFilters,
          };
        });
      }
    } finally {
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null;
      }
      if (seq === requestSeqRef.current) {
        retryInFlightRef.current = false;
        setIsSearching(false);
      }
    }
  }

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const { filters, errors } = validateDraft(draft);
    setValidationErrors(errors);
    if (!filters) {
      return;
    }

    void runSearch(filters, true);
  }

  function handleSortChange(nextSort: PublicListingSort): void {
    const nextDraft: FilterDraft = { ...draft, sort: nextSort };
    setDraftOverride({
      baseFiltersKey: initialFiltersKey,
      draft: nextDraft,
    });

    const { filters, errors } = validateDraft(nextDraft);
    setValidationErrors(errors);
    if (!filters) {
      return;
    }

    void runSearch(filters, true);
  }

  function handleToggleAmenity(amenity: ListingAmenity): void {
    updateDraft((current) => {
      const exists = current.amenities.includes(amenity);
      return {
        ...current,
        amenities: exists
          ? current.amenities.filter((item) => item !== amenity)
          : [...current.amenities, amenity],
      };
    });
  }

  function handleClearFilters(): void {
    setDraftOverride({
      baseFiltersKey: initialFiltersKey,
      draft: EMPTY_DRAFT,
    });
    setValidationErrors({});
    void runSearch({}, true);
  }

  function handleRetry(): void {
    if (retryInFlightRef.current) {
      return;
    }

    void runSearch(appliedFilters, false, true);
  }

  const activeFilters = hasActiveFilters(appliedFilters);
  const validationEntries = Object.entries(validationErrors).filter(
    (entry): entry is [string, string] => Boolean(entry[1]),
  );

  return (
    <section
      aria-labelledby="explore-stays-heading"
      className="space-y-6 rounded-2xl border border-border bg-surface-elevated p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Explore Stays
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="explore-stays-heading"
              className="text-lg font-bold tracking-tight text-ink sm:text-xl"
            >
              Find a place to stay
            </h2>
            {loadError === null ? (
              <span className="inline-flex items-center rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 text-xs font-semibold text-ink-muted">
                {formatStayCount(listings.length)}
              </span>
            ) : null}
            {activeFilters ? (
              <span className="inline-flex items-center rounded-full border border-accent/30 bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-accent">
                Filtered
              </span>
            ) : null}
          </div>
          <p className="text-sm leading-relaxed text-ink-muted">
            Search published stays by destination, dates, guests, nightly rate,
            property type, and amenities.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSearchSubmit}
        noValidate
        className="space-y-4 rounded-xl border border-border bg-surface p-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <div className="min-w-0 sm:col-span-2 lg:col-span-4">
            <label
              htmlFor="explore-q"
              className="block text-xs font-semibold text-ink"
            >
              Location or keyword
            </label>
            <input
              id="explore-q"
              name="q"
              type="search"
              maxLength={MAX_SEARCH_QUERY_LENGTH}
              value={draft.q}
              onChange={(event) => {
                const value = event.target.value;
                updateDraft((current) => ({ ...current, q: value }));
              }}
              placeholder="City, neighborhood, or title"
              aria-invalid={Boolean(validationErrors.q)}
              aria-describedby={validationErrors.q ? "explore-q-error" : undefined}
              className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            {validationErrors.q ? (
              <p id="explore-q-error" className="mt-1 text-xs text-danger">
                {validationErrors.q}
              </p>
            ) : null}
          </div>

          <div className="min-w-0 lg:col-span-2">
            <label
              htmlFor="explore-check-in"
              className="block text-xs font-semibold text-ink"
            >
              Check-in
            </label>
            <input
              id="explore-check-in"
              name="check_in"
              type="date"
              value={draft.checkIn}
              onChange={(event) => {
                const value = event.target.value;
                updateDraft((current) => ({ ...current, checkIn: value }));
              }}
              aria-invalid={Boolean(validationErrors.dates)}
              aria-describedby={
                validationErrors.dates ? "explore-dates-error" : undefined
              }
              className="mt-1.5 min-h-11 w-full min-w-0 rounded-xl border border-border bg-surface-elevated px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </div>

          <div className="min-w-0 lg:col-span-2">
            <label
              htmlFor="explore-check-out"
              className="block text-xs font-semibold text-ink"
            >
              Check-out
            </label>
            <input
              id="explore-check-out"
              name="check_out"
              type="date"
              value={draft.checkOut}
              min={draft.checkIn || undefined}
              onChange={(event) => {
                const value = event.target.value;
                updateDraft((current) => ({ ...current, checkOut: value }));
              }}
              aria-invalid={Boolean(validationErrors.dates)}
              aria-describedby={
                validationErrors.dates ? "explore-dates-error" : undefined
              }
              className="mt-1.5 min-h-11 w-full min-w-0 rounded-xl border border-border bg-surface-elevated px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </div>

          <div className="min-w-0 lg:col-span-2">
            <label
              htmlFor="explore-guests"
              className="block text-xs font-semibold text-ink"
            >
              Guests
            </label>
            <input
              id="explore-guests"
              name="guests"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_SEARCH_GUESTS}
              step={1}
              value={draft.guests}
              onChange={(event) => {
                const value = event.target.value;
                updateDraft((current) => ({ ...current, guests: value }));
              }}
              placeholder="Any"
              aria-invalid={Boolean(validationErrors.guests)}
              aria-describedby={
                validationErrors.guests ? "explore-guests-error" : undefined
              }
              className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            {validationErrors.guests ? (
              <p id="explore-guests-error" className="mt-1 text-xs text-danger">
                {validationErrors.guests}
              </p>
            ) : null}
          </div>

          <div className="flex items-end lg:col-span-2">
            <button
              type="submit"
              disabled={isSearching}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {isSearching ? "Searching..." : "Search"}
            </button>
          </div>
        </div>

        {validationErrors.dates ? (
          <p id="explore-dates-error" className="text-xs font-medium text-danger">
            {validationErrors.dates}
          </p>
        ) : null}

        <div className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0">
            <label
              htmlFor="explore-min-price"
              className="block text-xs font-semibold text-ink"
            >
              Min price ($)
            </label>
            <input
              id="explore-min-price"
              name="min_price"
              type="text"
              inputMode="decimal"
              value={draft.minPrice}
              onChange={(event) => {
                const value = event.target.value;
                updateDraft((current) => ({ ...current, minPrice: value }));
              }}
              placeholder="e.g. 80"
              aria-invalid={Boolean(
                validationErrors.minPrice || validationErrors.priceRange,
              )}
              aria-describedby={
                validationErrors.minPrice
                  ? "explore-min-price-error"
                  : validationErrors.priceRange
                    ? "explore-price-range-error"
                    : undefined
              }
              className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            {validationErrors.minPrice ? (
              <p
                id="explore-min-price-error"
                className="mt-1 text-xs text-danger"
              >
                {validationErrors.minPrice}
              </p>
            ) : null}
          </div>

          <div className="min-w-0">
            <label
              htmlFor="explore-max-price"
              className="block text-xs font-semibold text-ink"
            >
              Max price ($)
            </label>
            <input
              id="explore-max-price"
              name="max_price"
              type="text"
              inputMode="decimal"
              value={draft.maxPrice}
              onChange={(event) => {
                const value = event.target.value;
                updateDraft((current) => ({ ...current, maxPrice: value }));
              }}
              placeholder="e.g. 250"
              aria-invalid={Boolean(
                validationErrors.maxPrice || validationErrors.priceRange,
              )}
              aria-describedby={
                validationErrors.maxPrice
                  ? "explore-max-price-error"
                  : validationErrors.priceRange
                    ? "explore-price-range-error"
                    : undefined
              }
              className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            {validationErrors.maxPrice ? (
              <p
                id="explore-max-price-error"
                className="mt-1 text-xs text-danger"
              >
                {validationErrors.maxPrice}
              </p>
            ) : null}
          </div>

          <div className="min-w-0">
            <label
              htmlFor="explore-property-type"
              className="block text-xs font-semibold text-ink"
            >
              Property type
            </label>
            <select
              id="explore-property-type"
              name="property_type"
              value={draft.propertyType}
              onChange={(event) => {
                const value = event.target.value as "" | PropertyType;
                updateDraft((current) => ({ ...current, propertyType: value }));
              }}
              className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <option value="">Any property type</option>
              {PROPERTY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {PROPERTY_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0">
            <label
              htmlFor="explore-sort"
              className="block text-xs font-semibold text-ink"
            >
              Sort by
            </label>
            <select
              id="explore-sort"
              name="sort"
              value={draft.sort}
              onChange={(event) =>
                handleSortChange(event.target.value as PublicListingSort)
              }
              className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {PUBLIC_LISTING_SORTS.map((sortOption) => (
                <option key={sortOption} value={sortOption}>
                  {PUBLIC_LISTING_SORT_LABELS[sortOption]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {validationErrors.priceRange ? (
          <p
            id="explore-price-range-error"
            className="text-xs font-medium text-danger"
          >
            {validationErrors.priceRange}
          </p>
        ) : null}

        <fieldset className="border-t border-border pt-4">
          <legend className="text-xs font-semibold text-ink">Amenities</legend>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {LISTING_AMENITIES.map((amenity) => {
              const checked = draft.amenities.includes(amenity);
              const checkboxId = `explore-amenity-${amenity}`;
              return (
                <label
                  key={amenity}
                  htmlFor={checkboxId}
                  className={
                    checked
                      ? "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-accent bg-accent/10 px-3 py-2 text-xs font-semibold text-accent transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
                      : "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-subtle has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
                  }
                >
                  <input
                    id={checkboxId}
                    type="checkbox"
                    name="amenities"
                    value={amenity}
                    checked={checked}
                    onChange={() => handleToggleAmenity(amenity)}
                    className="h-4 w-4 accent-accent"
                  />
                  <span>{AMENITY_LABELS[amenity]}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border pt-3">
          <p className="text-xs text-ink-muted">
            {isSearching
              ? "Updating stays..."
              : "Apply filters with Search or reset anytime."}
          </p>
          <button
            type="button"
            onClick={handleClearFilters}
            disabled={isSearching}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Clear filters
          </button>
        </div>

        {validationEntries.length > 0 ? (
          <div
            role="alert"
            className="rounded-xl border border-danger-border bg-danger-surface px-4 py-3 text-sm text-danger"
          >
            <p className="font-semibold">Please fix the filter fields above:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
              {validationEntries.map(([field, message]) => (
                <li key={field}>{message}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </form>

      {isSearching ? (
        <p
          role="status"
          aria-live="polite"
          className="text-sm font-medium text-ink-muted"
        >
          Searching published stays...
        </p>
      ) : null}

      {loadError !== null ? (
        <div
          role="alert"
          className="rounded-xl border border-danger-border bg-danger-surface p-4 sm:p-5"
        >
          <p className="text-sm font-semibold text-danger">
            Unable to load published stays
          </p>
          <p className="mt-1 text-sm leading-relaxed text-danger">
            {loadError}
          </p>
          <div className="mt-4">
            <button
              type="button"
              onClick={handleRetry}
              disabled={isSearching}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {isSearching ? "Retrying..." : "Retry"}
            </button>
          </div>
        </div>
      ) : listings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface p-6 text-center sm:p-8">
          <h3 className="text-base font-semibold text-ink">
            No published stays match your filters
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-muted">
            Try widening your price range, picking different travel dates, or
            clearing your selected amenities.
          </p>
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={handleClearFilters}
              disabled={isSearching}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Clear filters
            </button>
          </div>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {listings.map((listing) => {
            const coverPhoto =
              listing.photos.find((photo) => photo.sort_order === 0) ??
              listing.photos[0] ??
              null;
            const coverSrc = resolveListingPhotoSrc(coverPhoto?.url, apiBaseUrl);
            const showCoverImage =
              coverSrc !== null && !failedImageUrls[coverSrc];
            const detailHref = buildListingDetailHref(
              listing.id,
              appliedFilters,
            );
            const visibleAmenities = listing.amenities.slice(
              0,
              MAX_CARD_AMENITY_CHIPS,
            );
            const extraAmenityCount =
              listing.amenities.length - visibleAmenities.length;
            const isFavorited =
              favoriteOverrides[listing.id] ?? listing.is_favorited;

            return (
              <li key={listing.id} className="min-w-0">
                <article
                  aria-label={listing.title}
                  className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface transition-colors hover:border-ink-muted/40"
                >
                  <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden border-b border-border bg-surface-subtle">
                    {showCoverImage ? (
                      <Image
                        src={coverSrc}
                        alt={`${listing.title} cover photo`}
                        width={640}
                        height={480}
                        unoptimized
                        className="h-full w-full object-cover"
                        onError={() => {
                          setFailedImageUrls((prev) =>
                            prev[coverSrc]
                              ? prev
                              : { ...prev, [coverSrc]: true },
                          );
                        }}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center px-4 text-center">
                        <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                          No photo available
                        </span>
                      </div>
                    )}

                    <div className="absolute left-3 right-16 top-3 flex flex-wrap gap-1.5">
                      <span className="inline-flex items-center rounded-full border border-border bg-surface-elevated/95 px-2.5 py-0.5 text-xs font-semibold text-ink">
                        {PROPERTY_TYPE_LABELS[listing.property_type]}
                      </span>
                      {listing.min_nights > 1 ? (
                        <span className="inline-flex items-center rounded-full border border-warning-border bg-warning-surface/95 px-2.5 py-0.5 text-xs font-semibold text-warning">
                          Min {listing.min_nights} nights
                        </span>
                      ) : null}
                    </div>

                    <div className="absolute right-3 top-3 z-10">
                      <FavoriteToggleButton
                        apiBaseUrl={apiBaseUrl}
                        listingId={listing.id}
                        initialIsFavorited={isFavorited}
                        isAuthenticated={isAuthenticated}
                        variant="icon"
                        onToggleChange={(nextValue) => {
                          handleFavoriteToggle(listing.id, nextValue);
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-4 p-4">
                    <div className="min-w-0 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="min-w-0 flex-1 break-words text-base font-semibold leading-snug text-ink">
                          <Link
                            href={detailHref}
                            className="rounded-sm hover:text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          >
                            {listing.title}
                          </Link>
                        </h3>
                        <span
                          aria-label={
                            listing.avg_rating === null
                              ? "New listing"
                              : `Rated ${listing.avg_rating.toFixed(1)} out of 5`
                          }
                          className="inline-flex shrink-0 items-center rounded-full border border-border bg-surface-elevated px-2 py-0.5 text-xs font-semibold text-ink"
                        >
                          {listing.avg_rating !== null ? (
                            <span aria-hidden="true" className="mr-1 text-accent">
                              ★
                            </span>
                          ) : null}
                          {formatRatingSummary(
                            listing.avg_rating,
                            listing.review_count,
                          )}
                        </span>
                      </div>

                      <p className="break-words text-sm text-ink-muted">
                        {listing.neighborhood}, {listing.city}
                      </p>

                      <p className="text-xs text-ink-muted">
                        {formatGuestCapacity(listing.max_guests)}
                      </p>

                      {visibleAmenities.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {visibleAmenities.map((amenity) => (
                            <span
                              key={amenity}
                              className="inline-flex items-center rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-xs text-ink-muted"
                            >
                              {AMENITY_LABELS[amenity]}
                            </span>
                          ))}
                          {extraAmenityCount > 0 ? (
                            <span className="inline-flex items-center rounded-md border border-border bg-surface-subtle px-2 py-0.5 text-xs text-ink-muted">
                              +{extraAmenityCount} more
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                      <p className="text-sm font-bold text-ink">
                        {formatNightlyRate(listing.nightly_price_cents)}
                      </p>
                      <Link
                        href={detailHref}
                        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        View details
                      </Link>
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
