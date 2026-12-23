import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { DetailList, Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { SOURCE_LABELS, sourceHref } from "@/lib/source-links";
import { deleteJob, setJobStatus } from "@/server/actions/jobs";
import { fullName } from "@/server/services/payroll/employees";
import { getJob, jobProfitability } from "@/server/services/jobs/jobs";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Job" };

export default async function JobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ account?: string }> }) {
  const { id } = await params;
  const { account } = await searchParams;
  const ctx = await requirePagePermission("jobs", "view");
  const job = await getJob(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  const pl = await jobProfitability(ctx, id, account);
  const f = formatters(ctx);
  const canEdit = can(ctx.permissions, "jobs", "edit");
  const live = job.status !== "COMPLETED" && job.status !== "CANCELLED";
  const income = pl.accounts.filter((a) => a.type === "INCOME");
  const expense = pl.accounts.filter((a) => a.type === "EXPENSE");
  const picked = pl.accounts.find((a) => a.id === account);
  const left = job.budget.minus(pl.cost);
  // Pay is shown per person on these lines; only payroll users may see that.
  const seesPay = can(ctx.permissions, "payroll", "view");

  return (
    <PageShell>
      <PageHeader
        title={job.name}
        description={`Job ${job.code}${job.party ? ` for ${job.party.name}` : ""}`}
        actions={
          canEdit ? (
            <>
              {live ? (
                <ConfirmAction label="Mark completed" title={`Complete ${job.code}?`} description="Late costs can still be charged to it." action={setJobStatus} input={{ id: job.id, status: "COMPLETED" }} successMessage="Job completed." />
              ) : (
                <ConfirmAction label="Reopen" title={`Reopen ${job.code}?`} description="Moves the job back to in progress." action={setJobStatus} input={{ id: job.id, status: "IN_PROGRESS" }} successMessage="Job reopened." />
              )}
              <Button asChild variant="outline"><Link href={`/jobs/${job.id}/edit`}><Pencil className="size-4" aria-hidden="true" />Edit</Link></Button>
              {can(ctx.permissions, "jobs", "delete") ? (
                <ConfirmAction label="Delete" title={`Delete ${job.code}?`} description="Only a job with nothing charged to it can be deleted. Cancel it otherwise." action={deleteJob} input={{ id: job.id }} redirectTo="/jobs" successMessage="Job deleted." destructive icon={<Trash2 className="size-4" />} />
              ) : null}
            </>
          ) : null
        }
      />
      <div><StatusBadge status={job.status} /></div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Revenue" value={f.money(pl.revenue)} />
        <Stat label="Cost" value={f.money(pl.cost)} hint={job.budget.isZero() ? undefined : `${f.money(left.abs())} ${left.isNegative() ? "over" : "left of"} the ${f.money(job.budget)} budget`} tone={!job.budget.isZero() && left.isNegative() ? "danger" : "default"} />
        <Stat label="Profit" value={f.money(pl.profit)} tone={pl.profit.isNegative() ? "danger" : "default"} />
        <Stat label="Margin" value={pl.margin ? `${pl.margin.toString()}%` : "—"} hint={pl.margin ? undefined : "No revenue yet"} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Profit by account" bodyClassName="p-0">
          <Table>
            <TableBody>
              {([["Revenue", income], ["Cost", expense]] as const).map(([label, rows]) => (
                <FragmentRows key={label} label={label} rows={rows} jobId={job.id} amount={(v) => f.signed(v)} />
              ))}
            </TableBody>
            <TableFooter>
              <TableRow><TableCell className="font-semibold">Profit</TableCell><TableCell className="tabular text-right font-semibold">{f.signed(pl.profit)}</TableCell></TableRow>
            </TableFooter>
          </Table>
        </Panel>
        <Panel title="Details">
          <DetailList
            items={[
              { label: "Customer", value: job.party ? <Link className="hover:underline" href={`/customers/${job.party.id}`}>{job.party.name}</Link> : "—" },
              { label: "Cost budget", value: job.budget.isZero() ? "—" : f.money(job.budget) },
              { label: "Start", value: job.startDate ? f.date(job.startDate) : "—" },
              { label: "End", value: job.endDate ? f.date(job.endDate) : "—" },
              { label: "Description", value: <span className="whitespace-pre-line">{job.description ?? "—"}</span>, className: "sm:col-span-2" },
            ]}
          />
        </Panel>
      </div>
      <Panel title={picked ? `Transactions: ${picked.code} ${picked.name}` : "Transactions"} actions={picked ? <Button asChild variant="ghost" size="sm"><Link href={`/jobs/${job.id}`}>Show all</Link></Button> : null} bodyClassName="p-0">
        <div className="relative overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Date</TableHead><TableHead>Source</TableHead><TableHead>Description</TableHead><TableHead>Account</TableHead><TableHead className="text-right">Revenue</TableHead><TableHead className="text-right">Cost</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {pl.lines.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="text-muted-foreground py-8 text-center">Nothing is charged to this job yet. Choose it on an invoice, bill, expense or payslip.</TableCell></TableRow>
              ) : (
                pl.lines.map((l) => {
                  const net = l.credit.minus(l.debit);
                  const isIncome = l.ledgerAccount.type === "INCOME";
                  return (
                    <TableRow key={l.id}>
                      <TableCell className="whitespace-nowrap">{f.date(l.date)}</TableCell>
                      <TableCell><Link className="font-medium hover:underline" href={sourceHref(l.journalEntry, l.party)}>{SOURCE_LABELS[l.journalEntry.source] ?? l.journalEntry.source}</Link></TableCell>
                      <TableCell className="max-w-xs truncate">{[l.party?.name, l.employee && seesPay ? fullName(l.employee) : null, l.description ?? l.journalEntry.memo].filter(Boolean).join(" · ")}</TableCell>
                      <TableCell>{l.ledgerAccount.code} {l.ledgerAccount.name}</TableCell>
                      <TableCell className="tabular text-right">{isIncome ? f.signed(net) : ""}</TableCell>
                      <TableCell className="tabular text-right">{isIncome ? "" : f.signed(net.negated())}</TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
        {pl.lines.length === 500 ? <p className="text-muted-foreground border-t px-5 py-3 text-sm">Showing the latest 500 lines. Pick an account above to narrow them.</p> : null}
      </Panel>
    </PageShell>
  );
}

function FragmentRows({ label, rows, jobId, amount }: { label: string; rows: { id: string; code: string; name: string; amount: { toString(): string } }[]; jobId: string; amount: (v: { toString(): string }) => string }) {
  return (
    <>
      <TableRow className="bg-muted/40"><TableCell colSpan={2} className="text-muted-foreground font-medium">{label}</TableCell></TableRow>
      {rows.length === 0 ? (
        <TableRow><TableCell colSpan={2} className="text-muted-foreground">None yet</TableCell></TableRow>
      ) : (
        rows.map((a) => (
          <TableRow key={a.id}>
            <TableCell><Link className="hover:underline" href={`/jobs/${jobId}?account=${a.id}`}>{a.code} {a.name}</Link></TableCell>
            <TableCell className="tabular text-right">{amount(a.amount)}</TableCell>
          </TableRow>
        ))
      )}
    </>
  );
}
