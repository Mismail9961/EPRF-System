import "server-only";

import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import type { PeriodInput } from "@/lib/validations/payroll";
import { parseDate, toIsoDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import type { Tx } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

import { payrollSettings } from "./setup";

const RUN_TO_PERIOD = { DRAFT: "PROCESSING", APPROVED: "APPROVED", POSTED: "POSTED", PAID: "PAID" } as const;

/** A period's status follows its live (non-void) run, unless it has been closed. */
export async function syncPeriodStatus(tx: Tx, periodId: string) {
  const period = await tx.payrollPeriod.findUnique({ where: { id: periodId }, select: { status: true } });
  if (!period || period.status === "CLOSED") return;
  const run = await tx.payrollRun.findFirst({ where: { periodId, status: { not: "VOID" } }, orderBy: { createdAt: "desc" }, select: { status: true } });
  const status = run ? RUN_TO_PERIOD[run.status as keyof typeof RUN_TO_PERIOD] : "OPEN";
  if (status !== period.status) await tx.payrollPeriod.update({ where: { id: periodId }, data: { status } });
}

export async function listPeriods(ctx: TenantContext, year?: number) {
  return db.payrollPeriod.findMany({
    where: { ...scope(ctx), ...(year ? { startDate: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } } : {}) },
    orderBy: { startDate: "desc" },
    include: { runs: { where: { status: { not: "VOID" } }, orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true, totalNet: true, employeeCount: true } } },
  });
}

export async function periodYears(ctx: TenantContext) {
  const rows = await db.payrollPeriod.findMany({ where: scope(ctx), select: { startDate: true } });
  return [...new Set(rows.map((r) => r.startDate.getUTCFullYear()))].sort((a, b) => b - a);
}

/** Periods a run can be generated for: not closed and without a live run. */
export async function runnablePeriods(ctx: TenantContext) {
  const rows = await db.payrollPeriod.findMany({ where: { ...scope(ctx), status: "OPEN", runs: { none: { status: { not: "VOID" } } } }, orderBy: { startDate: "asc" } });
  return rows.map((p) => ({ value: p.id, label: p.name, hint: `${toIsoDate(p.startDate)} → ${toIsoDate(p.endDate)}` }));
}

async function assertNoOverlap(tx: Tx, ctx: TenantContext, start: Date, end: Date, exceptId?: string) {
  const clash = await tx.payrollPeriod.findFirst({ where: { ...scope(ctx), startDate: { lte: end }, endDate: { gte: start }, ...(exceptId ? { NOT: { id: exceptId } } : {}) }, select: { name: true } });
  if (clash) throw new ValidationError(`Overlaps ${clash.name}.`, { startDate: [`Overlaps ${clash.name}.`] });
}

export async function savePeriod(ctx: TenantContext, input: PeriodInput) {
  const start = parseDate(input.startDate);
  const end = parseDate(input.endDate);
  return db.$transaction(async (tx) => {
    await assertNoOverlap(tx, ctx, start, end, input.id || undefined);
    const nameClash = await tx.payrollPeriod.findFirst({ where: { ...scope(ctx), name: { equals: input.name, mode: "insensitive" }, ...(input.id ? { NOT: { id: input.id } } : {}) }, select: { id: true } });
    if (nameClash) throw new ValidationError("Another period has this name.", { name: ["Another period has this name."] });
    const data = { name: input.name, startDate: start, endDate: end, payDate: parseDate(input.payDate) };
    if (input.id) {
      const before = await tx.payrollPeriod.findFirst({ where: { id: input.id, ...scope(ctx) }, include: { runs: { where: { status: { not: "VOID" } }, select: { id: true } } } });
      if (!before) throw new NotFoundError("Payroll period");
      if (before.runs.length) throw new ConflictError("This period has a payroll run. Discard or void it before changing the dates.");
      await tx.payrollPeriod.update({ where: { id: input.id }, data });
      await recordAudit(ctx, { action: "UPDATE", entity: "PayrollPeriod", entityId: input.id, before, after: data, summary: `Updated payroll period ${input.name}` }, tx);
      return { id: input.id };
    }
    const row = await tx.payrollPeriod.create({ data: { ...data, organizationId: ctx.organizationId } });
    await recordAudit(ctx, { action: "CREATE", entity: "PayrollPeriod", entityId: row.id, after: data, summary: `Added payroll period ${input.name}` }, tx);
    return { id: row.id };
  });
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY = 86_400_000;

/** The periods for a whole year at the company's pay frequency, skipping any that already exist. */
export function planYear(year: number, frequency: "MONTHLY" | "FORTNIGHTLY" | "WEEKLY", payDay: number) {
  const out: { name: string; startDate: Date; endDate: Date; payDate: Date }[] = [];
  if (frequency === "MONTHLY") {
    for (let m = 0; m < 12; m++) {
      const start = new Date(Date.UTC(year, m, 1));
      const end = new Date(Date.UTC(year, m + 1, 0));
      const day = payDay === 0 ? end.getUTCDate() : Math.min(payDay, end.getUTCDate());
      out.push({ name: `${MONTHS[m]} ${year}`, startDate: start, endDate: end, payDate: new Date(Date.UTC(year, m, day)) });
    }
    return out;
  }
  const len = frequency === "WEEKLY" ? 7 : 14;
  const label = frequency === "WEEKLY" ? "Week" : "Fortnight";
  const yearEnd = Date.UTC(year, 11, 31);
  for (let n = 1, t = Date.UTC(year, 0, 1); t <= yearEnd; n++, t += len * DAY) {
    const end = Math.min(t + (len - 1) * DAY, yearEnd);
    out.push({ name: `${label} ${n} ${year}`, startDate: new Date(t), endDate: new Date(end), payDate: new Date(end) });
  }
  return out;
}

export async function generateYear(ctx: TenantContext, year: number, payDay: number) {
  const settings = await payrollSettings(ctx);
  const planned = planYear(year, settings.payFrequency, payDay);
  return db.$transaction(async (tx) => {
    const existing = await tx.payrollPeriod.findMany({ where: { ...scope(ctx), startDate: { lte: new Date(Date.UTC(year, 11, 31)) }, endDate: { gte: new Date(Date.UTC(year, 0, 1)) } }, select: { name: true, startDate: true, endDate: true } });
    const fresh = planned.filter((p) => !existing.some((e) => e.name.toLowerCase() === p.name.toLowerCase() || (e.startDate <= p.endDate && e.endDate >= p.startDate)));
    if (!fresh.length) throw new ConflictError(`Every ${year} period already exists.`);
    await tx.payrollPeriod.createMany({ data: fresh.map((p) => ({ ...p, organizationId: ctx.organizationId })) });
    await recordAudit(ctx, { action: "CREATE", entity: "PayrollPeriod", entityId: String(year), after: fresh.map((p) => p.name), summary: `Added ${fresh.length} payroll periods for ${year}` }, tx);
    return { count: fresh.length };
  });
}

export async function deletePeriod(ctx: TenantContext, id: string) {
  return db.$transaction(async (tx) => {
    const p = await tx.payrollPeriod.findFirst({ where: { id, ...scope(ctx) }, include: { _count: { select: { runs: true } } } });
    if (!p) throw new NotFoundError("Payroll period");
    if (p._count.runs) throw new ConflictError("Payroll has been run for this period, so it stays on record.");
    await tx.payrollPeriod.delete({ where: { id } });
    await recordAudit(ctx, { action: "DELETE", entity: "PayrollPeriod", entityId: id, before: p, summary: `Removed payroll period ${p.name}` }, tx);
    return { id };
  });
}

export async function setPeriodClosed(ctx: TenantContext, id: string, closed: boolean) {
  return db.$transaction(async (tx) => {
    const p = await tx.payrollPeriod.findFirst({ where: { id, ...scope(ctx) }, include: { runs: { where: { status: { not: "VOID" } }, select: { status: true } } } });
    if (!p) throw new NotFoundError("Payroll period");
    if (closed) {
      const run = p.runs[0];
      if (run && run.status !== "PAID") throw new ConflictError("Pay every salary in this period (or void the run) before closing it.");
      await tx.payrollPeriod.update({ where: { id }, data: { status: "CLOSED", closedAt: new Date() } });
    } else {
      await tx.payrollPeriod.update({ where: { id }, data: { status: "OPEN", closedAt: null } });
      await syncPeriodStatus(tx, id);
    }
    await recordAudit(ctx, { action: "UPDATE", entity: "PayrollPeriod", entityId: id, summary: `${closed ? "Closed" : "Reopened"} payroll period ${p.name}` }, tx);
    return { id };
  });
}
