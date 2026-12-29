import type { MiddlewareHandler } from "hono";
import { hashToken } from "@mini-airbnb/core";
import {
  findActiveSessionWithUser,
  type DbInstance,
  type UserMode,
  type UserRole,
  type UserRow,
} from "@mini-airbnb/db";
import { parseSessionCookie } from "../lib/cookies.js";
import { jsonError } from "./error-handler.js";

const BEARER_HEADER_PATTERN = /^Bearer\s+(\S+)$/i;
const MAX_PRESENTED_TOKEN_LENGTH = 512;

export interface AuthUser {
  readonly id: string;
  readonly email: string;
  readonly full_name: string;
  readonly phone: string | null;
  readonly avatar_url: string | null;
  readonly bio: string | null;
  readonly active_mode: UserMode;
  readonly role: UserRole;
  readonly created_at: string;
}

export type AppEnv = {
  Variables: {
    authUser: AuthUser | null;
    authSessionId: string | null;
  };
};

export interface AuthGuardDeps {
  readonly db: DbInstance;
  readonly now?: () => Date;
}

// Explicitly project only public contract fields so passwordHash is never exposed to routes.
export function toAuthUserDto(row: UserRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    full_name: row.fullName,
    phone: row.phone,
    avatar_url: row.avatarUrl,
    bio: row.bio,
    active_mode: row.activeMode,
    role: row.role,
    created_at: row.createdAt.toISOString(),
  };
}

export function extractPresentedToken(headers: Headers): string | null {
  const authHeader = headers.get("authorization");
  if (authHeader !== null) {
    // Authorization header takes strict precedence over cookies so a bad or malformed Bearer
    // header signs the caller out instead of silently falling back to a browser cookie.
    const match = BEARER_HEADER_PATTERN.exec(authHeader.trim());
    const bearerToken = match?.[1] ?? null;
    if (bearerToken === null || bearerToken.length > MAX_PRESENTED_TOKEN_LENGTH) {
      return null;
    }
    return bearerToken;
  }

  const cookieToken = parseSessionCookie(headers.get("cookie"));
  if (cookieToken === null || cookieToken.length > MAX_PRESENTED_TOKEN_LENGTH) {
    return null;
  }
  return cookieToken;
}

export function optionalUser(deps: AuthGuardDeps): MiddlewareHandler<AppEnv> {
  const getNow = deps.now ?? (() => new Date());

  return async (c, next) => {
    c.set("authUser", null);
    c.set("authSessionId", null);

    const token = extractPresentedToken(c.req.raw.headers);
    if (token !== null) {
      const active = await findActiveSessionWithUser(deps.db, hashToken(token), getNow());
      if (active !== null) {
        c.set("authUser", toAuthUserDto(active.user));
        c.set("authSessionId", active.session.id);
      }
    }

    await next();
  };
}

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get("authUser");
  const sessionId = c.get("authSessionId");
  if (!user || !sessionId) {
    return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
  }

  await next();
  return;
};
