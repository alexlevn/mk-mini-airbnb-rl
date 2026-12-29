"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { isAbortError } from "@/lib/api/health";
import { uploadAvatar, validateAvatarFile } from "@/lib/api/profile";
import type { AuthUser } from "@/types/api";

interface AvatarUploaderProps {
  apiBaseUrl: string;
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onSessionExpired: () => void;
}

interface UploadAlert {
  kind: "validation" | "api" | "network";
  message: string;
}

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

export function AvatarUploader({
  apiBaseUrl,
  user,
  onUserUpdated,
  onSessionExpired,
}: AvatarUploaderProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadAlert, setUploadAlert] = useState<UploadAlert | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);

  // Ref lock prevents concurrent uploads; lastFileRef retains the exact File for network retries.
  const uploadingRef = useRef(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastFileRef = useRef<File | null>(null);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  const runUpload = useCallback(
    async (file: File) => {
      if (uploadingRef.current) {
        return;
      }

      const validation = validateAvatarFile(file);
      if (!validation.ok) {
        lastFileRef.current = null;
        setCanRetry(false);
        setStatusMessage(null);
        setUploadAlert({
          kind: "validation",
          message: validation.message,
        });
        return;
      }

      uploadingRef.current = true;
      lastFileRef.current = file;
      setIsUploading(true);
      setCanRetry(false);
      setUploadAlert(null);
      setStatusMessage(null);

      requestIdRef.current += 1;
      const currentRequestId = requestIdRef.current;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const result = await uploadAvatar(file, {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (requestIdRef.current !== currentRequestId) {
          return;
        }

        if (result.ok) {
          lastFileRef.current = null;
          setCanRetry(false);
          setUploadAlert(null);
          setStatusMessage("Avatar updated.");
          onUserUpdated(result.data.user);
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          lastFileRef.current = null;
          setCanRetry(false);
          setUploadAlert({
            kind: "api",
            message: result.message,
          });
          onSessionExpired();
          return;
        }

        if (result.kind === "network") {
          setCanRetry(true);
          setUploadAlert({
            kind: "network",
            message: result.message,
          });
          return;
        }

        lastFileRef.current = null;
        setCanRetry(false);
        setUploadAlert({
          kind: "api",
          message: result.message,
        });
      } catch (error) {
        if (
          !isAbortError(error, controller.signal) &&
          requestIdRef.current === currentRequestId
        ) {
          setCanRetry(true);
          setUploadAlert({
            kind: "network",
            message: NETWORK_ERROR_MESSAGE,
          });
        }
      } finally {
        if (requestIdRef.current === currentRequestId) {
          uploadingRef.current = false;
          setIsUploading(false);
        }
      }
    },
    [apiBaseUrl, onSessionExpired, onUserUpdated],
  );

  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0] ?? null;
      // Clear input value so re-selecting the same file still fires onChange.
      event.currentTarget.value = "";
      if (!file) {
        return;
      }
      void runUpload(file);
    },
    [runUpload],
  );

  const handleRetry = useCallback(() => {
    const file = lastFileRef.current;
    if (!file) {
      return;
    }
    void runUpload(file);
  }, [runUpload]);

  return (
    <section
      aria-labelledby="profile-avatar-heading"
      className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <UserAvatar
            fullName={user.full_name}
            avatarUrl={user.avatar_url}
            apiBaseUrl={apiBaseUrl}
            size="lg"
          />
          <div className="min-w-0 space-y-1">
            <h2
              id="profile-avatar-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Profile photo
            </h2>
            <p
              id="profile-avatar-hint"
              className="text-sm leading-relaxed text-ink-muted"
            >
              JPEG, PNG, or WebP image up to 5 MB. Syncs across Web, iOS, and
              Android.
            </p>
          </div>
        </div>

        <div className="relative shrink-0">
          <input
            id="profile-avatar-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={isUploading}
            aria-busy={isUploading}
            aria-describedby="profile-avatar-hint"
            onChange={handleFileChange}
            className="peer sr-only"
          />
          <label
            htmlFor="profile-avatar-input"
            className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-disabled:cursor-not-allowed peer-disabled:opacity-60 sm:w-auto"
          >
            {isUploading ? "Uploading..." : "Upload avatar"}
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

      {uploadAlert ? (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-danger-border bg-danger-surface p-3.5 text-sm text-danger"
        >
          <p className="leading-relaxed">{uploadAlert.message}</p>
          {uploadAlert.kind === "network" && canRetry ? (
            <div className="mt-3">
              <button
                type="button"
                onClick={handleRetry}
                disabled={isUploading}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
              >
                Retry
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
