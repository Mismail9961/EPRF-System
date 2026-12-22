import type { Metadata } from "next";

import { PartyListPage } from "@/components/parties/party-pages";
import type { SearchParams } from "@/lib/list-params";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Customers" };

export default async function Page({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("customers", "view");
  return <PartyListPage ctx={ctx} kind="CUSTOMER" searchParams={await searchParams} />;
}
