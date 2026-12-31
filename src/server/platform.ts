import "server-only";

import { cache } from "react";
import { notFound, redirect } from "next/navigation";

import { isPlatformAdmin } from "@/lib/platform";
import { getSession } from "@/server/tenant";

/**
 * The platform chokepoint (PLAN.md D45), the one deliberate exception to
 * tenant scoping. Only `src/server/services/platform/**` reads across
 * companies, and only from pages that called `requirePlatformAdminPage()`.
 * The console is read-only: it offers no server action, so it cannot change
 * a company's data, and it never selects an FBR token or a request body.
 */
export interface PlatformAdmin {
  userId: string;
  email: string;
  name: string;
}

export const getPlatformAdmin = cache(async (): Promise<PlatformAdmin | null> => {
  const session = await getSession();
  if (!session?.user || !isPlatformAdmin(session.user)) return null;
  return { userId: session.user.id, email: session.user.email, name: session.user.name };
});

/** Signed out: to login. Signed in but not an operator: a plain 404, so the console's existence is not advertised. */
export async function requirePlatformAdminPage(): Promise<PlatformAdmin> {
  const session = await getSession();
  if (!session?.user) redirect("/login?expired=1");
  const admin = await getPlatformAdmin();
  if (!admin) notFound();
  return admin;
}
