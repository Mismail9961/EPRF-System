import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { ExpenseTabs } from "@/components/expenses/expense-tabs";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { EXPENSE_SORTS, expenseFormOptions, listExpenses } from "@/server/services/expenses";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Expenses" };

const columns: DataColumn[] = [
  { key: "date", header: "Date", sortKey: "date", mobile: "subtitle" },
  { key: "number", header: "Number", sortKey: "number", mobile: "title" },
  { key: "account", header: "Expense account", mobile: "field" },
  { key: "description", header: "Description", mobile: "hidden", className: "max-w-xs truncate" },
  { key: "paidFrom", header: "Paid from", mobile: "hidden" },
  { key: "status", header: "Status", mobile: "field" },
  { key: "total", header: "Total", sortKey: "total", align: "right", mobile: "field" },
];

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("expense", "view");
  const p = parseListParams(await searchParams, { sorts: EXPENSE_SORTS, defaultSort: "date", extra: ["account"] });
  const [{ rows, total, sum }, options] = await Promise.all([listExpenses(ctx, p), expenseFormOptions(ctx)]);
  const f = formatters(ctx);
  const canCreate = can(ctx.permissions, "expense", "create");

  return (
    <PageShell>
      <PageHeader
        title="Expenses"
        description="Spending paid straight from a bank or cash account. Each one posts Dr expense, Dr input tax, Cr bank."
        actions={canCreate ? <Button asChild><Link href="/expenses/new"><Plus className="size-4" aria-hidden="true" />New expense</Link></Button> : null}
      />
      <ExpenseTabs active="expenses" />
      <p className="text-muted-foreground text-sm">
        Posted total for this view: <span className="text-foreground tabular font-medium">{f.money(sum)}</span>
      </p>
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search number, reference or description"
        exportEntity="expenses"
        filters={[
          { kind: "select", param: "status", label: "Status", options: [{ value: "POSTED", label: "Posted" }, { value: "VOID", label: "Void" }] },
          { kind: "select", param: "account", label: "Account", options: options.accounts },
          { kind: "select", param: "party", label: "Supplier", options: options.suppliers },
          { kind: "dateRange" },
        ]}
        rows={rows.map((r) => ({
          id: r.id,
          href: `/expenses/${r.id}`,
          cells: {
            date: f.date(r.date),
            number: <span className="font-medium">{r.number}</span>,
            account: `${r.expenseAccount.code} ${r.expenseAccount.name}`,
            description: r.description ?? r.party?.name ?? "—",
            paidFrom: r.bankAccount.name,
            status: <StatusBadge status={r.status} label={r.status === "VOID" ? "Void" : "Posted"} />,
            total: <span className="tabular">{f.amount(r.total)}</span>,
          },
        }))}
        empty={<span>No expenses yet.{canCreate ? <> <Link className="underline" href="/expenses/new">Record the first one</Link></> : null}</span>}
      />
    </PageShell>
  );
}
