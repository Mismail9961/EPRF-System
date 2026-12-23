import type { Metadata } from "next";

import { NewPaymentPage } from "@/components/bank/payment-pages";
import type { SearchParams } from "@/lib/list-params";

export const metadata: Metadata = { title: "Receive payment" };

export default function Page({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <NewPaymentPage direction="RECEIVE" searchParams={searchParams} />;
}
