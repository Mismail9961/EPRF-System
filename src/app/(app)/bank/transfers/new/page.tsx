import type { Metadata } from "next";
import Link from "next/link";

import { TransferForm } from "@/components/bank/transfer-form";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { bankAccountOptions } from "@/server/services/bank/accounts";
import { feeAccountOptions } from "@/server/services/bank/transfers";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "New transfer" };

export default async function NewTransferPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const ctx = await requirePagePermission("bank", "create");
  const [{ from }, all, fees] = await Promise.all([searchParams, bankAccountOptions(ctx), feeAccountOptions(ctx)]);
  const banks = all.filter((b) => b.currency === ctx.baseCurrency).map((b) => ({ value: b.value, label: b.label, hint: b.hint }));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  return (
    <PageShell>
      <PageHeader title="New transfer" description="Posting writes the journal straight away. A mistake is voided, which reverses it." />
      {banks.length < 2 ? (
        <EmptyState
          title="You need two accounts"
          description={`A transfer moves ${ctx.baseCurrency} between two of your ${ctx.baseCurrency} bank or cash accounts.`}
          action={<Button asChild><Link href="/bank/accounts">Bank and cash accounts</Link></Button>}
        />
      ) : (
        <TransferForm banks={banks} feeAccounts={fees.options} defaultFeeAccountId={fees.defaultId} defaultFrom={from ?? ""} today={today} currency={ctx.baseCurrency} decimals={ctx.decimalPlaces} />
      )}
    </PageShell>
  );
}
