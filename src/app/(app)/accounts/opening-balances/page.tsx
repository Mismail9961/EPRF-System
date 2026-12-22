import type { Metadata } from "next";
import Link from "next/link";

import { TYPE_LABELS } from "@/components/accounts/labels";
import { OpeningBalancesForm } from "@/components/accounts/opening-balances-form";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { D } from "@/lib/money";
import { accountOptions } from "@/server/services/accounts";
import { OPENING_EXCLUDED, currentOpeningBalances } from "@/server/services/journals";
import { fiscalYearFor } from "@/server/services/settings";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Opening balances" };

export default async function OpeningBalancesPage() {
  const ctx = await requirePagePermission("accounts", "approve");
  const [accounts, current, fy] = await Promise.all([accountOptions(ctx), currentOpeningBalances(ctx), fiscalYearFor(ctx)]);

  const amounts = new Map<string, { debit: string; credit: string }>();
  for (const l of current?.lines ?? []) {
    amounts.set(l.ledgerAccountId, {
      debit: D(l.debit).isZero() ? "" : D(l.debit).toFixed(2),
      credit: D(l.credit).isZero() ? "" : D(l.credit).toFixed(2),
    });
  }

  const rows = accounts
    .filter((a) => !a.systemKey || !(OPENING_EXCLUDED as readonly string[]).includes(a.systemKey))
    .map((a) => ({
      accountId: a.id,
      label: `${a.code} ${a.name}`,
      group: TYPE_LABELS[a.type] ?? a.type,
      debit: amounts.get(a.id)?.debit ?? "",
      credit: amounts.get(a.id)?.credit ?? "",
    }));

  const defaultDate = current ? current.date.toISOString().slice(0, 10) : new Date(fy.startDate.getTime() - 86_400_000).toISOString().slice(0, 10);

  return (
    <PageShell>
      <PageHeader
        title="Opening balances"
        description="Balances brought forward from your previous system. Saving again replaces the previous set with a reversal and a new entry."
      />
      <p className="text-muted-foreground max-w-3xl text-sm">
        Receivables, payables and stock are entered per customer, supplier and item so that aging and stock values stay right:
        set them on each <Link className="underline" href="/customers">customer</Link>, <Link className="underline" href="/suppliers">supplier</Link> and{" "}
        <Link className="underline" href="/items">item</Link>.
        {current ? <> Current entry: <Link className="underline" href={`/accounts/journals/${current.id}`}>{current.entryNo}</Link>.</> : null}
      </p>
      <OpeningBalancesForm rows={rows} date={defaultDate} />
    </PageShell>
  );
}
