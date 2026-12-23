import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DocumentDetailPage } from "@/components/documents/pages/detail-page";
import { configForSlug } from "@/lib/documents/config";
import { requirePagePermission } from "@/server/tenant";

import { applyPurchaseCredit, removePurchaseApplication, purchaseHandlers } from "../../handlers";

export async function generateMetadata({ params }: { params: Promise<{ type: string }> }): Promise<Metadata> {
  return { title: configForSlug("PURCHASE", (await params).type)?.one ?? "Purchases" };
}

export default async function PurchaseDocumentPage({ params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  const cfg = configForSlug("PURCHASE", type);
  if (!cfg) notFound();
  const ctx = await requirePagePermission("purchase", "view");
  return <DocumentDetailPage ctx={ctx} cfg={cfg} id={id} handlers={purchaseHandlers} applyAction={applyPurchaseCredit} removeApplicationAction={removePurchaseApplication} />;
}
