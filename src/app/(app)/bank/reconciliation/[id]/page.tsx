import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, FileUp, Plus, RotateCcw, Trash2 } from "lucide-react";

import { ReconcileWorkspace } from "@/components/bank/reconcile-workspace";
import { BankEntryDialog } from "@/components/bank/reconciliation-dialogs";
import { ConfirmAction } from "@/components/common/confirm-action";
import { Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { toIsoDate } from "@/lib/validations/common";
import { completeReconciliation, discardReconciliation, reopenReconciliation } from "@/server/actions/bank";
import { bankEntryAccountOptions, getReconciliation } from "@/server/services/bank/reconciliation";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Reconcile" };

export default async function ReconcilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("bank", "view");
  const view = await getReconciliation(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  const { rec } = view;
  const f = formatters(ctx);
  const money = (v: Parameters<typeof f.money>[0]) => f.money(v, rec.bankAccount.currency);
  const open = rec.status === "IN_PROGRESS";
  const canEdit = can(ctx.permissions, "bank", "edit");
  const canApprove = can(ctx.permissions, "bank", "approve");
  const entryAccounts = open && can(ctx.permissions, "bank", "create") ? await bankEntryAccountOptions(ctx) : [];
  const matchedLines = view.statementLines.filter((l) => l.matchedId).length;

  return (
    <PageShell>
      <PageHeader
        title={`${rec.bankAccount.name} to ${f.date(rec.statementDate)}`}
        description={open ? "Tick every item that appears on the statement until the difference is zero." : `Completed by ${rec.completedBy?.name ?? "—"} on ${f.date(rec.completedAt)}.`}
        actions={
          <>
            {open && entryAccounts.length ? (
              <BankEntryDialog trigger={<Button variant="outline"><Plus className="size-4" aria-hidden="true" />Bank entry</Button>} bankAccountId={rec.bankAccountId} accounts={entryAccounts} defaults={{ date: toIsoDate(rec.statementDate) }} />
            ) : null}
            {open && canEdit ? <Button variant="outline" asChild><Link href={`/bank/reconciliation/statements?account=${rec.bankAccountId}`}><FileUp className="size-4" aria-hidden="true" />Statement lines</Link></Button> : null}
            {open && canEdit ? (
              <ConfirmAction label="Discard" title="Discard this reconciliation?" description="Your ticks are released. Nothing posted changes." action={discardReconciliation} input={{ id: rec.id }} redirectTo="/bank/reconciliation" successMessage="Reconciliation discarded." variant="ghost" icon={<Trash2 className="size-4" />} />
            ) : null}
            {open && canApprove ? (
              <ConfirmAction label="Complete" title="Complete the reconciliation?" description="Ticked transactions are marked cleared on the statement date. It must balance to zero." action={completeReconciliation} input={{ id: rec.id }} successMessage="Reconciled." variant="default" icon={<CheckCircle2 className="size-4" />} />
            ) : null}
            {!open && canApprove ? (
              <ConfirmAction label="Reopen" title="Reopen this reconciliation?" description="Its transactions become uncleared again until you complete it. Only the latest reconciliation of an account can be reopened." action={reopenReconciliation} input={{ id: rec.id }} successMessage="Reopened." icon={<RotateCcw className="size-4" />} />
            ) : null}
          </>
        }
      />
      <div className="flex items-center gap-2">
        <StatusBadge status={rec.status} />
        {view.statementLines.length ? <span className="text-muted-foreground text-sm">{matchedLines} of {view.statementLines.length} imported statement lines matched</span> : null}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="Statement balance" value={money(rec.statementBalance)} />
        <Stat label="Book balance on that date" value={money(view.book)} hint="From the ledger" />
        <Stat label="Difference" value={money(view.difference)} tone={view.difference.isZero() ? "success" : "danger"} />
      </div>
      <ReconcileWorkspace
        reconciliationId={rec.id}
        editable={open && canEdit}
        transactions={view.transactions.map((t) => ({ id: t.id, date: toIsoDate(t.date), description: t.description ?? "", reference: t.reference ?? "", amount: t.amount.toString(), ticked: t.reconciliationId === rec.id }))}
        opening={view.opening.toString()}
        statementBalance={rec.statementBalance.toString()}
        currency={rec.bankAccount.currency}
        decimals={ctx.decimalPlaces}
        dateFormat={ctx.dateFormat}
      />
    </PageShell>
  );
}
