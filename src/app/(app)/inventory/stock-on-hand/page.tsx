import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight, SlidersHorizontal } from "lucide-react";

import { Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { formatQuantity } from "@/lib/money";
import { can } from "@/lib/permissions";
import { STOCK_SORTS, stockOnHand, valuationCheck } from "@/server/services/stock/queries";
import { warehouseOptions } from "@/server/services/stock/warehouses";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Stock on hand" };

export default async function StockOnHandPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("inventory", "view");
  const p = parseListParams(await searchParams, { sorts: STOCK_SORTS, defaultSort: "name", defaultDir: "asc", extra: ["warehouse", "low", "instock"] });
  const [{ rows, total, totals }, warehouses, check] = await Promise.all([stockOnHand(ctx, p), warehouseOptions(ctx), valuationCheck(ctx)]);
  const f = formatters(ctx);
  const canCreate = can(ctx.permissions, "inventory", "create");
  const names = new Map(warehouses.map((w) => [w.value, w.label]));
  const here = p.extra.warehouse ? names.get(p.extra.warehouse) : null;
  const columns: DataColumn[] = [
    { key: "name", header: "Item", sortKey: "name", mobile: "title" },
    { key: "sku", header: "SKU", sortKey: "sku", mobile: "subtitle" },
    { key: "where", header: "Where", mobile: "hidden" },
    { key: "quantity", header: here ? `At ${here}` : "On hand", sortKey: "quantity", align: "right", mobile: "field" },
    { key: "reorder", header: "Reorder at", align: "right", mobile: "hidden" },
    { key: "cost", header: "Avg cost", align: "right", mobile: "hidden" },
    { key: "value", header: "Value", sortKey: "value", align: "right", mobile: "field" },
  ];

  return (
    <PageShell>
      <PageHeader
        title="Stock on hand"
        description="What each warehouse holds, valued at weighted-average cost."
        actions={
          canCreate ? (
            <>
              <Button variant="outline" asChild><Link href="/inventory/transfers/new"><ArrowLeftRight className="size-4" aria-hidden="true" />Move stock</Link></Button>
              <Button asChild><Link href="/inventory/adjustments/new"><SlidersHorizontal className="size-4" aria-hidden="true" />Adjust stock</Link></Button>
            </>
          ) : null
        }
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label={here ? `Stock value at ${here}` : "Stock value"} value={f.money(totals.value)} hint="Quantity × average cost" />
        <Stat
          label="Inventory in the ledger"
          value={f.money(check.ledger)}
          tone={check.difference.abs().greaterThan(1) ? "danger" : "default"}
          hint={check.difference.abs().greaterThan(1) ? `${f.money(check.difference)} away from total stock value ${f.money(check.stock)}` : "Agrees with total stock value"}
        />
        <Stat label="Low on stock" value={String(totals.low)} tone={totals.low ? "danger" : "default"} hint={totals.low ? <Link className="underline" href="/inventory/stock-on-hand?low=1">Show them</Link> : "At or below the reorder level"} />
      </div>
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search name, SKU or barcode"
        exportEntity="stock-on-hand"
        filters={[
          { kind: "select", param: "warehouse", label: "Warehouse", options: warehouses.map((w) => ({ value: w.value, label: w.label })) },
          { kind: "select", param: "low", label: "Low stock", options: [{ value: "1", label: "Low stock only" }] },
          { kind: "select", param: "instock", label: "In stock", options: [{ value: "1", label: "In stock only" }] },
        ]}
        rows={rows.map((r) => ({
          id: r.id,
          href: `/items/${r.id}`,
          disableSelect: true,
          cells: {
            name: (
              <span className="flex items-center gap-2">
                <span className="font-medium">{r.name}</span>
                {r.low ? <StatusBadge status="OVERDUE" label="Low" /> : null}
              </span>
            ),
            sku: <span className="text-muted-foreground">{r.sku}</span>,
            where: r.byWarehouse.length ? <span className="text-muted-foreground text-xs">{r.byWarehouse.map((w) => `${names.get(w.warehouseId) ?? "—"}: ${formatQuantity(w.quantity)}`).join(" · ")}</span> : "—",
            quantity: <span className={`tabular ${r.quantity.isNegative() ? "text-destructive" : ""}`}>{formatQuantity(r.quantity)}{r.unit ? <span className="text-muted-foreground"> {r.unit}</span> : null}</span>,
            reorder: r.reorderLevel.isZero() ? <span className="text-muted-foreground">—</span> : <span className="tabular">{formatQuantity(r.reorderLevel)}</span>,
            cost: <span className="tabular">{f.amount(r.avgCost)}</span>,
            value: <span className="tabular">{f.amount(r.value)}</span>,
          },
        }))}
        empty="No stock-tracked items match. Items of type Inventory appear here."
      />
    </PageShell>
  );
}
