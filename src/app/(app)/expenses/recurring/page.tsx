import type { Metadata } from "next";

import { StatusBadge } from "@/components/common/status-badge";
import { ExpenseTabs } from "@/components/expenses/expense-tabs";
import { RecurringDialog, RecurringRowActions, RunDueButton } from "@/components/expenses/recurring";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { todayIn } from "@/lib/dashboard";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { toIsoDate } from "@/lib/validations/common";
import { FREQUENCY_LABELS } from "@/lib/validations/expenses";
import { expenseFormOptions, listRecurringExpenses } from "@/server/services/expenses";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Recurring expenses" };

export default async function RecurringExpensesPage() {
  const ctx = await requirePagePermission("expense", "view");
  const [rows, options] = await Promise.all([listRecurringExpenses(ctx), expenseFormOptions(ctx)]);
  const f = formatters(ctx);
  const today = todayIn(ctx.timezone);
  const todayIso = toIsoDate(today);
  const canCreate = can(ctx.permissions, "expense", "create");
  const canEdit = can(ctx.permissions, "expense", "edit");
  const canDelete = can(ctx.permissions, "expense", "delete");
  const due = rows.filter((r) => r.isActive && r.nextRunDate <= today && (!r.endDate || r.nextRunDate <= r.endDate));
  const dialogOptions = { banks: options.banks, accounts: options.accounts, taxRates: options.taxRates, jobs: options.jobs };

  return (
    <PageShell>
      <PageHeader
        title="Recurring expenses"
        description="Fixed costs on a schedule. Post due expenses records every run that has fallen due, back-dated to its due date."
        actions={
          canCreate ? (
            <>
              <RunDueButton dueCount={due.length} />
              <RecurringDialog options={dialogOptions} today={todayIso} />
            </>
          ) : null
        }
      />
      <ExpenseTabs active="recurring" />
      {rows.length === 0 ? (
        <EmptyState title="No recurring expenses" description="Set up rent, salaries of contractors, subscriptions or utilities once, then post them as they fall due." />
      ) : (
        <div className="relative overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Repeats</TableHead>
                <TableHead>Expense account</TableHead>
                <TableHead>Paid from</TableHead>
                <TableHead>Next due</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const isDue = due.some((d) => d.id === r.id);
                return (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.name}<span className="text-muted-foreground block text-xs">{r._count.expenses} posted</span></TableCell>
                    <TableCell>{FREQUENCY_LABELS[r.frequency]}</TableCell>
                    <TableCell>{r.expenseAccount.code} {r.expenseAccount.name}</TableCell>
                    <TableCell>{r.bankAccount.name}</TableCell>
                    <TableCell>{r.isActive ? f.date(r.nextRunDate) : "—"}{r.endDate ? <span className="text-muted-foreground block text-xs">until {f.date(r.endDate)}</span> : null}</TableCell>
                    <TableCell>
                      {!r.isActive ? <StatusBadge status="INACTIVE" label="Paused" /> : isDue ? <StatusBadge status="OVERDUE" label="Due" /> : <StatusBadge status="ACTIVE" label="Active" />}
                    </TableCell>
                    <TableCell className="tabular text-right">{f.amount(r.amount)}{r.taxRate ? <span className="text-muted-foreground block text-xs">+ {r.taxRate.name}</span> : null}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {canCreate ? (
                          <RecurringDialog
                            options={dialogOptions}
                            today={todayIso}
                            initial={{
                              id: r.id,
                              name: r.name,
                              frequency: r.frequency,
                              startDate: toIsoDate(r.startDate),
                              endDate: toIsoDate(r.endDate),
                              bankAccountId: r.bankAccountId,
                              expenseAccountId: r.expenseAccountId,
                              amount: D(r.amount).toString(),
                              taxRateId: r.taxRateId ?? "",
                              jobId: r.jobId ?? "",
                              description: r.description ?? "",
                            }}
                          />
                        ) : null}
                        <RecurringRowActions id={r.id} name={r.name} isActive={r.isActive} canEdit={canEdit} canDelete={canDelete} />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}
