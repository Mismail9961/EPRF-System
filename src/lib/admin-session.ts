import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Ledgerly Admin without an account (PLAN.md D45): the administrator signs in
 * with an address in PLATFORM_ADMIN_EMAILS and the password in
 * PLATFORM_ADMIN_PASSWORD, both set on the deployment, and gets an HttpOnly
 * cookie holding a signed, expiring token. No user row is created.
 *
 * The signing key is derived from the server secret AND the password, so
 * changing PLATFORM_ADMIN_PASSWORD signs every administrator out at once.
 */

export const ADMIN_COOKIE = "ledgerly_admin";
export const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;
export const MIN_ADMIN_PASSWORD = 12;

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest();
const b64url = (b: Buffer) => b.toString("base64url");

function key(secret: string, password: string): Buffer {
  return createHmac("sha256", secret).update(`ledgerly-admin-session\u0000${sha256(password).toString("hex")}`).digest();
}

/** Constant-time comparison of two passwords of any length. */
export function passwordsMatch(given: string, expected: string): boolean {
  return timingSafeEqual(sha256(given), sha256(expected));
}

export function signAdminSession(email: string, now: number, secret: string, password: string): string {
  const payload = b64url(Buffer.from(JSON.stringify({ e: email.toLowerCase(), x: now + ADMIN_SESSION_MS }), "utf8"));
  const mac = b64url(createHmac("sha256", key(secret, password)).update(payload).digest());
  return `${payload}.${mac}`;
}

/** The email the token was issued to, or null if it is forged, altered, expired or signed under another password. */
export function verifyAdminSession(token: string | undefined | null, now: number, secret: string, password: string): string | null {
  if (!token) return null;
  const [payload, mac, extra] = token.split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const expected = createHmac("sha256", key(secret, password)).update(payload).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { e?: unknown; x?: unknown };
    if (typeof data.e !== "string" || typeof data.x !== "number" || data.x <= now) return null;
    return data.e;
  } catch {
    return null;
  }
}

/** Why password sign-in is unavailable on this deployment, or null when it is ready. */
export function adminPasswordProblem(env: Record<string, string | undefined>): string | null {
  const password = env.PLATFORM_ADMIN_PASSWORD ?? "";
  if (!password) return "PLATFORM_ADMIN_PASSWORD is not set.";
  if (password.length < MIN_ADMIN_PASSWORD) return `PLATFORM_ADMIN_PASSWORD must be at least ${MIN_ADMIN_PASSWORD} characters.`;
  if (!env.BETTER_AUTH_SECRET?.trim()) return "BETTER_AUTH_SECRET is not set.";
  return null;
}
