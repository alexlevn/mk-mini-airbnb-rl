"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { extractZodFieldErrors } from "@/lib/api/auth";
import { isAbortError } from "@/lib/api/health";
import { updateProfile, updateProfileInputSchema } from "@/lib/api/profile";
import type { AuthUser, FieldErrors } from "@/types/api";

interface ProfileFormProps {
  apiBaseUrl: string;
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onSessionExpired: () => void;
}

interface FormAlert {
  kind: "network" | "api";
  message: string;
}

interface ServerProfileSnapshot {
  fullName: string;
  phone: string;
  bio: string;
}

const BIO_MAX_LENGTH = 500;
const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

export function ProfileForm({
  apiBaseUrl,
  user,
  onUserUpdated,
  onSessionExpired,
}: ProfileFormProps) {
  const serverFullName = user.full_name;
  const serverPhone = user.phone ?? "";
  const serverBio = user.bio ?? "";

  const [fullName, setFullName] = useState(serverFullName);
  const [phone, setPhone] = useState(serverPhone);
  const [bio, setBio] = useState(serverBio);
  const [lastServerProfile, setLastServerProfile] =
    useState<ServerProfileSnapshot>({
      fullName: serverFullName,
      phone: serverPhone,
      bio: serverBio,
    });

  // Sync untouched fields when server props refresh without wiping unsaved edits or remounting inputs.
  if (
    lastServerProfile.fullName !== serverFullName ||
    lastServerProfile.phone !== serverPhone ||
    lastServerProfile.bio !== serverBio
  ) {
    if (fullName === lastServerProfile.fullName) {
      setFullName(serverFullName);
    }
    if (phone === lastServerProfile.phone) {
      setPhone(serverPhone);
    }
    if (bio === lastServerProfile.bio) {
      setBio(serverBio);
    }
    setLastServerProfile({
      fullName: serverFullName,
      phone: serverPhone,
      bio: serverBio,
    });
  }

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formAlert, setFormAlert] = useState<FormAlert | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Ref lock prevents double submission within the same render; state drives disabled UI.
  const submittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  const clearFieldFeedback = useCallback(
    (field: "full_name" | "phone" | "bio") => {
      setFieldErrors((current) => {
        if (!current[field]) {
          return current;
        }
        const next = { ...current };
        delete next[field];
        return next;
      });
      setFormAlert(null);
      setStatusMessage(null);
    },
    [],
  );

  const submitProfile = useCallback(async () => {
    if (submittingRef.current) {
      return;
    }

    const parsed = updateProfileInputSchema.safeParse({
      full_name: fullName,
      phone,
      bio,
    });

    if (!parsed.success) {
      const nextErrors = extractZodFieldErrors(parsed.error);
      setStatusMessage(null);
      if (Object.keys(nextErrors).length > 0) {
        setFieldErrors(nextErrors);
        setFormAlert(null);
      } else {
        setFieldErrors({});
        setFormAlert({
          kind: "api",
          message:
            parsed.error.issues[0]?.message ??
            "Please check your profile details and try again.",
        });
      }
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
      const result = await updateProfile(parsed.data, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (requestIdRef.current !== currentRequestId) {
        return;
      }

      if (result.ok) {
        const updated = result.data.user;
        const nextPhone = updated.phone ?? "";
        const nextBio = updated.bio ?? "";

        setFullName(updated.full_name);
        setPhone(nextPhone);
        setBio(nextBio);
        setLastServerProfile({
          fullName: updated.full_name,
          phone: nextPhone,
          bio: nextBio,
        });
        setStatusMessage("Profile updated.");
        onUserUpdated(updated);
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        setFormAlert({ kind: "api", message: result.message });
        onSessionExpired();
        return;
      }

      if (result.kind === "network") {
        setFormAlert({ kind: "network", message: result.message });
        return;
      }

      const visibleFieldErrors: FieldErrors = {};
      if (result.fieldErrors.full_name) {
        visibleFieldErrors.full_name = result.fieldErrors.full_name;
      }
      if (result.fieldErrors.phone) {
        visibleFieldErrors.phone = result.fieldErrors.phone;
      }
      if (result.fieldErrors.bio) {
        visibleFieldErrors.bio = result.fieldErrors.bio;
      }

      if (Object.keys(visibleFieldErrors).length > 0) {
        setFieldErrors(visibleFieldErrors);
      } else {
        setFormAlert({ kind: "api", message: result.message });
      }
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        requestIdRef.current === currentRequestId
      ) {
        setFormAlert({
          kind: "network",
          message: NETWORK_ERROR_MESSAGE,
        });
      }
    } finally {
      if (requestIdRef.current === currentRequestId) {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  }, [apiBaseUrl, bio, fullName, onSessionExpired, onUserUpdated, phone]);

  const bioLength = bio.length;
  const isBioOverLimit = bioLength > BIO_MAX_LENGTH;

  return (
    <section
      aria-labelledby="profile-details-heading"
      className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
    >
      <div className="space-y-1">
        <h2
          id="profile-details-heading"
          className="text-base font-semibold text-ink sm:text-lg"
        >
          Personal details
        </h2>
        <p className="text-sm leading-relaxed text-ink-muted">
          Keep your name, contact phone, and short bio up to date for both guest
          trips and hosting.
        </p>
      </div>

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submitProfile();
        }}
        className="mt-5 space-y-4"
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
            className="rounded-xl border border-danger-border bg-danger-surface p-3.5 text-sm text-danger"
          >
            <p className="leading-relaxed">{formAlert.message}</p>
            {formAlert.kind === "network" ? (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    void submitProfile();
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

        <div className="space-y-1.5">
          <label
            htmlFor="profile-email"
            className="block text-sm font-medium text-ink"
          >
            Email
          </label>
          <input
            id="profile-email"
            name="email"
            type="email"
            value={user.email}
            readOnly
            aria-readonly="true"
            aria-describedby="profile-email-help"
            className="block min-h-11 w-full rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5 text-sm text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          <p id="profile-email-help" className="text-xs text-ink-muted">
            Your sign-in email is read-only.
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="profile-full-name"
            className="block text-sm font-medium text-ink"
          >
            Full name
          </label>
          <input
            id="profile-full-name"
            name="full_name"
            type="text"
            autoComplete="name"
            required
            value={fullName}
            onChange={(event) => {
              setFullName(event.target.value);
              clearFieldFeedback("full_name");
            }}
            aria-invalid={Boolean(fieldErrors.full_name)}
            aria-describedby={
              fieldErrors.full_name ? "profile-full-name-error" : undefined
            }
            placeholder="Your full name"
            className="block min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          {fieldErrors.full_name ? (
            <p
              id="profile-full-name-error"
              role="alert"
              className="text-sm text-danger"
            >
              {fieldErrors.full_name}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="profile-phone"
            className="block text-sm font-medium text-ink"
          >
            Phone
          </label>
          <input
            id="profile-phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              clearFieldFeedback("phone");
            }}
            aria-invalid={Boolean(fieldErrors.phone)}
            aria-describedby={
              fieldErrors.phone
                ? "profile-phone-error"
                : "profile-phone-help"
            }
            placeholder="+1 555 010 9900"
            className="block min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          {fieldErrors.phone ? (
            <p
              id="profile-phone-error"
              role="alert"
              className="text-sm text-danger"
            >
              {fieldErrors.phone}
            </p>
          ) : (
            <p id="profile-phone-help" className="text-xs text-ink-muted">
              Optional, up to 30 characters. Leave blank to clear.
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="profile-bio"
              className="block text-sm font-medium text-ink"
            >
              Bio
            </label>
            <span
              id="profile-bio-count"
              className={
                isBioOverLimit
                  ? "text-xs font-semibold text-danger"
                  : "text-xs text-ink-muted"
              }
            >
              {bioLength} / {BIO_MAX_LENGTH}
            </span>
          </div>
          <textarea
            id="profile-bio"
            name="bio"
            rows={4}
            value={bio}
            onChange={(event) => {
              setBio(event.target.value);
              clearFieldFeedback("bio");
            }}
            aria-invalid={Boolean(fieldErrors.bio)}
            aria-describedby={
              fieldErrors.bio
                ? "profile-bio-error profile-bio-count"
                : "profile-bio-count"
            }
            placeholder="Share a short introduction for hosts and guests."
            className="block w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          {fieldErrors.bio ? (
            <p
              id="profile-bio-error"
              role="alert"
              className="text-sm text-danger"
            >
              {fieldErrors.bio}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end border-t border-border pt-4">
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            {isSubmitting ? "Saving changes..." : "Save changes"}
          </button>
        </div>
      </form>
    </section>
  );
}
