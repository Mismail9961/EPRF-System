import "server-only";

import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { D, toDbString } from "@/lib/money";
import type { OrgUnitInput, PayrollSettingsInput, SalaryComponentInput, TaxSlabsInput } from "@/lib/validations/payroll";
import { decimalString, nullable } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import type { Tx } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

/** The components payroll calculates itself, as named when the organisation was provisioned. */
export const SYSTEM_COMPONENTS = { OVERTIME: "Overtime", TAX: "Income Tax", LOAN: "Loan Repayment", ABSENCE: "Absence Deduction" } as const;

/** Settings, created with defaults on first use for organisations provisioned before payroll existed. */
export async function payrollSettings(ctx: TenantContext, tx: Tx | typeof db = db) {
  const found = await tx.payrollSettings.findUnique({ where: { organizationId: ctx.organizationId } });
  if (found) return found;
  const keys = await tx.ledgerAccount.findMany({
    where: { ...scope(ctx), systemKey: { in: ["SALARIES_EXPENSE", "SALARIES_PAYABLE", "PAYROLL_TAX_PAYABLE", "PROVIDENT_FUND_PAYABLE", "EMPLOYEE_LOAN_RECEIVABLE"] } },
    select: { id: true, systemKey: true },
  });
  const k = (key: string) => keys.find((a) => a.systemKey === key)?.id ?? null;
  return tx.payrollSettings.upsert({
    where: { organizationId: ctx.organizationId },
    update: {},
    create: {
      organizationId: ctx.organizationId,
      salariesExpenseAccountId: k("SALARIES_EXPENSE"),
      salariesPayableAccountId: k("SALARIES_PAYABLE"),
      taxPayableAccountId: k("PAYROLL_TAX_PAYABLE"),
      pfPayableAccountId: k("PROVIDENT_FUND_PAYABLE"),
      loanReceivableAccountId: k("EMPLOYEE_LOAN_RECEIVABLE"),
    },
  });
}

/** The five accounts payroll posts to; refuses to post until every one is set. */
export async function payrollAccounts(ctx: TenantContext, tx: Tx) {
  const s = await payrollSettings(ctx, tx);
  const accounts = { expense: s.salariesExpenseAccountId, payable: s.salariesPayableAccountId, tax: s.taxPayableAccountId, pf: s.pfPayableAccountId, loan: s.loanReceivableAccountId };
  if (Object.values(accounts).some((v) => !v)) throw new ConflictError("Choose every payroll account in Payroll Settings first.");
  return { settings: s, accounts: accounts as { expense: string; payable: string; tax: string; pf: string; loan: string } };
}

export async function savePayrollSettings(ctx: TenantContext, input: PayrollSettingsInput) {
  const ids = [input.salariesExpenseAccountId, input.salariesPayableAccountId, input.taxPayableAccountId, input.pfPayableAccountId, input.loanReceivableAccountId];
  const found = await db.ledgerAccount.count({ where: { ...scope(ctx), id: { in: ids }, isActive: true } });
  if (found !== new Set(ids).size) throw new ValidationError("Choose active accounts.");
  return db.$transaction(async (tx) => {
    const before = await payrollSettings(ctx, tx);
    const data = {
      payFrequency: input.payFrequency,
      workingDaysPerMonth: input.workingDaysPerMonth,
      workingHoursPerDay: decimalString(input.workingHoursPerDay),
      overtimeMultiplier: decimalString(input.overtimeMultiplier),
      halfDayDeductionFactor: decimalString(input.halfDayDeductionFactor),
      lateDaysPerAbsent: input.lateDaysPerAbsent,
      providentFundPercent: decimalString(input.providentFundPercent),
      salariesExpenseAccountId: input.salariesExpenseAccountId,
      salariesPayableAccountId: input.salariesPayableAccountId,
      taxPayableAccountId: input.taxPayableAccountId,
      pfPayableAccountId: input.pfPayableAccountId,
      loanReceivableAccountId: input.loanReceivableAccountId,
    };
    const after = await tx.payrollSettings.update({ where: { id: before.id }, data });
    await recordAudit(ctx, { action: "UPDATE", entity: "PayrollSettings", entityId: after.id, before, after, summary: "Updated payroll settings" }, tx);
    return { id: after.id };
  });
}

export async function taxSlabs(ctx: TenantContext, fiscalYearId: string | null) {
  return db.taxSlab.findMany({ where: { ...scope(ctx), fiscalYearId }, orderBy: [{ fromAmount: "asc" }] });
}

/** Slabs for the fiscal year holding `date`, falling back to slabs with no year. */
export async function slabsFor(ctx: TenantContext, tx: Tx, date: Date) {
  const fy = await tx.fiscalYear.findFirst({ where: { ...scope(ctx), startDate: { lte: date }, endDate: { gte: date } }, select: { id: true } });
  const own = fy ? await tx.taxSlab.findMany({ where: { ...scope(ctx), fiscalYearId: fy.id }, orderBy: { fromAmount: "asc" } }) : [];
  const rows = own.length ? own : await tx.taxSlab.findMany({ where: { ...scope(ctx), fiscalYearId: null }, orderBy: { fromAmount: "asc" } });
  return rows.map((s) => ({ from: s.fromAmount.toString(), to: s.toAmount?.toString() ?? null, rate: s.rate.toString(), fixed: s.fixedAmount.toString() }));
}

export async function saveTaxSlabs(ctx: TenantContext, input: TaxSlabsInput) {
  const fy = await db.fiscalYear.findFirst({ where: { id: input.fiscalYearId, ...scope(ctx) }, select: { id: true, name: true } });
  if (!fy) throw new NotFoundError("Fiscal year");
  const slabs = [...input.slabs].sort((a, b) => D(a.from).comparedTo(D(b.from)));
  slabs.forEach((s, i) => {
    if (s.to && !D(s.to).greaterThan(D(s.from))) throw new ValidationError(`Slab ${i + 1}: "To" must be above "From".`);
    const next = slabs[i + 1];
    if (next && (!s.to || !D(s.to).equals(D(next.from)))) throw new ValidationError(`Slab ${i + 1} must end where slab ${i + 2} starts.`);
  });
  return db.$transaction(async (tx) => {
    await tx.taxSlab.deleteMany({ where: { ...scope(ctx), fiscalYearId: fy.id } });
    await tx.taxSlab.createMany({
      data: slabs.map((s, i) => ({ organizationId: ctx.organizationId, fiscalYearId: fy.id, fromAmount: toDbString(D(s.from)), toAmount: s.to ? toDbString(D(s.to)) : null, rate: decimalString(s.rate), fixedAmount: decimalString(s.fixed), sortOrder: i })),
    });
    await recordAudit(ctx, { action: "UPDATE", entity: "TaxSlab", entityId: fy.id, after: slabs, summary: `Updated income tax slabs for ${fy.name}` }, tx);
    return { count: slabs.length };
  });
}

export async function orgUnits(ctx: TenantContext) {
  const [departments, designations] = await Promise.all([
    db.department.findMany({ where: scope(ctx), orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } }),
    db.designation.findMany({ where: scope(ctx), orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } }),
  ]);
  return { departments, designations };
}

export async function saveOrgUnit(ctx: TenantContext, input: OrgUnitInput) {
  const model = input.kind === "department" ? db.department : db.designation;
  const label = input.kind === "department" ? "department" : "designation";
  const clash = await (model as typeof db.department).findFirst({ where: { ...scope(ctx), name: { equals: input.name, mode: "insensitive" }, ...(input.id ? { NOT: { id: input.id } } : {}) } });
  if (clash) throw new ValidationError(`That ${label} already exists.`, { name: [`That ${label} already exists.`] });
  return db.$transaction(async (tx) => {
    const m = (input.kind === "department" ? tx.department : tx.designation) as typeof tx.department;
    if (input.id) {
      const found = await m.findFirst({ where: { id: input.id, ...scope(ctx) } });
      if (!found) throw new NotFoundError(label);
      await m.update({ where: { id: input.id }, data: { name: input.name } });
    }
    const row = input.id ? { id: input.id } : await m.create({ data: { organizationId: ctx.organizationId, name: input.name } });
    await recordAudit(ctx, { action: input.id ? "UPDATE" : "CREATE", entity: input.kind === "department" ? "Department" : "Designation", entityId: row.id, summary: `${input.id ? "Renamed" : "Added"} ${label} ${input.name}` }, tx);
    return { id: row.id };
  });
}

export async function deleteOrgUnit(ctx: TenantContext, kind: "department" | "designation", id: string) {
  return db.$transaction(async (tx) => {
    const m = (kind === "department" ? tx.department : tx.designation) as typeof tx.department;
    const found = await m.findFirst({ where: { id, ...scope(ctx) } });
    if (!found) throw new NotFoundError(kind);
    await m.delete({ where: { id } });
    await recordAudit(ctx, { action: "DELETE", entity: kind === "department" ? "Department" : "Designation", entityId: id, summary: `Removed ${kind} ${found.name}` }, tx);
    return { id };
  });
}

export async function listComponents(ctx: TenantContext) {
  return db.salaryComponent.findMany({
    where: scope(ctx),
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { ledgerAccount: { select: { code: true, name: true } }, _count: { select: { employeeComponents: true } } },
  });
}

export async function saveComponent(ctx: TenantContext, input: SalaryComponentInput) {
  if (input.ledgerAccountId && !(await db.ledgerAccount.findFirst({ where: { id: input.ledgerAccountId, ...scope(ctx) }, select: { id: true } }))) throw new NotFoundError("Account");
  const clash = await db.salaryComponent.findFirst({ where: { ...scope(ctx), name: { equals: input.name, mode: "insensitive" }, ...(input.id ? { NOT: { id: input.id } } : {}) } });
  if (clash) throw new ValidationError("A component with that name exists.", { name: ["A component with that name exists."] });
  return db.$transaction(async (tx) => {
    const data = {
      name: input.name,
      calcType: input.calcType,
      defaultValue: decimalString(input.defaultValue),
      isRecurring: input.isRecurring,
      isTaxable: input.kind === "ADDITION" ? input.isTaxable : false,
      affectsOvertime: input.kind === "ADDITION" ? input.affectsOvertime : false,
      ledgerAccountId: nullable(input.ledgerAccountId),
      sortOrder: input.sortOrder,
    };
    if (input.id) {
      const before = await tx.salaryComponent.findFirst({ where: { id: input.id, ...scope(ctx) } });
      if (!before) throw new NotFoundError("Component");
      if (before.isSystem) {
        // Payroll works these out itself and finds them by name: only the order (and the
        // overtime account) can change. Tax, loans and unpaid days post to the Settings accounts.
        await tx.salaryComponent.update({ where: { id: input.id }, data: { sortOrder: input.sortOrder, ...(before.name === SYSTEM_COMPONENTS.OVERTIME ? { ledgerAccountId: data.ledgerAccountId } : {}) } });
      } else {
        if (before.kind !== input.kind && before.id) {
          const used = await tx.employeeSalaryComponent.count({ where: { componentId: before.id } });
          if (used) throw new ConflictError("Employees use this component, so it can't switch between addition and deduction.");
        }
        await tx.salaryComponent.update({ where: { id: input.id }, data: { ...data, kind: input.kind } });
      }
      await recordAudit(ctx, { action: "UPDATE", entity: "SalaryComponent", entityId: input.id, before, after: data, summary: `Updated ${input.kind === "ADDITION" ? "addition" : "deduction"} ${input.name}` }, tx);
      return { id: input.id };
    }
    const row = await tx.salaryComponent.create({ data: { ...data, kind: input.kind, organizationId: ctx.organizationId } });
    await recordAudit(ctx, { action: "CREATE", entity: "SalaryComponent", entityId: row.id, after: data, summary: `Added ${input.kind === "ADDITION" ? "addition" : "deduction"} ${input.name}` }, tx);
    return { id: row.id };
  });
}

export async function setComponentActive(ctx: TenantContext, id: string, isActive: boolean) {
  return db.$transaction(async (tx) => {
    const c = await tx.salaryComponent.findFirst({ where: { id, ...scope(ctx) } });
    if (!c) throw new NotFoundError("Component");
    if (c.isSystem && !isActive) throw new ConflictError("Payroll needs this component; it can't be switched off.");
    await tx.salaryComponent.update({ where: { id }, data: { isActive } });
    await recordAudit(ctx, { action: "UPDATE", entity: "SalaryComponent", entityId: id, summary: `${isActive ? "Reactivated" : "Deactivated"} ${c.name}` }, tx);
    return { id };
  });
}

/** Components an employee can carry (system ones are worked out by payroll itself). */
export async function assignableComponents(ctx: TenantContext) {
  const rows = await db.salaryComponent.findMany({ where: { ...scope(ctx), isActive: true, isSystem: false }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  return rows.map((c) => ({ value: c.id, label: c.name, kind: c.kind, calcType: c.calcType, defaultValue: c.defaultValue.toString(), isRecurring: c.isRecurring }));
}
