import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { itemDefaults, toFormOptions } from "@/components/items/item-data";
import { ItemForm } from "@/components/items/item-form";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { isAppError } from "@/lib/errors";
import { getItem, itemFormOptions } from "@/server/services/items";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Edit item" };

export default async function EditItemPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePagePermission("items", "edit");
  const { id } = await params;
  const [item, o] = await Promise.all([
    getItem(ctx, id).catch((e: unknown) => {
      if (isAppError(e) && e.status === 404) notFound();
      throw e;
    }),
    itemFormOptions(ctx),
  ]);
  return (
    <PageShell>
      <PageHeader title={`Edit ${item.name}`} />
      <ItemForm defaults={itemDefaults(o, "", item)} options={toFormOptions(o)} />
    </PageShell>
  );
}
