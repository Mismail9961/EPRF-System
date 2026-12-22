import type { Metadata } from "next";

import { itemDefaults, toFormOptions } from "@/components/items/item-data";
import { ItemForm } from "@/components/items/item-form";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { itemFormOptions } from "@/server/services/items";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "New item" };

export default async function NewItemPage() {
  const ctx = await requirePagePermission("items", "create");
  const o = await itemFormOptions(ctx);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  return (
    <PageShell>
      <PageHeader title="New item" description="A product or service you buy, sell, or both." />
      <ItemForm defaults={itemDefaults(o, today)} options={toFormOptions(o)} />
    </PageShell>
  );
}
