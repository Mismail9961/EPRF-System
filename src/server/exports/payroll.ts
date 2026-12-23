import "server-only";

import { db } from "@/lib/db";
import { parseListParams } from "@/lib/list-params";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { FREQUENCY_LABELS } from "@/lib/validations/payroll";
import { EMPLOYEE_SORTS, employeeWhere, fullName } from "@/server/services/payroll/employees";
import { RUN_SORTS, runWhere } from "@/server/services/payroll/runs";

import { EXPORT_LIMIT, type Exporter } from "./types";

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export const employeesExporter: Exporter = {
  module: "employees",
  title: "Employees",
  columns: [
    { key: "code", header: "Code" },
    { key: "name", header: "Name" },
    { key: "status", header: "Status" },
    { key: "department", header: "Department" },
    { key: "designation", header: "Designation" },
    { key: "joined", header: "Joined" },
    { key: "left", header: "Left" },
    { key: "email", header: "Email" },
    { key: "phone", header: "Phone" },
    { key: "cnic", header: "CNIC" },
    { key: "bank", header: "Bank" },
    { key: "account", header: "Account / IBAN" },
    { key: "frequency", header: "Paid" },
    { key: "basic", header: "Basic salary", numeric: true },
  ],
  async rows(ctx, sp) {
    const p = parseListParams(sp, { sorts: EMPLOYEE_SORTS, defaultSort: "code", defaultDir: "asc", extra: ["department", "designation"] });
    const rows = await db.employee.findMany({
      where: employeeWhere(ctx, p),
      orderBy: { code: "asc" },
      take: EXPORT_LIMIT,
      include: { department: { select: { name: true } }, designation: { select: { name: true } } },
    });
    return rows.map((e) => ({
      code: e.code,
      name: fullName(e),
      status: e.status === "TERMINATED" ? "Left" : e.status === "ACTIVE" ? "Active" : "Inactive",
      department: e.department?.name ?? null,
      designation: e.designation?.name ?? null,
      joined: iso(e.joiningDate),
      left: iso(e.leavingDate),
      email: e.email,
      phone: e.phone,
      cnic: e.cnic,
      bank: e.bankName,
      account: e.iban ?? e.bankAccountNumber,
      frequency: FREQUENCY_LABELS[e.payFrequency],
      basic: e.basicSalary.toFixed(2),
    }));
  },
};

/** One row per payslip, for every run the Payroll Generation list is showing (or one run with ?run=). */
export const payrollRegisterExporter: Exporter = {
  module: "payroll",
  title: "Payroll register",
  columns: [
    { key: "period", header: "Period" },
    { key: "runStatus", header: "Run" },
    { key: "code", header: "Code" },
    { key: "name", header: "Employee" },
    { key: "department", header: "Department" },
    { key: "basic", header: "Basic", numeric: true },
    { key: "additions", header: "Additions", numeric: true },
    { key: "gross", header: "Gross pay", numeric: true },
    { key: "unpaid", header: "Unpaid days", numeric: true },
    { key: "pf", header: "Provident fund", numeric: true },
    { key: "tax", header: "Income tax", numeric: true },
    { key: "loan", header: "Loan recovery", numeric: true },
    { key: "deductions", header: "Total deductions", numeric: true },
    { key: "net", header: "Net pay", numeric: true },
    { key: "status", header: "Payslip" },
    { key: "paidOn", header: "Paid on" },
    { key: "bank", header: "Bank" },
    { key: "account", header: "Account / IBAN" },
  ],
  async rows(ctx, sp) {
    const p = parseListParams(sp, { sorts: RUN_SORTS, defaultSort: "period", extra: ["run"] });
    const seesEmployees = can(ctx.permissions, "employees", "view");
    const slips = await db.payslip.findMany({
      where: { organizationId: ctx.organizationId, run: { is: p.extra.run ? { organizationId: ctx.organizationId, id: p.extra.run } : runWhere(ctx, p) } },
      orderBy: [{ run: { period: { startDate: "asc" } } }, { employee: { code: "asc" } }],
      take: EXPORT_LIMIT,
      include: {
        lines: { select: { role: true, amount: true } },
        employee: { select: { code: true, firstName: true, lastName: true, bankName: true, bankAccountNumber: true, iban: true, department: { select: { name: true } } } },
        run: { select: { status: true, period: { select: { name: true } } } },
      },
    });
    return slips.map((s) => {
      const of = (role: string) => s.lines.filter((l) => l.role === role).reduce((a, l) => a.plus(D(l.amount)), D(0)).toFixed(2);
      return {
        period: s.run.period.name,
        runStatus: s.run.status,
        code: s.employee.code,
        name: fullName(s.employee),
        department: s.employee.department?.name ?? null,
        basic: s.basic.toFixed(2),
        additions: s.totalAdditions.toFixed(2),
        gross: s.grossPay.toFixed(2),
        unpaid: of("ABSENCE"),
        pf: of("PF"),
        tax: of("TAX"),
        loan: of("LOAN"),
        deductions: s.totalDeductions.toFixed(2),
        net: s.netPay.toFixed(2),
        status: s.status,
        paidOn: iso(s.paidAt),
        bank: seesEmployees ? s.employee.bankName : null,
        account: seesEmployees ? (s.employee.iban ?? s.employee.bankAccountNumber) : null,
      };
    });
  },
};
