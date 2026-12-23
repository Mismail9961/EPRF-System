import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Ban } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { DetailList, Panel } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { D, formatQuantity } from "@/lib/money";
import { can } from "@/lib/permissions";
import { REASON_LABELS } from "@/lib/validations/inventory";
import { voidAdjustment } from "@/server/actions/inventory";
import { getAdjustment } from "@/server/services/stock/adjustments";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Stock adjustment" };

export default async function AdjustmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("inventory", "view");
  const a = await getAdjustment(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  const f = formatters(ctx);
  const canSeeLedger = can(ctx.permissions, "accounts", "view");
  const revalue = a.reason === "REVALUATION";
  return (
    <PageShell>
      <PageHeader
        title={a.number}
        description={`${REASON_LABELS[a.reason]} at ${a.warehouse.name} on ${f.date(a.date)}`}
        actions={
          a.status === "POSTED" && !revalue && can(ctx.permissions, "inventory", "delete") ? (
            <ConfirmAction label="Void" title={`Void ${a.number}?`} description="The stock moves back and a reversing journal entry cancels the value. The adjustment stays on record as void." confirmLabel="Void adjustment" action={voidAdjustment} input={{ id: a.id }} requireReason successMessage="Adjustment voided." destructive icon={<Ban className="size-4" />} />
          ) : null
        }
      />
      <div><StatusBadge status={a.status} label={a.status === "VOID" ? "Void" : "Posted"} /></div>
      <Panel title="Details">
        <DetailList
          columns={3}
          items={[
            { label: "Warehouse", value: <Link className="hover:underline" href={`/inventory/stock-on-hand?warehouse=${a.warehouse.id}`}>{a.warehouse.name}</Link> },
            { label: "Reason", value: REASON_LABELS[a.reason] },
            { label: "Value", value: f.money(a.totalValue) },
            {
              label: "Journal",
              value: a.journalEntry ? (
                <span className="space-x-2">
                  {canSeeLedger ? <Link className="hover:underline" href={`/accounts/journals/${a.journalEntry.id}`}>{a.journalEntry.entryNo}</Link> : a.journalEntry.entryNo}
                  {a.journalEntry.reversedBy ? <span className="text-muted-foreground">reversed by {a.journalEntry.reversedBy.entryNo}</span> : null}
                </span>
              ) : "None (no change in value)",
            },
            { label: "Note", value: a.note ?? "—" },
          ]}
        />
      </Panel>
      <Panel title="Items" bodyClassName="p-0">
        <div className="relative overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                {revalue ? null : <TableHead className="text-right">Change</TableHead>}
                <TableHead className="text-right">{revalue ? "New cost" : "Unit cost"}</TableHead>
                <TableHead className="text-right">Value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {a.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>
                    <Link className="font-medium hover:underline" href={`/items/${l.item.id}`}>{l.item.name}</Link>
                    <span className="text-muted-foreground block text-xs">{l.item.sku}</span>
                  </TableCell>
                  {revalue ? null : <TableCell className="tabular text-right">{D(l.quantity).isPositive() ? "+" : ""}{formatQuantity(l.quantity)}{l.item.unit ? ` ${l.item.unit.symbol}` : ""}</TableCell>}
                  <TableCell className="tabular text-right">{f.amount(l.unitCost)}</TableCell>
                  <TableCell className={`tabular text-right ${D(l.value).isNegative() ? "text-destructive" : ""}`}>{f.amount(l.value)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={revalue ? 2 : 3} className="font-semibold">Total</TableCell>
                <TableCell className="tabular text-right font-semibold">{f.amount(a.totalValue)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      </Panel>
    </PageShell>
  );
}
