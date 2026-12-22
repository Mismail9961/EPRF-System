import type { Metadata } from "next";

import { PartyDetailPage } from "@/components/parties/party-detail";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Supplier" };

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; from?: string; to?: string }>;
}) {
  const ctx = await requirePagePermission("suppliers", "view");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  return <PartyDetailPage ctx={ctx} kind="SUPPLIER" id={id} searchParams={sp} />;
}
