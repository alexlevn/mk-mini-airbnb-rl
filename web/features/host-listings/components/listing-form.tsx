"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { extractZodFieldErrors } from "@/lib/api/auth";
import { isAbortError } from "@/lib/api/health";
import {
  AMENITY_LABELS,
  CANCELLATION_POLICIES,
  CANCELLATION_POLICY_LABELS,
  LISTING_AMENITIES,
  PROPERTY_TYPES,
  PROPERTY_TYPE_LABELS,
  PUBLISH_FIELD_LABELS,
  createHostListing,
  createHostListingInputSchema,
  extractMissingPublishFields,
  formatCentsForInput,
  parseUsdDollarsToCents,
  updateHostListing,
  updateHostListingInputSchema,
} from "@/lib/api/listings";
import type {
  CancellationPolicy,
  FieldErrors,
  HostListing,
  ListingAmenity,
  PropertyType,
} from "@/types/api";

type ListingFormProps =
  | {
      apiBaseUrl: string;
      mode: "create";
      onSaved: (listing: HostListing) => void;
      onSessionExpired: () => void;
    }
  | {
      apiBaseUrl: string;
      mode: "edit";
      listing: HostListing;
      onSaved: (listing: HostListing) => void;
      onSessionExpired: () => void;
    };

interface FormAlert {
  kind: "network" | "api" | "publish";
  message: string;
  missingFields: string[];
}

interface ListingFormFields {
  title: string;
  description: string;
  propertyType: PropertyType;
  city: string;
  neighborhood: string;
  fullAddress: string;
  checkInInstructions: string;
  houseRules: string;
  maxGuests: string;
  bedrooms: string;
  beds: string;
  bathrooms: string;
  amenities: ListingAmenity[];
  nightlyPrice: string;
  cleaningFee: string;
  minNights: string;
  cancellationPolicy: CancellationPolicy;
}

const TITLE_MAX_LENGTH = 120;
const DESCRIPTION_MAX_LENGTH = 4000;
const CHECK_IN_MAX_LENGTH = 1000;
const HOUSE_RULES_MAX_LENGTH = 1000;
const WHOLE_NUMBER_RE = /^\d+$/;
const DECIMAL_NUMBER_RE = /^\d+(?:\.\d+)?$/;

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

const KNOWN_FIELD_KEYS = [
  "title",
  "description",
  "property_type",
  "city",
  "neighborhood",
  "full_address",
  "check_in_instructions",
  "house_rules",
  "max_guests",
  "bedrooms",
  "beds",
  "bathrooms",
  "amenities",
  "nightly_price_cents",
  "cleaning_fee_cents",
  "min_nights",
  "cancellation_policy",
] as const;

function createEmptyFields(): ListingFormFields {
  return {
    title: "",
    description: "",
    propertyType: "apartment",
    city: "",
    neighborhood: "",
    fullAddress: "",
    checkInInstructions: "",
    houseRules: "",
    maxGuests: "2",
    bedrooms: "1",
    beds: "1",
    bathrooms: "1",
    amenities: [],
    nightlyPrice: "",
    cleaningFee: "0",
    minNights: "1",
    cancellationPolicy: "flexible",
  };
}

function fieldsFromListing(listing: HostListing): ListingFormFields {
  return {
    title: listing.title,
    description: listing.description,
    propertyType: listing.property_type,
    city: listing.city,
    neighborhood: listing.neighborhood,
    fullAddress: listing.full_address,
    checkInInstructions: listing.check_in_instructions ?? "",
    houseRules: listing.house_rules ?? "",
    maxGuests: String(listing.max_guests),
    bedrooms: String(listing.bedrooms),
    beds: String(listing.beds),
    bathrooms: String(listing.bathrooms),
    amenities: [...listing.amenities],
    nightlyPrice: formatCentsForInput(listing.nightly_price_cents),
    cleaningFee: formatCentsForInput(listing.cleaning_fee_cents),
    minNights: String(listing.min_nights),
    cancellationPolicy: listing.cancellation_policy,
  };
}

function amenitiesEqual(
  left: readonly ListingAmenity[],
  right: readonly ListingAmenity[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((item, index) => item === right[index]);
}

function parseWholeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!WHOLE_NUMBER_RE.test(trimmed)) {
    return null;
  }
  const value = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(value) ? value : null;
}

function parseBathrooms(raw: string): number | null {
  const trimmed = raw.trim();
  if (!DECIMAL_NUMBER_RE.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function ListingForm(props: ListingFormProps) {
  const { apiBaseUrl, mode, onSaved, onSessionExpired } = props;
  const listing = props.mode === "edit" ? props.listing : undefined;
  const serverFields =
    props.mode === "edit"
      ? fieldsFromListing(props.listing)
      : createEmptyFields();

  const [fields, setFields] = useState<ListingFormFields>(serverFields);
  const [lastServerListingKey, setLastServerListingKey] = useState<string>(
    listing ? `${listing.id}:${listing.updated_at}` : "create",
  );
  const [lastServerFields, setLastServerFields] =
    useState<ListingFormFields>(serverFields);

  // Sync untouched fields when server listing refreshes without wiping unsaved edits.
  const currentServerKey = listing
    ? `${listing.id}:${listing.updated_at}`
    : "create";
  if (mode === "edit" && listing && currentServerKey !== lastServerListingKey) {
    const isDifferentListing =
      !lastServerListingKey.startsWith(`${listing.id}:`);
    setFields((current) => {
      if (isDifferentListing) {
        return serverFields;
      }
      return {
        title:
          current.title === lastServerFields.title
            ? serverFields.title
            : current.title,
        description:
          current.description === lastServerFields.description
            ? serverFields.description
            : current.description,
        propertyType:
          current.propertyType === lastServerFields.propertyType
            ? serverFields.propertyType
            : current.propertyType,
        city:
          current.city === lastServerFields.city
            ? serverFields.city
            : current.city,
        neighborhood:
          current.neighborhood === lastServerFields.neighborhood
            ? serverFields.neighborhood
            : current.neighborhood,
        fullAddress:
          current.fullAddress === lastServerFields.fullAddress
            ? serverFields.fullAddress
            : current.fullAddress,
        checkInInstructions:
          current.checkInInstructions === lastServerFields.checkInInstructions
            ? serverFields.checkInInstructions
            : current.checkInInstructions,
        houseRules:
          current.houseRules === lastServerFields.houseRules
            ? serverFields.houseRules
            : current.houseRules,
        maxGuests:
          current.maxGuests === lastServerFields.maxGuests
            ? serverFields.maxGuests
            : current.maxGuests,
        bedrooms:
          current.bedrooms === lastServerFields.bedrooms
            ? serverFields.bedrooms
            : current.bedrooms,
        beds:
          current.beds === lastServerFields.beds
            ? serverFields.beds
            : current.beds,
        bathrooms:
          current.bathrooms === lastServerFields.bathrooms
            ? serverFields.bathrooms
            : current.bathrooms,
        amenities: amenitiesEqual(current.amenities, lastServerFields.amenities)
          ? serverFields.amenities
          : current.amenities,
        nightlyPrice:
          current.nightlyPrice === lastServerFields.nightlyPrice
            ? serverFields.nightlyPrice
            : current.nightlyPrice,
        cleaningFee:
          current.cleaningFee === lastServerFields.cleaningFee
            ? serverFields.cleaningFee
            : current.cleaningFee,
        minNights:
          current.minNights === lastServerFields.minNights
            ? serverFields.minNights
            : current.minNights,
        cancellationPolicy:
          current.cancellationPolicy === lastServerFields.cancellationPolicy
            ? serverFields.cancellationPolicy
            : current.cancellationPolicy,
      };
    });
    setLastServerListingKey(currentServerKey);
    setLastServerFields(serverFields);
  }

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formAlert, setFormAlert] = useState<FormAlert | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Ref lock prevents duplicate submits within the same render; state drives disabled UI.
  const submittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  const clearFieldFeedback = useCallback((fieldKey: string) => {
    setFieldErrors((current) => {
      if (!current[fieldKey]) {
        return current;
      }
      const next = { ...current };
      delete next[fieldKey];
      return next;
    });
    setFormAlert(null);
    setStatusMessage(null);
  }, []);

  const toggleAmenity = useCallback(
    (amenity: ListingAmenity) => {
      setFields((current) => {
        const hasAmenity = current.amenities.includes(amenity);
        const nextAmenities = hasAmenity
          ? current.amenities.filter((item) => item !== amenity)
          : [...current.amenities, amenity];
        return {
          ...current,
          amenities: nextAmenities,
        };
      });
      clearFieldFeedback("amenities");
    },
    [clearFieldFeedback],
  );

  const submitListing = useCallback(async () => {
    if (submittingRef.current) {
      return;
    }

    const parseErrors: FieldErrors = {};

    const maxGuests = parseWholeNumber(fields.maxGuests);
    if (maxGuests === null) {
      parseErrors.max_guests = "Max guests must be a whole number.";
    }

    const bedrooms = parseWholeNumber(fields.bedrooms);
    if (bedrooms === null) {
      parseErrors.bedrooms = "Bedrooms must be a whole number.";
    }

    const beds = parseWholeNumber(fields.beds);
    if (beds === null) {
      parseErrors.beds = "Beds must be a whole number.";
    }

    const bathrooms = parseBathrooms(fields.bathrooms);
    if (bathrooms === null) {
      parseErrors.bathrooms =
        "Bathrooms must be a number in 0.5 increments (e.g., 1 or 1.5).";
    }

    const nightlyPriceCents = parseUsdDollarsToCents(fields.nightlyPrice);
    if (nightlyPriceCents === null) {
      parseErrors.nightly_price_cents =
        "Nightly price must be a valid USD amount (e.g., 120 or 120.50).";
    }

    const cleaningFeeCents =
      fields.cleaningFee.trim().length === 0
        ? 0
        : parseUsdDollarsToCents(fields.cleaningFee);
    if (cleaningFeeCents === null) {
      parseErrors.cleaning_fee_cents =
        "Cleaning fee must be a valid USD amount (e.g., 0 or 35.50).";
    }

    const minNights = parseWholeNumber(fields.minNights);
    if (minNights === null) {
      parseErrors.min_nights = "Minimum nights must be a whole number.";
    }

    const rawCandidate = {
      title: fields.title,
      description: fields.description,
      property_type: fields.propertyType,
      city: fields.city,
      neighborhood: fields.neighborhood,
      full_address: fields.fullAddress,
      check_in_instructions: fields.checkInInstructions,
      house_rules: fields.houseRules,
      max_guests: maxGuests ?? -1,
      bedrooms: bedrooms ?? -1,
      beds: beds ?? -1,
      bathrooms: bathrooms ?? -1,
      amenities: fields.amenities,
      nightly_price_cents: nightlyPriceCents ?? -1,
      cleaning_fee_cents: cleaningFeeCents ?? -1,
      min_nights: minNights ?? -1,
      cancellation_policy: fields.cancellationPolicy,
    };

    const createParsed =
      mode === "create"
        ? createHostListingInputSchema.safeParse(rawCandidate)
        : null;
    const editParsed =
      mode === "edit"
        ? updateHostListingInputSchema.safeParse(rawCandidate)
        : null;
    const activeParsed = createParsed ?? editParsed;

    if (!activeParsed || !activeParsed.success || Object.keys(parseErrors).length > 0) {
      const zodErrors =
        activeParsed && !activeParsed.success
          ? extractZodFieldErrors(activeParsed.error)
          : {};
      const mergedErrors: FieldErrors = {
        ...zodErrors,
        ...parseErrors,
      };
      setStatusMessage(null);
      if (Object.keys(mergedErrors).length > 0) {
        setFieldErrors(mergedErrors);
        setFormAlert(null);
      } else {
        setFieldErrors({});
        setFormAlert({
          kind: "api",
          message:
            (activeParsed && !activeParsed.success
              ? activeParsed.error.issues[0]?.message
              : undefined) ||
            "Please check your listing details and try again.",
          missingFields: [],
        });
      }
      return;
    }

    if (mode === "edit" && !listing) {
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setFieldErrors({});
    setFormAlert(null);
    setStatusMessage(null);

    requestIdRef.current += 1;
    const currentRequestId = requestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result =
        createParsed && createParsed.success
          ? await createHostListing(createParsed.data, {
              baseUrl: apiBaseUrl,
              signal: controller.signal,
            })
          : editParsed && editParsed.success && listing
            ? await updateHostListing(listing.id, editParsed.data, {
                baseUrl: apiBaseUrl,
                signal: controller.signal,
              })
            : null;

      if (!result) {
        return;
      }

      if (requestIdRef.current !== currentRequestId) {
        return;
      }

      if (result.ok) {
        const saved = result.data.listing;
        const savedFields = fieldsFromListing(saved);
        setFields(savedFields);
        setLastServerListingKey(`${saved.id}:${saved.updated_at}`);
        setLastServerFields(savedFields);
        setStatusMessage(
          mode === "create" ? "Draft listing created." : "Listing changes saved.",
        );
        onSaved(saved);
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        setFormAlert({
          kind: "api",
          message: result.message,
          missingFields: [],
        });
        onSessionExpired();
        return;
      }

      if (result.kind === "network") {
        setFormAlert({
          kind: "network",
          message: result.message,
          missingFields: [],
        });
        return;
      }

      if (result.code === "PUBLISH_REQUIREMENTS_NOT_MET") {
        const missingFields = extractMissingPublishFields(result.details);
        setFormAlert({
          kind: "publish",
          message:
            result.message ||
            "Published listings must keep all required details filled in.",
          missingFields,
        });
        return;
      }

      const visibleFieldErrors: FieldErrors = {};
      for (const key of KNOWN_FIELD_KEYS) {
        if (result.fieldErrors[key]) {
          visibleFieldErrors[key] = result.fieldErrors[key];
        }
      }

      if (Object.keys(visibleFieldErrors).length > 0) {
        setFieldErrors(visibleFieldErrors);
      } else {
        setFormAlert({
          kind: "api",
          message: result.message,
          missingFields: [],
        });
      }
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        requestIdRef.current === currentRequestId
      ) {
        setFormAlert({
          kind: "network",
          message: NETWORK_ERROR_MESSAGE,
          missingFields: [],
        });
      }
    } finally {
      if (requestIdRef.current === currentRequestId) {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  }, [apiBaseUrl, fields, listing, mode, onSaved, onSessionExpired]);

  const inputClasses =
    "block min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  const textareaClasses =
    "block w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  return (
    <section
      aria-labelledby="listing-details-heading"
      className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
    >
      <div className="space-y-1">
        <h2
          id="listing-details-heading"
          className="text-base font-semibold text-ink sm:text-lg"
        >
          Listing details
        </h2>
        <p className="text-sm leading-relaxed text-ink-muted">
          {mode === "create"
            ? "Describe your place, capacity, pricing, and policies. New listings start as a draft so you can upload photos before publishing."
            : "Update your listing attributes below. Published listings must keep all required details complete."}
        </p>
      </div>

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submitListing();
        }}
        className="mt-5 space-y-6"
      >
        {statusMessage ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-success-border bg-success-surface p-3.5 text-sm font-medium text-success"
          >
            {statusMessage}
          </div>
        ) : null}

        {formAlert ? (
          <div
            role="alert"
            className={
              formAlert.kind === "publish"
                ? "rounded-xl border border-warning-border bg-warning-surface p-3.5 text-sm text-warning"
                : "rounded-xl border border-danger-border bg-danger-surface p-3.5 text-sm text-danger"
            }
          >
            <p className="font-medium leading-relaxed">{formAlert.message}</p>
            {formAlert.missingFields.length > 0 ? (
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {formAlert.missingFields.map((field) => (
                  <li key={field}>{PUBLISH_FIELD_LABELS[field] ?? field}</li>
                ))}
              </ul>
            ) : null}
            {formAlert.kind === "network" ? (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    void submitListing();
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

        <div className="space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Basics
          </h3>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="listing-title"
                className="block text-sm font-medium text-ink"
              >
                Title
              </label>
              <span
                id="listing-title-count"
                className={
                  fields.title.length > TITLE_MAX_LENGTH
                    ? "text-xs font-semibold text-danger"
                    : "text-xs text-ink-muted"
                }
              >
                {fields.title.length} / {TITLE_MAX_LENGTH}
              </span>
            </div>
            <input
              id="listing-title"
              name="title"
              type="text"
              required
              value={fields.title}
              onChange={(event) => {
                setFields((current) => ({
                  ...current,
                  title: event.target.value,
                }));
                clearFieldFeedback("title");
              }}
              aria-invalid={Boolean(fieldErrors.title)}
              aria-describedby={
                fieldErrors.title
                  ? "listing-title-error listing-title-count"
                  : "listing-title-count"
              }
              placeholder="Sunlit Downtown Loft with Balcony"
              className={inputClasses}
            />
            {fieldErrors.title ? (
              <p
                id="listing-title-error"
                role="alert"
                className="text-sm text-danger"
              >
                {fieldErrors.title}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="listing-description"
                className="block text-sm font-medium text-ink"
              >
                Description
              </label>
              <span
                id="listing-description-count"
                className={
                  fields.description.length > DESCRIPTION_MAX_LENGTH
                    ? "text-xs font-semibold text-danger"
                    : "text-xs text-ink-muted"
                }
              >
                {fields.description.length} / {DESCRIPTION_MAX_LENGTH}
              </span>
            </div>
            <textarea
              id="listing-description"
              name="description"
              rows={4}
              value={fields.description}
              onChange={(event) => {
                setFields((current) => ({
                  ...current,
                  description: event.target.value,
                }));
                clearFieldFeedback("description");
              }}
              aria-invalid={Boolean(fieldErrors.description)}
              aria-describedby={
                fieldErrors.description
                  ? "listing-description-error listing-description-count"
                  : "listing-description-count"
              }
              placeholder="Highlight the layout, natural light, neighborhood highlights, and what guests can expect."
              className={textareaClasses}
            />
            {fieldErrors.description ? (
              <p
                id="listing-description-error"
                role="alert"
                className="text-sm text-danger"
              >
                {fieldErrors.description}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="listing-property-type"
              className="block text-sm font-medium text-ink"
            >
              Property type
            </label>
            <select
              id="listing-property-type"
              name="property_type"
              value={fields.propertyType}
              onChange={(event) => {
                setFields((current) => ({
                  ...current,
                  propertyType: event.target.value as PropertyType,
                }));
                clearFieldFeedback("property_type");
              }}
              aria-invalid={Boolean(fieldErrors.property_type)}
              aria-describedby={
                fieldErrors.property_type
                  ? "listing-property-type-error"
                  : undefined
              }
              className={inputClasses}
            >
              {PROPERTY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {PROPERTY_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
            {fieldErrors.property_type ? (
              <p
                id="listing-property-type-error"
                role="alert"
                className="text-sm text-danger"
              >
                {fieldErrors.property_type}
              </p>
            ) : null}
          </div>
        </div>

        <div className="space-y-4 border-t border-border pt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Location & Access
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="listing-city"
                className="block text-sm font-medium text-ink"
              >
                City
              </label>
              <input
                id="listing-city"
                name="city"
                type="text"
                required
                value={fields.city}
                onChange={(event) => {
                  setFields((current) => ({
                    ...current,
                    city: event.target.value,
                  }));
                  clearFieldFeedback("city");
                }}
                aria-invalid={Boolean(fieldErrors.city)}
                aria-describedby={
                  fieldErrors.city ? "listing-city-error" : undefined
                }
                placeholder="Austin"
                className={inputClasses}
              />
              {fieldErrors.city ? (
                <p
                  id="listing-city-error"
                  role="alert"
                  className="text-sm text-danger"
                >
                  {fieldErrors.city}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="listing-neighborhood"
                className="block text-sm font-medium text-ink"
              >
                Neighborhood
              </label>
              <input
                id="listing-neighborhood"
                name="neighborhood"
                type="text"
                required
                value={fields.neighborhood}
                onChange={(event) => {
                  setFields((current) => ({
                    ...current,
                    neighborhood: event.target.value,
                  }));
                  clearFieldFeedback("neighborhood");
                }}
                aria-invalid={Boolean(fieldErrors.neighborhood)}
                aria-describedby={
                  fieldErrors.neighborhood
                    ? "listing-neighborhood-error"
                    : undefined
                }
                placeholder="South Congress"
                className={inputClasses}
              />
              {fieldErrors.neighborhood ? (
                <p
                  id="listing-neighborhood-error"
                  role="alert"
                  className="text-sm text-danger"
                >
                  {fieldErrors.neighborhood}
                </p>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="listing-full-address"
              className="block text-sm font-medium text-ink"
            >
              Full street address
            </label>
            <input
              id="listing-full-address"
              name="full_address"
              type="text"
              value={fields.fullAddress}
              onChange={(event) => {
                setFields((current) => ({
                  ...current,
                  fullAddress: event.target.value,
                }));
                clearFieldFeedback("full_address");
              }}
              aria-invalid={Boolean(fieldErrors.full_address)}
              aria-describedby={
                fieldErrors.full_address
                  ? "listing-full-address-error listing-full-address-help"
                  : "listing-full-address-help"
              }
              placeholder="412 South Congress Ave, Unit 5B"
              className={inputClasses}
            />
            <p
              id="listing-full-address-help"
              className="text-xs text-ink-muted"
            >
              Private until confirmed: hidden from public listings and shared
              only after a reservation is confirmed.
            </p>
            {fieldErrors.full_address ? (
              <p
                id="listing-full-address-error"
                role="alert"
                className="text-sm text-danger"
              >
                {fieldErrors.full_address}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="listing-check-in-instructions"
                className="block text-sm font-medium text-ink"
              >
                Check-in instructions
              </label>
              <span className="text-xs text-ink-muted">
                {fields.checkInInstructions.length} / {CHECK_IN_MAX_LENGTH}
              </span>
            </div>
            <textarea
              id="listing-check-in-instructions"
              name="check_in_instructions"
              rows={3}
              value={fields.checkInInstructions}
              onChange={(event) => {
                setFields((current) => ({
                  ...current,
                  checkInInstructions: event.target.value,
                }));
                clearFieldFeedback("check_in_instructions");
              }}
              aria-invalid={Boolean(fieldErrors.check_in_instructions)}
              aria-describedby={
                fieldErrors.check_in_instructions
                  ? "listing-check-in-error listing-check-in-help"
                  : "listing-check-in-help"
              }
              placeholder="Smart lock keypad instructions or front desk details (optional)."
              className={textareaClasses}
            />
            <p id="listing-check-in-help" className="text-xs text-ink-muted">
              Optional. Hidden from guests until a reservation is confirmed.
            </p>
            {fieldErrors.check_in_instructions ? (
              <p
                id="listing-check-in-error"
                role="alert"
                className="text-sm text-danger"
              >
                {fieldErrors.check_in_instructions}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="listing-house-rules"
                className="block text-sm font-medium text-ink"
              >
                House rules
              </label>
              <span className="text-xs text-ink-muted">
                {fields.houseRules.length} / {HOUSE_RULES_MAX_LENGTH}
              </span>
            </div>
            <textarea
              id="listing-house-rules"
              name="house_rules"
              rows={3}
              value={fields.houseRules}
              onChange={(event) => {
                setFields((current) => ({
                  ...current,
                  houseRules: event.target.value,
                }));
                clearFieldFeedback("house_rules");
              }}
              aria-invalid={Boolean(fieldErrors.house_rules)}
              aria-describedby={
                fieldErrors.house_rules
                  ? "listing-house-rules-error"
                  : undefined
              }
              placeholder="Quiet hours, smoking policy, or guest expectations (optional)."
              className={textareaClasses}
            />
            {fieldErrors.house_rules ? (
              <p
                id="listing-house-rules-error"
                role="alert"
                className="text-sm text-danger"
              >
                {fieldErrors.house_rules}
              </p>
            ) : null}
          </div>
        </div>

        <div className="space-y-4 border-t border-border pt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Capacity & Amenities
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="listing-max-guests"
                className="block text-sm font-medium text-ink"
              >
                Max guests
              </label>
              <input
                id="listing-max-guests"
                name="max_guests"
                type="number"
                inputMode="numeric"
                min={1}
                max={50}
                step={1}
                required
                value={fields.maxGuests}
                onChange={(event) => {
                  setFields((current) => ({
                    ...current,
                    maxGuests: event.target.value,
                  }));
                  clearFieldFeedback("max_guests");
                }}
                aria-invalid={Boolean(fieldErrors.max_guests)}
                aria-describedby={
                  fieldErrors.max_guests
                    ? "listing-max-guests-error"
                    : undefined
                }
                className={inputClasses}
              />
              {fieldErrors.max_guests ? (
                <p
                  id="listing-max-guests-error"
                  role="alert"
                  className="text-sm text-danger"
                >
                  {fieldErrors.max_guests}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="listing-bedrooms"
                className="block text-sm font-medium text-ink"
              >
                Bedrooms
              </label>
              <input
                id="listing-bedrooms"
                name="bedrooms"
                type="number"
                inputMode="numeric"
                min={0}
                max={50}
                step={1}
                required
                value={fields.bedrooms}
                onChange={(event) => {
                  setFields((current) => ({
                    ...current,
                    bedrooms: event.target.value,
                  }));
                  clearFieldFeedback("bedrooms");
                }}
                aria-invalid={Boolean(fieldErrors.bedrooms)}
                aria-describedby={
                  fieldErrors.bedrooms ? "listing-bedrooms-error" : undefined
                }
                className={inputClasses}
              />
              {fieldErrors.bedrooms ? (
                <p
                  id="listing-bedrooms-error"
                  role="alert"
                  className="text-sm text-danger"
                >
                  {fieldErrors.bedrooms}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="listing-beds"
                className="block text-sm font-medium text-ink"
              >
                Beds
              </label>
              <input
                id="listing-beds"
                name="beds"
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                step={1}
                required
                value={fields.beds}
                onChange={(event) => {
                  setFields((current) => ({
                    ...current,
                    beds: event.target.value,
                  }));
                  clearFieldFeedback("beds");
                }}
                aria-invalid={Boolean(fieldErrors.beds)}
                aria-describedby={
                  fieldErrors.beds ? "listing-beds-error" : undefined
                }
                className={inputClasses}
              />
              {fieldErrors.beds ? (
                <p
                  id="listing-beds-error"
                  role="alert"
                  className="text-sm text-danger"
                >
                  {fieldErrors.beds}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="listing-bathrooms"
                className="block text-sm font-medium text-ink"
              >
                Bathrooms
              </label>
              <input
                id="listing-bathrooms"
                name="bathrooms"
                type="number"
                inputMode="decimal"
                min={0.5}
                max={50}
                step={0.5}
                required
                value={fields.bathrooms}
                onChange={(event) => {
                  setFields((current) => ({
                    ...current,
                    bathrooms: event.target.value,
                  }));
                  clearFieldFeedback("bathrooms");
                }}
                aria-invalid={Boolean(fieldErrors.bathrooms)}
                aria-describedby={
                  fieldErrors.bathrooms
                    ? "listing-bathrooms-error listing-bathrooms-help"
                    : "listing-bathrooms-help"
                }
                className={inputClasses}
              />
              <p id="listing-bathrooms-help" className="text-xs text-ink-muted">
                Use 0.5 increments (for example, 1, 1.5, or 2.5).
              </p>
              {fieldErrors.bathrooms ? (
                <p
                  id="listing-bathrooms-error"
                  role="alert"
                  className="text-sm text-danger"
                >
                  {fieldErrors.bathrooms}
                </p>
              ) : null}
            </div>
          </div>

          <fieldset className="space-y-2.5">
            <legend className="text-sm font-medium text-ink">Amenities</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {LISTING_AMENITIES.map((amenity) => {
                const checked = fields.amenities.includes(amenity);
                const checkboxId = `listing-amenity-${amenity}`;
                return (
                  <label
                    key={amenity}
                    htmlFor={checkboxId}
                    className={
                      checked
                        ? "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-accent bg-surface-subtle px-3.5 py-2 text-sm font-medium text-ink"
                        : "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border bg-surface px-3.5 py-2 text-sm text-ink transition-colors hover:bg-surface-subtle"
                    }
                  >
                    <input
                      id={checkboxId}
                      name="amenities"
                      type="checkbox"
                      value={amenity}
                      checked={checked}
                      onChange={() => {
                        toggleAmenity(amenity);
                      }}
                      className="h-4 w-4 shrink-0 rounded border-border accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    />
                    <span className="min-w-0 break-words">
                      {AMENITY_LABELS[amenity]}
                    </span>
                  </label>
                );
              })}
            </div>
            {fieldErrors.amenities ? (
              <p role="alert" className="text-sm text-danger">
                {fieldErrors.amenities}
              </p>
            ) : null}
          </fieldset>
        </div>

        <div className="space-y-4 border-t border-border pt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Pricing & Policies
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="listing-nightly-price"
                className="block text-sm font-medium text-ink"
              >
                Nightly price (USD)
              </label>
              <input
                id="listing-nightly-price"
                name="nightly_price_cents"
                type="text"
                inputMode="decimal"
                required
                value={fields.nightlyPrice}
                onChange={(event) => {
                  setFields((current) => ({
                    ...current,
                    nightlyPrice: event.target.value,
                  }));
                  clearFieldFeedback("nightly_price_cents");
                }}
                aria-invalid={Boolean(fieldErrors.nightly_price_cents)}
                aria-describedby={
                  fieldErrors.nightly_price_cents
                    ? "listing-nightly-price-error listing-nightly-price-help"
                    : "listing-nightly-price-help"
                }
                placeholder="145"
                className={inputClasses}
              />
              <p
                id="listing-nightly-price-help"
                className="text-xs text-ink-muted"
              >
                Stored as exact integer USD cents. Must be above $0 to publish.
              </p>
              {fieldErrors.nightly_price_cents ? (
                <p
                  id="listing-nightly-price-error"
                  role="alert"
                  className="text-sm text-danger"
                >
                  {fieldErrors.nightly_price_cents}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="listing-cleaning-fee"
                className="block text-sm font-medium text-ink"
              >
                Cleaning fee (USD)
              </label>
              <input
                id="listing-cleaning-fee"
                name="cleaning_fee_cents"
                type="text"
                inputMode="decimal"
                value={fields.cleaningFee}
                onChange={(event) => {
                  setFields((current) => ({
                    ...current,
                    cleaningFee: event.target.value,
                  }));
                  clearFieldFeedback("cleaning_fee_cents");
                }}
                aria-invalid={Boolean(fieldErrors.cleaning_fee_cents)}
                aria-describedby={
                  fieldErrors.cleaning_fee_cents
                    ? "listing-cleaning-fee-error listing-cleaning-fee-help"
                    : "listing-cleaning-fee-help"
                }
                placeholder="0"
                className={inputClasses}
              />
              <p
                id="listing-cleaning-fee-help"
                className="text-xs text-ink-muted"
              >
                Optional one-time fee per stay (enter 0 for no fee).
              </p>
              {fieldErrors.cleaning_fee_cents ? (
                <p
                  id="listing-cleaning-fee-error"
                  role="alert"
                  className="text-sm text-danger"
                >
                  {fieldErrors.cleaning_fee_cents}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="listing-min-nights"
                className="block text-sm font-medium text-ink"
              >
                Minimum nights
              </label>
              <input
                id="listing-min-nights"
                name="min_nights"
                type="number"
                inputMode="numeric"
                min={1}
                max={365}
                step={1}
                required
                value={fields.minNights}
                onChange={(event) => {
                  setFields((current) => ({
                    ...current,
                    minNights: event.target.value,
                  }));
                  clearFieldFeedback("min_nights");
                }}
                aria-invalid={Boolean(fieldErrors.min_nights)}
                aria-describedby={
                  fieldErrors.min_nights
                    ? "listing-min-nights-error"
                    : undefined
                }
                className={inputClasses}
              />
              {fieldErrors.min_nights ? (
                <p
                  id="listing-min-nights-error"
                  role="alert"
                  className="text-sm text-danger"
                >
                  {fieldErrors.min_nights}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="listing-cancellation-policy"
                className="block text-sm font-medium text-ink"
              >
                Cancellation policy
              </label>
              <select
                id="listing-cancellation-policy"
                name="cancellation_policy"
                value={fields.cancellationPolicy}
                onChange={(event) => {
                  setFields((current) => ({
                    ...current,
                    cancellationPolicy: event.target
                      .value as CancellationPolicy,
                  }));
                  clearFieldFeedback("cancellation_policy");
                }}
                aria-invalid={Boolean(fieldErrors.cancellation_policy)}
                aria-describedby={
                  fieldErrors.cancellation_policy
                    ? "listing-cancellation-policy-error"
                    : undefined
                }
                className={inputClasses}
              >
                {CANCELLATION_POLICIES.map((policy) => (
                  <option key={policy} value={policy}>
                    {CANCELLATION_POLICY_LABELS[policy]}
                  </option>
                ))}
              </select>
              {fieldErrors.cancellation_policy ? (
                <p
                  id="listing-cancellation-policy-error"
                  role="alert"
                  className="text-sm text-danger"
                >
                  {fieldErrors.cancellation_policy}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end border-t border-border pt-4">
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            {mode === "create"
              ? isSubmitting
                ? "Saving draft..."
                : "Save draft"
              : isSubmitting
                ? "Saving changes..."
                : "Save changes"}
          </button>
        </div>
      </form>
    </section>
  );
}
