import "server-only";

import type { FbrStatus, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { scenarioSent } from "@/lib/fbr/rules";
import { CONNECTION_FAILURE_OUTCOMES, FBR_STAGES, type FbrStage, fbrStage, profileGaps } from "@/lib/platform";
import type { PlatformAdmin } from "@/server/platform";

/**
 * Cross-company reads for the platform console (PLAN.md D45). Every function
 * takes the PlatformAdmin returned by `requirePlatformAdminPage()`, so it
 * cannot be called from a tenant page by mistake. Nothing here selects an
 * FBR token, its ciphertext or a stored request body beyond the scenario id.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WAITING: FbrStatus[] = ["QUEUED", "OFFLINE"];
const NEEDS_ATTENTION: FbrStatus[] = ["QUEUED", "OFFLINE", "REJECTED"];

export const ORGANIZATION_SAFE_SELECT = {
  id: true, name: true, legalName: true, slug: true, ntn: true, strn: true, addressLine1: true, city: true, createdAt: true,
  fbrEnabled: true, fbrEnvironment: true, fbrSandboxTokenSetAt: true, fbrProductionTokenSetAt: true,
  fbrProvince: true, fbrBusinessNature: true, fbrSector: true, fbrSoftwareRegNo: true, fbrReferenceSyncedAt: true,
} satisfies Prisma.OrganizationSelect;

export function stageWhere(stage: FbrStage): Prisma.OrganizationWhereInput {
  switch (stage) {
    case "live": return { fbrEnabled: true, fbrEnvironment: "PRODUCTION" };
    case "testing": return { fbrEnabled: true, fbrEnvironment: "SANDBOX" };
    case "token-saved": return { fbrEnabled: false, OR: [{ fbrSandboxTokenSetAt: { not: null } }, { fbrProductionTokenSetAt: { not: null } }] };
    case "not-started": return { fbrEnabled: false, fbrSandboxTokenSetAt: null, fbrProductionTokenSetAt: null };
  }
}

const attentionWhere: Prisma.OrganizationWhereInput = { documents: { some: { fbrStatus: { in: NEEDS_ATTENTION }, status: { not: "VOID" } } } };

export interface CompanyListParams {
  q: string;
  stage: FbrStage | null;
  attention: boolean;
  page: number;
  pageSize: number;
}

/** Companies with their FBR onboarding state, newest first. */
export async function listCompanies(_admin: PlatformAdmin, p: CompanyListParams) {
  const q = p.q.trim();
  const search: Prisma.OrganizationWhereInput = q
    ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { legalName: { contains: q, mode: "insensitive" } }, { ntn: { contains: q } }, { slug: { contains: q, mode: "insensitive" } }] }
    : {};
  const where: Prisma.OrganizationWhereInput = { AND: [search, p.stage ? stageWhere(p.stage) : {}, p.attention ? attentionWhere : {}] };

  const [total, orgs, stageCounts, attentionCount] = await Promise.all([
    db.organization.count({ where }),
    db.organization.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (p.page - 1) * p.pageSize,
      take: p.pageSize,
      select: {
        ...ORGANIZATION_SAFE_SELECT,
        _count: { select: { members: true } },
        members: { where: { role: "owner" }, orderBy: { createdAt: "asc" }, take: 1, select: { user: { select: { name: true, email: true } } } },
      },
    }),
    Promise.all(FBR_STAGES.map(async (s) => [s, await db.organization.count({ where: { AND: [search, stageWhere(s)] } })] as const)),
    db.organization.count({ where: { AND: [search, attentionWhere] } }),
  ]);

  const stats = await companyStats(orgs.map((o) => o.id));
  const rows = orgs.map((o) => {
    const s = stats.get(o.id) ?? emptyStats();
    return {
      id: o.id,
      name: o.name,
      legalName: o.legalName,
      ntn: o.ntn,
      createdAt: o.createdAt,
      members: o._count.members,
      owner: o.members[0]?.user ?? null,
      stage: fbrStage(o),
      environment: o.fbrEnvironment,
      sandboxToken: o.fbrSandboxTokenSetAt !== null,
      productionToken: o.fbrProductionTokenSetAt !== null,
      gaps: profileGaps(o),
      ...s,
    };
  });

  return {
    rows,
    total,
    stageCounts: Object.fromEntries(stageCounts) as Record<FbrStage, number>,
    attentionCount,
  };
}

function emptyStats() {
  return { accepted: 0, waiting: 0, refused: 0, oldestWaitingAt: null as Date | null, scenariosPassed: 0, lastCallAt: null as Date | null, connectionFailures24h: 0 };
}
export type CompanyStats = ReturnType<typeof emptyStats>;

/** FBR figures for a set of companies, a handful of grouped queries however many there are. */
export async function companyStats(organizationIds: string[], now: Date = new Date()): Promise<Map<string, CompanyStats>> {
  const out = new Map<string, CompanyStats>(organizationIds.map((id) => [id, emptyStats()]));
  if (organizationIds.length === 0) return out;
  const inOrgs = { organizationId: { in: organizationIds } };

  const [byStatus, oldest, sandboxAccepted, lastCall, failures] = await Promise.all([
    db.document.groupBy({ by: ["organizationId", "fbrStatus"], where: { ...inOrgs, fbrStatus: { not: null }, status: { not: "VOID" } }, _count: { _all: true } }),
    db.document.groupBy({ by: ["organizationId"], where: { ...inOrgs, fbrStatus: { in: WAITING }, status: { not: "VOID" } }, _min: { fbrQueuedAt: true } }),
    db.document.findMany({ where: { ...inOrgs, fbrEnvironment: "SANDBOX", fbrStatus: "ACCEPTED" }, select: { organizationId: true, fbrScenarioId: true, fbrRequest: true } }),
    db.fbrApiLog.groupBy({ by: ["organizationId"], where: inOrgs, _max: { createdAt: true } }),
    db.fbrApiLog.groupBy({ by: ["organizationId"], where: { ...inOrgs, outcome: { in: [...CONNECTION_FAILURE_OUTCOMES] }, createdAt: { gte: new Date(now.getTime() - DAY_MS) } }, _count: { _all: true } }),
  ]);

  for (const b of byStatus) {
    const s = out.get(b.organizationId);
    if (!s) continue;
    if (b.fbrStatus === "ACCEPTED") s.accepted += b._count._all;
    else if (b.fbrStatus === "REJECTED") s.refused += b._count._all;
    else s.waiting += b._count._all;
  }
  for (const o of oldest) {
    const s = out.get(o.organizationId);
    if (s) s.oldestWaitingAt = o._min.fbrQueuedAt;
  }
  const passed = new Map<string, Set<string>>();
  for (const d of sandboxAccepted) {
    // What was sent decides; an invoice on the company default has no scenario of its own (as fbrOverview).
    const id = scenarioSent(d.fbrRequest) ?? d.fbrScenarioId;
    if (!id) continue;
    const set = passed.get(d.organizationId) ?? new Set<string>();
    set.add(id);
    passed.set(d.organizationId, set);
  }
  for (const [orgId, set] of passed) {
    const s = out.get(orgId);
    if (s) s.scenariosPassed = set.size;
  }
  for (const l of lastCall) {
    const s = out.get(l.organizationId);
    if (s) s.lastCallAt = l._max.createdAt;
  }
  for (const f of failures) {
    const s = out.get(f.organizationId);
    if (s) s.connectionFailures24h = f._count._all;
  }
  return out;
}
