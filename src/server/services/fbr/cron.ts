import "server-only";

import { db } from "@/lib/db";
import { parseRole } from "@/lib/permissions";
import { tenantContextFor } from "@/server/tenant";

import { alertStuckFbrDocuments, processFbrQueue } from "./invoice";
import { syncFbrReference } from "./reference";

const DAY_MS = 20 * 60 * 60 * 1000;

/** The scheduled FBR work for every company. One company's failure never stops the others. */
export async function runFbrCron() {
  const sent = await processFbrQueue(undefined, 100);
  const alerted = await alertStuckFbrDocuments();

  const stale = await db.organization.findMany({
    where: { fbrEnabled: true, OR: [{ fbrReferenceSyncedAt: null }, { fbrReferenceSyncedAt: { lt: new Date(Date.now() - DAY_MS) } }] },
    select: { id: true, members: { select: { userId: true, role: true }, orderBy: { createdAt: "asc" } } },
    take: 50,
  });
  const refreshed: { organizationId: string; ok: boolean; error?: string }[] = [];
  for (const org of stale) {
    const owner = org.members.find((m) => parseRole(m.role) === "owner") ?? org.members.find((m) => parseRole(m.role) === "admin");
    const ctx = owner ? await tenantContextFor(org.id, owner.userId) : null;
    if (!ctx) continue;
    try {
      const report = await syncFbrReference(ctx);
      refreshed.push({ organizationId: org.id, ok: report.some((r) => r.error === null) });
    } catch (error) {
      refreshed.push({ organizationId: org.id, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return {
    sent: sent.length,
    accepted: sent.filter((r) => r.status === "ACCEPTED").length,
    alerted,
    refreshed: refreshed.length,
    refreshFailures: refreshed.filter((r) => !r.ok).length,
  };
}
