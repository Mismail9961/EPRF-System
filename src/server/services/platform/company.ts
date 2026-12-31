import "server-only";

import { db } from "@/lib/db";
import { FBR_SCENARIOS } from "@/lib/fbr/constants";
import { scenarioSent } from "@/lib/fbr/rules";
import { parseRole } from "@/lib/permissions";
import { fbrStage, profileGaps } from "@/lib/platform";
import type { PlatformAdmin } from "@/server/platform";

import { ORGANIZATION_SAFE_SELECT, companyStats } from "./companies";

/** One problem FBR or Ledgerly recorded, as text. Errors are stored as [{ item, message }]. */
function firstProblem(errors: unknown): string | null {
  if (!Array.isArray(errors) || errors.length === 0) return null;
  const e = errors[0] as { item?: unknown; message?: unknown };
  const message = typeof e?.message === "string" ? e.message : null;
  if (!message) return null;
  const more = errors.length > 1 ? ` (+${errors.length - 1} more)` : "";
  return `${typeof e.item === "string" && e.item !== "Invoice" ? `${e.item}: ` : ""}${message}${more}`;
}

/** Everything the console shows for one company. Null when there is no such company. */
export async function companyDetail(_admin: PlatformAdmin, organizationId: string) {
  const org = await db.organization.findUnique({
    where: { id: organizationId },
    select: {
      ...ORGANIZATION_SAFE_SELECT,
      timezone: true,
      dateFormat: true,
      members: { orderBy: { createdAt: "asc" }, select: { role: true, createdAt: true, user: { select: { name: true, email: true, emailVerified: true } } } },
    },
  });
  if (!org) return null;

  const [stats, sandboxAccepted, attention, log, references] = await Promise.all([
    companyStats([org.id]),
    db.document.findMany({ where: { organizationId: org.id, fbrEnvironment: "SANDBOX", fbrStatus: "ACCEPTED" }, select: { fbrScenarioId: true, fbrRequest: true } }),
    db.document.findMany({
      where: { organizationId: org.id, fbrStatus: { in: ["QUEUED", "OFFLINE", "REJECTED"] }, status: { not: "VOID" } },
      orderBy: [{ fbrQueuedAt: "asc" }, { date: "asc" }],
      take: 50,
      select: { id: true, number: true, type: true, date: true, status: true, fbrStatus: true, fbrEnvironment: true, fbrAttempts: true, fbrQueuedAt: true, fbrNextAttemptAt: true, fbrErrors: true },
    }),
    db.fbrApiLog.findMany({
      where: { organizationId: org.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, endpoint: true, environment: true, httpStatus: true, statusCode: true, outcome: true, errors: true, durationMs: true, createdAt: true, document: { select: { number: true } } },
    }),
    db.fbrReference.groupBy({ by: ["kind"], where: { organizationId: org.id }, _count: { _all: true } }),
  ]);

  const passed = new Set(sandboxAccepted.map((d) => scenarioSent(d.fbrRequest) ?? d.fbrScenarioId).filter((s): s is string => s !== null));
  const { members, ...profile } = org;

  return {
    profile,
    stage: fbrStage(org),
    gaps: profileGaps(org),
    stats: stats.get(org.id)!,
    members: members.map((m) => ({ name: m.user.name, email: m.user.email, emailVerified: m.user.emailVerified, role: parseRole(m.role), joinedAt: m.createdAt })),
    scenarios: FBR_SCENARIOS.filter((id) => passed.has(id)),
    attention: attention.map(({ fbrErrors, ...d }) => ({ ...d, problem: firstProblem(fbrErrors) })),
    log: log.map(({ errors, document, ...l }) => ({ ...l, documentNumber: document?.number ?? null, problem: firstProblem(errors) })),
    references: Object.fromEntries(references.map((r) => [r.kind, r._count._all])) as Record<string, number>,
  };
}
export type CompanyDetail = NonNullable<Awaited<ReturnType<typeof companyDetail>>>;
