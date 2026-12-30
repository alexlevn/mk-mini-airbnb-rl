"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ListingForm } from "@/features/host-listings/components/listing-form";
import { ListingPhotoManager } from "@/features/host-listings/components/listing-photo-manager";
import { isAbortError } from "@/lib/api/health";
import {
  LISTING_STATUS_LABELS,
  PUBLISH_FIELD_LABELS,
  evaluateClientPublishRequirements,
  extractMissingPublishFields,
  updateHostListingStatus,
} from "@/lib/api/listings";
import { formatNightlyRate } from "@/lib/format";
import type {
  HostListing,
  HostMutableListingStatus,
  ListingStatus,
} from "@/types/api";

type ListingEditorWorkspaceProps =
  | {
      apiBaseUrl: string;
      mode: "create";
    }
  | {
      apiBaseUrl: string;
      mode: "edit";
      initialListing: HostListing;
    };

interface ListingOverride {
  base: HostListing;
  listing: HostListing;
}

interface StatusAlert {
  kind: "publish" | "api" | "network";
  message: string;
  missingFields: string[];
  retryTargetStatus?: HostMutableListingStatus;
}

const STATUS_BADGE_CLASSES: Readonly<Record<ListingStatus, string>> = {
  draft: "border-border bg-surface-subtle text-ink-muted",
  published: "border-success-border bg-success-surface text-success",
  unlisted: "border-warning-border bg-warning-surface text-warning",
  suspended: "border-danger-border bg-danger-surface text-danger",
};

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

function formatPhotoCount(count: number): string {
  return count === 1 ? "1 photo" : `${count} photos`;
}

export function ListingEditorWorkspace(props: ListingEditorWorkspaceProps) {
  const router = useRouter();
  const initialListing = props.mode === "edit" ? props.initialListing : null;

  const [listingOverride, setListingOverride] =
    useState<ListingOverride | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [statusAlert, setStatusAlert] = useState<StatusAlert | null>(null);

  const statusLockRef = useRef(false);
  const statusRequestIdRef = useRef(0);
  const statusAbortRef = useRef<AbortController | null>(null);
  const statusHeadingRef = useRef<HTMLHeadingElement | null>(null);

  // Keep local mutation state until the server prop catches up to the mutated updated_at timestamp.
  const hasNewerOverride =
    initialListing !== null &&
    listingOverride !== null &&
    listingOverride.listing.id === initialListing.id &&
    (listingOverride.base === initialListing ||
      listingOverride.listing.updated_at > initialListing.updated_at);
  const listing = hasNewerOverride ? listingOverride.listing : initialListing;

  useEffect(() => {
    return () => {
      statusRequestIdRef.current += 1;
      statusAbortRef.current?.abort();
    };
  }, []);

  const handleSessionExpired = useCallback(() => {
    router.refresh();
  }, [router]);

  const handleListingChanged = useCallback(
    (updatedListing: HostListing, options?: { refresh?: boolean }) => {
      if (initialListing) {
        setListingOverride({
          base: initialListing,
          listing: updatedListing,
        });
      }
      setStatusAlert(null);
      if (options?.refresh !== false) {
        router.refresh();
      }
    },
    [initialListing, router],
  );

  const handleRefreshRequested = useCallback(() => {
    router.refresh();
  }, [router]);

  const handleCreated = useCallback(
    (createdListing: HostListing) => {
      router.push(`/host/listings/${createdListing.id}/edit`);
      router.refresh();
    },
    [router],
  );

  const handleStatusChange = useCallback(
    async (targetStatus: HostMutableListingStatus) => {
      if (!listing || statusLockRef.current) {
        return;
      }

      statusLockRef.current = true;
      setIsUpdatingStatus(true);
      setStatusNotice(null);
      setStatusAlert(null);

      statusRequestIdRef.current += 1;
      const currentRequestId = statusRequestIdRef.current;
      statusAbortRef.current?.abort();
      const controller = new AbortController();
      statusAbortRef.current = controller;

      try {
        const result = await updateHostListingStatus(listing.id, targetStatus, {
          baseUrl: props.apiBaseUrl,
          signal: controller.signal,
        });

        if (statusRequestIdRef.current !== currentRequestId) {
          return;
        }

        if (result.ok) {
          const updated = result.data.listing;
          if (initialListing) {
            setListingOverride({
              base: initialListing,
              listing: updated,
            });
          }
          setStatusNotice(
            targetStatus === "published"
              ? "Listing published and now visible to guests."
              : targetStatus === "unlisted"
                ? "Listing unlisted and hidden from public search."
                : "Listing moved to draft.",
          );
          router.refresh();
          // Move focus explicitly because status transition buttons unmount on state change.
          statusHeadingRef.current?.focus();
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          setStatusAlert({
            kind: "api",
            message: result.message,
            missingFields: [],
          });
          router.refresh();
          // Move focus explicitly because status transition buttons unmount on state change.
          statusHeadingRef.current?.focus();
          return;
        }

        if (
          result.kind === "api" &&
          result.code === "PUBLISH_REQUIREMENTS_NOT_MET"
        ) {
          const extracted = extractMissingPublishFields(result.details);
          const missingFields =
            extracted.length > 0
              ? extracted
              : evaluateClientPublishRequirements(listing);
          setStatusAlert({
            kind: "publish",
            message:
              result.message ||
              "Complete the required listing details before publishing.",
            missingFields,
          });
          return;
        }

        if (result.kind === "network") {
          setStatusAlert({
            kind: "network",
            message: result.message,
            missingFields: [],
            retryTargetStatus: targetStatus,
          });
          return;
        }

        setStatusAlert({
          kind: "api",
          message: result.message,
          missingFields: [],
        });
      } catch (error) {
        if (
          !isAbortError(error, controller.signal) &&
          statusRequestIdRef.current === currentRequestId
        ) {
          setStatusAlert({
            kind: "network",
            message: NETWORK_ERROR_MESSAGE,
            missingFields: [],
            retryTargetStatus: targetStatus,
          });
        }
      } finally {
        if (statusRequestIdRef.current === currentRequestId) {
          statusLockRef.current = false;
          setIsUpdatingStatus(false);
        }
      }
    },
    [initialListing, listing, props.apiBaseUrl, router],
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/host"
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Back to Host Workspace
        </Link>

        {props.mode === "edit" && listing ? (
          <Link
            href={`/host/listings/${listing.id}/calendar`}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Manage calendar
          </Link>
        ) : null}
      </div>

      {props.mode === "create" ? (
        <>
          <section className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Step 1 of 2
            </p>
            <h2 className="mt-1 text-base font-semibold text-ink sm:text-lg">
              Save your draft first
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
              After saving your draft details, you will move directly to the
              listing editor to upload 1–15 photos, pick a cover image, and
              publish your stay.
            </p>
          </section>

          <ListingForm
            apiBaseUrl={props.apiBaseUrl}
            mode="create"
            onSaved={handleCreated}
            onSessionExpired={handleSessionExpired}
          />
        </>
      ) : listing ? (
        <>
          <section
            aria-label="Listing publication status"
            className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2
                    ref={statusHeadingRef}
                    tabIndex={-1}
                    className="text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:text-lg"
                  >
                    Publication status
                  </h2>
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE_CLASSES[listing.status]}`}
                  >
                    {LISTING_STATUS_LABELS[listing.status]}
                  </span>
                </div>
                <p className="break-words text-sm text-ink-muted">
                  {formatNightlyRate(listing.nightly_price_cents)} ·{" "}
                  {formatPhotoCount(listing.photos.length)}
                </p>
                {listing.status === "suspended" ? (
                  <p className="text-sm font-medium text-danger">
                    This listing is suspended and cannot be published by the
                    host.
                  </p>
                ) : null}
              </div>

              {listing.status !== "suspended" ? (
                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                  {listing.status !== "published" ? (
                    <button
                      type="button"
                      disabled={isUpdatingStatus}
                      onClick={() => {
                        void handleStatusChange("published");
                      }}
                      className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isUpdatingStatus ? "Updating..." : "Publish listing"}
                    </button>
                  ) : null}

                  {listing.status === "published" ? (
                    <button
                      type="button"
                      disabled={isUpdatingStatus}
                      onClick={() => {
                        void handleStatusChange("unlisted");
                      }}
                      className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isUpdatingStatus ? "Updating..." : "Unlist"}
                    </button>
                  ) : null}

                  {listing.status !== "draft" ? (
                    <button
                      type="button"
                      disabled={isUpdatingStatus}
                      onClick={() => {
                        void handleStatusChange("draft");
                      }}
                      className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isUpdatingStatus ? "Updating..." : "Move to draft"}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            {statusNotice ? (
              <div
                role="status"
                aria-live="polite"
                className="mt-4 rounded-xl border border-success-border bg-success-surface p-3.5 text-sm font-medium text-success"
              >
                {statusNotice}
              </div>
            ) : null}

            {statusAlert ? (
              <div
                role="alert"
                className={
                  statusAlert.kind === "publish"
                    ? "mt-4 rounded-xl border border-warning-border bg-warning-surface p-3.5 text-sm text-warning"
                    : "mt-4 rounded-xl border border-danger-border bg-danger-surface p-3.5 text-sm text-danger"
                }
              >
                <p className="font-semibold leading-relaxed">
                  {statusAlert.message}
                </p>
                {statusAlert.missingFields.length > 0 ? (
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {statusAlert.missingFields.map((field) => (
                      <li key={field}>
                        {PUBLISH_FIELD_LABELS[field] ?? field}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {statusAlert.kind === "network" &&
                statusAlert.retryTargetStatus ? (
                  <div className="mt-3">
                    <button
                      type="button"
                      disabled={isUpdatingStatus}
                      onClick={() => {
                        const retryStatus = statusAlert.retryTargetStatus;
                        if (retryStatus) {
                          void handleStatusChange(retryStatus);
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

          <ListingPhotoManager
            apiBaseUrl={props.apiBaseUrl}
            listing={listing}
            onListingChanged={handleListingChanged}
            onRefreshRequested={handleRefreshRequested}
            onSessionExpired={handleSessionExpired}
          />

          <ListingForm
            apiBaseUrl={props.apiBaseUrl}
            mode="edit"
            listing={listing}
            onSaved={handleListingChanged}
            onSessionExpired={handleSessionExpired}
          />
        </>
      ) : null}
    </div>
  );
}
