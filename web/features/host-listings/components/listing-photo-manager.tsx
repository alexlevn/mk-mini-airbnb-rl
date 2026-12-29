"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { isAbortError } from "@/lib/api/health";
import {
  MAX_LISTING_PHOTOS,
  deleteListingPhoto,
  reorderListingPhotos,
  resolveListingPhotoSrc,
  setListingCoverPhoto,
  uploadListingPhoto,
  validateListingPhotoFile,
} from "@/lib/api/listings";
import type { HostListing } from "@/types/api";

interface ListingPhotoManagerProps {
  apiBaseUrl: string;
  listing: HostListing;
  onListingChanged: (
    listing: HostListing,
    options?: { refresh?: boolean },
  ) => void;
  onRefreshRequested: () => void;
  onSessionExpired: () => void;
}

interface PhotoAlert {
  kind: "validation" | "api" | "network";
  message: string;
}

type PendingPhotoAction =
  | { type: "upload"; files: File[] }
  | { type: "cover"; photoId: string }
  | { type: "reorder"; photoIds: string[] }
  | { type: "delete"; photoId: string };

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

export function ListingPhotoManager({
  apiBaseUrl,
  listing,
  onListingChanged,
  onRefreshRequested,
  onSessionExpired,
}: ListingPhotoManagerProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [photoAlert, setPhotoAlert] = useState<PhotoAlert | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [failedImageUrls, setFailedImageUrls] = useState<
    Readonly<Record<string, true>>
  >({});

  // Ref lock prevents concurrent photo mutations within the same render; state drives UI.
  const busyRef = useRef(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const retryActionRef = useRef<PendingPhotoAction | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const sortedPhotos = useMemo(
    () =>
      [...listing.photos].sort(
        (left, right) => left.sort_order - right.sort_order,
      ),
    [listing.photos],
  );

  const photoCount = sortedPhotos.length;
  const isAtLimit = photoCount >= MAX_LISTING_PHOTOS;

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  const runUploadFiles = useCallback(
    async (files: File[]) => {
      if (busyRef.current || files.length === 0) {
        return;
      }

      const remainingSlots = MAX_LISTING_PHOTOS - listing.photos.length;
      if (remainingSlots <= 0) {
        retryActionRef.current = null;
        setCanRetry(false);
        setStatusMessage(null);
        setPhotoAlert({
          kind: "validation",
          message: `A listing can have at most ${MAX_LISTING_PHOTOS} photos.`,
        });
        return;
      }

      const filesToProcess = files.slice(0, remainingSlots);
      const skippedForLimit = files.length - filesToProcess.length;

      busyRef.current = true;
      setIsBusy(true);
      setBusyLabel(
        filesToProcess.length > 1 ? "Uploading photos..." : "Uploading photo...",
      );
      setCanRetry(false);
      setPhotoAlert(null);
      setStatusMessage(null);
      retryActionRef.current = null;

      requestIdRef.current += 1;
      const currentRequestId = requestIdRef.current;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      let uploadedCount = 0;

      try {
        for (let index = 0; index < filesToProcess.length; index += 1) {
          const file = filesToProcess[index];
          if (!file) {
            continue;
          }

          const validation = validateListingPhotoFile(file);
          if (!validation.ok) {
            setPhotoAlert({
              kind: "validation",
              message: validation.message,
            });
            if (uploadedCount > 0) {
              setStatusMessage(
                uploadedCount === 1
                  ? "Uploaded 1 photo."
                  : `Uploaded ${uploadedCount} photos.`,
              );
            }
            return;
          }

          const result = await uploadListingPhoto(listing.id, file, {
            baseUrl: apiBaseUrl,
            signal: controller.signal,
          });

          if (requestIdRef.current !== currentRequestId) {
            return;
          }

          if (result.ok) {
            uploadedCount += 1;
            // Defer router.refresh() until the sequential batch settles to avoid stale out-of-order RSC overwrites.
            onListingChanged(result.data.listing, { refresh: false });
            continue;
          }

          if (result.kind === "api" && result.status === 401) {
            setPhotoAlert({ kind: "api", message: result.message });
            onSessionExpired();
            return;
          }

          if (result.kind === "network") {
            retryActionRef.current = {
              type: "upload",
              files: filesToProcess.slice(index),
            };
            setCanRetry(true);
            setPhotoAlert({ kind: "network", message: result.message });
            if (uploadedCount > 0) {
              setStatusMessage(
                uploadedCount === 1
                  ? "Uploaded 1 photo before the connection failed."
                  : `Uploaded ${uploadedCount} photos before the connection failed.`,
              );
            }
            return;
          }

          setPhotoAlert({ kind: "api", message: result.message });
          if (uploadedCount > 0) {
            setStatusMessage(
              uploadedCount === 1
                ? "Uploaded 1 photo."
                : `Uploaded ${uploadedCount} photos.`,
            );
          }
          return;
        }

        if (uploadedCount > 0) {
          setStatusMessage(
            uploadedCount === 1
              ? "Photo uploaded."
              : `Uploaded ${uploadedCount} photos.`,
          );
        }

        if (skippedForLimit > 0) {
          setPhotoAlert({
            kind: "validation",
            message: `Maximum of ${MAX_LISTING_PHOTOS} photos reached. ${skippedForLimit} additional ${skippedForLimit === 1 ? "file was" : "files were"} skipped.`,
          });
        }
      } catch (error) {
        if (
          !isAbortError(error, controller.signal) &&
          requestIdRef.current === currentRequestId
        ) {
          retryActionRef.current = {
            type: "upload",
            files: filesToProcess.slice(uploadedCount),
          };
          setCanRetry(true);
          setPhotoAlert({
            kind: "network",
            message: NETWORK_ERROR_MESSAGE,
          });
        }
      } finally {
        if (requestIdRef.current === currentRequestId) {
          if (uploadedCount > 0) {
            onRefreshRequested();
          }
          busyRef.current = false;
          setIsBusy(false);
          setBusyLabel(null);
        }
      }
    },
    [
      apiBaseUrl,
      listing.id,
      listing.photos.length,
      onListingChanged,
      onRefreshRequested,
      onSessionExpired,
    ],
  );

  const runSetCover = useCallback(
    async (photoId: string) => {
      if (busyRef.current) {
        return;
      }

      busyRef.current = true;
      setIsBusy(true);
      setBusyLabel("Updating cover photo...");
      setCanRetry(false);
      setPhotoAlert(null);
      setStatusMessage(null);
      retryActionRef.current = null;

      requestIdRef.current += 1;
      const currentRequestId = requestIdRef.current;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const result = await setListingCoverPhoto(listing.id, photoId, {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (requestIdRef.current !== currentRequestId) {
          return;
        }

        if (result.ok) {
          setStatusMessage("Cover photo updated.");
          onListingChanged(result.data.listing);
          // Move focus explicitly because the clicked "Set as cover" button unmounts once promoted.
          headingRef.current?.focus();
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          setPhotoAlert({ kind: "api", message: result.message });
          onSessionExpired();
          return;
        }

        if (result.kind === "network") {
          retryActionRef.current = { type: "cover", photoId };
          setCanRetry(true);
          setPhotoAlert({ kind: "network", message: result.message });
          return;
        }

        setPhotoAlert({ kind: "api", message: result.message });
      } catch (error) {
        if (
          !isAbortError(error, controller.signal) &&
          requestIdRef.current === currentRequestId
        ) {
          retryActionRef.current = { type: "cover", photoId };
          setCanRetry(true);
          setPhotoAlert({ kind: "network", message: NETWORK_ERROR_MESSAGE });
        }
      } finally {
        if (requestIdRef.current === currentRequestId) {
          busyRef.current = false;
          setIsBusy(false);
          setBusyLabel(null);
        }
      }
    },
    [apiBaseUrl, listing.id, onListingChanged, onSessionExpired],
  );

  const runReorder = useCallback(
    async (photoIds: string[]) => {
      if (busyRef.current) {
        return;
      }

      busyRef.current = true;
      setIsBusy(true);
      setBusyLabel("Updating photo order...");
      setCanRetry(false);
      setPhotoAlert(null);
      setStatusMessage(null);
      retryActionRef.current = null;

      requestIdRef.current += 1;
      const currentRequestId = requestIdRef.current;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const result = await reorderListingPhotos(listing.id, photoIds, {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (requestIdRef.current !== currentRequestId) {
          return;
        }

        if (result.ok) {
          setStatusMessage("Photo order updated.");
          onListingChanged(result.data.listing);
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          setPhotoAlert({ kind: "api", message: result.message });
          onSessionExpired();
          return;
        }

        if (result.kind === "network") {
          retryActionRef.current = { type: "reorder", photoIds };
          setCanRetry(true);
          setPhotoAlert({ kind: "network", message: result.message });
          return;
        }

        setPhotoAlert({ kind: "api", message: result.message });
      } catch (error) {
        if (
          !isAbortError(error, controller.signal) &&
          requestIdRef.current === currentRequestId
        ) {
          retryActionRef.current = { type: "reorder", photoIds };
          setCanRetry(true);
          setPhotoAlert({ kind: "network", message: NETWORK_ERROR_MESSAGE });
        }
      } finally {
        if (requestIdRef.current === currentRequestId) {
          busyRef.current = false;
          setIsBusy(false);
          setBusyLabel(null);
        }
      }
    },
    [apiBaseUrl, listing.id, onListingChanged, onSessionExpired],
  );

  const runDelete = useCallback(
    async (photoId: string) => {
      if (busyRef.current) {
        return;
      }

      busyRef.current = true;
      setIsBusy(true);
      setBusyLabel("Removing photo...");
      setCanRetry(false);
      setPhotoAlert(null);
      setStatusMessage(null);
      retryActionRef.current = null;

      requestIdRef.current += 1;
      const currentRequestId = requestIdRef.current;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const result = await deleteListingPhoto(listing.id, photoId, {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (requestIdRef.current !== currentRequestId) {
          return;
        }

        if (result.ok) {
          setStatusMessage("Photo removed.");
          onListingChanged(result.data.listing);
          // Move focus explicitly because the deleted photo card unmounts.
          headingRef.current?.focus();
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          setPhotoAlert({ kind: "api", message: result.message });
          onSessionExpired();
          return;
        }

        if (result.kind === "network") {
          retryActionRef.current = { type: "delete", photoId };
          setCanRetry(true);
          setPhotoAlert({ kind: "network", message: result.message });
          return;
        }

        setPhotoAlert({ kind: "api", message: result.message });
      } catch (error) {
        if (
          !isAbortError(error, controller.signal) &&
          requestIdRef.current === currentRequestId
        ) {
          retryActionRef.current = { type: "delete", photoId };
          setCanRetry(true);
          setPhotoAlert({ kind: "network", message: NETWORK_ERROR_MESSAGE });
        }
      } finally {
        if (requestIdRef.current === currentRequestId) {
          busyRef.current = false;
          setIsBusy(false);
          setBusyLabel(null);
        }
      }
    },
    [apiBaseUrl, listing.id, onListingChanged, onSessionExpired],
  );

  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const selectedFiles = Array.from(event.currentTarget.files ?? []);
      // Clear value so selecting the same file again still triggers onChange.
      event.currentTarget.value = "";
      if (selectedFiles.length === 0) {
        return;
      }
      void runUploadFiles(selectedFiles);
    },
    [runUploadFiles],
  );

  const handleMove = useCallback(
    (index: number, direction: -1 | 1) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= sortedPhotos.length) {
        return;
      }
      const reordered = sortedPhotos.map((photo) => photo.id);
      const [moved] = reordered.splice(index, 1);
      if (!moved) {
        return;
      }
      reordered.splice(targetIndex, 0, moved);
      void runReorder(reordered);
    },
    [runReorder, sortedPhotos],
  );

  const handleRetry = useCallback(() => {
    const action = retryActionRef.current;
    if (!action) {
      return;
    }

    if (action.type === "upload") {
      void runUploadFiles(action.files);
      return;
    }
    if (action.type === "cover") {
      void runSetCover(action.photoId);
      return;
    }
    if (action.type === "reorder") {
      void runReorder(action.photoIds);
      return;
    }
    void runDelete(action.photoId);
  }, [runDelete, runReorder, runSetCover, runUploadFiles]);

  return (
    <section
      aria-label="Listing photos"
      className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:text-lg"
            >
              Listing photos
            </h2>
            <span className="inline-flex items-center rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 text-xs font-semibold text-ink-muted">
              {photoCount} / {MAX_LISTING_PHOTOS} photos
            </span>
          </div>
          <p
            id="listing-photo-hint"
            className="text-sm leading-relaxed text-ink-muted"
          >
            Upload 1 to 15 JPEG, PNG, or WebP photos (up to 5 MB each). The
            first photo is your cover image.
          </p>
        </div>

        <div className="relative shrink-0">
          <input
            id="listing-photo-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            disabled={isBusy || isAtLimit}
            aria-busy={isBusy}
            aria-describedby="listing-photo-hint"
            onChange={handleFileChange}
            className="peer sr-only"
          />
          <label
            htmlFor="listing-photo-input"
            className={
              isBusy || isAtLimit
                ? "inline-flex min-h-11 w-full cursor-not-allowed items-center justify-center rounded-xl border border-border bg-surface-subtle px-4 py-2 text-sm font-semibold text-ink-muted opacity-60 sm:w-auto"
                : "inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent sm:w-auto"
            }
          >
            {isBusy
              ? (busyLabel ?? "Updating...")
              : isAtLimit
                ? "Photo limit reached"
                : "Upload photos"}
          </label>
        </div>
      </div>

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 rounded-xl border border-success-border bg-success-surface p-3.5 text-sm font-medium text-success"
        >
          {statusMessage}
        </div>
      ) : null}

      {photoAlert ? (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-danger-border bg-danger-surface p-3.5 text-sm text-danger"
        >
          <p className="leading-relaxed">{photoAlert.message}</p>
          {photoAlert.kind === "network" && canRetry ? (
            <div className="mt-3">
              <button
                type="button"
                onClick={handleRetry}
                disabled={isBusy}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
              >
                Retry
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {sortedPhotos.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-border bg-surface p-6 text-center">
          <p className="text-sm font-semibold text-ink">No photos uploaded yet</p>
          <p className="mt-1 text-sm text-ink-muted">
            Add at least one photo before publishing this listing.
          </p>
        </div>
      ) : (
        <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {sortedPhotos.map((photo, index) => {
            const photoSrc = resolveListingPhotoSrc(photo.url, apiBaseUrl);
            const showImage = photoSrc !== null && !failedImageUrls[photoSrc];
            const isCover = photo.sort_order === 0;
            const isFirst = index === 0;
            const isLast = index === sortedPhotos.length - 1;

            return (
              <li key={photo.id}>
                <article
                  aria-label={`Listing photo ${index + 1}`}
                  className="flex h-full flex-col overflow-hidden rounded-xl border border-border bg-surface"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-surface-subtle">
                    {showImage ? (
                      <Image
                        src={photoSrc}
                        alt={`${listing.title} photo ${index + 1}`}
                        width={400}
                        height={300}
                        unoptimized
                        className="h-full w-full object-cover"
                        onError={() => {
                          setFailedImageUrls((prev) =>
                            prev[photoSrc] ? prev : { ...prev, [photoSrc]: true },
                          );
                        }}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center px-3 text-center text-xs font-medium text-ink-muted">
                        Photo unavailable
                      </div>
                    )}

                    <div className="pointer-events-none absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5">
                      {isCover ? (
                        <span className="inline-flex items-center rounded-full border border-accent bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
                          Cover
                        </span>
                      ) : null}
                      <span className="inline-flex items-center rounded-full border border-border bg-surface-elevated px-2.5 py-0.5 text-xs font-semibold text-ink">
                        #{index + 1}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {!isCover ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            void runSetCover(photo.id);
                          }}
                          className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Set as cover
                        </button>
                      ) : null}

                      <button
                        type="button"
                        disabled={isBusy || isFirst}
                        onClick={() => {
                          handleMove(index, -1);
                        }}
                        className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Move earlier
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || isLast}
                        onClick={() => {
                          handleMove(index, 1);
                        }}
                        className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Move later
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          void runDelete(photo.id);
                        }}
                        className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3 py-2 text-xs font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Remove
                      </button>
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
