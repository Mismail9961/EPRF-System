import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DocumentDetailPage } from "@/components/documents/pages/detail-page";
import { configForSlug } from "@/lib/documents/config";
import { requirePagePermission } from "@/server/tenant";

import { applySalesCredit, removeSalesApplication, salesHandlers } from "../../handlers";

export async function generateMetadata({ params }: { params: Promise<{ type: string }> }): Promise<Metadata> {
  return { title: configForSlug("SALES", (await params).type)?.one ?? "Sales" };
}

export default async function SalesDocumentPage({ params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  const cfg = configForSlug("SALES", type);
  if (!cfg) notFound();
  const ctx = await requirePagePermission("sales", "view");
  return <DocumentDetailPage ctx={ctx} cfg={cfg} id={id} handlers={salesHandlers} applyAction={applySalesCredit} removeApplicationAction={removeSalesApplication} />;
}
