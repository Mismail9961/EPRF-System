import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { NotFoundError } from "@/lib/errors";

import { ADMIN_COOKIE, adminPasswordProblem, verifyAdminSession } from "@/lib/admin-session";
import { isPlatformAdmin, parsePlatformAdmins } from "@/lib/platform";
import { getSession } from "@/server/tenant";

/**
 * The platform chokepoint (PLAN.md D45), the one deliberate exception to
 * tenant scoping. Only `src/server/services/platform/**` reads across
 * companies, and only from pages that called `requirePlatformAdminPage()`.
 * The console reads; its only writes are signing the administrator in and
 * out and the two deletions of PLAN.md D48 (a whole company, or a login that
 * belongs to no company), each confirmed by typing its name and recorded in
 * PlatformAuditLog. It never edits a company's books or settings, and never
 * selects an FBR token or a request body.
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

/** For server actions: anyone but an administrator gets the same "not found" a page would give. */
export async function requirePlatformAdmin(): Promise<PlatformAdmin> {
  const admin = await getPlatformAdmin();
  if (!admin) throw new NotFoundError("Page");
  return admin;
}
