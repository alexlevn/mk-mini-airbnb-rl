import { eq } from "drizzle-orm";
import type { Database } from "../client.js";
import { users, type UserMode, type UserRow } from "../schema.js";

export interface UpdateUserProfilePatch {
  readonly fullName?: string;
  readonly phone?: string | null;
  readonly bio?: string | null;
}

export async function updateUserProfile(
  db: Database,
  userId: string,
  patch: UpdateUserProfilePatch,
  now: Date = new Date(),
): Promise<UserRow | null> {
  const updates: Partial<typeof users.$inferInsert> = {
    updatedAt: now,
  };

  if (patch.fullName !== undefined) {
    updates.fullName = patch.fullName;
  }
  if (patch.phone !== undefined) {
    updates.phone = patch.phone;
  }
  if (patch.bio !== undefined) {
    updates.bio = patch.bio;
  }

  const [updated] = await db
    .update(users)
    .set(updates)
    .where(eq(users.id, userId))
    .returning();

  return updated ?? null;
}

export async function updateUserAvatar(
  db: Database,
  userId: string,
  avatarUrl: string,
  now: Date = new Date(),
): Promise<UserRow | null> {
  const [updated] = await db
    .update(users)
    .set({
      avatarUrl,
      updatedAt: now,
    })
    .where(eq(users.id, userId))
    .returning();

  return updated ?? null;
}

export async function updateUserActiveMode(
  db: Database,
  userId: string,
  activeMode: UserMode,
  now: Date = new Date(),
): Promise<UserRow | null> {
  const [updated] = await db
    .update(users)
    .set({
      activeMode,
      updatedAt: now,
    })
    .where(eq(users.id, userId))
    .returning();

  return updated ?? null;
}
