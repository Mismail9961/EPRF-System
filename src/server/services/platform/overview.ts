import "server-only";

import type { DocumentStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { FBR_STAGES, type FbrStage, fbrStage, monthBuckets } from "@/lib/platform";
import type { PlatformAdmin } from "@/server/platform";

import { ORGANIZATION_SAFE_SELECT, stageWhere } from "./companies";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOT_ISSUED: DocumentStatus[] = ["DRAFT", "VOID", "CANCELLED"];

/**
 * The Ledgerly Admin overview (PLAN.md D45): how many customers there are and
 * what they are doing. Counts only. Amounts are left out on purpose: companies
 * keep their books in different currencies, so a total across them means nothing.
 */
export async function platformOverview(_admin: PlatformAdmin, now: Date = new Date()) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const yearStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));

  const [
    companies, companies7, companies30,
    users, verifiedUsers, users30, signedIn30,
    activeCompanies, invoices30, documents30,
    stageCounts, orgDates, userDates, latest,
  ] = await Promise.all([
    db.organization.count(),
    db.organization.count({ where: { createdAt: { gte: ago(7) } } }),
    db.organization.count({ where: { createdAt: { gte: ago(30) } } }),
    db.user.count(),
    db.user.count({ where: { emailVerified: true } }),
    db.user.count({ where: { createdAt: { gte: ago(30) } } }),
    db.user.count({ where: { sessions: { some: { updatedAt: { gte: ago(30) } } } } }),
    db.organization.count({ where: { documents: { some: { createdAt: { gte: ago(30) } } } } }),
    db.document.count({ where: { type: "INVOICE", status: { notIn: NOT_ISSUED }, createdAt: { gte: ago(30) } } }),
    db.document.count({ where: { createdAt: { gte: ago(30) } } }),
    Promise.all(FBR_STAGES.map(async (s) => [s, await db.organization.count({ where: stageWhere(s) })] as const)),
    db.organization.findMany({ where: { createdAt: { gte: yearStart } }, select: { createdAt: true } }),
    db.user.findMany({ where: { createdAt: { gte: yearStart } }, select: { createdAt: true } }),
    db.organization.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 10,
      select: {
        ...ORGANIZATION_SAFE_SELECT,
        _count: { select: { members: true, documents: true } },
        members: { where: { role: "owner" }, orderBy: { createdAt: "asc" }, take: 1, select: { user: { select: { name: true, email: true } } } },
      },
    }),
  ]);

  const companyMonths = monthBuckets(orgDates.map((o) => o.createdAt), now, 12);
  const userMonths = monthBuckets(userDates.map((u) => u.createdAt), now, 12);

  return {
    companies: { total: companies, last7: companies7, last30: companies30, active30: activeCompanies },
    users: { total: users, verified: verifiedUsers, last30: users30, signedIn30 },
    activity: { invoices30, documents30 },
    stageCounts: Object.fromEntries(stageCounts) as Record<FbrStage, number>,
    months: companyMonths.map((m, i) => ({ month: m.month, companies: m.count, users: userMonths[i]?.count ?? 0 })),
    latest: latest.map((o) => ({
      id: o.id,
      name: o.name,
      ntn: o.ntn,
      createdAt: o.createdAt,
      members: o._count.members,
      documents: o._count.documents,
      owner: o.members[0]?.user ?? null,
      stage: fbrStage(o),
    })),
  };
}
