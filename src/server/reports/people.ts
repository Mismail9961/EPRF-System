import "server-only";

import { db } from "@/lib/db";
import { D, type Numericish, sum } from "@/lib/money";
import { JOB_STATUS_LABELS } from "@/lib/validations/jobs";
import { jobFigures } from "@/server/services/jobs/jobs";
import { fullName } from "@/server/services/payroll/employees";
import { taxSummary } from "@/server/services/tax";
import { type TenantContext, scope } from "@/server/tenant";

import { type ReportParams, type ReportRunner, count, date, iso, m, money, pct, percent, text, totalRow } from "./shared";

/** Payslips of posted runs whose period ended in the window: the figures their journal posted. */
const postedSlips = (ctx: TenantContext, p: ReportParams) =>
  db.payslip.findMany({
    where: { ...scope(ctx), run: { status: { in: ["POSTED", "PAID"] }, period: { endDate: { gte: p.from, lte: p.to } } } },
    orderBy: [{ run: { period: { endDate: "asc" } } }, { employee: { code: "asc" } }],
    include: { lines: { select: { role: true, amount: true } }, employee: { select: { code: true, firstName: true, lastName: true } }, run: { select: { id: true, period: { select: { name: true, endDate: true } } } } },
  });
type Slip = Awaited<ReturnType<typeof postedSlips>>[number];

const role = (s: Slip, r: string) => sum(s.lines.filter((l) => l.role === r).map((l) => l.amount));
function payCells(slips: Slip[]) {
  const t = (f: (s: Slip) => Numericish) => sum(slips.map(f));
  const deductions = t((s) => s.totalDeductions);
  const [absence, tax, pf, loan] = ["ABSENCE", "TAX", "PF", "LOAN"].map((r) => t((s) => role(s, r))) as [ReturnType<typeof D>, ReturnType<typeof D>, ReturnType<typeof D>, ReturnType<typeof D>];
  return { gross: m(t((s) => s.grossPay)), absence: m(absence), tax: m(tax), pf: m(pf), loan: m(loan), other: m(deductions.minus(absence).minus(tax).minus(pf).minus(loan)), net: m(t((s) => s.netPay)) };
}
const PAY_COLUMNS = [money("gross", "Gross pay"), money("absence", "Unpaid days"), money("tax", "Income tax"), money("pf", "Provident fund"), money("loan", "Loan recovery"), money("other", "Other deductions"), money("net", "Net pay")];

export const payrollSummaryReport: ReportRunner = async (ctx, p) => {
  const slips = await postedSlips(ctx, p);
  const runs = [...new Set(slips.map((s) => s.run.id))];
  const cells = (list: Slip[]) => ({ employees: String(new Set(list.map((s) => s.employeeId)).size), ...payCells(list), unpaid: m(sum(list.filter((s) => s.status !== "PAID").map((s) => s.netPay))) });
  return {
    columns: [text("name", "Period"), count("employees", "Employees"), ...PAY_COLUMNS, money("unpaid", "Not yet paid")],
    rows: runs.length ? [...runs.map((id) => { const list = slips.filter((s) => s.run.id === id); return { id, href: `/employees/generation/${id}`, cells: { name: list[0]!.run.period.name, ...cells(list) } }; }), totalRow(cells(slips))] : [],
  };
};

export const payslipRegisterReport: ReportRunner = async (ctx, p) => {
  const slips = await postedSlips(ctx, p);
  return {
    columns: [text("name", "Employee"), text("code", "Code"), text("period", "Period"), ...PAY_COLUMNS, date("paid", "Paid on")],
    rows: slips.length ? [...slips.map((s) => ({ id: s.id, href: `/employees/salary-payments/${s.id}`, cells: { name: fullName(s.employee), code: s.employee.code, period: s.run.period.name, ...payCells([s]), paid: s.paidAt ? iso(s.paidAt) : null } })), totalRow(payCells(slips))] : [],
  };
};

export const loanBalancesReport: ReportRunner = async (ctx, p) => {
  const loans = await db.employeeLoan.findMany({
    where: { ...scope(ctx), status: { not: "CANCELLED" }, startDate: { lte: p.to } },
    orderBy: [{ employee: { code: "asc" } }, { startDate: "asc" }],
    include: { employee: { select: { id: true, code: true, firstName: true, lastName: true } }, installments: { where: { date: { lte: p.to } }, select: { amount: true } } },
  });
  const rows = loans.map((l) => { const back = sum(l.installments.map((i) => i.amount)); return { l, back, left: D(l.principal).minus(back) }; });
  return {
    columns: [text("name", "Employee"), text("number", "Loan"), date("date", "Lent on"), money("principal", "Lent"), money("recovered", "Recovered"), money("balance", "Still owed"), money("installment", "Installment")],
    rows: rows.length
      ? [
          ...rows.map(({ l, back, left }) => ({ id: l.id, href: `/employees/${l.employee.id}`, cells: { name: fullName(l.employee), number: l.number, date: iso(l.startDate), principal: m(l.principal), recovered: m(back), balance: m(left), installment: m(l.installmentAmount) } })),
          totalRow({ principal: m(sum(loans.map((l) => l.principal))), recovered: m(sum(rows.map((r) => r.back))), balance: m(sum(rows.map((r) => r.left))) }),
        ]
      : [],
  };
};

const taxHref = (id: string, p: ReportParams) => `/tax-center/transactions?rate=${id}&from=${p.fromIso}&to=${p.toIso}`;

export const salesTaxReport: ReportRunner = async (ctx, p) => {
  const s = await taxSummary(ctx, p.from, p.to);
  const rows = s.rows.filter((r) => r.kind !== "WITHHOLDING" && !(r.collected.isZero() && r.paid.isZero()));
  return {
    columns: [text("name", "Tax rate"), percent("rate", "Rate %"), money("taxableSales", "Taxable sales"), money("output", "Output tax"), money("taxablePurchases", "Taxable purchases"), money("input", "Input tax"), money("net", "Net payable")],
    rows: rows.length
      ? [
          ...rows.map((r) => ({ id: r.id, href: taxHref(r.id, p), cells: { name: r.name, rate: r.rate.toString(), taxableSales: m(r.taxableSales), output: m(r.collected), taxablePurchases: m(r.taxablePurchases), input: m(r.paid), net: m(r.collected.minus(r.paid)) } })),
          totalRow({ taxableSales: m(sum(rows.map((r) => r.taxableSales))), output: m(s.output), taxablePurchases: m(sum(rows.map((r) => r.taxablePurchases))), input: m(s.input), net: m(s.net) }),
        ]
      : [],
    notes: ["Taxable amounts are worked back from the tax posted. Zero-rated and exempt sales carry no tax, so they are not listed here."],
  };
};

export const withholdingTaxReport: ReportRunner = async (ctx, p) => {
  const s = await taxSummary(ctx, p.from, p.to);
  const rows = s.rows.filter((r) => r.kind === "WITHHOLDING" && !(r.collected.isZero() && r.paid.isZero()));
  return {
    columns: [text("name", "Tax rate"), percent("rate", "Rate %"), money("deducted", "Withheld from suppliers"), money("suffered", "Withheld by customers")],
    rows: rows.length ? [...rows.map((r) => ({ id: r.id, href: taxHref(r.id, p), cells: { name: r.name, rate: r.rate.toString(), deducted: m(r.collected), suffered: m(r.paid) } })), totalRow({ deducted: m(s.withholdingDeducted), suffered: m(s.withholdingSuffered) })] : [],
    notes: ["Tax withheld from suppliers is owed to the tax authority. Tax withheld by customers can be claimed back."],
  };
};

export const jobProfitabilityReport: ReportRunner = async (ctx, p) => {
  const jobs = await db.job.findMany({ where: scope(ctx), orderBy: { code: "asc" }, include: { party: { select: { name: true } } } });
  const figures = await jobFigures(ctx, jobs.map((j) => j.id), { gte: p.from, lte: p.to });
  const rows = jobs.map((j) => ({ j, f: figures.get(j.id)! })).filter((r) => !(r.f.revenue.isZero() && r.f.cost.isZero()));
  const [revenue, cost] = [sum(rows.map((r) => r.f.revenue)), sum(rows.map((r) => r.f.cost))];
  return {
    columns: [text("name", "Job"), text("customer", "Customer"), text("status", "Status"), money("revenue", "Revenue"), money("cost", "Cost"), money("profit", "Profit"), percent("margin", "Margin %")],
    rows: rows.length ? [...rows.map(({ j, f }) => ({ id: j.id, href: `/jobs/${j.id}`, cells: { name: `${j.code} ${j.name}`, customer: j.party?.name ?? null, status: JOB_STATUS_LABELS[j.status], revenue: m(f.revenue), cost: m(f.cost), profit: m(f.profit), margin: pct(f.profit, f.revenue) } })), totalRow({ revenue: m(revenue), cost: m(cost), profit: m(revenue.minus(cost)), margin: pct(revenue.minus(cost), revenue) })] : [],
    notes: ["Only transactions tagged with a job are counted."],
  };
};
