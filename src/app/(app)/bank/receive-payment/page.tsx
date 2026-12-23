import type { Metadata } from "next";

import { PaymentListPage } from "@/components/bank/payment-pages";
import type { SearchParams } from "@/lib/list-params";

export const metadata: Metadata = { title: "Receive payment" };

export default function Page({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <PaymentListPage direction="RECEIVE" searchParams={searchParams} />;
}
