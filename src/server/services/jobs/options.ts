import "server-only";

import { db } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import type { Tx } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

/** Jobs a transaction can be tagged with. Completed ones stay available: late costs still belong to them. */
export async function jobOptions(ctx: TenantContext) {
  const rows = await db.job.findMany({ where: { ...scope(ctx), status: { not: "CANCELLED" } }, orderBy: { code: "desc" }, select: { id: true, code: true, name: true, status: true, party: { select: { name: true } } } });
  return rows.map((j) => ({ value: j.id, label: `${j.code} ${j.name}`, hint: [j.party?.name, j.status === "COMPLETED" ? "completed" : ""].filter(Boolean).join(" · ") || undefined }));
}

/** Every tagged job must belong to the company and not be cancelled. */
export async function assertJobs(tx: Tx, ctx: TenantContext, ids: readonly (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((v): v is string => Boolean(v)))];
  if (wanted.length === 0) return;
  const rows = await tx.job.findMany({ where: { ...scope(ctx), id: { in: wanted } }, select: { code: true, status: true } });
  if (rows.length !== wanted.length) throw new NotFoundError("Job");
  const cancelled = rows.find((r) => r.status === "CANCELLED");
  if (cancelled) throw new ConflictError(`Job ${cancelled.code} is cancelled. Reopen it before charging anything to it.`);
}
