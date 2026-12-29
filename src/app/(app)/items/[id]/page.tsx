import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { DetailList, Panel, Stat } from "@/components/common/display";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isAppError } from "@/lib/errors";
import { FBR_DEFAULT_SALE_TYPE } from "@/lib/fbr/constants";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { sourceHref } from "@/lib/source-links";
import { cn } from "@/lib/utils";
import { ITEM_TYPE_LABELS } from "@/lib/validations/items";
import { deactivateItems, reactivateItems } from "@/server/actions/items";
import { hsCodeDescription } from "@/server/services/fbr/reference";
import { getItem, itemMovements } from "@/server/services/items";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Item" };

const MOVE_LABELS: Record<string, string> = {
  OPENING: "Opening stock", PURCHASE: "Received", SALE: "Delivered", RETURN_IN: "Returned in", RETURN_OUT: "Returned out",
  ADJUSTMENT: "Adjustment", TRANSFER_IN: "Transfer in", TRANSFER_OUT: "Transfer out",
};

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePagePermission("items", "view");
  const { id } = await params;
  const item = await getItem(ctx, id).catch((e: unknown) => {
    if (isAppError(e) && e.status === 404) notFound();
    throw e;
  });
  const isStock = item.type === "INVENTORY";
  const [moves, hsDescription] = await Promise.all([isStock ? itemMovements(ctx, id) : [], item.hsCode ? hsCodeDescription(ctx, item.hsCode) : null]);
  const f = formatters(ctx);
  const canEdit = can(ctx.permissions, "items", "edit");
  const unit = item.unit?.symbol ?? "";
  const low = isStock && D(item.reorderLevel).greaterThan(0) && item.onHand.lessThanOrEqualTo(D(item.reorderLevel));
  const acct = (a: { code: string; name: string } | null, fallback: string) => (a ? `${a.code} ${a.name}` : fallback);

  return (
    <PageShell>
      <PageHeader
        title={item.name}
        description={`${ITEM_TYPE_LABELS[item.type]} ${item.sku}${item.isActive ? "" : " (inactive)"}`}
        actions={
          canEdit ? (
            <>
              <ConfirmAction
                label={item.isActive ? "Make inactive" : "Reactivate"}
                title={item.isActive ? `Make ${item.name} inactive?` : `Reactivate ${item.name}?`}
                description={item.isActive ? "It stays on past documents but cannot be added to new ones." : "It can be used on documents again."}
                action={item.isActive ? deactivateItems : reactivateItems}
                input={{ ids: [item.id] }}
                successMessage={item.isActive ? "Item made inactive." : "Item reactivated."}
              />
              <Button asChild><Link href={`/items/${id}/edit`}><Pencil className="size-4" aria-hidden="true" />Edit</Link></Button>
            </>
          ) : null
        }
      />

      <div className={cn("grid gap-4", isStock ? "sm:grid-cols-4" : "sm:grid-cols-2")}>
        <Stat label="Sale price" value={f.money(item.salePrice)} />
        <Stat label="Purchase price" value={f.money(item.purchasePrice)} />
        {isStock ? <Stat label="On hand" value={`${f.qty(item.onHand)} ${unit}`} tone={low ? "danger" : "default"} hint={low ? `At or below the reorder level of ${f.qty(item.reorderLevel)}.` : undefined} /> : null}
        {isStock ? <Stat label="Stock value" value={f.money(item.stockValue)} hint={`Average cost ${f.money(item.avgCost)}`} /> : null}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel title="Details">
          <DetailList
            items={[
              { label: "Category", value: item.category?.name ?? "—" },
              { label: "Unit", value: item.unit ? `${item.unit.name} (${item.unit.symbol})` : "—" },
              { label: "Barcode", value: item.barcode ?? "—" },
              { label: "Sales tax", value: item.salesTaxRate?.name ?? "No tax" },
              { label: "Purchase tax", value: item.purchaseTaxRate?.name ?? "No tax" },
              { label: "Income account", value: acct(item.incomeAccount, "Sales Revenue (default)") },
              { label: "Cost account", value: acct(item.expenseAccount, "Cost of Goods Sold (default)") },
              ...(isStock ? [{ label: "Inventory account", value: acct(item.inventoryAccount, "Inventory Asset (default)") }, { label: "Reorder level", value: f.qty(item.reorderLevel) }] : []),
              ...(ctx.fbrEnabled || item.hsCode
                ? [
                    { label: "HS code", value: item.hsCode ? `${item.hsCode}${hsDescription ? ` — ${hsDescription}` : ""}` : "Not set" },
                    { label: "FBR unit", value: item.fbrUom ?? "Not set" },
                    { label: "FBR sale type", value: item.fbrSaleType ?? FBR_DEFAULT_SALE_TYPE },
                    ...(item.sroScheduleNo ? [{ label: "SRO / schedule", value: [item.sroScheduleNo, item.sroItemSerialNo].filter(Boolean).join(", item ") }] : []),
                    ...(item.fbrRetailPrice ? [{ label: "Printed retail price", value: f.amount(item.fbrRetailPrice) }] : []),
                  ]
                : []),
              { label: "Description", value: item.description ?? "—", className: "sm:col-span-2" },
            ]}
          />
        </Panel>
        {item.imageUrl ? (
          <Panel title="Image">
            {/* eslint-disable-next-line @next/next/no-img-element -- user-uploaded blob URL */}
            <img src={item.imageUrl} alt={item.name} className="mx-auto max-h-64 rounded-md object-contain" />
          </Panel>
        ) : null}
      </div>

      {isStock ? (
        <>
          <Panel title="Stock by warehouse" bodyClassName="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>Warehouse</TableHead><TableHead className="text-right">On hand</TableHead><TableHead className="text-right">Value at average cost</TableHead></TableRow></TableHeader>
              <TableBody>
                {item.stockLevels.length === 0 ? (
                  <TableRow><TableCell colSpan={3} className="text-muted-foreground py-6 text-center">No stock recorded.</TableCell></TableRow>
                ) : (
                  item.stockLevels.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell>{l.warehouse.name}</TableCell>
                      <TableCell className="tabular text-right">{f.qty(l.quantity)} {unit}</TableCell>
                      <TableCell className="tabular text-right">{f.amount(D(l.quantity).times(D(item.avgCost)))}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Panel>
          <Panel title="Recent stock movements" bodyClassName="p-0" actions={<Link className="text-muted-foreground hover:text-foreground text-sm underline" href={`/inventory/ledger?item=${item.id}`}>Full stock ledger</Link>}>
            <div className="relative overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead><TableHead>Movement</TableHead><TableHead>Warehouse</TableHead>
                    <TableHead className="text-right">Quantity</TableHead><TableHead className="text-right">Unit cost</TableHead>
                    <TableHead className="text-right">Value</TableHead><TableHead className="text-right">Balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {moves.length === 0 ? (
                    <TableRow><TableCell colSpan={7} className="text-muted-foreground py-6 text-center">No movements yet.</TableCell></TableRow>
                  ) : (
                    moves.map((m) => (
                      <TableRow key={m.id}>
                        <TableCell className="whitespace-nowrap">{f.date(m.date)}</TableCell>
                        <TableCell>
                          {m.sourceType && m.sourceId && m.sourceType !== "Item" ? (
                            <Link className="hover:underline" href={sourceHref({ id: "", sourceType: m.sourceType.replace(/:void$/, ""), sourceId: m.sourceId })}>{MOVE_LABELS[m.type]}{m.note ? ` (${m.note})` : ""}</Link>
                          ) : (
                            <>{MOVE_LABELS[m.type]}{m.note && m.note !== "Opening stock" ? ` (${m.note})` : ""}</>
                          )}
                        </TableCell>
                        <TableCell>{m.warehouse.name}</TableCell>
                        <TableCell className={cn("tabular text-right", D(m.quantity).isNegative() && "text-destructive")}>{f.qty(m.quantity)}</TableCell>
                        <TableCell className="tabular text-right">{f.amount(m.unitCost)}</TableCell>
                        <TableCell className="tabular text-right">{f.signed(m.value)}</TableCell>
                        <TableCell className="tabular text-right">{f.qty(m.runningQty)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </Panel>
        </>
      ) : null}
    </PageShell>
  );
}
