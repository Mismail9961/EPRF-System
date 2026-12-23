import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Ban } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { DetailList, Panel } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { formatQuantity } from "@/lib/money";
import { can } from "@/lib/permissions";
import { voidStockTransfer } from "@/server/actions/inventory";
import { getStockTransfer } from "@/server/services/stock/transfers";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Stock transfer" };

export default async function StockTransferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("inventory", "view");
  const t = await getStockTransfer(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  const f = formatters(ctx);
  return (
    <PageShell>
      <PageHeader
        title={t.number}
        description={`${t.fromWarehouse.name} to ${t.toWarehouse.name} on ${f.date(t.date)}`}
        actions={
          t.status === "POSTED" && can(ctx.permissions, "inventory", "delete") ? (
            <ConfirmAction label="Void" title={`Void ${t.number}?`} description="The stock moves back to where it came from. The destination must still hold it." confirmLabel="Void transfer" action={voidStockTransfer} input={{ id: t.id }} requireReason successMessage="Transfer voided." destructive icon={<Ban className="size-4" />} />
          ) : null
        }
      />
      <div><StatusBadge status={t.status} label={t.status === "VOID" ? "Void" : "Posted"} /></div>
      <Panel title="Details">
        <DetailList
          columns={3}
          items={[
            { label: "From", value: <Link className="hover:underline" href={`/inventory/stock-on-hand?warehouse=${t.fromWarehouse.id}`}>{t.fromWarehouse.name}</Link> },
            { label: "To", value: <Link className="hover:underline" href={`/inventory/stock-on-hand?warehouse=${t.toWarehouse.id}`}>{t.toWarehouse.name}</Link> },
            { label: "Value moved", value: f.money(t.totalValue) },
            { label: "Note", value: t.note ?? "—" },
          ]}
        />
      </Panel>
      <Panel title="Items" bodyClassName="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead className="text-right">Unit cost</TableHead>
              <TableHead className="text-right">Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell>
                  <Link className="font-medium hover:underline" href={`/items/${l.item.id}`}>{l.item.name}</Link>
                  <span className="text-muted-foreground block text-xs">{l.item.sku}</span>
                </TableCell>
                <TableCell className="tabular text-right">{formatQuantity(l.quantity)}</TableCell>
                <TableCell className="tabular text-right">{f.amount(l.unitCost)}</TableCell>
                <TableCell className="tabular text-right">{f.amount(l.value)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </PageShell>
  );
}
