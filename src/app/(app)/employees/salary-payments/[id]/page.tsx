import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Ban, FileDown } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { DetailList, Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableRow } from "@/components/ui/table";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { amountInWords } from "@/lib/money";
import { can } from "@/lib/permissions";
import { voidSalaryPayment } from "@/server/actions/payroll";
import { fullName } from "@/server/services/payroll/employees";
import { getPayslip } from "@/server/services/payroll/payments";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Payslip" };

export default async function PayslipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("payroll", "view");
  const p = await getPayslip(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  const f = formatters(ctx);
  const e = p.employee;
  const additions = p.lines.filter((l) => l.kind === "ADDITION");
  const deductions = p.lines.filter((l) => l.kind === "DEDUCTION");
  const voided = p.run.status === "VOID";

  return (
    <PageShell>
      <PageHeader
        title={`Payslip: ${fullName(e)}`}
        description={`${p.run.period.name} · ${f.date(p.run.period.startDate)} – ${f.date(p.run.period.endDate)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline"><a href={`/api/pdf/payslip/${p.id}`} target="_blank" rel="noopener"><FileDown className="size-4" aria-hidden="true" />PDF</a></Button>
            {p.status === "PAID" && can(ctx.permissions, "payroll", "delete") ? (
              <ConfirmAction label="Void payment" title="Void this salary payment?" description="A reversing entry puts the money back in the account, and the salary is owed again." action={voidSalaryPayment} input={{ id: p.id }} requireReason variant="outline" destructive icon={<Ban className="size-4" />} successMessage="Payment voided." />
            ) : null}
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <StatusBadge status={voided ? "VOID" : p.status} label={voided ? "Run voided" : undefined} />
        <Link className="text-muted-foreground hover:text-foreground hover:underline" href={`/employees/generation/${p.run.id}`}>Payroll run</Link>
        <Link className="text-muted-foreground hover:text-foreground hover:underline" href={`/employees/${e.id}`}>Employee record</Link>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="Gross pay" value={f.money(p.grossPay)} />
        <Stat label="Deductions" value={f.money(p.totalDeductions)} />
        <Stat label="Net pay" value={f.money(p.netPay)} hint={amountInWords(p.netPay.toString(), ctx.baseCurrency)} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[
          { title: "Earnings", rows: additions, total: p.grossPay, totalLabel: "Gross pay" },
          { title: "Deductions", rows: deductions, total: p.totalDeductions, totalLabel: "Total deductions" },
        ].map((c) => (
          <Panel key={c.title} title={c.title} bodyClassName="p-0">
            <Table>
              <TableBody>
                {c.rows.length === 0 ? <TableRow><TableCell className="text-muted-foreground" colSpan={2}>None</TableCell></TableRow> : null}
                {c.rows.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>{l.name}</TableCell>
                    <TableCell className="text-right tabular">{f.amount(l.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="font-medium">{c.totalLabel}</TableCell>
                  <TableCell className="text-right font-semibold tabular">{f.amount(c.total)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </Panel>
        ))}
      </div>
      <Panel title="Details">
        <DetailList
          columns={3}
          items={[
            { label: "Code", value: e.code },
            { label: "Designation", value: e.designation?.name ?? "—" },
            { label: "Department", value: e.department?.name ?? "—" },
            { label: "Days in period", value: p.daysInPeriod },
            { label: "Days paid", value: p.daysWorked.toString() },
            { label: "Absent", value: p.daysAbsent.isZero() ? "—" : p.daysAbsent.toString() },
            { label: "Unpaid leave", value: p.unpaidLeaveDays.isZero() ? "—" : p.unpaidLeaveDays.toString() },
            { label: "Overtime hours", value: p.overtimeHours.isZero() ? "—" : p.overtimeHours.toString() },
            { label: "Pay date", value: f.date(p.run.period.payDate) },
            { label: "Bank", value: [e.bankName, e.iban ?? e.bankAccountNumber].filter(Boolean).join(" · ") || "—" },
            {
              label: "Payment",
              value:
                p.status === "PAID" && p.paidAt ? (
                  <span>
                    {f.date(p.paidAt)}{p.bankAccount ? ` from ${p.bankAccount.name}` : ""}{p.paymentReference ? `, ${p.paymentReference}` : ""}
                    {p.payment && can(ctx.permissions, "accounts", "view") ? <> · <Link className="hover:underline" href={`/accounts/journals/${p.payment.id}`}>{p.payment.entryNo}</Link></> : null}
                  </span>
                ) : "Not paid",
              className: "sm:col-span-2",
            },
          ]}
        />
      </Panel>
    </PageShell>
  );
}
