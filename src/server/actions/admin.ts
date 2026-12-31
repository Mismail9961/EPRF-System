"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { z } from "zod";

import { ADMIN_COOKIE, ADMIN_SESSION_MS, adminPasswordProblem, passwordsMatch, signAdminSession } from "@/lib/admin-session";
import { type ActionResult, actionError } from "@/lib/errors";
import { parsePlatformAdmins } from "@/lib/platform";
import { adminSignInSchema, deleteCompanySchema, deleteUserSchema } from "@/lib/validations/admin";
import { requirePlatformAdmin } from "@/server/platform";
import { deleteCompany, deleteUser } from "@/server/services/platform/delete";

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

/**
 * The two deletions of PLAN.md D48. Same order as every action: parse, check
 * the caller is an administrator, do the work; the service records the
 * PlatformAuditLog entry inside the same transaction as the delete.
 */
function adminAction<S extends z.ZodType, R>(schema: S, handler: (admin: Awaited<ReturnType<typeof requirePlatformAdmin>>, input: z.output<S>) => Promise<R>, paths: readonly string[]) {
  return async (input: z.input<S>): Promise<ActionResult<R>> => {
    try {
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        const flat = z.flattenError(parsed.error);
        return { ok: false, error: flat.formErrors[0] ?? "Please check the highlighted fields.", code: "VALIDATION", fieldErrors: flat.fieldErrors as Record<string, string[]> };
      }
      const admin = await requirePlatformAdmin();
      const data = await handler(admin, parsed.data);
      for (const path of paths) revalidatePath(path);
      return { ok: true, data };
    } catch (error) {
      return actionError(error);
    }
  };
}

export async function deleteCompanyAction(input: z.input<typeof deleteCompanySchema>) {
  return adminAction(deleteCompanySchema, deleteCompany, ["/admin", "/admin/companies", "/admin/users"])(input);
}

export async function deleteUserAction(input: z.input<typeof deleteUserSchema>) {
  return adminAction(deleteUserSchema, deleteUser, ["/admin", "/admin/users"])(input);
}
