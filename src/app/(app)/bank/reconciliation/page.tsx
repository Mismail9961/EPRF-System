import type { Metadata } from "next";
import Link from "next/link";
import { Scale } from "lucide-react";

import { ReconciliationTabs } from "@/components/bank/bank-tabs";
import { StartReconciliationDialog } from "@/components/bank/reconciliation-dialogs";
import { StatusBadge } from "@/components/common/status-badge";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { bankAccountOptions } from "@/server/services/bank/accounts";
import { listReconciliations } from "@/server/services/bank/reconciliation";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Bank reconciliation" };

export default async function ReconciliationPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const ctx = await requirePagePermission("bank", "view");
  const { account } = await searchParams;
  const [rows, banks] = await Promise.all([listReconciliations(ctx, account), bankAccountOptions(ctx)]);
  const f = formatters(ctx);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  const canEdit = can(ctx.permissions, "bank", "edit");
  const start = canEdit && banks.length ? <StartReconciliationDialog trigger={<Button><Scale className="size-4" aria-hidden="true" />Reconcile</Button>} banks={banks.map((b) => ({ value: b.value, label: b.label }))} defaultAccountId={account ?? ""} today={today} /> : null;

  return (
    <PageShell>
      <PageHeader title="Bank reconciliation" description="Match the books to the bank statement. Completed reconciliations lock their transactions as cleared." actions={start} />
      <ReconciliationTabs active="reconciliations" />
      {account ? (
        <p className="text-sm">
          Showing one account. <Link className="text-muted-foreground hover:text-foreground underline" href="/bank/reconciliation">Show all</Link>
        </p>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState icon={Scale} title="No reconciliations yet" description="Start with your latest bank statement: its date and closing balance." action={start} />
      ) : (
        <div className="relative bg-card overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Statement date</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden md:table-cell">Completed by</TableHead>
                <TableHead className="hidden sm:table-cell text-right">Items</TableHead>
                <TableHead className="text-right">Statement balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell><Link className="font-medium hover:underline" href={`/bank/reconciliation/${r.id}`}>{f.date(r.statementDate)}</Link></TableCell>
                  <TableCell>{r.bankAccount.name}</TableCell>
                  <TableCell><StatusBadge status={r.status} /></TableCell>
                  <TableCell className="text-muted-foreground hidden md:table-cell">{r.completedBy ? `${r.completedBy.name}, ${f.date(r.completedAt)}` : "—"}</TableCell>
                  <TableCell className="tabular hidden text-right sm:table-cell">{r._count.transactions}</TableCell>
                  <TableCell className="tabular text-right">{f.amount(r.statementBalance)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}
