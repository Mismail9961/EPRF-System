import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { D, type Decimal, sum } from "@/lib/money";
import { type TenantContext, scope } from "@/server/tenant";

import { PURCHASE_SOURCES, type ReportParams, type ReportRunner, SALES_SOURCES, fromSources, m, money, partyNames, pct, percent, q, qty, text, totalRow } from "./shared";

const range = (p: ReportParams) => ({ gte: p.from, lte: p.to });

/** Revenue and cost of sales per customer, from the ledger. */
export async function salesByCustomer(ctx: TenantContext, p: Pick<ReportParams, "from" | "to">) {
  const base = { ...scope(ctx), date: { gte: p.from, lte: p.to } };
  const [income, returns, cost] = await Promise.all([
    db.journalLine.groupBy({ by: ["partyId"], where: { ...base, ledgerAccount: { type: "INCOME", subType: { not: "OTHER_INCOME" }, OR: [{ systemKey: null }, { systemKey: { not: "SALES_RETURNS" } }] } }, _sum: { debit: true, credit: true } }),
    db.journalLine.groupBy({ by: ["partyId"], where: { ...base, ledgerAccount: { systemKey: "SALES_RETURNS" } }, _sum: { debit: true, credit: true } }),
    db.journalLine.groupBy({ by: ["partyId"], where: { ...base, ledgerAccount: { type: "EXPENSE" }, journalEntry: fromSources(SALES_SOURCES) }, _sum: { debit: true, credit: true } }),
  ]);
  const net = (g: { _sum: { debit: unknown; credit: unknown } } | undefined) => D((g?._sum.credit as string | null) ?? 0).minus(D((g?._sum.debit as string | null) ?? 0));
  const ids = [...new Set([...income, ...returns, ...cost].map((g) => g.partyId))];
  const names = await partyNames(ctx, ids);
  return ids
    .map((id) => {
      const gross = net(income.find((g) => g.partyId === id));
      const returned = net(returns.find((g) => g.partyId === id)).negated();
      const costOf = net(cost.find((g) => g.partyId === id)).negated();
      const sales = gross.minus(returned);
      return { id, name: id ? (names.get(id)?.name ?? "Unknown") : "No customer (manual entries)", gross, returned, sales, cost: costOf, profit: sales.minus(costOf) };
    })
    .filter((r) => !(r.gross.isZero() && r.returned.isZero() && r.cost.isZero()))
    .sort((a, b) => b.sales.comparedTo(a.sales));
}

export const salesByCustomerReport: ReportRunner = async (ctx, p) => {
  const rows = await salesByCustomer(ctx, p);
  const t = (k: "gross" | "returned" | "sales" | "cost" | "profit") => sum(rows.map((r) => r[k]));
  const cells = (r: Record<"gross" | "returned" | "sales" | "cost" | "profit", Decimal>) => ({ gross: m(r.gross), returned: m(r.returned), sales: m(r.sales), cost: m(r.cost), profit: m(r.profit), margin: pct(r.profit, r.sales) });
  return {
    columns: [text("name", "Customer"), money("gross", "Sales"), money("returned", "Returns"), money("sales", "Net sales"), money("cost", "Cost"), money("profit", "Gross profit"), percent("margin", "Margin %")],
    rows: rows.length ? [...rows.map((r) => ({ id: r.id ?? "none", href: r.id ? `/customers/${r.id}` : undefined, cells: { name: r.name, ...cells(r) } })), totalRow(cells({ gross: t("gross"), returned: t("returned"), sales: t("sales"), cost: t("cost"), profit: t("profit") }))] : [],
  };
};

interface ItemRow {
  id: string | null;
  name: string | null;
  sku: string | null;
  qty: string;
  net: string;
}

/**
 * Item totals from the lines of posted documents. The ledger has no item on
 * its lines, so this is the one place reports read documents; the amounts are
 * the ones those documents posted, converted at their own rate (PLAN.md D38).
 */
async function byItem(ctx: TenantContext, p: Pick<ReportParams, "from" | "to">, types: string[], refund: string, partyId?: string) {
  return db.$queryRaw<ItemRow[]>`
    SELECT i.id, i.name, i.sku,
      SUM(CASE WHEN d.type::text = ${refund} THEN -l.quantity ELSE l.quantity END)::text AS qty,
      SUM(CASE WHEN d.type::text = ${refund} THEN -1 ELSE 1 END * ROUND((l."lineTotal" - l."taxAmount") * d."exchangeRate", 4))::text AS net
    FROM document_line l
    JOIN document d ON d.id = l."documentId"
    LEFT JOIN item i ON i.id = l."itemId"
    WHERE d."organizationId" = ${ctx.organizationId}
      AND d.type::text IN (${Prisma.join([...types, refund])})
      AND d.status::text IN ('APPROVED', 'SENT', 'PARTIAL', 'PAID')
      AND d.date BETWEEN ${p.from}::date AND ${p.to}::date
      AND NOT (d.reference IS NOT DISTINCT FROM 'Opening balance' AND d.number LIKE 'OB-%')
      ${partyId ? Prisma.sql`AND d."partyId" = ${partyId}` : Prisma.empty}
    GROUP BY i.id, i.name, i.sku
    ORDER BY SUM(CASE WHEN d.type::text = ${refund} THEN -1 ELSE 1 END * (l."lineTotal" - l."taxAmount") * d."exchangeRate") DESC`;
}

/** Cost of what was shipped, per item, from the stock ledger; voids net out. */
async function costByItem(ctx: TenantContext, p: Pick<ReportParams, "from" | "to">, partyId?: string) {
  const types = ["INVOICE", "DELIVERY_NOTE", "RETURN_DELIVERY_NOTE"];
  const rows = await db.$queryRaw<{ itemId: string; cost: string }[]>`
    SELECT s."itemId", (-SUM(s.value))::text AS cost
    FROM stock_movement s JOIN document d ON d.id = s."sourceId" AND d."organizationId" = s."organizationId"
    WHERE s."organizationId" = ${ctx.organizationId}
      AND s."sourceType" IN (${Prisma.join(types.flatMap((t) => [t, `${t}:void`]))})
      AND s.date BETWEEN ${p.from}::date AND ${p.to}::date
      ${partyId ? Prisma.sql`AND d."partyId" = ${partyId}` : Prisma.empty}
    GROUP BY s."itemId"`;
  return new Map(rows.map((r) => [r.itemId, D(r.cost)]));
}

export async function salesByItem(ctx: TenantContext, p: Pick<ReportParams, "from" | "to">, partyId?: string) {
  const [rows, costs] = await Promise.all([byItem(ctx, p, ["INVOICE", "ARREARS_INVOICE"], "REFUND_INVOICE", partyId), costByItem(ctx, p, partyId)]);
  const seen = new Set(rows.map((r) => r.id));
  const shipped = [...costs.keys()].filter((id) => !seen.has(id));
  const extra = shipped.length ? await db.item.findMany({ where: { ...scope(ctx), id: { in: shipped } }, select: { id: true, name: true, sku: true } }) : [];
  return [...rows, ...extra.map((i) => ({ ...i, qty: "0", net: "0" }))].map((r) => {
    const sales = D(r.net);
    const cost = r.id ? (costs.get(r.id) ?? D(0)) : D(0);
    return { id: r.id, name: r.name ?? "Lines without an item", sku: r.sku, qty: D(r.qty), sales, cost, profit: sales.minus(cost) };
  });
}

export const salesByItemReport: ReportRunner = async (ctx, p) => {
  const rows = await salesByItem(ctx, p, p.filters.customer);
  const [sales, cost] = [sum(rows.map((r) => r.sales)), sum(rows.map((r) => r.cost))];
  return {
    columns: [text("name", "Item"), text("sku", "SKU"), qty("qty", "Quantity"), money("sales", "Net sales"), money("cost", "Cost"), money("profit", "Gross profit"), percent("margin", "Margin %")],
    rows: rows.length ? [...rows.map((r) => ({ id: r.id ?? "none", href: r.id ? `/items/${r.id}` : undefined, cells: { name: r.name, sku: r.sku, qty: r.id ? q(r.qty) : null, sales: m(r.sales), cost: m(r.cost), profit: m(r.profit), margin: pct(r.profit, r.sales) } })), totalRow({ sales: m(sales), cost: m(cost), profit: m(sales.minus(cost)), margin: pct(sales.minus(cost), sales) })] : [],
    notes: ["Sales are the lines of approved invoices less refund invoices. Cost is stock issued for sales in these dates, which can be a different date from the invoice when goods go out on a delivery note."],
  };
};

export const purchasesByItemReport: ReportRunner = async (ctx, p) => {
  const rows = (await byItem(ctx, p, ["BILL", "ARREARS_BILL"], "REFUND_BILL", p.filters.supplier)).map((r) => ({ ...r, name: r.name ?? "Lines without an item", qty: D(r.qty), net: D(r.net) }));
  return {
    columns: [text("name", "Item"), text("sku", "SKU"), qty("qty", "Quantity"), money("net", "Cost before tax"), money("average", "Average price")],
    rows: rows.length ? [...rows.map((r) => ({ id: r.id ?? "none", href: r.id ? `/items/${r.id}` : undefined, cells: { name: r.name, sku: r.sku, qty: r.id ? q(r.qty) : null, net: m(r.net), average: r.id && !r.qty.isZero() ? m(r.net.dividedBy(r.qty)) : null } })), totalRow({ net: m(sum(rows.map((r) => r.net))) })] : [],
    notes: ["From the lines of approved bills less refund bills."],
  };
};

export const purchasesBySupplierReport: ReportRunner = async (ctx, p) => {
  const base = { ...scope(ctx), date: range(p), journalEntry: fromSources(PURCHASE_SOURCES) };
  const [payable, tax] = await Promise.all([
    db.journalLine.groupBy({ by: ["partyId"], where: { ...base, ledgerAccount: { systemKey: "ACCOUNTS_PAYABLE" } }, _sum: { debit: true, credit: true } }),
    db.journalLine.groupBy({ by: ["partyId"], where: { ...base, taxRateId: { not: null } }, _sum: { debit: true, credit: true } }),
  ]);
  const names = await partyNames(ctx, payable.map((g) => g.partyId));
  const rows = payable
    .map((g) => {
      const t = tax.find((x) => x.partyId === g.partyId);
      const billed = D(g._sum.credit ?? 0);
      const returned = D(g._sum.debit ?? 0);
      const total = billed.minus(returned);
      const taxed = D(t?._sum.debit ?? 0).minus(D(t?._sum.credit ?? 0));
      return { id: g.partyId, name: g.partyId ? (names.get(g.partyId)?.name ?? "Unknown") : "No supplier named", net: total.minus(taxed), tax: taxed, total };
    })
    .filter((r) => !(r.total.isZero() && r.tax.isZero()))
    .sort((a, b) => b.total.comparedTo(a.total));
  const total = sum(rows.map((r) => r.total));
  return {
    columns: [text("name", "Supplier"), money("net", "Before tax"), money("tax", "Tax"), money("total", "Total"), percent("share", "Share")],
    rows: rows.length ? [...rows.map((r) => ({ id: r.id ?? "none", href: r.id ? `/suppliers/${r.id}` : undefined, cells: { name: r.name, net: m(r.net), tax: m(r.tax), total: m(r.total), share: pct(r.total, total) } })), totalRow({ net: m(sum(rows.map((r) => r.net))), tax: m(sum(rows.map((r) => r.tax))), total: m(total), share: pct(total, total) })] : [],
    notes: ["Bills less refund bills. Advance bills and direct expenses are not included."],
  };
};
