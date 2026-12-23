import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Ban } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { DetailList, Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { voidTransfer } from "@/server/actions/bank";
import { getTransfer } from "@/server/services/bank/transfers";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Transfer" };

export default async function TransferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("bank", "view");
  const t = await getTransfer(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  const f = formatters(ctx);
  const canSeeLedger = can(ctx.permissions, "accounts", "view");
  return (
    <PageShell>
      <PageHeader
        title={t.number}
        description={`${t.fromBankAccount.name} to ${t.toBankAccount.name} on ${f.date(t.date)}`}
        actions={
          !t.voidedAt && can(ctx.permissions, "bank", "delete") ? (
            <ConfirmAction
              label="Void"
              title={`Void ${t.number}?`}
              description="A reversing journal entry puts the money back in the source account. The transfer stays on record as void."
              confirmLabel="Void transfer"
              action={voidTransfer}
              input={{ id: t.id }}
              requireReason
              successMessage="Transfer voided."
              destructive
              icon={<Ban className="size-4" />}
            />
          ) : null
        }
      />
      <div>
        <StatusBadge status={t.voidedAt ? "VOID" : "POSTED"} label={t.voidedAt ? "Void" : "Posted"} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="Arrived" value={f.money(t.amount)} hint={t.toBankAccount.name} />
        <Stat label="Bank charges" value={f.money(t.fee)} />
        <Stat label="Left the source" value={f.money(D(t.amount).plus(D(t.fee)))} hint={t.fromBankAccount.name} />
      </div>
      <Panel title="Details">
        <DetailList
          columns={3}
          items={[
            { label: "From", value: <Link className="hover:underline" href={`/bank/accounts/${t.fromBankAccount.id}`}>{t.fromBankAccount.name}</Link> },
            { label: "To", value: <Link className="hover:underline" href={`/bank/accounts/${t.toBankAccount.id}`}>{t.toBankAccount.name}</Link> },
            { label: "Reference", value: t.reference ?? "—" },
            {
              label: "Journal",
              value: t.journalEntry ? (
                <span className="space-x-2">
                  {canSeeLedger ? <Link className="hover:underline" href={`/accounts/journals/${t.journalEntry.id}`}>{t.journalEntry.entryNo}</Link> : t.journalEntry.entryNo}
                  {t.journalEntry.reversedBy ? <span className="text-muted-foreground">reversed by {t.journalEntry.reversedBy.entryNo}</span> : null}
                </span>
              ) : "—",
            },
            { label: "Note", value: t.note ?? "—" },
          ]}
        />
      </Panel>
    </PageShell>
  );
}
