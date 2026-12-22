import "server-only";

import { db } from "@/lib/db";
import { countryByCode } from "@/lib/countries";
import { provisionOrganization } from "@/server/services/provision";

/** URL-safe slug from a company name. */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

async function uniqueSlug(base: string): Promise<string> {
  const root = base || "company";
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate = attempt === 0 ? root : `${root}-${attempt + 1}`;
    const taken = await db.organization.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!taken) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`;
}

export interface CreateOrganizationArgs {
  userId: string;
  companyName: string;
  country: string;
  baseCurrency: string;
}

/**
 * Creates a tenant with its owner, then seeds its Chart of Accounts, tax rates,
 * units, number series, fiscal year and payroll defaults.
 */
export async function createOrganizationForUser({
  userId,
  companyName,
  country,
  baseCurrency,
}: CreateOrganizationArgs): Promise<{ id: string; name: string; slug: string }> {
  const slug = await uniqueSlug(slugify(companyName));
  const countryInfo = countryByCode(country);

  const organization = await db.$transaction(async (tx) => {
    const created = await tx.organization.create({
      data: {
        name: companyName,
        slug,
        country,
        baseCurrency,
        fiscalYearStartMonth: countryInfo?.fiscalYearStartMonth ?? 1,
        timezone: country === "PK" ? "Asia/Karachi" : "UTC",
      },
      select: { id: true, name: true, slug: true },
    });

    await tx.member.create({
      data: { organizationId: created.id, userId, role: "owner" },
    });

    return created;
  });

  await provisionOrganization(organization.id);
  return organization;
}

/** Point the signed-in user's session at a company they belong to. */
export async function setActiveOrganization(
  sessionId: string,
  userId: string,
  organizationId: string,
): Promise<void> {
  const membership = await db.member.findFirst({
    where: { userId, organizationId },
    select: { id: true },
  });
  if (!membership) {
    throw new Error("You are not a member of that company.");
  }

  await db.session.update({
    where: { id: sessionId },
    data: { activeOrganizationId: organizationId },
  });
}
