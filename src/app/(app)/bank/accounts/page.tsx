import type { Metadata } from "next";
import Link from "next/link";
import { Landmark, Pencil, Plus } from "lucide-react";

import { BankAccountDialog } from "@/components/bank/bank-account-dialog";
import { ConfirmAction } from "@/components/common/confirm-action";
import { Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { setBankAccountActive } from "@/server/actions/bank";
import { listBankAccounts } from "@/server/services/bank/accounts";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Bank & cash accounts" };

export default async function BankAccountsPage({ searchParams }: { searchParams: Promise<{ inactive?: string }> }) {
  const ctx = await requirePagePermission("bank", "view");
  const showInactive = (await searchParams).inactive === "1";
  const rows = await listBankAccounts(ctx, { includeInactive: showInactive });
  const f = formatters(ctx);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  const canCreate = can(ctx.permissions, "bank", "create");
  const canEdit = can(ctx.permissions, "bank", "edit");
  const base = rows.filter((r) => r.isActive && r.currency === ctx.baseCurrency);
  const cash = base.filter((r) => r.kind === "CASH").reduce((s, r) => s.plus(r.balance), D(0));
  const bank = base.filter((r) => r.kind === "BANK").reduce((s, r) => s.plus(r.balance), D(0));
  const newButton = <Button><Plus className="size-4" aria-hidden="true" />New account</Button>;

  return (
    <PageShell>
      <PageHeader
        title="Bank & cash accounts"
        description="Balances are read from the ledger, so they include every payment, expense, transfer and journal."
        actions={canCreate ? <BankAccountDialog trigger={newButton} baseCurrency={ctx.baseCurrency} today={today} /> : null}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="In the bank" value={f.money(bank)} hint={`${ctx.baseCurrency} accounts`} />
        <Stat label="Cash in hand" value={f.money(cash)} />
        <Stat label="Total" value={f.money(bank.plus(cash))} tone={bank.plus(cash).isNegative() ? "danger" : "default"} />
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={Landmark} title="No accounts" description="Add the bank accounts and cash boxes money moves through." />
      ) : (
        <div className="relative bg-card overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead className="hidden md:table-cell">Details</TableHead>
                <TableHead className="hidden sm:table-cell">Ledger</TableHead>
                <TableHead className="hidden sm:table-cell text-right">Unreconciled</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                {canEdit ? <TableHead className="w-0"><span className="sr-only">Actions</span></TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} className={r.isActive ? undefined : "opacity-60"}>
                  <TableCell>
                    <Link href={`/bank/accounts/${r.id}`} className="font-medium hover:underline">{r.name}</Link>
                    <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                      {r.kind === "CASH" ? "Cash" : "Bank"}
                      {r.currency !== ctx.baseCurrency ? <span>· {r.currency}</span> : null}
                      {r.isDefault ? <StatusBadge status="ACTIVE" label="Default" /> : null}
                      {r.isActive ? null : <StatusBadge status="INACTIVE" label="Inactive" />}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden text-sm md:table-cell">
                    {[r.bankName, r.accountNumber ? `A/c ${r.accountNumber}` : null, r.iban].filter(Boolean).join(" · ") || "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden text-sm sm:table-cell">{r.ledgerAccount.code}</TableCell>
                  <TableCell className="tabular hidden text-right sm:table-cell">{r.uncleared}</TableCell>
                  <TableCell className={`tabular text-right font-medium ${r.balance.isNegative() ? "text-destructive" : ""}`}>{f.money(r.balance, r.currency)}</TableCell>
                  {canEdit ? (
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <BankAccountDialog
                          trigger={<Button variant="ghost" size="icon-sm" aria-label={`Edit ${r.name}`}><Pencil className="size-4" /></Button>}
                          account={{ id: r.id, name: r.name, kind: r.kind, bankName: r.bankName ?? "", accountNumber: r.accountNumber ?? "", iban: r.iban ?? "", branch: r.branch ?? "", currency: r.currency, isDefault: r.isDefault }}
                          baseCurrency={ctx.baseCurrency}
                          today={today}
                        />
                        <ConfirmAction
                          label={r.isActive ? "Deactivate" : "Reactivate"}
                          title={`${r.isActive ? "Deactivate" : "Reactivate"} ${r.name}?`}
                          description={r.isActive ? "It disappears from payment and expense forms. Its history stays. An account with a balance cannot be deactivated." : "It becomes available on forms again."}
                          action={setBankAccountActive}
                          input={{ id: r.id, isActive: !r.isActive }}
                          successMessage={r.isActive ? "Account deactivated." : "Account reactivated."}
                          variant="ghost"
                          size="sm"
                        />
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-sm">
        <Link className="text-muted-foreground hover:text-foreground underline" href={showInactive ? "/bank/accounts" : "/bank/accounts?inactive=1"}>
          {showInactive ? "Hide inactive accounts" : "Show inactive accounts"}
        </Link>
      </p>
    </PageShell>
  );
}
