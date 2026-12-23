import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { STOCK_TRANSFER_SORTS, listStockTransfers } from "@/server/services/stock/transfers";
import { warehouseOptions } from "@/server/services/stock/warehouses";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Stock transfers" };

const columns: DataColumn[] = [
  { key: "date", header: "Date", sortKey: "date", mobile: "subtitle" },
  { key: "number", header: "Number", sortKey: "number", mobile: "title" },
  { key: "from", header: "From", mobile: "field" },
  { key: "to", header: "To", mobile: "field" },
  { key: "lines", header: "Items", align: "right", mobile: "hidden" },
  { key: "status", header: "Status", mobile: "hidden" },
  { key: "value", header: "Value", sortKey: "value", align: "right", mobile: "field" },
];

export default async function StockTransfersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("inventory", "view");
  const p = parseListParams(await searchParams, { sorts: STOCK_TRANSFER_SORTS, defaultSort: "date", extra: ["warehouse"] });
  const [{ rows, total }, warehouses] = await Promise.all([listStockTransfers(ctx, p), warehouseOptions(ctx)]);
  const f = formatters(ctx);
  const canCreate = can(ctx.permissions, "inventory", "create") && warehouses.length > 1;
  return (
    <PageShell>
      <PageHeader
        title="Stock transfers"
        description="Stock moved between warehouses, at average cost."
        actions={canCreate ? <Button asChild><Link href="/inventory/transfers/new"><Plus className="size-4" aria-hidden="true" />Move stock</Link></Button> : null}
      />
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search number, note or item"
        filters={[
          { kind: "select", param: "warehouse", label: "Warehouse", options: warehouses.map((w) => ({ value: w.value, label: w.label })) },
          { kind: "select", param: "status", label: "Status", options: [{ value: "POSTED", label: "Posted" }, { value: "VOID", label: "Void" }] },
          { kind: "dateRange" },
        ]}
        rows={rows.map((r) => ({
          id: r.id,
          href: `/inventory/transfers/${r.id}`,
          disableSelect: true,
          cells: {
            date: f.date(r.date),
            number: <span className="font-medium">{r.number}</span>,
            from: r.fromWarehouse.name,
            to: r.toWarehouse.name,
            lines: <span className="tabular">{r._count.lines}</span>,
            status: <StatusBadge status={r.status} label={r.status === "VOID" ? "Void" : "Posted"} />,
            value: <span className="tabular">{f.amount(r.totalValue)}</span>,
          },
        }))}
        empty={warehouses.length > 1 ? "No transfers yet." : <span>Transfers need two warehouses. <Link className="underline" href="/inventory/warehouses">Add a warehouse</Link></span>}
      />
    </PageShell>
  );
}
