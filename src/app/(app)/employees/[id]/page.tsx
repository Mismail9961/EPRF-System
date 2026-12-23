import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Ban, HandCoins, Pencil, UserCheck, UserX } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { DetailList, Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { LoanDialog } from "@/components/payroll/loan-dialog";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { CALC_LABELS, FREQUENCY_LABELS } from "@/lib/validations/payroll";
import { cancelLoan, setEmployeeStatus } from "@/server/actions/payroll";
import { bankAccountOptions } from "@/server/services/bank/accounts";
import { fullName, getEmployee } from "@/server/services/payroll/employees";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Employee" };

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("employees", "view");
  const e = await getEmployee(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  const f = formatters(ctx);
  const name = fullName(e);
  const canEdit = can(ctx.permissions, "employees", "edit");
  const canPayroll = can(ctx.permissions, "payroll", "view");
  const canLend = can(ctx.permissions, "payroll", "create") && e.status === "ACTIVE";
  const banks = canLend ? (await bankAccountOptions(ctx)).filter((b) => b.currency === ctx.baseCurrency) : [];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  const loanBalance = e.loans.filter((l) => l.status === "ACTIVE").reduce((s, l) => s.plus(l.balance), D(0));
  const last = e.payslips[0];

  return (
    <PageShell>
      <PageHeader
        title={name}
        description={[e.code, e.designation?.name, e.department?.name].filter(Boolean).join(" · ")}
        actions={
          <div className="flex flex-wrap gap-2">
            {canLend && banks.length ? <LoanDialog trigger={<Button variant="outline"><HandCoins className="size-4" aria-hidden="true" />Lend</Button>} employeeId={e.id} employeeName={e.firstName} banks={banks} today={today} /> : null}
            {canEdit && e.status !== "ACTIVE" ? (
              <ConfirmAction label="Reactivate" title={`Reactivate ${name}?`} description="They will be included in the next payroll run." action={setEmployeeStatus} input={{ id: e.id, status: "ACTIVE" as const }} successMessage="Employee reactivated." variant="outline" icon={<UserCheck className="size-4" />} />
            ) : null}
            {canEdit && e.status === "ACTIVE" ? (
              <ConfirmAction label="Mark as left" title={`Has ${name} left?`} description="Their last payroll is prorated to the leaving date on their record (today if none is set). Their history stays." action={setEmployeeStatus} input={{ id: e.id, status: "TERMINATED" as const, leavingDate: e.leavingDate ? e.leavingDate.toISOString().slice(0, 10) : today }} successMessage="Marked as left." variant="outline" destructive icon={<UserX className="size-4" />} />
            ) : null}
            {canEdit ? <Button asChild><Link href={`/employees/${e.id}/edit`}><Pencil className="size-4" aria-hidden="true" />Edit</Link></Button> : null}
          </div>
        }
      />
      <div><StatusBadge status={e.status} label={e.status === "TERMINATED" ? "Left" : undefined} /></div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label={`Basic salary (${FREQUENCY_LABELS[e.payFrequency].toLowerCase()})`} value={f.money(e.basicSalary)} />
        <Stat label="Last net pay" value={last ? f.money(last.netPay) : "—"} hint={last ? last.run.period.name : "No payroll yet"} />
        <Stat label="Loan outstanding" value={f.money(loanBalance)} hint={loanBalance.greaterThan(0) ? "Recovered through payroll" : undefined} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Details">
          <DetailList
            items={[
              { label: "Joined", value: f.date(e.joiningDate) },
              { label: "Left", value: e.leavingDate ? f.date(e.leavingDate) : "—" },
              { label: "Email", value: e.email ?? "—" },
              { label: "Phone", value: e.phone ?? "—" },
              { label: "CNIC", value: e.cnic ?? "—" },
              { label: "Date of birth", value: e.dateOfBirth ? f.date(e.dateOfBirth) : "—" },
              { label: "Address", value: [e.addressLine1, e.city].filter(Boolean).join(", ") || "—", className: "sm:col-span-2" },
              { label: "Bank", value: [e.bankName, e.bankAccountNumber].filter(Boolean).join(" · ") || "—" },
              { label: "IBAN", value: e.iban ?? "—" },
              ...(e.notes ? [{ label: "Notes", value: e.notes, className: "sm:col-span-2 whitespace-pre-line" }] : []),
            ]}
          />
        </Panel>
        <Panel title="Recurring pay" bodyClassName="p-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Component</TableHead><TableHead>Calculated as</TableHead><TableHead className="text-right">Value</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              <TableRow><TableCell className="font-medium">Basic salary</TableCell><TableCell>Fixed amount</TableCell><TableCell className="text-right tabular">{f.amount(e.basicSalary)}</TableCell></TableRow>
              {e.salaryComponents.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>{c.component.name}<span className="text-muted-foreground ml-2 text-xs">{c.component.kind === "ADDITION" ? "addition" : "deduction"}</span></TableCell>
                  <TableCell>{CALC_LABELS[c.calcType]}</TableCell>
                  <TableCell className="text-right tabular">{c.calcType === "FIXED" ? f.amount(c.value) : `${D(c.value).toString()}%`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      </div>
      {canPayroll ? (
        <Panel title="Payslips" bodyClassName="p-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Period</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Gross</TableHead><TableHead className="text-right">Deductions</TableHead><TableHead className="text-right">Net pay</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {e.payslips.length === 0 ? (
                <TableRow><TableCell colSpan={5} className="text-muted-foreground py-6 text-center">No payslips yet.</TableCell></TableRow>
              ) : (
                e.payslips.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell><Link className="font-medium hover:underline" href={`/employees/salary-payments/${p.id}`}>{p.run.period.name}</Link></TableCell>
                    <TableCell><StatusBadge status={p.status} /></TableCell>
                    <TableCell className="text-right tabular">{f.amount(p.grossPay)}</TableCell>
                    <TableCell className="text-right tabular">{f.amount(p.totalDeductions)}</TableCell>
                    <TableCell className="text-right font-medium tabular">{f.amount(p.netPay)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Panel>
      ) : null}
      {canPayroll ? (
        <Panel title="Loans" bodyClassName="p-0">
          <div id="loans" />
          <Table>
            <TableHeader>
              <TableRow><TableHead>Loan</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Per period</TableHead><TableHead className="text-right">Outstanding</TableHead><TableHead className="w-24" /></TableRow>
            </TableHeader>
            <TableBody>
              {e.loans.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-muted-foreground py-6 text-center">No loans.</TableCell></TableRow>
              ) : (
                e.loans.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-medium">{l.number}{l.note ? <p className="text-muted-foreground text-xs whitespace-pre-line">{l.note}</p> : null}</TableCell>
                    <TableCell>{f.date(l.startDate)}</TableCell>
                    <TableCell><StatusBadge status={l.status} /></TableCell>
                    <TableCell className="text-right tabular">{f.amount(l.principal)}</TableCell>
                    <TableCell className="text-right tabular">{f.amount(l.installmentAmount)}</TableCell>
                    <TableCell className="text-right font-medium tabular">{f.amount(l.balance)}</TableCell>
                    <TableCell className="text-right">
                      {l.status === "ACTIVE" && l.installments.length === 0 && can(ctx.permissions, "payroll", "delete") ? (
                        <ConfirmAction label="Cancel" title={`Cancel ${l.number}?`} description="Only for a loan entered by mistake: the payment out of the bank is reversed." action={cancelLoan} input={{ id: l.id }} requireReason successMessage="Loan cancelled." size="sm" variant="ghost" destructive icon={<Ban className="size-4" />} />
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Panel>
      ) : null}
    </PageShell>
  );
}
