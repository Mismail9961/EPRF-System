import "server-only";

import type { TaxFilingStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { D, type Decimal, toDbString } from "@/lib/money";
import { decimalString, nullable, parseDate } from "@/lib/validations/common";
import type { FilingPeriodInput, FilingStepInput, TaxRateInput } from "@/lib/validations/tax";
import { recordAudit } from "@/server/audit";
import { type TenantContext, scope } from "@/server/tenant";

export async function listTaxRates(ctx: TenantContext) {
  return db.taxRate.findMany({
    where: scope(ctx),
    orderBy: [{ isActive: "desc" }, { kind: "asc" }, { rate: "asc" }],
    include: {
      outputAccount: { select: { id: true, code: true, name: true } },
      inputAccount: { select: { id: true, code: true, name: true } },
      _count: { select: { journalLines: true, documentLines: true, itemsSales: true, itemsPurchase: true, expenses: true } },
    },
  });
}

export async function taxAccountOptions(ctx: TenantContext) {
  return db.ledgerAccount.findMany({
    where: { ...scope(ctx), isActive: true, type: { in: ["ASSET", "LIABILITY"] } },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true, type: true, systemKey: true },
  });
}

export async function saveTaxRate(ctx: TenantContext, input: TaxRateInput) {
  return db.$transaction(async (tx) => {
    for (const [id, type, label] of [[input.outputAccountId, "LIABILITY", "Tax collected account"], [input.inputAccountId, "ASSET", "Tax paid account"]] as const) {
      if (!id) continue;
      const a = await tx.ledgerAccount.findFirst({ where: { id, ...scope(ctx) }, select: { type: true } });
      if (!a) throw new NotFoundError(label);
      if (a.type !== type) throw new ConflictError(`${label} must be ${type === "LIABILITY" ? "a liability" : "an asset"} account.`);
    }
    const data = {
      name: input.name,
      rate: decimalString(input.rate),
      kind: input.kind,
      isCompound: input.isCompound,
      outputAccountId: nullable(input.outputAccountId),
      inputAccountId: nullable(input.inputAccountId),
      isDefault: input.isDefault,
    };
    const before = input.id ? await tx.taxRate.findFirst({ where: { id: input.id, ...scope(ctx) } }) : null;
    if (input.id && !before) throw new NotFoundError("Tax rate");
    if (before && !D(before.rate).equals(D(data.rate))) {
      const used = await tx.journalLine.count({ where: { ...scope(ctx), taxRateId: before.id } });
      if (used > 0) throw new ConflictError("This rate has been charged on posted transactions, so its percentage cannot change. Add a new rate and make this one inactive.");
    }
    if (input.isDefault) await tx.taxRate.updateMany({ where: { ...scope(ctx), isDefault: true }, data: { isDefault: false } });
    try {
      const after = before
        ? await tx.taxRate.update({ where: { id: before.id }, data })
        : await tx.taxRate.create({ data: { ...scope(ctx), ...data } });
      await recordAudit(ctx, { action: before ? "UPDATE" : "CREATE", entity: "TaxRate", entityId: after.id, before, after, summary: `${before ? "Updated" : "Added"} tax rate ${after.name}` }, tx);
      return { id: after.id };
    } catch (e) {
      if (e && typeof e === "object" && "code" in e && (e as { code: string }).code === "P2002") throw new ConflictError(`A tax rate called ${input.name} already exists.`);
      throw e;
    }
  });
}

export async function setTaxRateActive(ctx: TenantContext, id: string, isActive: boolean) {
  return db.$transaction(async (tx) => {
    const r = await tx.taxRate.findFirst({ where: { id, ...scope(ctx) } });
    if (!r) throw new NotFoundError("Tax rate");
    await tx.taxRate.update({ where: { id }, data: { isActive, ...(isActive ? {} : { isDefault: false }) } });
    await recordAudit(ctx, { action: "UPDATE", entity: "TaxRate", entityId: id, before: { isActive: r.isActive }, after: { isActive }, summary: `${isActive ? "Reactivated" : "Deactivated"} tax rate ${r.name}` }, tx);
    return { id };
  });
}

export async function deleteTaxRate(ctx: TenantContext, id: string) {
  return db.$transaction(async (tx) => {
    const r = await tx.taxRate.findFirst({
      where: { id, ...scope(ctx) },
      include: { _count: { select: { journalLines: true, documentLines: true, itemsSales: true, itemsPurchase: true, expenses: true, recurringExpenses: true } } },
    });
    if (!r) throw new NotFoundError("Tax rate");
    if (Object.values(r._count).some((n) => n > 0)) throw new ConflictError(`${r.name} is used by items or transactions. Make it inactive instead.`);
    const { _count: _ignored, ...row } = r;
    await tx.taxRate.delete({ where: { id } });
    await recordAudit(ctx, { action: "DELETE", entity: "TaxRate", entityId: id, before: row, summary: `Deleted tax rate ${r.name}` }, tx);
    return { id };
  });
}

export interface TaxSummaryRow {
  id: string;
  name: string;
  kind: string;
  rate: Decimal;
  /** Tax charged on sales: net credit to the rate's output account. */
  collected: Decimal;
  /** Tax paid on purchases: net debit to the rate's input account. */
  paid: Decimal;
  /** Implied taxable value (tax ÷ rate), PLAN.md D22. */
  taxableSales: Decimal;
  taxablePurchases: Decimal;
}

/**
 * Tax for a window, read from the ledger: every posting tags its tax lines
 * with the rate, so output tax is the net credit on the rate's collected
 * account and input tax the net debit on its paid account.
 */
export async function taxSummary(ctx: TenantContext, from: Date, to: Date) {
  const rates = await db.taxRate.findMany({ where: scope(ctx), orderBy: [{ kind: "asc" }, { rate: "asc" }] });
  const groups = await db.journalLine.groupBy({
    by: ["taxRateId", "ledgerAccountId"],
    where: { ...scope(ctx), taxRateId: { not: null }, date: { gte: from, lte: to } },
    _sum: { debit: true, credit: true },
  });
  const rows: TaxSummaryRow[] = rates.map((r) => {
    let collected = D(0);
    let paid = D(0);
    for (const g of groups) {
      if (g.taxRateId !== r.id) continue;
      const net = D(g._sum.credit ?? 0).minus(D(g._sum.debit ?? 0));
      if (g.ledgerAccountId === r.outputAccountId) collected = collected.plus(net);
      else if (g.ledgerAccountId === r.inputAccountId) paid = paid.minus(net);
    }
    const rate = D(r.rate);
    const base = (tax: Decimal) => (rate.isZero() ? D(0) : tax.times(100).dividedBy(rate).toDecimalPlaces(2));
    return { id: r.id, name: r.name, kind: r.kind, rate, collected, paid, taxableSales: base(collected), taxablePurchases: base(paid) };
  });
  const used = rows.filter((r) => !r.collected.isZero() || !r.paid.isZero() || rates.find((x) => x.id === r.id)?.isActive);
  const sales = used.filter((r) => r.kind !== "WITHHOLDING");
  const sum = (list: TaxSummaryRow[], k: "collected" | "paid") => list.reduce((a, r) => a.plus(r[k]), D(0));
  const output = sum(sales, "collected");
  const input = sum(sales, "paid");
  return {
    rows: used,
    output,
    input,
    net: output.minus(input),
    withholdingDeducted: sum(used.filter((r) => r.kind === "WITHHOLDING"), "collected"),
    withholdingSuffered: sum(used.filter((r) => r.kind === "WITHHOLDING"), "paid"),
  };
}

export async function listFilingPeriods(ctx: TenantContext) {
  return db.taxFilingPeriod.findMany({ where: scope(ctx), orderBy: { startDate: "desc" } });
}

export async function createFilingPeriod(ctx: TenantContext, input: FilingPeriodInput) {
  const startDate = parseDate(input.startDate);
  const endDate = parseDate(input.endDate);
  return db.$transaction(async (tx) => {
    const overlap = await tx.taxFilingPeriod.findFirst({ where: { ...scope(ctx), startDate: { lte: endDate }, endDate: { gte: startDate } } });
    if (overlap) throw new ConflictError(`This overlaps ${overlap.name}.`);
    const exists = await tx.taxFilingPeriod.findFirst({ where: { ...scope(ctx), name: input.name } });
    if (exists) throw new ConflictError(`A period called ${input.name} already exists.`);
    const p = await tx.taxFilingPeriod.create({ data: { ...scope(ctx), name: input.name, startDate, endDate } });
    await recordAudit(ctx, { action: "CREATE", entity: "TaxFilingPeriod", entityId: p.id, after: p, summary: `Added tax period ${p.name}` }, tx);
    return { id: p.id };
  });
}

/**
 * Filing freezes the period's totals as the figures sent to the tax
 * authority; paying records when and how. Reopening clears both. The ledger
 * is untouched: the payment itself is a bank payment to the tax account.
 */
export async function advanceFiling(ctx: TenantContext, input: FilingStepInput) {
  const p = await db.taxFilingPeriod.findFirst({ where: { id: input.id, ...scope(ctx) } });
  if (!p) throw new NotFoundError("Tax period");
  const date = parseDate(input.date);
  const allowed: Record<FilingStepInput["step"], TaxFilingStatus[]> = { FILED: ["OPEN"], PAID: ["FILED"], REOPEN: ["FILED", "PAID"] };
  if (!allowed[input.step].includes(p.status)) throw new ConflictError(`This period is ${p.status.toLowerCase()}, so it cannot be ${input.step === "REOPEN" ? "reopened" : `marked ${input.step.toLowerCase()}`}.`);
  const summary = input.step === "FILED" ? await taxSummary(ctx, p.startDate, p.endDate) : null;

  return db.$transaction(async (tx) => {
    const data =
      input.step === "FILED"
        ? { status: "FILED" as const, filedAt: date, outputTotal: toDbString(summary!.output), inputTotal: toDbString(summary!.input), netPayable: toDbString(summary!.net), reference: nullable(input.reference), note: nullable(input.note) }
        : input.step === "PAID"
          ? { status: "PAID" as const, paidAt: date, reference: nullable(input.reference) ?? p.reference, note: nullable(input.note) ?? p.note }
          : { status: "OPEN" as const, filedAt: null, paidAt: null, outputTotal: "0", inputTotal: "0", netPayable: "0" };
    const after = await tx.taxFilingPeriod.update({ where: { id: p.id }, data });
    const verb = input.step === "FILED" ? "Filed" : input.step === "PAID" ? "Marked paid" : "Reopened";
    await recordAudit(ctx, { action: "UPDATE", entity: "TaxFilingPeriod", entityId: p.id, before: p, after, summary: `${verb} tax period ${p.name}` }, tx);
    return { id: p.id };
  });
}

export async function deleteFilingPeriod(ctx: TenantContext, id: string) {
  return db.$transaction(async (tx) => {
    const p = await tx.taxFilingPeriod.findFirst({ where: { id, ...scope(ctx) } });
    if (!p) throw new NotFoundError("Tax period");
    if (p.status !== "OPEN") throw new ConflictError("Reopen a filed period before deleting it.");
    await tx.taxFilingPeriod.delete({ where: { id } });
    await recordAudit(ctx, { action: "DELETE", entity: "TaxFilingPeriod", entityId: id, before: p, summary: `Deleted tax period ${p.name}` }, tx);
    return { id };
  });
}

/** Tax-tagged ledger lines for one rate in a window: the drill-down behind a summary figure. */
export async function taxTransactions(ctx: TenantContext, taxRateId: string, from: Date, to: Date) {
  const rate = await db.taxRate.findFirst({ where: { id: taxRateId, ...scope(ctx) } });
  if (!rate) throw new NotFoundError("Tax rate");
  const lines = await db.journalLine.findMany({
    where: { ...scope(ctx), taxRateId, date: { gte: from, lte: to } },
    orderBy: [{ date: "asc" }, { journalEntry: { entryNo: "asc" } }],
    take: 2000,
    include: {
      journalEntry: { select: { id: true, entryNo: true, source: true, sourceType: true, sourceId: true, memo: true } },
      ledgerAccount: { select: { code: true, name: true } },
      party: { select: { id: true, name: true, type: true } },
    },
  });
  return { rate, lines };
}
