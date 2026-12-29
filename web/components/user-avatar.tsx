"use client";

import Image from "next/image";
import { useState } from "react";
import { resolveAvatarSrc } from "@/lib/api/profile";

export type UserAvatarSize = "sm" | "md" | "lg";

interface SizeConfig {
  readonly pixels: number;
  readonly containerClass: string;
  readonly textClass: string;
}

const SIZE_CONFIG: Readonly<Record<UserAvatarSize, SizeConfig>> = {
  sm: {
    pixels: 36,
    containerClass: "h-9 w-9",
    textClass: "text-xs",
  },
  md: {
    pixels: 48,
    containerClass: "h-12 w-12",
    textClass: "text-sm",
  },
  lg: {
    pixels: 88,
    containerClass: "h-22 w-22",
    textClass: "text-2xl",
  },
};

function firstCodePoint(word: string): string {
  return Array.from(word)[0]?.toUpperCase() ?? "";
}

function getInitials(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);

  if (parts.length === 0) {
    return "?";
  }

  const first = parts[0] ?? "";
  if (parts.length === 1) {
    return firstCodePoint(first) || "?";
  }

  const last = parts[parts.length - 1] ?? "";
  return `${firstCodePoint(first)}${firstCodePoint(last)}` || "?";
}

interface UserAvatarProps {
  fullName: string;
  avatarUrl: string | null;
  apiBaseUrl: string;
  size?: UserAvatarSize;
}

export function UserAvatar({
  fullName,
  avatarUrl,
  apiBaseUrl,
  size = "sm",
}: UserAvatarProps) {
  // Track the exact URL that failed so a new avatarUrl clears the error without an effect.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const resolvedSrc = resolveAvatarSrc(avatarUrl, apiBaseUrl);
  const showImage = resolvedSrc !== null && failedSrc !== resolvedSrc;
  const config = SIZE_CONFIG[size];
  const displayName = fullName.trim() || "User";
  const altText = `${displayName} avatar`;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-surface-subtle font-semibold text-ink ${config.containerClass}`}
    >
      {showImage ? (
        <Image
          src={resolvedSrc}
          alt={altText}
          width={config.pixels}
          height={config.pixels}
          unoptimized
          className="h-full w-full object-cover"
          onError={() => {
            setFailedSrc(resolvedSrc);
          }}
        />
      ) : (
        <span
          role="img"
          aria-label={altText}
          className={`select-none leading-none tracking-tight ${config.textClass}`}
        >
          {getInitials(fullName)}
        </span>
      )}
    </span>
  );
}
