import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE_NAME = "mini_airbnb_session";
export const SESSION_TTL_SECONDS = 2_592_000; // 30 days
export const PASSWORD_RESET_TTL_MS = 3_600_000; // 60 minutes

const SCRYPT_PREFIX = "scrypt";
const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_BYTES = 16;
const HEX_PATTERN = /^[0-9a-f]+$/i;

function deriveScryptKey(
  password: string,
  salt: Buffer,
  keyLength: number,
  options: { readonly N: number; readonly r: number; readonly p: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, options, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const derivedKey = await deriveScryptKey(password, salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });

  return `${SCRYPT_PREFIX}$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("hex")}$${derivedKey.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 6) {
    return false;
  }

  const [prefix, rawN, rawR, rawP, saltHex, keyHex] = parts;
  if (
    prefix !== SCRYPT_PREFIX ||
    rawN === undefined ||
    rawR === undefined ||
    rawP === undefined ||
    saltHex === undefined ||
    keyHex === undefined
  ) {
    return false;
  }

  if (!/^\d+$/.test(rawN) || !/^\d+$/.test(rawR) || !/^\d+$/.test(rawP)) {
    return false;
  }

  const cost = Number.parseInt(rawN, 10);
  const blockSize = Number.parseInt(rawR, 10);
  const parallelization = Number.parseInt(rawP, 10);

  // Reject unexpected scrypt parameters so malformed stored hashes cannot exhaust memory or fail noisily.
  if (cost !== SCRYPT_N || blockSize !== SCRYPT_R || parallelization !== SCRYPT_P) {
    return false;
  }

  if (
    saltHex.length !== SCRYPT_SALT_BYTES * 2 ||
    keyHex.length !== SCRYPT_KEY_LENGTH * 2 ||
    !HEX_PATTERN.test(saltHex) ||
    !HEX_PATTERN.test(keyHex)
  ) {
    return false;
  }

  const salt = Buffer.from(saltHex, "hex");
  const expectedKey = Buffer.from(keyHex, "hex");

  try {
    const derivedKey = await deriveScryptKey(password, salt, expectedKey.length, {
      N: cost,
      r: blockSize,
      p: parallelization,
    });
    if (derivedKey.length !== expectedKey.length) {
      return false;
    }
    return timingSafeEqual(derivedKey, expectedKey);
  } catch {
    return false;
  }
}

// Pre-formatted dummy hash with valid scrypt parameters used by login to equalize timing when a user is missing.
export const DUMMY_PASSWORD_HASH =
  `${SCRYPT_PREFIX}$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$` +
  `${"0".repeat(SCRYPT_SALT_BYTES * 2)}$${"0".repeat(SCRYPT_KEY_LENGTH * 2)}`;

export function generateOpaqueToken(bytes = 32): string {
  if (!Number.isInteger(bytes) || bytes < 16 || bytes > 128) {
    throw new RangeError("Token byte length must be an integer between 16 and 128.");
  }
  return randomBytes(bytes).toString("hex");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
