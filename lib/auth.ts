import crypto from "node:crypto";
import { cookies } from "next/headers";

export const PLAYER_COOKIE_NAME = "glenn_drills_player";
export const ADMIN_COOKIE_NAME = "glenn_drills_admin";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days

export interface PlayerSession {
  kind: "player";
  playerId: string;
  slug: string;
  exp: number;
}

export interface AdminSession {
  kind: "admin";
  exp: number;
}

type AnySession = PlayerSession | AdminSession;

function getSessionSecret(): string {
  const configured = (process.env.DRILLS_SESSION_SECRET || "").trim();
  if (configured.length >= 16) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "DRILLS_SESSION_SECRET must be set to a random 16+ character string in production.",
    );
  }
  return "dev-only-glenn-drills-secret-change-in-production";
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/** Hash a PIN with a fresh random 16-byte salt using scrypt. */
export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pin, salt, 32).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

/**
 * Verifies a player PIN against either:
 * - `scrypt$<salt>$<hash>` (standard runtime format)
 * - `sha256$<salt>$<hash>` (seeded by supabase/schema.sql; auto-upgraded on login)
 */
export function verifyPin(
  pin: string,
  storedHash: string | null | undefined,
): { ok: boolean; needsUpgrade: boolean } {
  if (!pin || !storedHash) return { ok: false, needsUpgrade: false };
  const parts = storedHash.split("$");
  if (parts.length !== 3) return { ok: false, needsUpgrade: false };
  const [algo, salt, expected] = parts;
  if (!salt || !expected) return { ok: false, needsUpgrade: false };

  if (algo === "scrypt") {
    const computed = crypto.scryptSync(pin, salt, 32).toString("hex");
    return { ok: timingSafeEqualStr(computed, expected), needsUpgrade: false };
  }

  if (algo === "sha256") {
    const computed = crypto
      .createHash("sha256")
      .update(`${salt}:${pin}`)
      .digest("hex");
    return { ok: timingSafeEqualStr(computed, expected), needsUpgrade: true };
  }

  return { ok: false, needsUpgrade: false };
}

export function verifyAdminPin(pin: string): boolean {
  const expected = (process.env.ADMIN_PIN || "").trim();
  if (!expected) return false;
  return timingSafeEqualStr(pin.trim(), expected);
}

function signPayload(payload: AnySession): string {
  const data = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(data)
    .digest("base64url");
  return `${data}.${sig}`;
}

function verifyToken<T extends AnySession>(
  token: string | undefined,
  expectedKind: T["kind"],
): T | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const data = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!data || !sig) return null;

  let expectedSig: string;
  try {
    expectedSig = crypto
      .createHmac("sha256", getSessionSecret())
      .update(data)
      .digest("base64url");
  } catch {
    return null;
  }

  if (!timingSafeEqualStr(sig, expectedSig)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(data, "base64url").toString("utf8"),
    ) as T;
    if (!decoded || decoded.kind !== expectedKind) return null;
    if (typeof decoded.exp !== "number" || decoded.exp < Date.now() / 1000) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function createPlayerSessionToken(playerId: string, slug: string): string {
  return signPayload({
    kind: "player",
    playerId,
    slug,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  });
}

export function createAdminSessionToken(): string {
  return signPayload({
    kind: "admin",
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  });
}

export async function getPlayerSession(): Promise<PlayerSession | null> {
  const store = await cookies();
  return verifyToken<PlayerSession>(
    store.get(PLAYER_COOKIE_NAME)?.value,
    "player",
  );
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const store = await cookies();
  return verifyToken<AdminSession>(
    store.get(ADMIN_COOKIE_NAME)?.value,
    "admin",
  );
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}
