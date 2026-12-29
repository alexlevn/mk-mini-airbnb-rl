import { and, eq, gt, isNull } from "drizzle-orm";
import type { Database } from "../client.js";
import {
  passwordResetTokens,
  sessions,
  users,
  type PasswordResetTokenRow,
  type SessionRow,
  type UserRow,
} from "../schema.js";

export interface CreateUserInput {
  readonly email: string;
  readonly passwordHash: string;
  readonly fullName: string;
}

export interface CreateSessionInput {
  readonly userId: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
}

export interface CreatePasswordResetTokenInput {
  readonly userId: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
}

export interface ActiveSessionWithUser {
  readonly session: SessionRow;
  readonly user: UserRow;
}

export async function createUser(db: Database, input: CreateUserInput): Promise<UserRow> {
  const [created] = await db
    .insert(users)
    .values({
      email: input.email,
      passwordHash: input.passwordHash,
      fullName: input.fullName,
    })
    .returning();

  if (!created) {
    throw new Error("Failed to insert user row.");
  }

  return created;
}

export async function findUserByEmail(
  db: Database,
  normalizedEmail: string,
): Promise<UserRow | null> {
  const [found] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  return found ?? null;
}

export async function findUserById(db: Database, userId: string): Promise<UserRow | null> {
  const [found] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return found ?? null;
}

export async function updateUserPassword(
  db: Database,
  userId: string,
  passwordHash: string,
  now: Date = new Date(),
): Promise<UserRow | null> {
  const [updated] = await db
    .update(users)
    .set({
      passwordHash,
      updatedAt: now,
    })
    .where(eq(users.id, userId))
    .returning();

  return updated ?? null;
}

export async function createSession(
  db: Database,
  input: CreateSessionInput,
): Promise<SessionRow> {
  const [created] = await db
    .insert(sessions)
    .values({
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
    })
    .returning();

  if (!created) {
    throw new Error("Failed to insert session row.");
  }

  return created;
}

export async function findActiveSessionWithUser(
  db: Database,
  tokenHash: string,
  now: Date = new Date(),
): Promise<ActiveSessionWithUser | null> {
  const [found] = await db
    .select({
      session: sessions,
      user: users,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
      ),
    )
    .limit(1);

  return found ?? null;
}

export async function revokeSessionById(
  db: Database,
  sessionId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const rows = await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });

  return rows.length > 0;
}

export async function revokeAllUserSessions(
  db: Database,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const rows = await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });

  return rows.length;
}

export async function createPasswordResetToken(
  db: Database,
  input: CreatePasswordResetTokenInput,
): Promise<PasswordResetTokenRow> {
  const [created] = await db
    .insert(passwordResetTokens)
    .values({
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
    })
    .returning();

  if (!created) {
    throw new Error("Failed to insert password reset token row.");
  }

  return created;
}

export async function findPasswordResetTokenByHash(
  db: Database,
  tokenHash: string,
): Promise<PasswordResetTokenRow | null> {
  const [found] = await db
    .select()
    .from(passwordResetTokens)
    .where(eq(passwordResetTokens.tokenHash, tokenHash))
    .limit(1);

  return found ?? null;
}

// Atomically claim a reset token so concurrent reset requests cannot consume the same code twice.
export async function markPasswordResetTokenUsed(
  db: Database,
  tokenId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const rows = await db
    .update(passwordResetTokens)
    .set({ usedAt: now })
    .where(and(eq(passwordResetTokens.id, tokenId), isNull(passwordResetTokens.usedAt)))
    .returning({ id: passwordResetTokens.id });

  return rows.length > 0;
}
