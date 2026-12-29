import { AppError } from "@mini-airbnb/core";
import type { AuthUser } from "./auth-guard.js";

export const FORBIDDEN_MESSAGE = "You do not have permission to modify this resource.";

// Enforce ownership strictly by user ID; active_mode is a UI switcher only, never an auth gate.
export function assertResourceOwner(authUser: AuthUser | null, ownerUserId: string): void {
  if (authUser === null) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication is required.", {});
  }

  if (authUser.id !== ownerUserId) {
    throw new AppError(403, "FORBIDDEN", FORBIDDEN_MESSAGE, {});
  }
}
