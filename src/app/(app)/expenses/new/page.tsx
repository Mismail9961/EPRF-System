import type { Metadata } from "next";
import Link from "next/link";

import { ExpenseForm } from "@/components/expenses/expense-form";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { expenseFormOptions } from "@/server/services/expenses";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "New expense" };

export default async function NewExpensePage() {
  const ctx = await requirePagePermission("expense", "create");
  const options = await expenseFormOptions(ctx);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());

  return (
    <PageShell>
      <PageHeader title="New expense" description="Posting writes the journal straight away. A mistake is voided, which reverses it." />
      {options.banks.length === 0 ? (
        <EmptyState
          title={`No ${ctx.baseCurrency} bank or cash account`}
          description="Expenses are paid from a bank or cash account in your base currency. Add one first."
          action={<Button asChild><Link href="/bank/accounts">Bank and cash accounts</Link></Button>}
        />
      ) : (
        <ExpenseForm today={today} options={{ ...options, currency: ctx.baseCurrency, decimals: ctx.decimalPlaces }} />
      )}
    </PageShell>
  );
}
