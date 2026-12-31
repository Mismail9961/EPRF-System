import { describe, expect, it } from "vitest";

import { ADMIN_SESSION_MS, adminPasswordProblem, passwordsMatch, signAdminSession, verifyAdminSession } from "@/lib/admin-session";

const SECRET = "server-secret";
const PASSWORD = "a-long-admin-password";
const NOW = Date.UTC(2026, 11, 31, 8, 0, 0);

describe("admin session token", () => {
  it("round-trips the lower-cased email", () => {
    const t = signAdminSession("Admin@Example.com", NOW, SECRET, PASSWORD);
    expect(verifyAdminSession(t, NOW + 1000, SECRET, PASSWORD)).toBe("admin@example.com");
  });

  it("expires after the session length", () => {
    const t = signAdminSession("admin@example.com", NOW, SECRET, PASSWORD);
    expect(verifyAdminSession(t, NOW + ADMIN_SESSION_MS - 1, SECRET, PASSWORD)).toBe("admin@example.com");
    expect(verifyAdminSession(t, NOW + ADMIN_SESSION_MS, SECRET, PASSWORD)).toBeNull();
  });

  it("is void once the password or the secret changes", () => {
    const t = signAdminSession("admin@example.com", NOW, SECRET, PASSWORD);
    expect(verifyAdminSession(t, NOW, SECRET, "another-long-password")).toBeNull();
    expect(verifyAdminSession(t, NOW, "other-secret", PASSWORD)).toBeNull();
  });

  it("refuses altered or malformed tokens", () => {
    const t = signAdminSession("admin@example.com", NOW, SECRET, PASSWORD);
    const [payload, mac] = t.split(".") as [string, string];
    const forged = Buffer.from(JSON.stringify({ e: "attacker@example.com", x: NOW + ADMIN_SESSION_MS }), "utf8").toString("base64url");
    expect(verifyAdminSession(`${forged}.${mac}`, NOW, SECRET, PASSWORD)).toBeNull();
    expect(verifyAdminSession(`${payload}.${mac}x`, NOW, SECRET, PASSWORD)).toBeNull();
    expect(verifyAdminSession(`${payload}.${mac}.extra`, NOW, SECRET, PASSWORD)).toBeNull();
    expect(verifyAdminSession("", NOW, SECRET, PASSWORD)).toBeNull();
    expect(verifyAdminSession(undefined, NOW, SECRET, PASSWORD)).toBeNull();
  });
});

describe("admin password", () => {
  it("compares exactly", () => {
    expect(passwordsMatch(PASSWORD, PASSWORD)).toBe(true);
    expect(passwordsMatch(`${PASSWORD} `, PASSWORD)).toBe(false);
    expect(passwordsMatch("", PASSWORD)).toBe(false);
  });

  it("says why password sign-in is unavailable", () => {
    expect(adminPasswordProblem({})).toBe("PLATFORM_ADMIN_PASSWORD is not set.");
    expect(adminPasswordProblem({ PLATFORM_ADMIN_PASSWORD: "short" })).toMatch(/at least 12/);
    expect(adminPasswordProblem({ PLATFORM_ADMIN_PASSWORD: PASSWORD })).toBe("BETTER_AUTH_SECRET is not set.");
    expect(adminPasswordProblem({ PLATFORM_ADMIN_PASSWORD: PASSWORD, BETTER_AUTH_SECRET: SECRET })).toBeNull();
  });
});
