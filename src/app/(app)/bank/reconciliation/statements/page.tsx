import type { Metadata } from "next";
import Link from "next/link";
import { FileSpreadsheet, Trash2, Wand2 } from "lucide-react";

import { ReconciliationTabs } from "@/components/bank/bank-tabs";
import { StatementImport } from "@/components/bank/statement-import";
import { StatementLineActions } from "@/components/bank/statement-line-actions";
import { ConfirmAction } from "@/components/common/confirm-action";
import { LinkTabs } from "@/components/common/link-tabs";
import { StatusBadge } from "@/components/common/status-badge";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { toIsoDate } from "@/lib/validations/common";
import { autoMatchStatement, clearUnmatchedStatementLines } from "@/server/actions/bank";
import { listBankAccounts } from "@/server/services/bank/accounts";
import { bankEntryAccountOptions, listStatementLines } from "@/server/services/bank/reconciliation";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Statement lines" };

export default async function StatementLinesPage({ searchParams }: { searchParams: Promise<{ account?: string; show?: string }> }) {
  const ctx = await requirePagePermission("bank", "view");
  const sp = await searchParams;
  const accounts = await listBankAccounts(ctx);
  const account = accounts.find((a) => a.id === sp.account) ?? accounts.find((a) => a.isDefault && a.kind === "BANK") ?? accounts.find((a) => a.kind === "BANK") ?? accounts[0];
  const show = sp.show === "unmatched" || sp.show === "matched" ? sp.show : "all";
  const f = formatters(ctx);
  const canEdit = can(ctx.permissions, "bank", "edit");
  const canCreate = can(ctx.permissions, "bank", "create");
  const [lines, entryAccounts] = account ? await Promise.all([listStatementLines(ctx, account.id, show), canCreate ? bankEntryAccountOptions(ctx) : Promise.resolve([])]) : [[], []];
  const href = (q: Record<string, string>) => `/bank/reconciliation/statements?${new URLSearchParams({ ...(account ? { account: account.id } : {}), ...q }).toString()}`;

  return (
    <PageShell>
      <PageHeader
        title="Statement lines"
        description="Import the bank's CSV, then match each line to what is in the books. Matching ticks the transaction in the reconciliation in progress."
        actions={
          account && canCreate ? (
            <>
              {canEdit ? <ConfirmAction label="Auto-match" title="Match automatically?" description="Each unmatched line is matched to the one unreconciled transaction with the same amount within five days. Ambiguous lines are left for you." action={autoMatchStatement} input={{ bankAccountId: account.id }} successMessage="Auto-match finished." icon={<Wand2 className="size-4" />} /> : null}
              <StatementImport bankAccountId={account.id} accountName={account.name} currency={account.currency} decimals={ctx.decimalPlaces} dateFormat={ctx.dateFormat} />
            </>
          ) : null
        }
      />
      <ReconciliationTabs active="statements" />
      {!account ? (
        <EmptyState icon={FileSpreadsheet} title="No bank accounts" action={<Button asChild><Link href="/bank/accounts">Bank and cash accounts</Link></Button>} />
      ) : (
        <>
          <form action="/bank/reconciliation/statements" className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-xs">
              <span className="text-muted-foreground">Account</span>
              <select name="account" defaultValue={account.id} className="border-input bg-background h-9 rounded-md border px-2 text-sm">
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <input type="hidden" name="show" value={show} />
            <Button type="submit" variant="secondary">Show</Button>
          </form>
          <LinkTabs
            label="Match status"
            items={[
              { href: href({}), label: "All", active: show === "all" },
              { href: href({ show: "unmatched" }), label: "Unmatched", active: show === "unmatched" },
              { href: href({ show: "matched" }), label: "Matched", active: show === "matched" },
            ]}
          />
          {lines.length === 0 ? (
            <EmptyState icon={FileSpreadsheet} title={show === "all" ? "No statement lines" : `No ${show} lines`} description={show === "all" ? `Import a CSV statement for ${account.name} to match it against the books.` : undefined} />
          ) : (
            <div className="relative bg-card overflow-x-auto rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="hidden md:table-cell">In the books</TableHead>
                    {canEdit ? <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="whitespace-nowrap">{f.date(l.date)}</TableCell>
                      <TableCell>
                        <div className="max-w-sm truncate">{l.description}</div>
                        {l.reference ? <div className="text-muted-foreground text-xs">{l.reference}</div> : null}
                      </TableCell>
                      <TableCell className={`tabular text-right ${D(l.amount).isPositive() ? "text-success" : ""}`}>{f.amount(l.amount)}</TableCell>
                      <TableCell className="hidden md:table-cell">
                        {l.match ? (
                          <span className="text-sm">
                            <StatusBadge status={l.match.clearedDate ? "CLEARED" : "POSTED"} label={l.match.clearedDate ? "Reconciled" : "Matched"} /> <span className="text-muted-foreground">{l.match.reference} · {f.date(l.match.date)}</span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-xs">{l.candidates.length ? `${l.candidates.length} possible` : "No transaction with this amount"}</span>
                        )}
                      </TableCell>
                      {canEdit ? (
                        <TableCell className="text-right">
                          {l.match?.clearedDate ? null : (
                            <StatementLineActions
                              line={{ id: l.id, date: toIsoDate(l.date), amount: D(l.amount).toString(), description: l.description, matched: Boolean(l.matchedId) }}
                              candidates={l.candidates.map((c) => ({ value: c.id, label: `${f.date(c.date)} · ${c.reference ?? ""} · ${(c.description ?? "").slice(0, 30)}` }))}
                              bankAccountId={account.id}
                              entryAccounts={entryAccounts}
                              canCreate={canCreate}
                            />
                          )}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {can(ctx.permissions, "bank", "delete") && lines.some((l) => !l.matchedId) ? (
            <div>
              <ConfirmAction label="Remove unmatched lines" title="Remove unmatched statement lines?" description={`Every imported line for ${account.name} that is not matched is deleted. Matched lines stay. Nothing posted changes.`} action={clearUnmatchedStatementLines} input={{ bankAccountId: account.id }} successMessage="Unmatched lines removed." variant="ghost" size="sm" destructive icon={<Trash2 className="size-4" />} />
            </div>
          ) : null}
        </>
      )}
    </PageShell>
  );
}
