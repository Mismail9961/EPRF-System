import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DocumentListPage } from "@/components/documents/pages/list-page";
import { configForSlug } from "@/lib/documents/config";
import type { SearchParams } from "@/lib/list-params";
import { requirePagePermission } from "@/server/tenant";

export async function generateMetadata({ params }: { params: Promise<{ type: string }> }): Promise<Metadata> {
  return { title: configForSlug("PURCHASE", (await params).type)?.many ?? "Purchases" };
}

export default async function PurchaseListPage({ params, searchParams }: { params: Promise<{ type: string }>; searchParams: Promise<SearchParams> }) {
  const cfg = configForSlug("PURCHASE", (await params).type);
  if (!cfg) notFound();
  const ctx = await requirePagePermission("purchase", "view");
  return <DocumentListPage ctx={ctx} cfg={cfg} searchParams={await searchParams} />;
}
