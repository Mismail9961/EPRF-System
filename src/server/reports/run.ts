import "server-only";

import { todayIn } from "@/lib/dashboard";
import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import type { SearchParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { type ReportFilter, type ReportMeta, reportBySlug } from "@/lib/reports/catalog";
import { parseDate, toIsoDate } from "@/lib/validations/common";
import { type TenantContext, scope } from "@/server/tenant";

import * as financial from "./financial";
import * as parties from "./parties";
import * as people from "./people";
import { type ReportParams, type ReportRunner, yearStart } from "./shared";
import * as stock from "./stock";
import * as trade from "./trade";

const RUNNERS: Record<string, ReportRunner> = {
  "profit-and-loss": financial.profitAndLossReport,
  "balance-sheet": financial.balanceSheetReport,
  "cash-flow": financial.cashFlowReport,
  "trial-balance": financial.trialBalanceReport,
  "general-ledger": financial.generalLedgerReport,
  "day-book": financial.dayBookReport,
  "expense-analysis": financial.expenseAnalysisReport,
  "receivable-aging": parties.receivableAging,
  "payable-aging": parties.payableAging,
  "customer-balances": parties.customerBalances,
  "supplier-balances": parties.supplierBalances,
  "sales-by-customer": trade.salesByCustomerReport,
  "sales-by-item": trade.salesByItemReport,
  "purchases-by-supplier": trade.purchasesBySupplierReport,
  "purchases-by-item": trade.purchasesByItemReport,
  "stock-summary": stock.stockSummaryReport,
  "stock-valuation": stock.stockValuationReport,
  "stock-movement": stock.stockMovementReport,
  "low-stock": stock.lowStockReport,
  "payroll-summary": people.payrollSummaryReport,
  "payslip-register": people.payslipRegisterReport,
  "loan-balances": people.loanBalancesReport,
  "sales-tax": people.salesTaxReport,
  "withholding-tax": people.withholdingTaxReport,
  "job-profitability": people.jobProfitabilityReport,
};

export const canSeeReport = (ctx: TenantContext, r: ReportMeta) => can(ctx.permissions, "reports", "view") && can(ctx.permissions, r.module, "view");

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
const validIso = (v: string) => {
  if (!ISO.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && toIsoDate(d) === v;
};

/** Dates default to this fiscal year so far; an end before the start is swapped. */
export async function reportParams(ctx: TenantContext, meta: ReportMeta, sp: SearchParams, limit: number): Promise<ReportParams> {
  const today = todayIn(ctx.timezone);
  let toIso = validIso(first(sp.to)) ? first(sp.to) : toIsoDate(today);
  let fromIso = validIso(first(sp.from)) ? first(sp.from) : toIsoDate(await yearStart(ctx, parseDate(toIso)));
  if (fromIso > toIso) [fromIso, toIso] = [toIso, fromIso];
  const filters: ReportParams["filters"] = {};
  for (const key of meta.filters ?? []) {
    const v = first(sp[key]);
    if (v && (key !== "compare" || v === "previous" || v === "year")) filters[key] = v;
  }
  return { from: parseDate(fromIso), to: parseDate(toIso), fromIso, toIso, filters, limit };
}

export async function runReport(ctx: TenantContext, slug: string, sp: SearchParams, limit: number) {
  const meta = reportBySlug(slug);
  const run = RUNNERS[slug];
  if (!meta || !run) throw new NotFoundError("Report");
  if (!canSeeReport(ctx, meta)) throw new ForbiddenError(`Your role (${ctx.role}) cannot see ${meta.title}.`);
  const params = await reportParams(ctx, meta, sp, limit);
  return { meta, params, result: await run(ctx, params) };
}

/** Choices for the filters a report offers. */
export async function filterOptions(ctx: TenantContext, filters: readonly ReportFilter[]) {
  const party = (types: ("CUSTOMER" | "SUPPLIER" | "BOTH")[]) => async () => (await db.party.findMany({ where: { ...scope(ctx), type: { in: types } }, orderBy: { name: "asc" }, select: { id: true, name: true } })).map((p) => ({ value: p.id, label: p.name }));
  const load: Record<ReportFilter, () => Promise<{ value: string; label: string }[]>> = {
    account: async () => (await db.ledgerAccount.findMany({ where: scope(ctx), orderBy: { code: "asc" }, select: { id: true, code: true, name: true } })).map((a) => ({ value: a.id, label: `${a.code} ${a.name}` })),
    customer: party(["CUSTOMER", "BOTH"]),
    supplier: party(["SUPPLIER", "BOTH"]),
    item: async () => (await db.item.findMany({ where: { ...scope(ctx), type: "INVENTORY" }, orderBy: { name: "asc" }, select: { id: true, name: true } })).map((i) => ({ value: i.id, label: i.name })),
    warehouse: async () => (await db.warehouse.findMany({ where: scope(ctx), orderBy: { name: "asc" }, select: { id: true, name: true } })).map((w) => ({ value: w.id, label: w.name })),
    compare: async () => [{ value: "previous", label: "The period before" }, { value: "year", label: "The same dates last year" }],
  };
  return Promise.all(filters.map(async (key) => ({ key, options: await load[key]() })));
}
