import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { type ListParams, dateRange, paginate } from "@/lib/list-params";
import { type TenantContext, scope } from "@/server/tenant";

export const AUDIT_SORTS = ["createdAt"] as const;

export function auditWhere(ctx: TenantContext, p: ListParams): Prisma.AuditLogWhereInput {
  const range = dateRange(p);
  return {
    ...scope(ctx),
    ...(p.status ? { action: p.status as Prisma.AuditLogWhereInput["action"] } : {}),
    ...(p.extra.user ? { userId: p.extra.user } : {}),
    ...(p.extra.entity ? { entity: p.extra.entity } : {}),
    ...(range
      ? {
          createdAt: {
            ...(range.gte ? { gte: range.gte } : {}),
            // inclusive end date: everything before the next midnight
            ...(range.lte ? { lt: new Date(range.lte.getTime() + 86_400_000) } : {}),
          },
        }
      : {}),
    ...(p.q
      ? {
          OR: [
            { summary: { contains: p.q, mode: "insensitive" } },
            { entity: { contains: p.q, mode: "insensitive" } },
            { entityId: { contains: p.q } },
          ],
        }
      : {}),
  };
}

export async function listAuditLog(ctx: TenantContext, p: ListParams) {
  const w = auditWhere(ctx, p);
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({
      where: w,
      orderBy: { createdAt: p.dir },
      ...paginate(p),
      include: { user: { select: { name: true, email: true } } },
    }),
    db.auditLog.count({ where: w }),
  ]);
  return { rows, total };
}

export async function auditFilterOptions(ctx: TenantContext) {
  const [users, entities] = await Promise.all([
    db.member.findMany({ where: scope(ctx), select: { user: { select: { id: true, name: true } } } }),
    db.auditLog.findMany({ where: scope(ctx), distinct: ["entity"], select: { entity: true }, orderBy: { entity: "asc" }, take: 100 }),
  ]);
  return {
    users: users.map((m) => ({ value: m.user.id, label: m.user.name })),
    entities: entities.map((e) => ({ value: e.entity, label: e.entity })),
  };
}

export async function auditEntry(ctx: TenantContext, id: string) {
  return db.auditLog.findFirst({ where: { id, ...scope(ctx) }, include: { user: { select: { name: true, email: true } } } });
}
