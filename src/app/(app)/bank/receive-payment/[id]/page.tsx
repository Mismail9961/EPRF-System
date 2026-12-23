import type { Metadata } from "next";

import { PaymentDetailPage } from "@/components/bank/payment-pages";

export const metadata: Metadata = { title: "Payment" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PaymentDetailPage direction="RECEIVE" params={params} />;
}
