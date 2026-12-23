import type { Metadata } from "next";
import Link from "next/link";

import { humanize } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { D, formatQuantity } from "@/lib/money";
import { sourceHref } from "@/lib/source-links";
import { LEDGER_SORTS, MOVEMENT_TYPES, itemOptions, stockLedger } from "@/server/services/stock/queries";
import { warehouseOptions } from "@/server/services/stock/warehouses";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Stock ledger" };

const columns: DataColumn[] = [
  { key: "date", header: "Date", sortKey: "date", mobile: "subtitle" },
  { key: "item", header: "Item", mobile: "title" },
  { key: "warehouse", header: "Warehouse", mobile: "hidden" },
  { key: "type", header: "Movement", mobile: "field" },
  { key: "source", header: "Source", mobile: "hidden" },
  { key: "quantity", header: "Qty", align: "right", mobile: "field" },
  { key: "cost", header: "Unit cost", align: "right", mobile: "hidden" },
  { key: "value", header: "Value", align: "right", mobile: "field" },
  { key: "running", header: "Item balance after", align: "right", mobile: "hidden" },
];

export default async function StockLedgerPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("inventory", "view");
  const p = parseListParams(await searchParams, { sorts: LEDGER_SORTS, defaultSort: "date", extra: ["item", "warehouse", "type"] });
  const [{ rows, total, net }, items, warehouses] = await Promise.all([stockLedger(ctx, p), itemOptions(ctx), warehouseOptions(ctx)]);
  const f = formatters(ctx);
  return (
    <PageShell>
      <PageHeader title="Stock ledger" description="Every movement in and out, at the cost it moved at. The balance column is the item's company-wide quantity and value after the movement." />
      <p className="text-muted-foreground text-sm">
        Net for this view: <span className="text-foreground tabular font-medium">{formatQuantity(net.quantity)}</span> units, <span className="text-foreground tabular font-medium">{f.money(net.value)}</span>
      </p>
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search item, SKU or note"
        exportEntity="stock-ledger"
        filters={[
          { kind: "select", param: "item", label: "Item", options: items.map((i) => ({ value: i.value, label: i.label })) },
          { kind: "select", param: "warehouse", label: "Warehouse", options: warehouses.map((w) => ({ value: w.value, label: w.label })) },
          { kind: "select", param: "type", label: "Movement", options: MOVEMENT_TYPES.map((t) => ({ value: t, label: humanize(t) })) },
          { kind: "dateRange" },
        ]}
        rows={rows.map((m) => {
          const q = D(m.quantity);
          const base = m.sourceType?.replace(/:void$/, "") ?? null;
          const href = base && m.sourceId ? sourceHref({ id: "", sourceType: base, sourceId: m.sourceId }) : null;
          return {
            id: m.id,
            disableSelect: true,
            cells: {
              date: f.date(m.date),
              item: <Link className="font-medium hover:underline" href={`/inventory/ledger?item=${m.item.id}`}>{m.item.name}</Link>,
              warehouse: m.warehouse.name,
              type: humanize(m.type),
              source: href && !href.startsWith("/accounts") ? <Link className="hover:underline" href={href}>{m.note ?? "View"}</Link> : (m.note ?? "—"),
              quantity: <span className={`tabular ${q.isNegative() ? "text-destructive" : ""}`}>{q.isPositive() ? "+" : ""}{formatQuantity(q)}</span>,
              cost: <span className="tabular">{f.amount(m.unitCost)}</span>,
              value: <span className={`tabular ${D(m.value).isNegative() ? "text-destructive" : ""}`}>{f.amount(m.value)}</span>,
              running: <span className="tabular text-muted-foreground">{formatQuantity(m.runningQty)} · {f.amount(m.runningValue)}</span>,
            },
          };
        })}
        empty="No stock movements match."
      />
    </PageShell>
  );
}
