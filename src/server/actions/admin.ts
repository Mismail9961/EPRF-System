"use server";

import { cookies, headers } from "next/headers";

import { ADMIN_COOKIE, ADMIN_SESSION_MS, adminPasswordProblem, passwordsMatch, signAdminSession } from "@/lib/admin-session";
import type { ActionResult } from "@/lib/errors";
import { parsePlatformAdmins } from "@/lib/platform";
import { adminSignInSchema } from "@/lib/validations/admin";

/**
 * Ledgerly Admin password sign-in (PLAN.md D45). Not a tenant action, so it
 * has no permission or company audit trail to record against: it parses,
 * checks the address and password against the deployment's settings, and
 * sets a signed HttpOnly cookie. Every refusal is the same message after the
 * same pause, so it says nothing about which half was wrong.
 */
const REFUSED = "That email and password do not match the administrator sign-in.";
const pause = () => new Promise((r) => setTimeout(r, 1000));

export async function adminSignIn(input: unknown): Promise<ActionResult<{ email: string }>> {
  const parsed = adminSignInSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Please check the highlighted fields.", code: "VALIDATION", fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]> };
  }
  const problem = adminPasswordProblem(process.env);
  if (problem) return { ok: false, error: `Password sign-in is not set up on this deployment: ${problem}` };

  const { email, password } = parsed.data;
  const expected = process.env.PLATFORM_ADMIN_PASSWORD!;
  const listed = parsePlatformAdmins(process.env.PLATFORM_ADMIN_EMAILS).has(email);
  const matches = passwordsMatch(password, expected);
  if (!listed || !matches) {
    const h = await headers();
    console.warn(`[admin] refused sign-in for ${email} from ${h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown"}`);
    await pause();
    return { ok: false, error: REFUSED };
  }

  (await cookies()).set(ADMIN_COOKIE, signAdminSession(email, Date.now(), process.env.BETTER_AUTH_SECRET!, expected), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(ADMIN_SESSION_MS / 1000),
  });
  console.info(`[admin] signed in ${email}`);
  return { ok: true, data: { email } };
}

export async function adminSignOut(): Promise<ActionResult<null>> {
  (await cookies()).delete(ADMIN_COOKIE);
  return { ok: true, data: null };
}
