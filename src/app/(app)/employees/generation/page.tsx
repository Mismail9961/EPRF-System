import type { Metadata } from "next";
import Link from "next/link";

import { Panel } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { GenerateRunForm } from "@/components/payroll/run-forms";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { runnablePeriods } from "@/server/services/payroll/periods";
import { RUN_SORTS, listRuns } from "@/server/services/payroll/runs";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Payroll generation" };

const columns: DataColumn[] = [
  { key: "period", header: "Period", sortKey: "period", mobile: "title" },
  { key: "dates", header: "Dates", mobile: "subtitle" },
  { key: "status", header: "Status", mobile: "field" },
  { key: "employees", header: "Employees", align: "right", mobile: "hidden" },
  { key: "gross", header: "Gross", align: "right", mobile: "hidden" },
  { key: "deductions", header: "Deductions", align: "right", mobile: "hidden" },
  { key: "net", header: "Net pay", sortKey: "net", align: "right", mobile: "field" },
];

export default async function GenerationPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("payroll", "view");
  const p = parseListParams(await searchParams, { sorts: RUN_SORTS, defaultSort: "period" });
  const canRun = can(ctx.permissions, "payroll", "create");
  const [{ rows, total }, periods] = await Promise.all([listRuns(ctx, p), canRun ? runnablePeriods(ctx) : Promise.resolve([])]);
  const f = formatters(ctx);
  return (
    <PageShell>
      <PageHeader title="Payroll generation" description="Calculate a period's payroll, check it, approve it, then post it to the ledger." />
      {canRun ? (
        <Panel title="Run payroll">
          {periods.length ? (
            <GenerateRunForm periods={periods} />
          ) : (
            <p className="text-muted-foreground text-sm">
              Every open period already has a run. <Link className="underline" href="/employees/periods">Add a period</Link> to run the next one.
            </p>
          )}
        </Panel>
      ) : null}
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search period"
        filters={[{ kind: "select", param: "status", label: "Status", options: ["DRAFT", "APPROVED", "POSTED", "PAID", "VOID"].map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase() })) }]}
        rows={rows.map((r) => ({
          id: r.id,
          href: `/employees/generation/${r.id}`,
          disableSelect: true,
          cells: {
            period: <span className="font-medium">{r.period.name}</span>,
            dates: `${f.date(r.period.startDate)} – ${f.date(r.period.endDate)}`,
            status: <StatusBadge status={r.status} />,
            employees: <span className="tabular">{r.employeeCount}</span>,
            gross: <span className="tabular">{f.amount(r.totalGross)}</span>,
            deductions: <span className="tabular">{f.amount(r.totalDeductions)}</span>,
            net: <span className="font-medium tabular">{f.amount(r.totalNet)}</span>,
          },
        }))}
        exportEntity="payroll-register"
        empty="No payroll has been run yet."
      />
    </PageShell>
  );
}
