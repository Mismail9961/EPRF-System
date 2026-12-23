import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Ban, Paperclip } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { DetailList, Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { JobLink } from "@/components/jobs/job-link";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { voidExpense } from "@/server/actions/expenses";
import { getExpense } from "@/server/services/expenses";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Expense" };

export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("expense", "view");
  const e = await getExpense(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  const f = formatters(ctx);
  const canSeeLedger = can(ctx.permissions, "accounts", "view");

  return (
    <PageShell>
      <PageHeader
        title={e.number}
        description={e.description ?? `Expense paid from ${e.bankAccount.name}`}
        actions={
          e.status === "POSTED" && can(ctx.permissions, "expense", "delete") ? (
            <ConfirmAction
              label="Void"
              title={`Void ${e.number}?`}
              description="A reversing journal entry cancels it out. The expense stays on record as void."
              confirmLabel="Void expense"
              action={voidExpense}
              input={{ id: e.id }}
              requireReason
              successMessage="Expense voided."
              destructive
              icon={<Ban className="size-4" />}
            />
          ) : null
        }
      />
      <div className="flex items-center gap-2">
        <StatusBadge status={e.status} label={e.status === "VOID" ? "Void" : "Posted"} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="Amount" value={f.money(e.amount)} />
        <Stat label="Tax" value={f.money(e.taxAmount)} hint={e.taxRate?.name} />
        <Stat label="Total paid" value={f.money(e.total)} />
      </div>
      <Panel title="Details">
        <DetailList
          columns={3}
          items={[
            { label: "Date", value: f.date(e.date) },
            { label: "Paid from", value: e.bankAccount.name },
            { label: "Expense account", value: canSeeLedger ? <Link className="hover:underline" href={`/accounts/${e.expenseAccount.id}`}>{e.expenseAccount.code} {e.expenseAccount.name}</Link> : `${e.expenseAccount.code} ${e.expenseAccount.name}` },
            { label: "Supplier", value: e.party ? <Link className="hover:underline" href={`/suppliers/${e.party.id}`}>{e.party.name}</Link> : "—" },
            ...(e.job ? [{ label: "Job", value: <JobLink job={e.job} ctx={ctx} /> }] : []),
            { label: "Reference", value: e.reference ?? "—" },
            { label: "Recurring", value: e.recurring ? <Link className="hover:underline" href="/expenses/recurring">{e.recurring.name}</Link> : "—" },
            {
              label: "Journal",
              value: e.journalEntry ? (
                <span className="space-x-2">
                  {canSeeLedger ? <Link className="hover:underline" href={`/accounts/journals/${e.journalEntry.id}`}>{e.journalEntry.entryNo}</Link> : e.journalEntry.entryNo}
                  {e.journalEntry.reversedBy ? <span className="text-muted-foreground">reversed by {e.journalEntry.reversedBy.entryNo}</span> : null}
                </span>
              ) : "—",
            },
            { label: "Tax rate", value: e.taxRate ? `${e.taxRate.name} (${D(e.taxRate.rate).toString()}%)` : "No tax" },
            { label: "Receipt", value: e.receiptUrl ? <a className="text-primary inline-flex items-center gap-1 underline" href={e.receiptUrl} target="_blank" rel="noreferrer"><Paperclip className="size-3.5" aria-hidden="true" />View</a> : "—" },
          ]}
        />
      </Panel>
    </PageShell>
  );
}
