import type { Metadata } from "next";
import Link from "next/link";
import { Pencil, Plus, Warehouse } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { StatusBadge } from "@/components/common/status-badge";
import { WarehouseDialog } from "@/components/inventory/warehouse-dialog";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { setWarehouseActive } from "@/server/actions/inventory";
import { listWarehouses } from "@/server/services/stock/warehouses";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Warehouses" };

export default async function WarehousesPage({ searchParams }: { searchParams: Promise<{ inactive?: string }> }) {
  const ctx = await requirePagePermission("inventory", "view");
  const showInactive = (await searchParams).inactive === "1";
  const rows = await listWarehouses(ctx, { includeInactive: showInactive });
  const f = formatters(ctx);
  const canCreate = can(ctx.permissions, "inventory", "create");
  const canEdit = can(ctx.permissions, "inventory", "edit");
  const create = canCreate ? <WarehouseDialog trigger={<Button><Plus className="size-4" aria-hidden="true" />New warehouse</Button>} /> : null;

  return (
    <PageShell>
      <PageHeader title="Warehouses" description="Where stock is kept. Quantities are tracked per warehouse; cost is one weighted average across all of them." actions={create} />
      {rows.length === 0 ? (
        <EmptyState icon={Warehouse} title="No warehouses" action={create} />
      ) : (
        <div className="relative bg-card overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Warehouse</TableHead>
                <TableHead className="hidden md:table-cell">Address</TableHead>
                <TableHead className="text-right">Items held</TableHead>
                <TableHead className="text-right">Stock value</TableHead>
                {canEdit ? <TableHead className="w-0"><span className="sr-only">Actions</span></TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((w) => (
                <TableRow key={w.id} className={w.isActive ? undefined : "opacity-60"}>
                  <TableCell>
                    <Link className="font-medium hover:underline" href={`/inventory/stock-on-hand?warehouse=${w.id}`}>{w.name}</Link>
                    <div className="text-muted-foreground mt-0.5 flex items-center gap-1.5 text-xs">
                      {w.code}
                      {w.isDefault ? <StatusBadge status="ACTIVE" label="Default" /> : null}
                      {w.isActive ? null : <StatusBadge status="INACTIVE" label="Inactive" />}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden text-sm md:table-cell">{[w.addressLine1, w.city, w.phone].filter(Boolean).join(" · ") || "—"}</TableCell>
                  <TableCell className="tabular text-right">{w.items}</TableCell>
                  <TableCell className="tabular text-right font-medium">{f.money(w.value)}</TableCell>
                  {canEdit ? (
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <WarehouseDialog
                          trigger={<Button variant="ghost" size="icon-sm" aria-label={`Edit ${w.name}`}><Pencil className="size-4" /></Button>}
                          warehouse={{ id: w.id, code: w.code, name: w.name, addressLine1: w.addressLine1 ?? "", city: w.city ?? "", phone: w.phone ?? "", isDefault: w.isDefault }}
                        />
                        {w.isDefault ? null : (
                          <ConfirmAction
                            label={w.isActive ? "Deactivate" : "Reactivate"}
                            title={`${w.isActive ? "Deactivate" : "Reactivate"} ${w.name}?`}
                            description={w.isActive ? "It disappears from forms. A warehouse that still holds stock cannot be deactivated." : "It becomes available on forms again."}
                            action={setWarehouseActive}
                            input={{ id: w.id, isActive: !w.isActive }}
                            successMessage={w.isActive ? "Warehouse deactivated." : "Warehouse reactivated."}
                            variant="ghost"
                            size="sm"
                          />
                        )}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-sm">
        <Link className="text-muted-foreground hover:text-foreground underline" href={showInactive ? "/inventory/warehouses" : "/inventory/warehouses?inactive=1"}>
          {showInactive ? "Hide inactive warehouses" : "Show inactive warehouses"}
        </Link>
      </p>
    </PageShell>
  );
}
