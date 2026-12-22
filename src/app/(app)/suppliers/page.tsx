import type { Metadata } from "next";

import { PartyListPage } from "@/components/parties/party-pages";
import type { SearchParams } from "@/lib/list-params";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Suppliers" };

export default async function Page({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("suppliers", "view");
  return <PartyListPage ctx={ctx} kind="SUPPLIER" searchParams={await searchParams} />;
}
