import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { ADMIN_COOKIE, adminPasswordProblem, verifyAdminSession } from "@/lib/admin-session";
import { isPlatformAdmin, parsePlatformAdmins } from "@/lib/platform";
import { getSession } from "@/server/tenant";

/**
 * The platform chokepoint (PLAN.md D45), the one deliberate exception to
 * tenant scoping. Only `src/server/services/platform/**` reads across
 * companies, and only from pages that called `requirePlatformAdminPage()`.
 * The console is read-only: its only server actions sign the administrator
 * in and out, so it cannot change a company's data, and it never selects an
 * FBR token or a request body.
 *
 * An administrator is either signed in with the deployment's password
 * (PLATFORM_ADMIN_PASSWORD, no account needed) or with a verified Ledgerly
 * account. Either way the address must be in PLATFORM_ADMIN_EMAILS.
 */
export interface PlatformAdmin {
  /** Null for the password sign-in, which has no user row. */
  userId: string | null;
  email: string;
  name: string;
  via: "password" | "account";
}

/** The administrator signed in with the deployment password, from the signed cookie. */
export async function passwordAdmin(env: NodeJS.ProcessEnv = process.env): Promise<PlatformAdmin | null> {
  if (adminPasswordProblem(env)) return null;
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const email = verifyAdminSession(token, Date.now(), env.BETTER_AUTH_SECRET!, env.PLATFORM_ADMIN_PASSWORD!);
  if (!email || !parsePlatformAdmins(env.PLATFORM_ADMIN_EMAILS).has(email)) return null;
  return { userId: null, email, name: "Ledgerly Admin", via: "password" };
}

export const getPlatformAdmin = cache(async (): Promise<PlatformAdmin | null> => {
  const byPassword = await passwordAdmin();
  if (byPassword) return byPassword;
  const session = await getSession();
  if (!session?.user || !isPlatformAdmin(session.user)) return null;
  return { userId: session.user.id, email: session.user.email, name: session.user.name, via: "account" };
});

/** Signed out: to the admin sign-in. Signed in but not an administrator: a plain 404. */
export async function requirePlatformAdminPage(): Promise<PlatformAdmin> {
  const admin = await getPlatformAdmin();
  if (admin) return admin;
  const session = await getSession();
  if (!session?.user) redirect("/admin/login");
  notFound();
}
