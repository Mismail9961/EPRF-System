import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";

import { AccountDialog } from "@/components/accounts/account-dialog";
import { SUBTYPE_LABELS, TYPE_LABELS } from "@/components/accounts/labels";
import { ConfirmAction } from "@/components/common/confirm-action";
import { DateRangeForm } from "@/components/common/date-range-form";
import { DetailList, Panel, Stat } from "@/components/common/display";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { SOURCE_LABELS, sourceHref } from "@/lib/source-links";
import { parseDate } from "@/lib/validations/common";
import { deleteAccount, setAccountActive } from "@/server/actions/accounts";
import { LEDGER_ROW_LIMIT, accountLedger, accountTree, getAccount, isDebitNature } from "@/server/services/accounts";
import { fiscalYearFor } from "@/server/services/settings";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Account" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export default async function AccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const ctx = await requirePagePermission("accounts", "view");
  const { id } = await params;
  const sp = await searchParams;

  const account = await getAccount(ctx, id).catch((e: unknown) => {
    if (isAppError(e) && e.status === 404) notFound();
    throw e;
  });
  const fy = await fiscalYearFor(ctx);
  const from = ISO.test(sp.from ?? "") ? sp.from! : iso(fy.startDate);
  const to = ISO.test(sp.to ?? "") ? sp.to! : iso(new Date());
  const [ledger, tree] = await Promise.all([
    accountLedger(ctx, id, { from: parseDate(from), to: parseDate(to) }),
    can(ctx.permissions, "accounts", "edit") ? accountTree(ctx) : Promise.resolve([]),
  ]);

  const f = formatters(ctx);
  const canEdit = can(ctx.permissions, "accounts", "edit");
  const canDelete = can(ctx.permissions, "accounts", "delete");
  const typeLocked = account.isSystem || account._count.journalLines > 0;
  const nature = isDebitNature(account.type) ? "Debit" : "Credit";

  return (
    <PageShell>
      <PageHeader
        title={`${account.code} ${account.name}`}
        description={`${TYPE_LABELS[account.type]} · ${SUBTYPE_LABELS[account.subType] ?? account.subType}`}
        actions={
          <>
            {canEdit ? (
              <AccountDialog
                parents={tree.filter((a) => a.isActive).map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type }))}
                typeLocked={typeLocked}
                account={{
                  id: account.id,
                  code: account.code,
                  name: account.name,
                  type: account.type,
                  subType: account.subType,
                  parentId: account.parentId ?? "",
                  description: account.description ?? "",
                }}
                trigger={<Button variant="outline"><Pencil className="size-4" aria-hidden="true" />Edit</Button>}
              />
            ) : null}
            {canEdit && !account.isSystem ? (
              <ConfirmAction
                label={account.isActive ? "Make inactive" : "Reactivate"}
                title={account.isActive ? `Make ${account.name} inactive?` : `Reactivate ${account.name}?`}
                description={account.isActive ? "It stays in reports but cannot be chosen on new transactions. An account with a balance cannot be made inactive." : "It can be chosen on transactions again."}
                action={setAccountActive}
                input={{ id: account.id, isActive: !account.isActive }}
                successMessage={account.isActive ? "Account made inactive." : "Account reactivated."}
              />
            ) : null}
            {canDelete && !account.isSystem && account._count.journalLines === 0 ? (
              <ConfirmAction
                label="Delete"
                destructive
                title={`Delete ${account.name}?`}
                description="Only an account with no postings and nothing referring to it can be deleted."
                action={deleteAccount}
                input={{ id: account.id }}
                redirectTo="/accounts"
                successMessage="Account deleted."
              />
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label={`Balance today (${nature.toLowerCase()} side)`} value={f.signed(account.balance)} />
        <Stat label="Total debits" value={f.amount(account.totalDebit)} />
        <Stat label="Total credits" value={f.amount(account.totalCredit)} />
      </div>

      <Panel title="Details">
        <DetailList
          columns={3}
          items={[
            { label: "Parent", value: account.parent ? <Link className="hover:underline" href={`/accounts/${account.parent.id}`}>{account.parent.code} {account.parent.name}</Link> : "Top level" },
            { label: "Sub-accounts", value: account.children.length ? account.children.map((c) => `${c.code} ${c.name}`).join(", ") : "None" },
            { label: "Status", value: <span className="inline-flex gap-2">{account.isActive ? "Active" : "Inactive"}{account.isSystem ? <Badge variant="secondary">System</Badge> : null}</span> },
            { label: "Description", value: account.description ?? "—", className: "sm:col-span-3" },
          ]}
        />
      </Panel>

      <Panel title="Transactions" actions={<DateRangeForm action={`/accounts/${id}`} from={from} to={to} />} bodyClassName="p-0">
        {ledger.truncated ? (
          <p className="border-b bg-amber-50 px-5 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            Showing the first {LEDGER_ROW_LIMIT.toLocaleString()} lines. Narrow the dates to see the rest; the closing balance below covers only the lines shown.
          </p>
        ) : null}
        <div className="relative overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Entry</TableHead>
                <TableHead className="hidden lg:table-cell">Source</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Debit</TableHead>
                <TableHead className="text-right">Credit</TableHead>
                <TableHead className="text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className="bg-muted/40">
                <TableCell>{f.date(from)}</TableCell>
                <TableCell colSpan={5} className="text-muted-foreground">Opening balance</TableCell>
                <TableCell className="tabular text-right font-medium">{f.signed(ledger.openingBalance)}</TableCell>
              </TableRow>
              {ledger.rows.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-muted-foreground py-8 text-center">No transactions in this period.</TableCell></TableRow>
              ) : (
                ledger.rows.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-nowrap">{f.date(l.date)}</TableCell>
                    <TableCell>
                      <Link href={sourceHref(l.journalEntry, l.party)} className="font-medium hover:underline">{l.journalEntry.entryNo}</Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden lg:table-cell">{SOURCE_LABELS[l.journalEntry.source] ?? l.journalEntry.source}</TableCell>
                    <TableCell className="max-w-xs truncate">{[l.party?.name, l.description ?? l.journalEntry.memo].filter(Boolean).join(" · ") || "—"}</TableCell>
                    <TableCell className="tabular text-right">{l.debit.isZero() ? "" : f.amount(l.debit)}</TableCell>
                    <TableCell className="tabular text-right">{l.credit.isZero() ? "" : f.amount(l.credit)}</TableCell>
                    <TableCell className="tabular text-right">{f.signed(l.running)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={6}>Closing balance at {f.date(to)}</TableCell>
                <TableCell className="tabular text-right">{f.signed(ledger.closingBalance)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      </Panel>
    </PageShell>
  );
}
