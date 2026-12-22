import "server-only";

import { db } from "@/lib/db";
import { parseListParams } from "@/lib/list-params";
import { auditWhere } from "@/server/services/audit-log";

import { EXPORT_LIMIT, type Exporter } from "./types";

export const auditLogExporter: Exporter = {
  module: "audit",
  title: "Audit log",
  columns: [
    { key: "when", header: "When (UTC)" },
    { key: "user", header: "User" },
    { key: "action", header: "Action" },
    { key: "entity", header: "Record type" },
    { key: "entityId", header: "Record ID" },
    { key: "summary", header: "Summary" },
    { key: "ip", header: "IP address" },
  ],
  async rows(ctx, sp) {
    const p = parseListParams(sp, { sorts: ["createdAt"] as const, defaultSort: "createdAt", extra: ["user", "entity"] });
    const rows = await db.auditLog.findMany({
      where: auditWhere(ctx, p),
      orderBy: { createdAt: p.dir },
      take: EXPORT_LIMIT,
      include: { user: { select: { name: true } } },
    });
    return rows.map((r) => ({
      when: r.createdAt.toISOString(),
      user: r.user?.name ?? "System",
      action: r.action,
      entity: r.entity,
      entityId: r.entityId,
      summary: r.summary,
      ip: r.ipAddress,
    }));
  },
};
