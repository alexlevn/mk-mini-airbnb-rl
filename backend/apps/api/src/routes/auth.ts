import { Hono, type Context } from "hono";
import {
  AppError,
  DUMMY_PASSWORD_HASH,
  PASSWORD_RESET_TTL_MS,
  SESSION_TTL_SECONDS,
  forgotPasswordSchema,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  loginSchema,
  normalizeEmail,
  registerSchema,
  resetPasswordSchema,
  verifyPassword,
  type PasswordResetEmailParams,
} from "@mini-airbnb/core";
import {
  createPasswordResetToken,
  createSession,
  createUser,
  extractPgErrorCode,
  findPasswordResetTokenByHash,
  findUserByEmail,
  markPasswordResetTokenUsed,
  revokeAllUserSessions,
  revokeSessionById,
  updateUserPassword,
  type DbInstance,
} from "@mini-airbnb/db";
import {
  buildClearSessionCookieHeader,
  buildSessionSetCookieHeader,
} from "../lib/cookies.js";
import { parseBody, type ParseBodyResult } from "../lib/parse-body.js";
import { requireUser, toAuthUserDto, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";

const PG_UNIQUE_VIOLATION = "23505";
const RESET_CODE_BYTES = 16;
const SESSION_TOKEN_BYTES = 32;

const FORGOT_PASSWORD_CONFIRMATION =
  "If an account with that email exists, password reset instructions have been sent.";

export type SendResetEmailFn = (params: PasswordResetEmailParams) => Promise<void>;

export interface AuthRouteDeps {
  readonly db: DbInstance;
  readonly webBaseUrl: string;
  readonly cookieSecure: boolean;
  readonly sendResetEmail: SendResetEmailFn;
  readonly now?: () => Date;
}

function mapParseBodyError<T>(
  c: Context<AppEnv>,
  result: Extract<ParseBodyResult<T>, { readonly ok: false }>,
): Response {
  if (result.reason === "too_large") {
    return jsonError(c, 413, "PAYLOAD_TOO_LARGE", result.message, {});
  }
  return jsonError(c, 400, "VALIDATION_ERROR", result.message, result.details ?? {});
}

export function authRoutes(deps: AuthRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const getNow = deps.now ?? (() => new Date());

  router.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.post("/register", async (c) => {
    const parsed = await parseBody(c.req.raw, registerSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const email = normalizeEmail(parsed.data.email);
    const passwordHash = await hashPassword(parsed.data.password);
    const rawToken = generateOpaqueToken(SESSION_TOKEN_BYTES);
    const tokenHash = hashToken(rawToken);
    const now = getNow();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1_000);

    let createdUser;
    try {
      createdUser = await deps.db.transaction(async (tx) => {
        const user = await createUser(tx, {
          email,
          passwordHash,
          fullName: parsed.data.full_name,
        });
        await createSession(tx, {
          userId: user.id,
          tokenHash,
          expiresAt,
        });
        return user;
      });
    } catch (err) {
      if (extractPgErrorCode(err) === PG_UNIQUE_VIOLATION) {
        return jsonError(
          c,
          409,
          "EMAIL_ALREADY_EXISTS",
          "An account with this email already exists.",
          { field: "email" },
        );
      }
      throw err;
    }

    c.header(
      "Set-Cookie",
      buildSessionSetCookieHeader(rawToken, {
        maxAgeSeconds: SESSION_TTL_SECONDS,
        secure: deps.cookieSecure,
      }),
    );

    return c.json(
      {
        user: toAuthUserDto(createdUser),
        token: rawToken,
      },
      201,
    );
  });

  router.post("/login", async (c) => {
    const parsed = await parseBody(c.req.raw, loginSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const email = normalizeEmail(parsed.data.email);
    const user = await findUserByEmail(deps.db, email);

    // Always run scrypt against either the stored hash or a dummy hash to equalize response timing.
    const passwordValid = await verifyPassword(
      parsed.data.password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );

    if (!user || !passwordValid) {
      return jsonError(c, 401, "INVALID_CREDENTIALS", "Invalid email or password.", {});
    }

    const rawToken = generateOpaqueToken(SESSION_TOKEN_BYTES);
    const now = getNow();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1_000);

    await createSession(deps.db, {
      userId: user.id,
      tokenHash: hashToken(rawToken),
      expiresAt,
    });

    c.header(
      "Set-Cookie",
      buildSessionSetCookieHeader(rawToken, {
        maxAgeSeconds: SESSION_TTL_SECONDS,
        secure: deps.cookieSecure,
      }),
    );

    return c.json(
      {
        user: toAuthUserDto(user),
        token: rawToken,
      },
      200,
    );
  });

  router.post("/logout", requireUser, async (c) => {
    const sessionId = c.get("authSessionId");
    if (!sessionId) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    await revokeSessionById(deps.db, sessionId, getNow());
    c.header("Set-Cookie", buildClearSessionCookieHeader({ secure: deps.cookieSecure }));
    return c.json({ ok: true as const }, 200);
  });

  router.get("/me", requireUser, (c) => {
    const user = c.get("authUser");
    if (!user) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    return c.json({ user }, 200);
  });

  router.post("/forgot-password", async (c) => {
    const parsed = await parseBody(c.req.raw, forgotPasswordSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const email = normalizeEmail(parsed.data.email);
    const user = await findUserByEmail(deps.db, email);

    if (user) {
      const rawToken = generateOpaqueToken(RESET_CODE_BYTES);
      const now = getNow();
      const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);

      await createPasswordResetToken(deps.db, {
        userId: user.id,
        tokenHash: hashToken(rawToken),
        expiresAt,
      });

      await deps.sendResetEmail({
        to: user.email,
        fullName: user.fullName,
        token: rawToken,
        webBaseUrl: deps.webBaseUrl,
        expiresInMinutes: Math.round(PASSWORD_RESET_TTL_MS / 60_000),
      });
    }

    return c.json({ message: FORGOT_PASSWORD_CONFIRMATION }, 200);
  });

  router.post("/reset-password", async (c) => {
    const parsed = await parseBody(c.req.raw, resetPasswordSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const now = getNow();
    const resetToken = await findPasswordResetTokenByHash(deps.db, hashToken(parsed.data.token));

    if (!resetToken) {
      return jsonError(c, 400, "INVALID_RESET_TOKEN", "Invalid password reset code.", {});
    }

    if (resetToken.usedAt !== null) {
      return jsonError(
        c,
        409,
        "RESET_TOKEN_ALREADY_USED",
        "This password reset code has already been used.",
        {},
      );
    }

    if (resetToken.expiresAt.getTime() <= now.getTime()) {
      return jsonError(
        c,
        400,
        "RESET_TOKEN_EXPIRED",
        "This password reset code has expired.",
        {},
      );
    }

    // Hash before opening the transaction so scrypt work does not hold DB locks.
    const passwordHash = await hashPassword(parsed.data.new_password);

    await deps.db.transaction(async (tx) => {
      const claimed = await markPasswordResetTokenUsed(tx, resetToken.id, now);
      if (!claimed) {
        throw new AppError(
          409,
          "RESET_TOKEN_ALREADY_USED",
          "This password reset code has already been used.",
          {},
        );
      }

      const updatedUser = await updateUserPassword(tx, resetToken.userId, passwordHash, now);
      if (!updatedUser) {
        throw new AppError(400, "INVALID_RESET_TOKEN", "Invalid password reset code.", {});
      }

      await revokeAllUserSessions(tx, resetToken.userId, now);
    });

    return c.json(
      {
        message: "Your password has been reset. Please sign in with your new password.",
      },
      200,
    );
  });

  return router;
}
