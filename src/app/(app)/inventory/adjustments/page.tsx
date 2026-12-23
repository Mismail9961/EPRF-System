import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { ADJUSTMENT_REASONS, REASON_LABELS } from "@/lib/validations/inventory";
import { ADJUSTMENT_SORTS, listAdjustments } from "@/server/services/stock/adjustments";
import { warehouseOptions } from "@/server/services/stock/warehouses";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Stock adjustments" };

const columns: DataColumn[] = [
  { key: "date", header: "Date", sortKey: "date", mobile: "subtitle" },
  { key: "number", header: "Number", sortKey: "number", mobile: "title" },
  { key: "reason", header: "Reason", mobile: "field" },
  { key: "warehouse", header: "Warehouse", mobile: "hidden" },
  { key: "lines", header: "Items", align: "right", mobile: "hidden" },
  { key: "status", header: "Status", mobile: "field" },
  { key: "value", header: "Value", sortKey: "value", align: "right", mobile: "field" },
];

export default async function AdjustmentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("inventory", "view");
  const p = parseListParams(await searchParams, { sorts: ADJUSTMENT_SORTS, defaultSort: "date", extra: ["reason", "warehouse"] });
  const [{ rows, total }, warehouses] = await Promise.all([listAdjustments(ctx, p), warehouseOptions(ctx)]);
  const f = formatters(ctx);
  const canCreate = can(ctx.permissions, "inventory", "create");
  return (
    <PageShell>
      <PageHeader
        title="Stock adjustments"
        description="Stock counts, damage, loss and revaluations. Each posts its change in value against Stock Adjustment."
        actions={canCreate ? <Button asChild><Link href="/inventory/adjustments/new"><Plus className="size-4" aria-hidden="true" />New adjustment</Link></Button> : null}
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
          { kind: "select", param: "reason", label: "Reason", options: ADJUSTMENT_REASONS.map((r) => ({ value: r, label: REASON_LABELS[r] })) },
          { kind: "select", param: "warehouse", label: "Warehouse", options: warehouses.map((w) => ({ value: w.value, label: w.label })) },
          { kind: "select", param: "status", label: "Status", options: [{ value: "POSTED", label: "Posted" }, { value: "VOID", label: "Void" }] },
          { kind: "dateRange" },
        ]}
        rows={rows.map((r) => ({
          id: r.id,
          href: `/inventory/adjustments/${r.id}`,
          disableSelect: true,
          cells: {
            date: f.date(r.date),
            number: <span className="font-medium">{r.number}</span>,
            reason: REASON_LABELS[r.reason],
            warehouse: r.warehouse.name,
            lines: <span className="tabular">{r._count.lines}</span>,
            status: <StatusBadge status={r.status} label={r.status === "VOID" ? "Void" : "Posted"} />,
            value: <span className={`tabular ${D(r.totalValue).isNegative() ? "text-destructive" : ""}`}>{f.amount(r.totalValue)}</span>,
          },
        }))}
        empty={<span>No adjustments yet.{canCreate ? <> <Link className="underline" href="/inventory/adjustments/new">Record one</Link></> : null}</span>}
      />
    </PageShell>
  );
}
