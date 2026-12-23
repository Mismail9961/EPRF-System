import "server-only";

import type { JobStatus, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { type ListParams, paginate } from "@/lib/list-params";
import { D, type Decimal } from "@/lib/money";
import { decimalString, nullable, parseOptionalDate } from "@/lib/validations/common";
import { JOB_STATUSES, type JobInput } from "@/lib/validations/jobs";
import { recordAudit } from "@/server/audit";
import { nextNumber, peekNumber } from "@/server/services/numbering";
import { type TenantContext, scope } from "@/server/tenant";

/**
 * Job Center (PLAN.md D37). Documents, expenses and payslips carry a job to
 * the journal lines they post; a job's profit is the income less the expense
 * on those lines. Stock bought for a job costs it when it is issued, not when
 * it is received, because until then it is still an asset.
 */
export const JOB_SORTS = ["code", "name", "startDate"] as const;

export function jobWhere(ctx: TenantContext, p: ListParams): Prisma.JobWhereInput {
  return {
    ...scope(ctx),
    ...((JOB_STATUSES as readonly string[]).includes(p.status) ? { status: p.status as JobStatus } : {}),
    ...(p.party ? { partyId: p.party } : {}),
    ...(p.q ? { OR: [{ code: { contains: p.q, mode: "insensitive" } }, { name: { contains: p.q, mode: "insensitive" } }, { party: { name: { contains: p.q, mode: "insensitive" } } }] } : {}),
  };
}

export interface JobFigures {
  revenue: Decimal;
  cost: Decimal;
  profit: Decimal;
  /** Profit as a percentage of revenue; null with no revenue. */
  margin: Decimal | null;
}

const figures = (revenue: Decimal, cost: Decimal): JobFigures => {
  const profit = revenue.minus(cost);
  return { revenue, cost, profit, margin: revenue.isZero() ? null : profit.times(100).dividedBy(revenue).toDecimalPlaces(1) };
};

/** Income and expense per job, from the ledger. */
export async function jobFigures(ctx: TenantContext, ids: string[], date?: { gte?: Date; lte?: Date }): Promise<Map<string, JobFigures>> {
  const side = (type: "INCOME" | "EXPENSE") =>
    db.journalLine.groupBy({ by: ["jobId"], where: { ...scope(ctx), jobId: { in: ids }, ledgerAccount: { type }, ...(date ? { date } : {}) }, _sum: { debit: true, credit: true } });
  const [income, expense] = await Promise.all([side("INCOME"), side("EXPENSE")]);
  const revenue = new Map(income.map((g) => [g.jobId, D(g._sum.credit ?? 0).minus(D(g._sum.debit ?? 0))]));
  const cost = new Map(expense.map((g) => [g.jobId, D(g._sum.debit ?? 0).minus(D(g._sum.credit ?? 0))]));
  return new Map(ids.map((id) => [id, figures(revenue.get(id) ?? D(0), cost.get(id) ?? D(0))]));
}

export async function listJobs(ctx: TenantContext, p: ListParams<(typeof JOB_SORTS)[number]>) {
  const where = jobWhere(ctx, p);
  const [rows, total] = await Promise.all([
    db.job.findMany({ where, orderBy: p.sort === "startDate" ? { startDate: { sort: p.dir, nulls: "last" } } : { [p.sort]: p.dir }, ...paginate(p), include: { party: { select: { id: true, name: true } } } }),
    db.job.count({ where }),
  ]);
  const f = await jobFigures(ctx, rows.map((r) => r.id));
  return { rows: rows.map((r) => ({ ...r, ...f.get(r.id)! })), total };
}

export async function getJob(ctx: TenantContext, id: string) {
  const job = await db.job.findFirst({ where: { id, ...scope(ctx) }, include: { party: { select: { id: true, name: true, type: true } } } });
  if (!job) throw new NotFoundError("Job");
  return job;
}

/** Profit by account, then every ledger line behind it (optionally for one account). */
export async function jobProfitability(ctx: TenantContext, jobId: string, accountId?: string) {
  const base = { ...scope(ctx), jobId, ledgerAccount: { type: { in: ["INCOME" as const, "EXPENSE" as const] } } };
  const [groups, lines] = await Promise.all([
    db.journalLine.groupBy({ by: ["ledgerAccountId"], where: base, _sum: { debit: true, credit: true } }),
    db.journalLine.findMany({
      where: { ...base, ...(accountId ? { ledgerAccountId: accountId } : {}) },
      orderBy: [{ date: "desc" }, { journalEntry: { createdAt: "desc" } }, { lineNo: "asc" }],
      take: 500,
      include: { ledgerAccount: { select: { code: true, name: true, type: true } }, party: { select: { name: true, type: true } }, employee: { select: { firstName: true, lastName: true } }, journalEntry: { select: { id: true, entryNo: true, source: true, sourceType: true, sourceId: true, memo: true } } },
    }),
  ]);
  const accounts = await db.ledgerAccount.findMany({ where: { ...scope(ctx), id: { in: groups.map((g) => g.ledgerAccountId) } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, type: true } });
  const rows = accounts.map((a) => {
    const g = groups.find((x) => x.ledgerAccountId === a.id)!;
    const net = D(g._sum.credit ?? 0).minus(D(g._sum.debit ?? 0));
    return { ...a, amount: a.type === "INCOME" ? net : net.negated() };
  });
  const sum = (type: string) => rows.filter((r) => r.type === type).reduce((s, r) => s.plus(r.amount), D(0));
  return { ...figures(sum("INCOME"), sum("EXPENSE")), accounts: rows.filter((r) => !r.amount.isZero()), lines };
}

export async function jobFormOptions(ctx: TenantContext) {
  const [customers, nextCode] = await Promise.all([
    db.party.findMany({ where: { ...scope(ctx), isActive: true, type: { in: ["CUSTOMER", "BOTH"] } }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    peekNumber(db, ctx.organizationId, "JOB"),
  ]);
  return { customers: customers.map((c) => ({ value: c.id, label: c.name, hint: c.code })), nextCode };
}

export async function saveJob(ctx: TenantContext, input: JobInput) {
  try {
    return await db.$transaction(async (tx) => {
      const partyId = nullable(input.partyId);
      if (partyId && !(await tx.party.findFirst({ where: { id: partyId, ...scope(ctx), type: { in: ["CUSTOMER", "BOTH"] } }, select: { id: true } }))) throw new NotFoundError("Customer");
      const data = { name: input.name, partyId, status: input.status, startDate: parseOptionalDate(input.startDate), endDate: parseOptionalDate(input.endDate), budget: decimalString(input.budget), description: nullable(input.description) };
      if (!input.id) {
        const job = await tx.job.create({ data: { ...scope(ctx), ...data, code: input.code || (await nextNumber(tx, ctx.organizationId, "JOB", new Date())) } });
        await recordAudit(ctx, { action: "CREATE", entity: "Job", entityId: job.id, after: job, summary: `Added job ${job.code} ${job.name}` }, tx);
        return { id: job.id };
      }
      const before = await tx.job.findFirst({ where: { id: input.id, ...scope(ctx) } });
      if (!before) throw new NotFoundError("Job");
      const after = await tx.job.update({ where: { id: before.id }, data: { ...data, code: input.code || before.code } });
      await recordAudit(ctx, { action: "UPDATE", entity: "Job", entityId: after.id, before, after, summary: `Updated job ${after.code} ${after.name}` }, tx);
      return { id: after.id };
    });
  } catch (e) {
    if (e && typeof e === "object" && "code" in e && (e as { code: string }).code === "P2002") throw new ConflictError("Another job already uses that code.");
    throw e;
  }
}

export async function setJobStatus(ctx: TenantContext, id: string, status: JobStatus) {
  return db.$transaction(async (tx) => {
    const before = await tx.job.findFirst({ where: { id, ...scope(ctx) } });
    if (!before) throw new NotFoundError("Job");
    await tx.job.update({ where: { id }, data: { status } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Job", entityId: id, before: { status: before.status }, after: { status }, summary: `Moved job ${before.code} from ${before.status.toLowerCase().replace("_", " ")} to ${status.toLowerCase().replace("_", " ")}` }, tx);
    return { id };
  });
}

/** Only a job nothing was ever charged to can be deleted; otherwise cancel it. */
export async function deleteJob(ctx: TenantContext, id: string) {
  return db.$transaction(async (tx) => {
    const job = await tx.job.findFirst({ where: { id, ...scope(ctx) }, include: { _count: { select: { documents: true, documentLines: true, expenses: true, recurringExpenses: true, journalLines: true, payslips: true } } } });
    if (!job) throw new NotFoundError("Job");
    const { _count, ...row } = job;
    if (Object.values(_count).some((n) => n > 0)) throw new ConflictError(`${job.code} has transactions. Cancel it instead.`);
    await tx.job.delete({ where: { id } });
    await recordAudit(ctx, { action: "DELETE", entity: "Job", entityId: id, before: row, summary: `Deleted job ${job.code} ${job.name}` }, tx);
    return { id };
  });
}
