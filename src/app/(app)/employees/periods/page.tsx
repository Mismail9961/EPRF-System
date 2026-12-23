import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlus, Lock, LockOpen, Pencil, Play, Plus, Trash2 } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { StatusBadge } from "@/components/common/status-badge";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { GenerateYearDialog, PeriodDialog } from "@/components/payroll/period-dialogs";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { toIsoDate } from "@/lib/validations/common";
import { FREQUENCY_LABELS } from "@/lib/validations/payroll";
import { closePeriod, deletePeriod, generateRun, reopenPeriod } from "@/server/actions/payroll";
import { listPeriods, periodYears } from "@/server/services/payroll/periods";
import { payrollSettings } from "@/server/services/payroll/setup";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Payroll periods" };

export default async function PeriodsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requirePagePermission("payroll", "view");
  const sp = await searchParams;
  const thisYear = Number(new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone, year: "numeric" }).format(new Date()));
  const [years, settings] = await Promise.all([periodYears(ctx), payrollSettings(ctx)]);
  const year = Number(sp.year) || (years.includes(thisYear) ? thisYear : (years[0] ?? thisYear));
  const periods = await listPeriods(ctx, year);
  const f = formatters(ctx);
  const canEdit = can(ctx.permissions, "payroll", "edit");
  const canRun = can(ctx.permissions, "payroll", "create");
  const canApprove = can(ctx.permissions, "payroll", "approve");
  const canDelete = can(ctx.permissions, "payroll", "delete");
  const allYears = [...new Set([...years, thisYear, year])].sort((a, b) => b - a);

  return (
    <PageShell>
      <PageHeader
        title="Payroll periods"
        description={`The pay periods payroll runs for. Pay frequency: ${FREQUENCY_LABELS[settings.payFrequency].toLowerCase()}.`}
        actions={
          canEdit ? (
            <div className="flex flex-wrap gap-2">
              <GenerateYearDialog year={year} frequency={settings.payFrequency} trigger={<Button variant="outline"><CalendarPlus className="size-4" aria-hidden="true" />Add a year</Button>} />
              <PeriodDialog trigger={<Button><Plus className="size-4" aria-hidden="true" />New period</Button>} />
            </div>
          ) : null
        }
      />
      <nav aria-label="Year" className="flex flex-wrap gap-1">
        {allYears.map((y) => (
          <Button key={y} asChild size="sm" variant={y === year ? "secondary" : "ghost"}>
            <Link href={`?year=${y}`} aria-current={y === year ? "page" : undefined}>{y}</Link>
          </Button>
        ))}
      </nav>
      {periods.length === 0 ? (
        <EmptyState title={`No periods in ${year}`} description="Add the year's periods in one go, or one at a time." />
      ) : (
        <div className="relative overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead>Pay date</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Employees</TableHead>
                <TableHead className="text-right">Net pay</TableHead>
                <TableHead className="w-44" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {periods.map((p) => {
                const run = p.runs[0];
                return (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">{run ? <Link className="hover:underline" href={`/employees/generation/${run.id}`}>{p.name}</Link> : p.name}</TableCell>
                    <TableCell className="whitespace-nowrap">{f.date(p.startDate)} – {f.date(p.endDate)}</TableCell>
                    <TableCell className="whitespace-nowrap">{f.date(p.payDate)}</TableCell>
                    <TableCell><StatusBadge status={p.status} /></TableCell>
                    <TableCell className="text-right tabular">{run ? run.employeeCount : "—"}</TableCell>
                    <TableCell className="text-right tabular">{run ? f.amount(run.totalNet) : "—"}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {p.status === "OPEN" && canRun ? (
                        <ConfirmAction label="Run payroll" title={`Run payroll for ${p.name}?`} description="Calculates a draft payslip for every employee in the period from their pay, attendance and loans. Nothing is posted until the run is approved and posted." action={generateRun} input={{ periodId: p.id }} redirectTo="/employees/generation" size="sm" variant="outline" icon={<Play className="size-4" />} confirmLabel="Calculate" successMessage="Draft payroll ready." />
                      ) : null}
                      {p.status === "OPEN" && canEdit ? (
                        <PeriodDialog period={{ id: p.id, name: p.name, startDate: toIsoDate(p.startDate), endDate: toIsoDate(p.endDate), payDate: toIsoDate(p.payDate) }} trigger={<Button variant="ghost" size="icon" aria-label={`Edit ${p.name}`}><Pencil className="size-4" aria-hidden="true" /></Button>} />
                      ) : null}
                      {p.status === "OPEN" && !run && canDelete ? (
                        <ConfirmAction label="" ariaLabel={`Delete ${p.name}`} title={`Delete ${p.name}?`} description="No payroll has been run for it." action={deletePeriod} input={{ id: p.id }} size="icon" variant="ghost" destructive icon={<Trash2 className="size-4" />} successMessage="Period deleted." />
                      ) : null}
                      {(p.status === "PAID" || (p.status === "OPEN" && !run)) && canApprove ? (
                        <ConfirmAction label="" ariaLabel={`Close ${p.name}`} title={`Close ${p.name}?`} description="A closed period can't be run, and its attendance can't change." action={closePeriod} input={{ id: p.id }} size="icon" variant="ghost" icon={<Lock className="size-4" />} successMessage="Period closed." />
                      ) : null}
                      {p.status === "CLOSED" && canApprove ? (
                        <ConfirmAction label="" ariaLabel={`Reopen ${p.name}`} title={`Reopen ${p.name}?`} description="Its attendance can be changed again." action={reopenPeriod} input={{ id: p.id }} size="icon" variant="ghost" icon={<LockOpen className="size-4" />} successMessage="Period reopened." />
                      ) : null}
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
