import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { JOB_STATUSES, JOB_STATUS_LABELS } from "@/lib/validations/jobs";
import { JOB_SORTS, jobFormOptions, listJobs } from "@/server/services/jobs/jobs";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Job Center" };

const columns: DataColumn[] = [
  { key: "code", header: "Code", sortKey: "code", mobile: "subtitle" },
  { key: "name", header: "Job", sortKey: "name", mobile: "title" },
  { key: "customer", header: "Customer", mobile: "field" },
  { key: "status", header: "Status", mobile: "field" },
  { key: "start", header: "Start", sortKey: "startDate", mobile: "hidden" },
  { key: "revenue", header: "Revenue", align: "right", mobile: "hidden" },
  { key: "cost", header: "Cost", align: "right", mobile: "hidden" },
  { key: "profit", header: "Profit", align: "right", mobile: "field" },
  { key: "margin", header: "Margin", align: "right", mobile: "hidden" },
];

export default async function JobsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("jobs", "view");
  const p = parseListParams(await searchParams, { sorts: JOB_SORTS, defaultSort: "code" });
  const [{ rows, total }, options] = await Promise.all([listJobs(ctx, p), jobFormOptions(ctx)]);
  const f = formatters(ctx);
  const canCreate = can(ctx.permissions, "jobs", "create");
  return (
    <PageShell>
      <PageHeader
        title="Job Center"
        description="What each job has earned and cost so far, from the ledger."
        actions={canCreate ? <Button asChild><Link href="/jobs/new"><Plus className="size-4" aria-hidden="true" />New job</Link></Button> : null}
      />
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search code, job or customer"
        exportEntity="jobs"
        filters={[
          { kind: "select", param: "status", label: "Status", options: JOB_STATUSES.map((s) => ({ value: s, label: JOB_STATUS_LABELS[s] })) },
          { kind: "select", param: "party", label: "Customer", options: options.customers },
        ]}
        rows={rows.map((j) => ({
          id: j.id,
          href: `/jobs/${j.id}`,
          disableSelect: true,
          cells: {
            code: j.code,
            name: <span className="font-medium">{j.name}</span>,
            customer: j.party?.name ?? "—",
            status: <StatusBadge status={j.status} />,
            start: j.startDate ? f.date(j.startDate) : "—",
            revenue: <span className="tabular">{f.signed(j.revenue)}</span>,
            cost: <span className="tabular">{f.signed(j.cost)}</span>,
            profit: <span className={j.profit.isNegative() ? "tabular text-destructive font-medium" : "tabular font-medium"}>{f.signed(j.profit)}</span>,
            margin: <span className="tabular">{j.margin ? `${j.margin.toString()}%` : "—"}</span>,
          },
        }))}
        empty={<span>No jobs yet.{canCreate ? <> <Link className="underline" href="/jobs/new">Create the first one</Link></> : null}</span>}
      />
    </PageShell>
  );
}
