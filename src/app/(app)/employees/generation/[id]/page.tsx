import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Ban, BookCheck, CheckCircle2, Plus, RefreshCw, Trash2, Undo2, UserMinus, Wallet } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { JobLink } from "@/components/jobs/job-link";
import { OneOffDialog, PayslipJobSelect } from "@/components/payroll/run-forms";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { approveRun, discardRun, postRun, recalculateRun, removeFromRun, removeOneOff, reopenRun, voidRun } from "@/server/actions/payroll";
import { jobOptions } from "@/server/services/jobs/options";
import { fullName } from "@/server/services/payroll/employees";
import { getRun } from "@/server/services/payroll/runs";
import { assignableComponents } from "@/server/services/payroll/setup";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Payroll run" };

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("payroll", "view");
  const run = await getRun(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  const f = formatters(ctx);
  const draft = run.status === "DRAFT";
  const canRun = can(ctx.permissions, "payroll", "create");
  const canApprove = can(ctx.permissions, "payroll", "approve");
  const canDelete = can(ctx.permissions, "payroll", "delete");
  const components = draft && canRun ? (await assignableComponents(ctx)).sort((a, b) => Number(a.isRecurring) - Number(b.isRecurring)).map((c) => ({ value: c.value, label: `${c.label} (${c.kind === "ADDITION" ? "addition" : "deduction"})` })) : [];
  const jobs = draft && canRun ? await jobOptions(ctx) : [];
  const employees = run.payslips.map((p) => ({ value: p.employeeId, label: fullName(p.employee), hint: p.employee.code }));

  // Payroll register summary: every line across the run, by name.
  const summary = new Map<string, { kind: string; total: ReturnType<typeof D> }>();
  for (const p of run.payslips) for (const l of p.lines) {
    const key = l.role === "COMPONENT" || l.role === "BASIC" ? l.name : l.role === "ABSENCE" ? "Unpaid days" : l.role === "OVERTIME" ? "Overtime" : l.name;
    const cur = summary.get(key) ?? { kind: l.kind, total: D(0) };
    summary.set(key, { kind: cur.kind, total: cur.total.plus(l.amount) });
  }
  const unpaid = run.payslips.filter((p) => p.status !== "PAID").length;

  return (
    <PageShell>
      <PageHeader
        title={`Payroll: ${run.period.name}`}
        description={`${f.date(run.period.startDate)} – ${f.date(run.period.endDate)}, paid ${f.date(run.period.payDate)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {draft && canRun ? (
              <>
                <OneOffDialog runId={run.id} employees={employees} components={components} trigger={<Button variant="outline"><Plus className="size-4" aria-hidden="true" />One-off item</Button>} />
                <ConfirmAction label="Recalculate" title="Recalculate every payslip?" description="Picks up changes to employees, pay, attendance and loans since the run was calculated. New joiners are added; leavers drop out." action={recalculateRun} input={{ id: run.id }} variant="outline" icon={<RefreshCw className="size-4" />} successMessage="Recalculated." />
              </>
            ) : null}
            {draft && canApprove ? <ConfirmAction label="Approve" title="Approve this payroll?" description="Locks the payslips and the period's attendance. It can be sent back to draft until it is posted." action={approveRun} input={{ id: run.id }} variant="default" icon={<CheckCircle2 className="size-4" />} successMessage="Payroll approved." /> : null}
            {run.status === "APPROVED" && canApprove ? (
              <>
                <ConfirmAction label="Back to draft" title="Send back to draft?" description="The payslips can be changed and recalculated again." action={reopenRun} input={{ id: run.id }} variant="outline" icon={<Undo2 className="size-4" />} successMessage="Back to draft." />
                <ConfirmAction label="Post to ledger" title="Post this payroll?" description={`Posts salaries expense against salaries payable, tax, provident fund and loan recoveries, dated ${f.date(run.period.endDate)}. Loan balances go down.`} action={postRun} input={{ id: run.id }} variant="default" icon={<BookCheck className="size-4" />} successMessage="Payroll posted." />
              </>
            ) : null}
            {(draft || run.status === "APPROVED") && canDelete ? <ConfirmAction label="Discard" title="Discard this run?" description="The draft payslips are thrown away. Nothing was posted." action={discardRun} input={{ id: run.id }} redirectTo="/employees/generation" variant="outline" destructive icon={<Trash2 className="size-4" />} successMessage="Run discarded." /> : null}
            {(run.status === "POSTED" || run.status === "PAID") && unpaid > 0 && canApprove ? <Button asChild><Link href="/employees/salary-payments"><Wallet className="size-4" aria-hidden="true" />Pay salaries</Link></Button> : null}
            {run.status === "POSTED" && canDelete ? <ConfirmAction label="Void" title="Void this payroll?" description="A reversing entry cancels the posting and loan recoveries are given back. Only possible while no salary in it is paid." action={voidRun} input={{ id: run.id }} requireReason variant="outline" destructive icon={<Ban className="size-4" />} successMessage="Payroll voided." /> : null}
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <StatusBadge status={run.status} />
        {run.approvedBy ? <span className="text-muted-foreground">Approved by {run.approvedBy.name}{run.approvedAt ? ` on ${f.date(run.approvedAt)}` : ""}</span> : null}
        {run.journalEntry ? (
          <span className="text-muted-foreground">
            Journal {can(ctx.permissions, "accounts", "view") ? <Link className="text-foreground hover:underline" href={`/accounts/journals/${run.journalEntry.id}`}>{run.journalEntry.entryNo}</Link> : run.journalEntry.entryNo}
            {run.journalEntry.reversedBy ? `, reversed by ${run.journalEntry.reversedBy.entryNo}` : ""}
          </span>
        ) : null}
        {run.status === "VOID" && run.note ? <span className="text-muted-foreground">Voided: {run.note}</span> : null}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Stat label="Employees" value={run.employeeCount} />
        <Stat label="Gross pay" value={f.money(run.totalGross)} />
        <Stat label="Deductions" value={f.money(run.totalDeductions)} />
        <Stat label="Net pay" value={f.money(run.totalNet)} hint={run.status === "POSTED" || run.status === "PAID" ? `${run.payslips.length - unpaid} of ${run.payslips.length} paid` : undefined} />
      </div>
      <Panel title="Payslips" bodyClassName="p-0">
        <div className="relative overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead className="text-right">Basic</TableHead>
                <TableHead className="text-right">Additions</TableHead>
                <TableHead className="text-right">Deductions</TableHead>
                <TableHead className="text-right">Net pay</TableHead>
                <TableHead className="text-right">Unpaid days deducted</TableHead>
                <TableHead className="text-right">Overtime h</TableHead>
                <TableHead>Status</TableHead>
                {draft && canRun ? <TableHead className="w-24" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {run.payslips.map((p) => {
                const unpaidDays = p.lines.find((l) => l.role === "ABSENCE");
                return (
                  <TableRow key={p.id}>
                    <TableCell>
                      <Link className="font-medium hover:underline" href={`/employees/salary-payments/${p.id}`}>{fullName(p.employee)}</Link>
                      <p className="text-muted-foreground text-xs">{[p.employee.code, p.employee.department?.name].filter(Boolean).join(" · ")}</p>
                      {draft && canRun && jobs.length > 0 ? (
                        <PayslipJobSelect runId={run.id} payslipId={p.id} employee={fullName(p.employee)} jobId={p.jobId ?? ""} jobs={jobs} />
                      ) : p.job ? (
                        <p className="text-xs">Job <JobLink job={p.job} ctx={ctx} /></p>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right tabular">{f.amount(p.basic)}</TableCell>
                    <TableCell className="text-right tabular">{f.amount(p.totalAdditions)}</TableCell>
                    <TableCell className="text-right tabular">{f.amount(p.totalDeductions)}</TableCell>
                    <TableCell className="text-right font-medium tabular">{f.amount(p.netPay)}</TableCell>
                    <TableCell className="text-right tabular">{unpaidDays ? f.amount(unpaidDays.amount) : "—"}</TableCell>
                    <TableCell className="text-right tabular">{D(p.overtimeHours).isZero() ? "—" : D(p.overtimeHours).toString()}</TableCell>
                    <TableCell><StatusBadge status={p.status} /></TableCell>
                    {draft && canRun ? (
                      <TableCell className="text-right whitespace-nowrap">
                        <ConfirmAction label="" ariaLabel={`Recalculate ${fullName(p.employee)}`} title={`Recalculate ${fullName(p.employee)}?`} description="Uses their current pay, attendance and loans." action={recalculateRun} input={{ id: run.id, employeeId: p.employeeId }} size="icon" variant="ghost" icon={<RefreshCw className="size-4" />} successMessage="Recalculated." />
                        <ConfirmAction label="" ariaLabel={`Leave ${fullName(p.employee)} out`} title={`Leave ${fullName(p.employee)} out of this run?`} description="They are not paid in this run. Recalculating the whole run brings them back." action={removeFromRun} input={{ id: run.id, payslipId: p.id }} size="icon" variant="ghost" destructive icon={<UserMinus className="size-4" />} successMessage="Left out." />
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="font-medium">Total</TableCell>
                <TableCell className="text-right tabular">{f.amount(run.payslips.reduce((s, p) => s.plus(p.basic), D(0)))}</TableCell>
                <TableCell className="text-right tabular">{f.amount(run.totalAdditions)}</TableCell>
                <TableCell className="text-right tabular">{f.amount(run.totalDeductions)}</TableCell>
                <TableCell className="text-right font-semibold tabular">{f.amount(run.totalNet)}</TableCell>
                <TableCell colSpan={draft && canRun ? 4 : 3} />
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      </Panel>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Register summary" bodyClassName="p-0">
          <Table>
            <TableBody>
              {[...summary.entries()].map(([name, v]) => (
                <TableRow key={name}>
                  <TableCell>{name}</TableCell>
                  <TableCell className={`text-right tabular ${v.kind === "DEDUCTION" ? "text-destructive" : ""}`}>{v.kind === "DEDUCTION" ? "−" : ""}{f.amount(v.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
        <Panel title="One-off items this period" bodyClassName="p-0">
          <Table>
            <TableBody>
              {run.oneOffs.length === 0 ? (
                <TableRow><TableCell className="text-muted-foreground py-6 text-center">None. Bonuses, arrears and fines for this period go here.</TableCell></TableRow>
              ) : (
                run.oneOffs.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell>{fullName(o.employee)}<p className="text-muted-foreground text-xs">{o.component.name}{o.note ? `: ${o.note}` : ""}</p></TableCell>
                    <TableCell className={`text-right tabular ${o.component.kind === "DEDUCTION" ? "text-destructive" : ""}`}>{f.amount(o.value)}</TableCell>
                    {draft && canRun ? (
                      <TableCell className="w-12 text-right">
                        <ConfirmAction label="" ariaLabel={`Remove ${o.component.name} for ${fullName(o.employee)}`} title="Remove this item?" description="The payslip is recalculated without it." action={removeOneOff} input={{ id: run.id, oneOffId: o.id }} size="icon" variant="ghost" destructive icon={<Trash2 className="size-4" />} successMessage="Removed." />
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Panel>
      </div>
    </PageShell>
  );
}
