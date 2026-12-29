"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { AvatarUploader } from "@/features/profile/components/avatar-uploader";
import { ProfileForm } from "@/features/profile/components/profile-form";
import { formatIsoDate } from "@/lib/format";
import type { AuthUser } from "@/types/api";

interface ProfileWorkspaceProps {
  apiBaseUrl: string;
  initialUser: AuthUser;
}

interface UserOverride {
  base: AuthUser;
  user: AuthUser;
}

function formatMemberSince(createdAt: string): string | null {
  const isoDate = createdAt.slice(0, 10);
  try {
    return formatIsoDate(isoDate);
  } catch {
    return null;
  }
}

export function ProfileWorkspace({
  apiBaseUrl,
  initialUser,
}: ProfileWorkspaceProps) {
  const router = useRouter();
  const [userOverride, setUserOverride] = useState<UserOverride | null>(null);

  // Derive active user from latest server prop unless overridden for the current prop identity.
  const user =
    userOverride && userOverride.base === initialUser
      ? userOverride.user
      : initialUser;

  const handleUserUpdated = useCallback(
    (updatedUser: AuthUser) => {
      setUserOverride({
        base: initialUser,
        user: updatedUser,
      });
      router.refresh();
    },
    [initialUser, router],
  );

  const handleSessionExpired = useCallback(() => {
    router.refresh();
  }, [router]);

  const isHostMode = user.active_mode === "host";
  const memberSince = formatMemberSince(user.created_at);

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="profile-mode-summary-heading"
        className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Active Workspace Mode
            </p>
            <h2
              id="profile-mode-summary-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              {isHostMode ? "Host mode" : "Guest mode"}
            </h2>
            <p className="text-sm leading-relaxed text-ink-muted">
              Switch between Guest and Host anytime from the top navigation bar.
              Your profile details and photo stay synced in both modes.
            </p>
            {memberSince ? (
              <p className="text-xs text-ink-muted">
                Member since {memberSince}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center rounded-full border border-border bg-surface-subtle px-3 py-1 text-xs font-semibold text-ink">
              {isHostMode ? "Host" : "Guest"}
            </span>
            <Link
              href={isHostMode ? "/host" : "/"}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {isHostMode ? "Open Host Hub" : "Explore stays"}
            </Link>
          </div>
        </div>
      </section>

      <AvatarUploader
        apiBaseUrl={apiBaseUrl}
        user={user}
        onUserUpdated={handleUserUpdated}
        onSessionExpired={handleSessionExpired}
      />

      <ProfileForm
        apiBaseUrl={apiBaseUrl}
        user={user}
        onUserUpdated={handleUserUpdated}
        onSessionExpired={handleSessionExpired}
      />
    </div>
  );
}
