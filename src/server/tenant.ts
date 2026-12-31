import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { db } from "@/lib/db";
import { ForbiddenError, UnauthorizedError } from "@/lib/errors";
import {
  type Action,
  type Module,
  type Role,
  can,
  parseRole,
  resolvePermissions,
} from "@/lib/permissions";
import { auth } from "@/server/auth";

/**
 * THE tenant chokepoint (PLAN.md §4).
 *
 * Every business query in Ledgerly resolves its organization here and spreads
 * `scope(ctx)` into the Prisma `where`. Nothing outside `src/server/**` may
 * import `@/lib/db`, so a query cannot skip this.
 */
export interface TenantContext {
  userId: string;
  userName: string;
  userEmail: string;
  emailVerified: boolean;
  memberId: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  baseCurrency: string;
  timezone: string;
  dateFormat: string;
  decimalPlaces: number;
  role: Role;
  permissions: ReadonlySet<string>;
  /** FBR Digital Invoicing is switched on, and against which environment (D43). */
  fbrEnabled: boolean;
  fbrEnvironment: "SANDBOX" | "PRODUCTION";
}

const MEMBER_INCLUDE = {
  organization: {
    select: {
      id: true,
      name: true,
      slug: true,
      baseCurrency: true,
      timezone: true,
      dateFormat: true,
      decimalPlaces: true,
      fbrEnabled: true,
      fbrEnvironment: true,
    },
  },
  permissions: { select: { module: true, action: true, allowed: true } },
} as const;

type MemberRow = NonNullable<Awaited<ReturnType<typeof findMember>>>;

function findMember(where: { userId: string; organizationId?: string }) {
  return db.member.findFirst({ where, orderBy: { createdAt: "asc" }, include: { ...MEMBER_INCLUDE, user: { select: { id: true, name: true, email: true, emailVerified: true } } } });
}

function toContext(member: MemberRow): TenantContext {
  const role = parseRole(member.role);
  return {
    userId: member.user.id,
    userName: member.user.name,
    userEmail: member.user.email,
    emailVerified: member.user.emailVerified,
    memberId: member.id,
    organizationId: member.organization.id,
    organizationName: member.organization.name,
    organizationSlug: member.organization.slug,
    baseCurrency: member.organization.baseCurrency,
    timezone: member.organization.timezone,
    dateFormat: member.organization.dateFormat,
    decimalPlaces: member.organization.decimalPlaces,
    role,
    permissions: resolvePermissions(role, member.permissions),
    fbrEnabled: member.organization.fbrEnabled,
    fbrEnvironment: member.organization.fbrEnvironment,
  };
}

/** The session, looked up once per request however many callers ask. */
export const getSession = cache(async () => auth.api.getSession({ headers: await headers() }));

/** Resolves the signed-in user and their active organization. Null when absent. */
export const getTenant = cache(async (): Promise<TenantContext | null> => {
  const session = await getSession();
  if (!session?.user) return null;

  const activeOrganizationId = session.session.activeOrganizationId ?? null;

  // Fall back to the user's first membership so a fresh session still lands
  // somewhere sensible; the org switcher sets the active org properly. The
  // same fallback covers an active company that has since been deleted or
  // that the user was removed from.
  const member =
    (activeOrganizationId ? await findMember({ userId: session.user.id, organizationId: activeOrganizationId }) : null) ??
    (await findMember({ userId: session.user.id }));
  return member ? toContext(member) : null;
});

/**
 * For work that runs with no request (the FBR retry queue, cron): acts as a
 * named member of the company, with that member's own permissions. Null when
 * the user is no longer a member.
 */
export async function tenantContextFor(organizationId: string, userId: string): Promise<TenantContext | null> {
  const member = await findMember({ userId, organizationId });
  return member ? toContext(member) : null;
}

/** For Server Components: redirects instead of throwing. */
export async function requireTenantPage(): Promise<TenantContext> {
  const session = await getSession();
  if (!session?.user) redirect("/login?expired=1");

  const ctx = await getTenant();
  if (!ctx) {
    // The session cookie is cached for a few minutes; a login deleted from
    // Ledgerly Admin in that time must not reach onboarding as a ghost.
    if (!(await sessionStillValid())) redirect("/login?expired=1");
    redirect("/onboarding");
  }
  return ctx;
}

/** The session checked against the database, skipping the cookie cache. */
export async function sessionStillValid(): Promise<boolean> {
  const fresh = await auth.api.getSession({ headers: await headers(), query: { disableCookieCache: true } });
  return Boolean(fresh?.user);
}

/** For pages a role may not open: sends them to an explanation, not an error. */
export async function requirePagePermission(
  module: Module,
  action: Action = "view",
): Promise<TenantContext> {
  const ctx = await requireTenantPage();
  if (!can(ctx.permissions, module, action)) {
    redirect(`/forbidden?module=${module}&action=${action}`);
  }
  return ctx;
}

/** For server actions and route handlers: throws typed errors. */
export async function requireTenant(): Promise<TenantContext> {
  const ctx = await getTenant();
  if (!ctx) throw new UnauthorizedError();
  return ctx;
}

/** Guard every mutation with this. */
export async function requirePermission(
  module: Module,
  action: Action,
): Promise<TenantContext> {
  const ctx = await requireTenant();
  if (!can(ctx.permissions, module, action)) {
    throw new ForbiddenError(
      `Your role (${ctx.role}) cannot ${action} in ${module}.`,
    );
  }
  return ctx;
}

/** The only correct way to filter a business table. */
export function scope(ctx: TenantContext): { organizationId: string } {
  return { organizationId: ctx.organizationId };
}

/** Same, for a nested relation filter. */
export function scopeOf(organizationId: string): { organizationId: string } {
  return { organizationId };
}

export function hasPermission(
  ctx: TenantContext,
  module: Module,
  action: Action,
): boolean {
  return can(ctx.permissions, module, action);
}

/** Every organization the signed-in user belongs to, for the company switcher. */
export const listUserOrganizations = cache(async () => {
  const session = await getSession();
  if (!session?.user) return [];

  const members = await db.member.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "asc" },
    select: {
      role: true,
      organization: { select: { id: true, name: true, slug: true, logo: true } },
    },
  });

  return members.map((m) => ({
    id: m.organization.id,
    name: m.organization.name,
    slug: m.organization.slug,
    logo: m.organization.logo,
    role: parseRole(m.role),
  }));
});
