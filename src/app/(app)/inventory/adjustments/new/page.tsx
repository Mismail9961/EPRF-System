import type { Metadata } from "next";
import Link from "next/link";

import { AdjustmentForm } from "@/components/inventory/adjustment-form";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { itemOptions } from "@/server/services/stock/queries";
import { warehouseOptions } from "@/server/services/stock/warehouses";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "New stock adjustment" };

export default async function NewAdjustmentPage({ searchParams }: { searchParams: Promise<{ warehouse?: string }> }) {
  const ctx = await requirePagePermission("inventory", "create");
  const [{ warehouse }, warehouses, items] = await Promise.all([searchParams, warehouseOptions(ctx), itemOptions(ctx)]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  return (
    <PageShell>
      <PageHeader title="New stock adjustment" description="Posting moves stock and writes the journal straight away. A mistake is voided, which reverses both." />
      {items.length === 0 ? (
        <EmptyState title="No stock-tracked items" description="Adjustments apply to items of type Inventory." action={<Button asChild><Link href="/items/new">New item</Link></Button>} />
      ) : (
        <AdjustmentForm warehouses={warehouses} items={items} today={today} currency={ctx.baseCurrency} decimals={ctx.decimalPlaces} defaultWarehouseId={warehouse ?? ""} />
      )}
    </PageShell>
  );
}
