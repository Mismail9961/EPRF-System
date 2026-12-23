import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftRight, Scale } from "lucide-react";

import { DateRangeForm } from "@/components/common/date-range-form";
import { DetailList, Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { todayIn } from "@/lib/dashboard";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { sourceHref } from "@/lib/source-links";
import { parseDate, toIsoDate } from "@/lib/validations/common";
import { getBankAccount } from "@/server/services/bank/accounts";
import { bankRegister } from "@/server/services/bank/transactions";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Bank account" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const TYPE_LABEL: Record<string, string> = {
  DEPOSIT: "Deposit",
  WITHDRAWAL: "Withdrawal",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
  PAYMENT_IN: "Received",
  PAYMENT_OUT: "Paid",
  FEE: "Charges",
  INTEREST: "Interest",
};

export default async function BankAccountPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ctx = await requirePagePermission("bank", "view");
  const account = await getBankAccount(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  const today = todayIn(ctx.timezone);
  const to = sp.to && ISO.test(sp.to) ? parseDate(sp.to) : today;
  const from = sp.from && ISO.test(sp.from) ? parseDate(sp.from) : new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 2, 1));
  const { opening, rows } = await bankRegister(ctx, id, { from, to });
  const f = formatters(ctx);
  const money = (v: Parameters<typeof f.money>[0]) => f.money(v, account.currency);
  const inflow = rows.filter((r) => D(r.amount).isPositive()).reduce((s, r) => s.plus(D(r.amount)), D(0));
  const outflow = rows.filter((r) => D(r.amount).isNegative()).reduce((s, r) => s.plus(D(r.amount)), D(0)).negated();
  const closing = rows.at(-1)?.balance ?? opening;
  const canSeeLedger = can(ctx.permissions, "accounts", "view");

  return (
    <PageShell>
      <PageHeader
        title={account.name}
        description={`${account.kind === "CASH" ? "Cash" : "Bank"} account in ${account.currency} · ledger ${account.ledgerAccount.code}`}
        actions={
          <>
            {can(ctx.permissions, "bank", "create") ? <Button variant="outline" asChild><Link href={`/bank/transfers/new?from=${account.id}`}><ArrowLeftRight className="size-4" aria-hidden="true" />Transfer</Link></Button> : null}
            {can(ctx.permissions, "bank", "edit") ? <Button variant="outline" asChild><Link href={`/bank/reconciliation?account=${account.id}`}><Scale className="size-4" aria-hidden="true" />Reconcile</Link></Button> : null}
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Stat label="Current balance" value={money(account.balance)} tone={account.balance.isNegative() ? "danger" : "default"} />
        <Stat label="Opening" value={money(opening)} hint={`On ${f.date(from)}`} />
        <Stat label="Money in" value={money(inflow)} />
        <Stat label="Money out" value={money(outflow)} />
      </div>
      {account.bankName || account.accountNumber || account.iban ? (
        <Panel title="Details">
          <DetailList
            columns={3}
            items={[
              { label: "Bank", value: account.bankName ?? "—" },
              { label: "Branch", value: account.branch ?? "—" },
              { label: "Account number", value: account.accountNumber ?? "—" },
              { label: "IBAN", value: account.iban ?? "—" },
            ]}
          />
        </Panel>
      ) : null}
      <Panel title="Register" actions={<DateRangeForm action={`/bank/accounts/${account.id}`} from={toIsoDate(from)} to={toIsoDate(to)} />} bodyClassName="p-0">
        <div className="relative overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="hidden md:table-cell">Status</TableHead>
                <TableHead className="text-right">In</TableHead>
                <TableHead className="text-right">Out</TableHead>
                <TableHead className="text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="text-muted-foreground">{f.date(from)}</TableCell>
                <TableCell className="text-muted-foreground" colSpan={4}>Opening balance</TableCell>
                <TableCell className="tabular text-right font-medium">{money(opening)}</TableCell>
              </TableRow>
              {rows.map((r) => {
                const amount = D(r.amount);
                const href = r.journalEntryId ? sourceHref({ id: r.journalEntryId, sourceType: r.sourceType, sourceId: r.sourceId }) : null;
                const linkable = href && (canSeeLedger || !href.startsWith("/accounts"));
                return (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">{f.date(r.date)}</TableCell>
                    <TableCell>
                      <div className="max-w-md truncate">{linkable ? <Link className="hover:underline" href={href}>{r.description ?? r.reference}</Link> : (r.description ?? r.reference)}</div>
                      <div className="text-muted-foreground text-xs">{TYPE_LABEL[r.type] ?? r.type} · {r.reference}</div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {r.clearedDate ? <StatusBadge status="CLEARED" label="Reconciled" /> : r.reconciliationId ? <StatusBadge status="IN_PROGRESS" label="Ticked" /> : <span className="text-muted-foreground text-xs">Unreconciled</span>}
                    </TableCell>
                    <TableCell className="tabular text-right">{amount.isPositive() ? f.amount(amount) : ""}</TableCell>
                    <TableCell className="tabular text-right">{amount.isNegative() ? f.amount(amount.negated()) : ""}</TableCell>
                    <TableCell className={`tabular text-right ${r.balance.isNegative() ? "text-destructive" : ""}`}>{f.amount(r.balance)}</TableCell>
                  </TableRow>
                );
              })}
              <TableRow className="font-semibold">
                <TableCell>{f.date(to)}</TableCell>
                <TableCell colSpan={2}>Closing balance</TableCell>
                <TableCell className="tabular text-right">{f.amount(inflow)}</TableCell>
                <TableCell className="tabular text-right">{f.amount(outflow)}</TableCell>
                <TableCell className="tabular text-right">{money(closing)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
        {rows.length === 0 ? <p className="text-muted-foreground px-5 py-6 text-center text-sm">Nothing moved through this account in the period.</p> : null}
      </Panel>
    </PageShell>
  );
}
