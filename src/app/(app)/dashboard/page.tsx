import type { Metadata } from "next";
import Link from "next/link";
import { LayoutDashboard } from "lucide-react";

import { Stat } from "@/components/common/display";
import { type AgingRow, AgingCard } from "@/components/dashboard/aging-card";
import type { IncomeExpenseRow } from "@/components/dashboard/income-expense-chart";
import { IncomeExpenseChart } from "@/components/dashboard/income-expense-chart-lazy";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { todayIn } from "@/lib/dashboard";
import { type Formatters, formatters } from "@/lib/format";
import { D, type Decimal, toNumber } from "@/lib/money";
import { can } from "@/lib/permissions";
import { type AgingSummary, dashboardData } from "@/server/services/dashboard";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Dashboard" };

function agingRows(a: AgingSummary, f: Formatters): AgingRow[] {
  const largest = a.buckets.reduce<Decimal>((m, b) => (b.amount.greaterThan(m) ? b.amount : m), D(0));
  return a.buckets.map((b) => ({
    label: b.label,
    amount: f.amount(b.amount),
    share: largest.isZero() || !b.amount.greaterThan(0) ? 0 : toNumber(b.amount.dividedBy(largest).times(100).toDecimalPlaces(1)),
  }));
}

function overdueLine(a: AgingSummary, f: Formatters, noun: string): string | null {
  if (a.overdueCount === 0) return null;
  return `${a.overdueCount} overdue ${noun}${a.overdueCount === 1 ? "" : "s"} · ${f.money(a.overdueAmount)}`;
}

export default async function DashboardPage() {
  const ctx = await requirePagePermission("dashboard", "view");
  const f = formatters(ctx);
  const sections = {
    cash: can(ctx.permissions, "bank", "view"),
    receivables: can(ctx.permissions, "customers", "view"),
    payables: can(ctx.permissions, "suppliers", "view"),
    profit: can(ctx.permissions, "reports", "view"),
  };
  const asAt = todayIn(ctx.timezone);
  const data = await dashboardData(ctx, asAt, sections);
  const { cash, profit, receivables, payables } = data;

  const header = (
    <PageHeader
      title="Dashboard"
      description={`${ctx.organizationName} at a glance, as at ${f.date(asAt)}. Every figure is read from the ledger; profit covers the fiscal year from ${f.date(data.fiscalYearFrom)}.`}
    />
  );

  if (!cash && !profit && !receivables && !payables) {
    return (
      <PageShell>
        {header}
        <EmptyState
          icon={LayoutDashboard}
          title="Nothing on the dashboard for your role"
          description="The dashboard shows cash, receivables, payables and profit. Your role cannot view any of those areas; ask an owner or admin if you need them."
        />
      </PageShell>
    );
  }

  const chartRows: IncomeExpenseRow[] =
    profit?.months.map((m) => {
      const net = m.income.minus(m.expense);
      return {
        key: m.key,
        label: m.label,
        short: m.short,
        income: toNumber(m.income),
        expense: toNumber(m.expense),
        incomeText: f.money(m.income),
        expenseText: f.money(m.expense),
        netText: f.money(net),
        netNegative: net.isNegative() && !net.isZero(),
      };
    }) ?? [];
  const hasActivity = profit?.months.some((m) => !m.income.isZero() || !m.expense.isZero()) ?? false;

  return (
    <PageShell>
      {header}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {profit ? (
          <>
            <Stat label="Income this fiscal year" value={f.money(profit.income)} hint="Sales and other income" />
            <Stat label="Expenses this fiscal year" value={f.money(profit.expense)} hint="Cost of sales, operating and payroll" />
            <Stat
              label={profit.net.isNegative() ? "Net loss this fiscal year" : "Net profit this fiscal year"}
              value={f.money(profit.net.abs())}
              tone={profit.net.isNegative() && !profit.net.isZero() ? "danger" : profit.net.isZero() ? "default" : "success"}
              hint="Income less expenses"
            />
          </>
        ) : null}
        {cash ? <Stat label="Cash and bank" value={f.money(cash.total)} hint={`Across ${cash.accounts.length} account${cash.accounts.length === 1 ? "" : "s"}`} /> : null}
        {receivables ? <Stat label="Receivables" value={f.money(receivables.total)} hint={`${receivables.openCount} open invoice${receivables.openCount === 1 ? "" : "s"}`} /> : null}
        {payables ? <Stat label="Payables" value={f.money(payables.total)} hint={`${payables.openCount} open bill${payables.openCount === 1 ? "" : "s"}`} /> : null}
      </div>

      {profit ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Income and expenses</CardTitle>
            <CardDescription>The last 12 months, by the month each entry was posted.</CardDescription>
          </CardHeader>
          <CardContent>
            {hasActivity ? (
              <IncomeExpenseChart rows={chartRows} />
            ) : (
              <EmptyState
                title="No income or expenses posted yet"
                description="Approve an invoice or record an expense and it shows up here by month."
                action={can(ctx.permissions, "sales", "create") ? (
                  <Link href="/sales/invoice/new" className="text-primary text-sm font-medium hover:underline">
                    Create an invoice
                  </Link>
                ) : undefined}
              />
            )}
          </CardContent>
        </Card>
      ) : null}

      {receivables || payables ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {receivables ? (
            <AgingCard
              title="Receivables aging"
              description="What customers owe, by days past due."
              total={f.money(receivables.total)}
              rows={agingRows(receivables, f)}
              unallocated={receivables.unallocated.isZero() ? null : f.money(receivables.unallocated)}
              overdue={overdueLine(receivables, f, "invoice")}
              href="/customers"
              linkLabel="View customers"
            />
          ) : null}
          {payables ? (
            <AgingCard
              title="Payables aging"
              description="What you owe suppliers, by days past due."
              total={f.money(payables.total)}
              rows={agingRows(payables, f)}
              unallocated={payables.unallocated.isZero() ? null : f.money(payables.unallocated)}
              overdue={overdueLine(payables, f, "bill")}
              href="/suppliers"
              linkLabel="View suppliers"
            />
          ) : null}
        </div>
      ) : null}

      {cash || receivables ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {cash ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Cash and bank accounts</CardTitle>
                <CardDescription>Ledger balance of each cash and bank account.</CardDescription>
              </CardHeader>
              <CardContent>
                {cash.accounts.length === 0 ? (
                  <p className="text-muted-foreground text-sm">No cash or bank accounts in the chart of accounts.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {cash.accounts.map((a) => (
                      <li key={a.id} className="flex items-center justify-between gap-4 py-2.5">
                        {can(ctx.permissions, "accounts", "view") ? (
                          <Link href={`/accounts/${a.id}`} className="truncate hover:underline">{a.name}</Link>
                        ) : (
                          <span className="truncate">{a.name}</span>
                        )}
                        <span className={a.balance.isNegative() && !a.balance.isZero() ? "tabular text-destructive font-medium" : "tabular font-medium"}>
                          {f.money(a.balance)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : null}
          {receivables ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Top customers by balance</CardTitle>
                <CardDescription>The five customers who owe the most.</CardDescription>
              </CardHeader>
              <CardContent>
                {receivables.top.length === 0 ? (
                  <p className="text-muted-foreground text-sm">No customer owes anything right now.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {receivables.top.map((c) => (
                      <li key={c.id} className="flex items-center justify-between gap-4 py-2.5">
                        <Link href={`/customers/${c.id}`} className="truncate hover:underline">{c.name}</Link>
                        <span className="tabular font-medium">{f.money(c.balance)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}
    </PageShell>
  );
}
