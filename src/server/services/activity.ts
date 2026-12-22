import "server-only";

import { db } from "@/lib/db";
import { formatRelative } from "@/lib/dates";
import type { TenantContext } from "@/server/tenant";

export interface ActivityEntry {
  id: string;
  action: string;
  entity: string;
  summary: string | null;
  actor: string;
  when: string;
}

/** The audit trail, newest first, for the Home page and the audit viewer. */
export async function recentActivity(
  ctx: TenantContext,
  take = 8,
): Promise<ActivityEntry[]> {
  const rows = await db.auditLog.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      action: true,
      entity: true,
      summary: true,
      createdAt: true,
      user: { select: { name: true } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    entity: row.entity,
    summary: row.summary,
    actor: row.user?.name ?? "System",
    when: formatRelative(row.createdAt),
  }));
}
