import "server-only";

import { AGING_BUCKETS, ageItems } from "@/lib/aging";
import { db } from "@/lib/db";
import { D, type Decimal, sum } from "@/lib/money";
import type { PartyKind } from "@/lib/validations/parties";
import { type TenantContext, scope } from "@/server/tenant";

import { type ReportRunner, m, money, partyNames, text, totalRow } from "./shared";

const partyHref = (kind: PartyKind, id: string, query = "") => `/${kind === "CUSTOMER" ? "customers" : "suppliers"}/${id}${query}`;

async function controlId(ctx: TenantContext, kind: PartyKind) {
  const a = await db.ledgerAccount.findFirstOrThrow({ where: { ...scope(ctx), systemKey: kind === "CUSTOMER" ? "ACCOUNTS_RECEIVABLE" : "ACCOUNTS_PAYABLE" }, select: { id: true } });
  return a.id;
}

/** Party → ledger balance on the control account (positive: owed to us, or by us to a supplier). */
async function controlBalances(ctx: TenantContext, kind: PartyKind, accountId: string, date: { lt?: Date; lte?: Date; gte?: Date }) {
  const g = await db.journalLine.groupBy({ by: ["partyId"], where: { ...scope(ctx), ledgerAccountId: accountId, date }, _sum: { debit: true, credit: true } });
  return new Map(g.map((x) => {
    const dr = D(x._sum.debit ?? 0);
    const cr = D(x._sum.credit ?? 0);
    return [x.partyId, kind === "CUSTOMER" ? { up: dr, down: cr, net: dr.minus(cr) } : { up: cr, down: dr, net: cr.minus(dr) }] as const;
  }));
}

/** What each invoice (or bill) still had open at the end of `asAt`, in base currency. */
export async function openItemsAt(ctx: TenantContext, kind: PartyKind, asAt: Date) {
  const docs = await db.document.findMany({
    where: { ...scope(ctx), type: { in: kind === "CUSTOMER" ? ["INVOICE", "ADVANCE_INVOICE", "ARREARS_INVOICE"] : ["BILL", "ADVANCE_BILL", "ARREARS_BILL"] }, status: { in: ["APPROVED", "SENT", "PARTIAL", "PAID"] }, date: { lte: asAt } },
    select: {
      id: true, partyId: true, dueDate: true, total: true, exchangeRate: true,
      allocations: { where: { payment: { status: "POSTED", date: { lte: asAt } } }, select: { amount: true } },
      advancesApplied: { select: { amount: true, createdAt: true, journalEntryId: true, advanceDocument: { select: { date: true } } } },
    },
  });
  // An advance is applied on its journal's date; a credit note needs no journal, so it counts from its own date.
  const journals = docs.flatMap((d) => d.advancesApplied.map((a) => a.journalEntryId)).filter((v): v is string => Boolean(v));
  const dates = new Map((await db.journalEntry.findMany({ where: { ...scope(ctx), id: { in: journals } }, select: { id: true, date: true } })).map((j) => [j.id, j.date]));
  return docs
    .map((d) => {
      const paid = sum(d.allocations.map((a) => a.amount));
      const credited = sum(d.advancesApplied.filter((a) => (a.journalEntryId ? dates.get(a.journalEntryId)! : a.advanceDocument.date) <= asAt).map((a) => a.amount));
      return { partyId: d.partyId, dueDate: d.dueDate, open: D(d.total).minus(paid).minus(credited).times(D(d.exchangeRate)) };
    })
    .filter((d) => d.open.greaterThan(0));
}

const agingReport = (kind: PartyKind): ReportRunner => async (ctx, p) => {
  const accountId = await controlId(ctx, kind);
  const [items, balances] = await Promise.all([openItemsAt(ctx, kind, p.to), controlBalances(ctx, kind, accountId, { lte: p.to })]);
  const names = await partyNames(ctx, [...balances.keys()]);
  const totals: Record<string, Decimal> = Object.fromEntries([...AGING_BUCKETS, "unapplied", "balance"].map((k) => [k, D(0)]));
  const rows = [...balances]
    .map(([id, b]) => {
      const mine = items.filter((i) => i.partyId === id);
      const aged = ageItems(mine, p.to);
      const unapplied = b.net.minus(sum(mine.map((i) => i.open)));
      return { id, name: id ? (names.get(id)?.name ?? "Unknown") : `No ${kind === "CUSTOMER" ? "customer" : "supplier"} named`, values: { ...aged, unapplied, balance: b.net } as Record<string, Decimal> };
    })
    .filter((r) => Object.values(r.values).some((v) => !v.toDecimalPlaces(2).isZero()))
    .sort((a, b) => b.values.balance!.comparedTo(a.values.balance!));
  for (const r of rows) for (const [k, v] of Object.entries(r.values)) totals[k] = totals[k]!.plus(v);
  const cells = (v: Record<string, Decimal>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, m(x)]));
  return {
    columns: [text("name", kind === "CUSTOMER" ? "Customer" : "Supplier"), ...AGING_BUCKETS.map((b) => money(b, b === "Current" ? "Not due" : b)), money("unapplied", "Unapplied"), money("balance", "Balance")],
    rows: rows.length ? [...rows.map((r) => ({ id: r.id ?? "none", href: r.id ? partyHref(kind, r.id) : undefined, cells: { name: r.name, ...cells(r.values) } })), totalRow(cells(totals))] : [],
    notes: ["Unapplied is payments and credits not matched to a document yet. Balance is the ledger balance."],
  };
};
export const receivableAging = agingReport("CUSTOMER");
export const payableAging = agingReport("SUPPLIER");

const balancesReport = (kind: PartyKind): ReportRunner => async (ctx, p) => {
  const accountId = await controlId(ctx, kind);
  const [before, during] = await Promise.all([controlBalances(ctx, kind, accountId, { lt: p.from }), controlBalances(ctx, kind, accountId, { gte: p.from, lte: p.to })]);
  const ids = [...new Set([...before.keys(), ...during.keys()])];
  const names = await partyNames(ctx, ids);
  const rows = ids
    .map((id) => {
      const opening = before.get(id)?.net ?? D(0);
      const d = during.get(id);
      return { id, name: id ? (names.get(id)?.name ?? "Unknown") : "No name on the entry", opening, up: d?.up ?? D(0), down: d?.down ?? D(0), closing: opening.plus(d?.net ?? 0) };
    })
    .filter((r) => !(r.opening.isZero() && r.up.isZero() && r.down.isZero()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const t = (k: "opening" | "up" | "down" | "closing") => m(sum(rows.map((r) => r[k])));
  return {
    columns: [text("name", kind === "CUSTOMER" ? "Customer" : "Supplier"), money("opening", "Opening"), money("up", kind === "CUSTOMER" ? "Invoiced" : "Billed"), money("down", kind === "CUSTOMER" ? "Received and credited" : "Paid and credited"), money("closing", "Closing")],
    rows: rows.length
      ? [...rows.map((r) => ({ id: r.id ?? "none", href: r.id ? partyHref(kind, r.id, `?tab=statement&from=${p.fromIso}&to=${p.toIso}`) : undefined, cells: { name: r.name, opening: m(r.opening), up: m(r.up), down: m(r.down), closing: m(r.closing) } })), totalRow({ opening: t("opening"), up: t("up"), down: t("down"), closing: t("closing") })]
      : [],
  };
};
export const customerBalances = balancesReport("CUSTOMER");
export const supplierBalances = balancesReport("SUPPLIER");
