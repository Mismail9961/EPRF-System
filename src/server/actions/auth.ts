"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { APIError } from "better-auth/api";

import { type ActionResult, actionError } from "@/lib/errors";
import { db } from "@/lib/db";
import {
  type CreateOrganizationInput,
  createOrganizationSchema,
  signUpSchema,
} from "@/lib/validations/auth";
import { auth } from "@/server/auth";
import {
  createOrganizationForUser,
  setActiveOrganization,
} from "@/server/services/organizations";

/**
 * Sign-up creates the user, their company, the owner membership and the
 * seeded Chart of Accounts in one step.
 */
export async function signUpAction(
  input: unknown,
): Promise<ActionResult<{ organizationSlug: string; emailVerificationSent: boolean }>> {
  try {
    const parsed = signUpSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Please check the highlighted fields.",
        code: "VALIDATION",
        fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      };
    }

    const { name, email, password, companyName, country, baseCurrency } = parsed.data;

    const existing = await db.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      return {
        ok: false,
        error: "An account already exists for that email address.",
        code: "CONFLICT",
        fieldErrors: { email: ["An account already exists for that email address."] },
      };
    }

    const signUp = await auth.api.signUpEmail({
      body: { name, email, password },
      headers: await headers(),
    });

    if (!signUp.user?.id) {
      return { ok: false, error: "Could not create your account. Please try again." };
    }

    const organization = await createOrganizationForUser({
      userId: signUp.user.id,
      companyName,
      country,
      baseCurrency,
    });

    // Point the session that sign-up just created at the new company.
    const session = await db.session.findFirst({
      where: { userId: signUp.user.id },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (session) {
      await db.session.update({
        where: { id: session.id },
        data: { activeOrganizationId: organization.id },
      });
    }

    return {
      ok: true,
      data: {
        organizationSlug: organization.slug,
        emailVerificationSent: !signUp.user.emailVerified,
      },
    };
  } catch (error) {
    if (error instanceof APIError) {
      return { ok: false, error: error.message, code: String(error.status) };
    }
    return actionError(error);
  }
}

/** Add another company from the switcher. */
export async function createCompanyAction(
  input: CreateOrganizationInput,
): Promise<ActionResult<{ organizationId: string }>> {
  try {
    const parsed = createOrganizationSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Please check the highlighted fields.",
        code: "VALIDATION",
        fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      };
    }

    const requestHeaders = await headers();
    // Checked against the database: a login deleted moments ago cannot create a company.
    const session = await auth.api.getSession({ headers: requestHeaders, query: { disableCookieCache: true } });
    if (!session?.user) {
      return { ok: false, error: "You need to sign in to do that.", code: "UNAUTHORIZED" };
    }

    const organization = await createOrganizationForUser({
      userId: session.user.id,
      companyName: parsed.data.companyName,
      country: parsed.data.country,
      baseCurrency: parsed.data.baseCurrency,
    });

    await setActiveOrganization(session.session.id, session.user.id, organization.id);
    revalidatePath("/", "layout");

    return { ok: true, data: { organizationId: organization.id } };
  } catch (error) {
    return actionError(error);
  }
}

/** Company switcher in the top bar. */
export async function switchCompanyAction(
  organizationId: string,
): Promise<ActionResult<{ organizationId: string }>> {
  try {
    const requestHeaders = await headers();
    const session = await auth.api.getSession({ headers: requestHeaders });
    if (!session?.user) {
      return { ok: false, error: "You need to sign in to do that.", code: "UNAUTHORIZED" };
    }

    await setActiveOrganization(session.session.id, session.user.id, organizationId);
    revalidatePath("/", "layout");

    return { ok: true, data: { organizationId } };
  } catch (error) {
    return actionError(error);
  }
}
