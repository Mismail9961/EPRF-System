import "server-only";

import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { formatters } from "@/lib/format";
import { amountInWords } from "@/lib/money";
import { PayslipPdf, type PdfPayslipModel } from "@/lib/pdf/payslip-pdf";
import { fullName } from "@/server/services/payroll/employees";
import { getPayslip } from "@/server/services/payroll/payments";
import type { TenantContext } from "@/server/tenant";

import { company } from "./render";

export async function renderPayslipPdf(ctx: TenantContext, id: string) {
  const [p, co] = await Promise.all([getPayslip(ctx, id), company(ctx)]);
  const f = formatters(ctx);
  const e = p.employee;
  const model: PdfPayslipModel = {
    company: co,
    period: p.run.period.name,
    status: p.status === "PAID" ? "Paid" : p.status === "DRAFT" ? "Draft" : p.status === "APPROVED" ? "Approved" : "Unpaid",
    employee: [
      { label: "Employee", value: fullName(e) },
      { label: "Code", value: e.code },
      ...(e.designation ? [{ label: "Designation", value: e.designation.name }] : []),
      ...(e.department ? [{ label: "Department", value: e.department.name }] : []),
      ...(e.cnic ? [{ label: "CNIC", value: e.cnic }] : []),
      { label: "Joined", value: f.date(e.joiningDate) },
    ],
    pay: [
      { label: "Period", value: `${f.date(p.run.period.startDate)} – ${f.date(p.run.period.endDate)}` },
      { label: "Pay date", value: f.date(p.run.period.payDate) },
      { label: "Days in period", value: String(p.daysInPeriod) },
      { label: "Days paid", value: p.daysWorked.toString() },
      ...(!p.overtimeHours.isZero() ? [{ label: "Overtime hours", value: p.overtimeHours.toString() }] : []),
      ...(e.bankName || e.bankAccountNumber || e.iban ? [{ label: "Bank", value: [e.bankName, e.iban ?? e.bankAccountNumber].filter(Boolean).join(" ") }] : []),
    ],
    additions: p.lines.filter((l) => l.kind === "ADDITION").map((l) => ({ name: l.name, amount: f.amount(l.amount) })),
    deductions: p.lines.filter((l) => l.kind === "DEDUCTION").map((l) => ({ name: l.name, amount: f.amount(l.amount) })),
    totals: { gross: f.amount(p.grossPay), deductions: f.amount(p.totalDeductions), net: f.money(p.netPay) },
    netInWords: amountInWords(p.netPay.toString(), ctx.baseCurrency),
    payment: p.status === "PAID" && p.paidAt ? `Paid on ${f.date(p.paidAt)}${p.bankAccount ? ` from ${p.bankAccount.name}` : ""}${p.paymentReference ? `, reference ${p.paymentReference}` : ""}.` : null,
  };
  const buffer = await renderToBuffer(createElement(PayslipPdf, { m: model }) as Parameters<typeof renderToBuffer>[0]);
  return { buffer, fileName: `Payslip ${e.code} ${p.run.period.name}.pdf` };
}
