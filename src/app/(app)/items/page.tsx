import type { Metadata } from "next";
import Link from "next/link";
import { Package, Plus } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { type BulkAction, type DataColumn, DataTable } from "@/components/data-table/data-table";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { ITEM_TYPES, ITEM_TYPE_LABELS } from "@/lib/validations/items";
import { deactivateItems, deleteItems, reactivateItems } from "@/server/actions/items";
import { ITEM_SORTS, itemFormOptions, listItems } from "@/server/services/items";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Products & Items" };

const columns: DataColumn[] = [
  { key: "name", header: "Item", sortKey: "name", mobile: "title" },
  { key: "sku", header: "SKU", sortKey: "sku", mobile: "subtitle" },
  { key: "type", header: "Type", mobile: "hidden" },
  { key: "category", header: "Category", mobile: "hidden" },
  { key: "price", header: "Sale price", sortKey: "salePrice", align: "right", mobile: "field" },
  { key: "onHand", header: "On hand", align: "right", mobile: "field" },
  { key: "value", header: "Stock value", align: "right", mobile: "hidden" },
];

export default async function ItemsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("items", "view");
  const p = parseListParams(await searchParams, { sorts: ITEM_SORTS, defaultSort: "name", defaultDir: "asc", extra: ["type", "category", "stock"] });
  const [{ rows, total }, options] = await Promise.all([listItems(ctx, p), itemFormOptions(ctx)]);
  const f = formatters(ctx);
  const canCreate = can(ctx.permissions, "items", "create");
  const canEdit = can(ctx.permissions, "items", "edit");

  const bulk: BulkAction[] = [
    ...(canEdit && p.status !== "inactive" ? [{ label: "Make inactive", run: deactivateItems, successMessage: "Made inactive." }] : []),
    ...(canEdit && p.status !== "" ? [{ label: "Reactivate", run: reactivateItems, successMessage: "Reactivated." }] : []),
    ...(can(ctx.permissions, "items", "delete")
      ? [{ label: "Delete", run: deleteItems, destructive: true, confirm: "Delete the selected items? Items already used on documents or stock are refused; make those inactive instead.", successMessage: "Deleted." }]
      : []),
  ];

  const isEmpty = total === 0 && !p.q && !p.status && Object.keys(p.extra).length === 0;

  return (
    <PageShell>
      <PageHeader
        title="Products & Items"
        description="Everything you buy and sell. Stock items are costed at weighted average."
        actions={canCreate ? <Button asChild><Link href="/items/new"><Plus className="size-4" aria-hidden="true" />New item</Link></Button> : null}
      />
      {isEmpty ? (
        <EmptyState
          icon={Package}
          title="No items yet"
          description="Add the products and services you sell so invoices fill in prices and tax for you."
          action={canCreate ? <Button asChild><Link href="/items/new">Add an item</Link></Button> : undefined}
        />
      ) : (
        <DataTable
          columns={columns}
          total={total}
          page={p.page}
          pageSize={p.pageSize}
          sort={p.sort}
          dir={p.dir}
          searchPlaceholder="Search name, SKU or barcode"
          exportEntity="items"
          bulkActions={bulk}
          filters={[
            { kind: "select", param: "type", label: "Type", options: ITEM_TYPES.map((t) => ({ value: t, label: ITEM_TYPE_LABELS[t] })) },
            { kind: "select", param: "category", label: "Category", options: options.categories.map((c) => ({ value: c.id, label: c.name })) },
            { kind: "select", param: "stock", label: "Stock", options: [{ value: "low", label: "Low stock" }] },
            { kind: "select", param: "status", label: "Status", options: [{ value: "inactive", label: "Inactive" }, { value: "all", label: "Active and inactive" }] },
          ]}
          rows={rows.map((r) => ({
            id: r.id,
            href: `/items/${r.id}`,
            cells: {
              name: (
                <span className="inline-flex flex-wrap items-center gap-2 font-medium">
                  {r.name}
                  {r.low ? <StatusBadge status="LOW" tone="warning" label="Low stock" /> : null}
                  {!r.isActive ? <StatusBadge status="INACTIVE" /> : null}
                </span>
              ),
              sku: <span className="text-muted-foreground font-mono text-xs">{r.sku}</span>,
              type: ITEM_TYPE_LABELS[r.type],
              category: r.category?.name ?? "—",
              price: <span className="tabular">{f.amount(r.salePrice)}</span>,
              onHand: r.type === "INVENTORY" ? <span className="tabular">{f.qty(r.onHand)} {r.unit?.symbol ?? ""}</span> : "—",
              value: r.type === "INVENTORY" ? <span className="tabular">{f.amount(r.stockValue)}</span> : "—",
            },
          }))}
          empty="Nothing matches these filters."
        />
      )}
    </PageShell>
  );
}
