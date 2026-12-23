import "server-only";

import type { JournalSource, Prisma } from "@/generated/prisma/client";
import { fiscalYearStart } from "@/lib/dashboard";
import { db } from "@/lib/db";
import { D, type Decimal, type Numericish } from "@/lib/money";
import type { StatementAccount } from "@/lib/reports/statements";
import type { ReportColumn, ReportResult, ReportRow } from "@/lib/reports/types";
import type { ReportFilter } from "@/lib/reports/catalog";
import { type TenantContext, scope } from "@/server/tenant";

export interface ReportParams {
  from: Date;
  /** Also the "as at" date. */
  to: Date;
  fromIso: string;
  toIso: string;
  filters: Partial<Record<ReportFilter, string>>;
  /** Most detail rows to return; totals always cover everything. */
  limit: number;
}

export type ReportRunner = (ctx: TenantContext, p: ReportParams) => Promise<ReportResult>;

export const m = (v: Numericish) => D(v).toFixed(2);
export const q = (v: Numericish) => D(v).toFixed(4);
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const pct = (part: Decimal, whole: Decimal) => (whole.isZero() ? null : part.times(100).dividedBy(whole).toFixed(1));

export const text = (key: string, header: string): ReportColumn => ({ key, header, kind: "text" });
export const money = (key: string, header: string): ReportColumn => ({ key, header, kind: "money" });
export const qty = (key: string, header: string): ReportColumn => ({ key, header, kind: "qty" });
export const percent = (key: string, header: string): ReportColumn => ({ key, header, kind: "percent" });
export const count = (key: string, header: string): ReportColumn => ({ key, header, kind: "count" });
export const date = (key: string, header: string): ReportColumn => ({ key, header, kind: "date" });

export const totalRow = (cells: Record<string, string | null>, label = "Total", key = "name"): ReportRow => ({ id: "total", kind: "total", cells: { [key]: label, ...cells } });
export const truncated = (shown: number) => `Showing the first ${shown.toLocaleString("en")} lines. Totals cover the whole period; narrow the dates or export to Excel for the rest.`;

export async function statementAccounts(ctx: TenantContext): Promise<StatementAccount[]> {
  return db.ledgerAccount.findMany({ where: scope(ctx), orderBy: { code: "asc" }, select: { id: true, code: true, name: true, type: true, subType: true, systemKey: true } });
}

/** First day of the fiscal year containing `day`. */
export async function yearStart(ctx: TenantContext, day: Date): Promise<Date> {
  const fy = await db.fiscalYear.findFirst({ where: { ...scope(ctx), startDate: { lte: day }, endDate: { gte: day } }, select: { startDate: true } });
  if (fy) return fy.startDate;
  const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { fiscalYearStartMonth: true } });
  return fiscalYearStart(org.fiscalYearStartMonth, day);
}

export const dayBefore = (d: Date) => new Date(d.getTime() - 86_400_000);

/** Entries from these sources, and the reversals that undid them. */
export const fromSources = (sources: JournalSource[]): Prisma.JournalEntryWhereInput => ({ OR: [{ source: { in: sources } }, { source: "REVERSAL", reverses: { is: { source: { in: sources } } } }] });

export const SALES_SOURCES: JournalSource[] = ["INVOICE", "ARREARS_INVOICE", "REFUND_INVOICE", "DELIVERY_NOTE", "RETURN_DELIVERY_NOTE"];
export const PURCHASE_SOURCES: JournalSource[] = ["BILL", "ARREARS_BILL", "REFUND_BILL"];

export async function partyNames(ctx: TenantContext, ids: (string | null)[]) {
  const rows = await db.party.findMany({ where: { ...scope(ctx), id: { in: ids.filter((v): v is string => Boolean(v)) } }, select: { id: true, code: true, name: true, type: true } });
  return new Map(rows.map((r) => [r.id, r]));
}
