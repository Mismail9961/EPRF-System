import type { Metadata } from "next";
import Link from "next/link";

import { StockTransferForm } from "@/components/inventory/stock-transfer-form";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { itemOptions } from "@/server/services/stock/queries";
import { warehouseOptions } from "@/server/services/stock/warehouses";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Move stock" };

export default async function NewStockTransferPage() {
  const ctx = await requirePagePermission("inventory", "create");
  const [warehouses, items] = await Promise.all([warehouseOptions(ctx), itemOptions(ctx)]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  return (
    <PageShell>
      <PageHeader title="Move stock" description="Posting moves the stock straight away. A mistake is voided, which moves it back." />
      {warehouses.length < 2 ? (
        <EmptyState title="You need two warehouses" description="Stock moves from one warehouse to another." action={<Button asChild><Link href="/inventory/warehouses">Warehouses</Link></Button>} />
      ) : (
        <StockTransferForm warehouses={warehouses} items={items} today={today} />
      )}
    </PageShell>
  );
}
