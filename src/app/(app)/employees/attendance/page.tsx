import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, ChevronLeft, ChevronRight } from "lucide-react";

import { DateRangeForm } from "@/components/common/date-range-form";
import { LinkTabs } from "@/components/common/link-tabs";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { AttendanceSheet } from "@/components/payroll/attendance-sheet";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { parseDate, toIsoDate } from "@/lib/validations/common";
import { attendanceSheet, attendanceSummary } from "@/server/services/payroll/attendance";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Attendance" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = (v: string | undefined): v is string => ISO.test(v ?? "") && !Number.isNaN(Date.parse(v!));
const shift = (iso: string, days: number) => toIsoDate(new Date(parseDate(iso).getTime() + days * 86_400_000));

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ tab?: string; date?: string; from?: string; to?: string }> }) {
  const ctx = await requirePagePermission("payroll", "view");
  const sp = await searchParams;
  const f = formatters(ctx);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  const summary = sp.tab === "summary";
  const date = valid(sp.date) ? sp.date : today;
  const from = valid(sp.from) ? sp.from : `${today.slice(0, 7)}-01`;
  const to = valid(sp.to) ? sp.to : today;

  const head = (
    <>
      <PageHeader title="Attendance" description="Absence, unpaid leave and overtime recorded here feed the payroll run for the period." />
      <LinkTabs
        label="Attendance views"
        items={[
          { href: "/employees/attendance", label: "Daily sheet", active: !summary },
          { href: "/employees/attendance?tab=summary", label: "Period summary", active: summary },
        ]}
      />
    </>
  );

  if (summary) {
    const rows = await attendanceSummary(ctx, from, to);
    return (
      <PageShell>
        {head}
        <DateRangeForm action="/employees/attendance" from={from} to={to} hidden={{ tab: "summary" }} />
        {rows.length === 0 ? (
          <EmptyState icon={CalendarCheck} title="No employees in these dates" description="Nobody was employed during this period. Try other dates." />
        ) : (
          <div className="relative overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  {["Recorded", "Present", "Late", "Half day", "Absent", "Paid leave", "Unpaid leave", "Overtime (h)"].map((h) => <TableHead key={h} className="text-right">{h}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell><span className="font-medium">{r.name}</span> <span className="text-muted-foreground text-xs">{r.code}</span></TableCell>
                    {[r.recorded, r.present, r.late, r.halfDay, r.absent, r.paidLeave, r.unpaidLeave].map((n, i) => <TableCell key={i} className="tabular text-right">{n || "—"}</TableCell>)}
                    <TableCell className="tabular text-right">{r.overtime.isZero() ? "—" : f.qty(r.overtime)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PageShell>
    );
  }

  const future = date > today;
  const sheet = await attendanceSheet(ctx, date);
  const canEdit = can(ctx.permissions, "payroll", "create") && !sheet.lockedBy;
  return (
    <PageShell>
      {head}
      <div className="flex flex-wrap items-end gap-2">
        <Button asChild variant="outline" size="icon"><Link href={`/employees/attendance?date=${shift(date, -1)}`} aria-label="Previous day"><ChevronLeft className="size-4" /></Link></Button>
        <form action="/employees/attendance" className="flex items-end gap-2">
          <label className="grid gap-1 text-xs">
            <span className="text-muted-foreground">Date</span>
            <input key={date} type="date" name="date" defaultValue={date} className="border-input bg-background focus-visible:ring-ring/50 h-9 rounded-md border px-2 text-sm focus-visible:ring-[3px] focus-visible:outline-none" />
          </label>
          <Button type="submit" variant="secondary">Show</Button>
        </form>
        <Button asChild variant="outline" size="icon"><Link href={`/employees/attendance?date=${shift(date, 1)}`} aria-label="Next day"><ChevronRight className="size-4" /></Link></Button>
        <p className="text-muted-foreground pb-2 text-sm">{parseDate(date).toLocaleDateString("en", { weekday: "long", timeZone: "UTC" })}{date === today ? ", today" : future ? ", in the future" : ""}</p>
      </div>
      {sheet.lockedBy ? (
        <Alert>
          <AlertTitle>Attendance for this day is fixed</AlertTitle>
          <AlertDescription>Payroll for {sheet.lockedBy} is approved or closed. Reopen the run to change it.</AlertDescription>
        </Alert>
      ) : null}
      {sheet.rows.length === 0 ? (
        <EmptyState icon={CalendarCheck} title={`No employees on ${f.date(parseDate(date))}`} description="Employees appear from their joining date until they leave." />
      ) : (
        <AttendanceSheet key={date} date={date} rows={sheet.rows} leaveTypes={sheet.leaveTypes.map((l) => ({ value: l.id, label: l.isPaid ? l.name : `${l.name} (unpaid)` }))} readOnly={!canEdit} />
      )}
    </PageShell>
  );
}
