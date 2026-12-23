import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { type ListParams, paginate } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { type EmployeeInput } from "@/lib/validations/payroll";
import { decimalString, nullable, parseDate, parseOptionalDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { nextNumber, peekNumber } from "@/server/services/numbering";
import { type TenantContext, scope } from "@/server/tenant";

export const EMPLOYEE_SORTS = ["code", "name", "joiningDate", "basicSalary"] as const;

export const fullName = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`.trim();

export function employeeWhere(ctx: TenantContext, p: ListParams): Prisma.EmployeeWhereInput {
  return {
    ...scope(ctx),
    ...(p.status === "ACTIVE" || p.status === "INACTIVE" || p.status === "TERMINATED" ? { status: p.status } : {}),
    ...(p.extra.department ? { departmentId: p.extra.department } : {}),
    ...(p.extra.designation ? { designationId: p.extra.designation } : {}),
    ...(p.q
      ? { OR: [{ code: { contains: p.q, mode: "insensitive" } }, { firstName: { contains: p.q, mode: "insensitive" } }, { lastName: { contains: p.q, mode: "insensitive" } }, { email: { contains: p.q, mode: "insensitive" } }, { phone: { contains: p.q } }, { cnic: { contains: p.q } }] }
      : {}),
  };
}

export async function listEmployees(ctx: TenantContext, p: ListParams<(typeof EMPLOYEE_SORTS)[number]>) {
  const where = employeeWhere(ctx, p);
  const orderBy: Prisma.EmployeeOrderByWithRelationInput[] =
    p.sort === "name" ? [{ firstName: p.dir }, { lastName: p.dir }] : p.sort === "joiningDate" ? [{ joiningDate: p.dir }] : p.sort === "basicSalary" ? [{ basicSalary: p.dir }] : [{ code: p.dir }];
  const [rows, total] = await Promise.all([
    db.employee.findMany({ where, orderBy, ...paginate(p), include: { department: { select: { name: true } }, designation: { select: { name: true } } } }),
    db.employee.count({ where }),
  ]);
  return { rows, total };
}

export async function getEmployee(ctx: TenantContext, id: string) {
  const e = await db.employee.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      department: { select: { id: true, name: true } },
      designation: { select: { id: true, name: true } },
      salaryComponents: { where: { isRecurring: true }, orderBy: { createdAt: "asc" }, include: { component: { select: { id: true, name: true, kind: true } } } },
      loans: { orderBy: { startDate: "desc" }, include: { installments: { orderBy: { date: "desc" }, take: 12 } } },
      payslips: {
        where: { run: { status: { not: "VOID" } } },
        orderBy: { run: { period: { startDate: "desc" } } },
        take: 24,
        include: { run: { select: { id: true, status: true, period: { select: { name: true, payDate: true } } } } },
      },
    },
  });
  if (!e) throw new NotFoundError("Employee");
  return e;
}

export async function employeeOptions(ctx: TenantContext, opts: { activeOnly?: boolean } = { activeOnly: true }) {
  const rows = await db.employee.findMany({
    where: { ...scope(ctx), ...(opts.activeOnly ? { status: "ACTIVE" } : {}) },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    select: { id: true, code: true, firstName: true, lastName: true, department: { select: { name: true } } },
  });
  return rows.map((e) => ({ value: e.id, label: fullName(e), hint: [e.code, e.department?.name].filter(Boolean).join(" · ") }));
}

export async function suggestEmployeeCode(ctx: TenantContext) {
  return db.$transaction((tx) => peekNumber(tx, ctx.organizationId, "EMPLOYEE")).catch(() => "");
}

async function assertRefs(ctx: TenantContext, input: EmployeeInput) {
  const [dep, des, comps] = await Promise.all([
    input.departmentId ? db.department.count({ where: { id: input.departmentId, ...scope(ctx) } }) : 1,
    input.designationId ? db.designation.count({ where: { id: input.designationId, ...scope(ctx) } }) : 1,
    input.components.length ? db.salaryComponent.count({ where: { ...scope(ctx), id: { in: input.components.map((c) => c.componentId) }, isSystem: false } }) : 0,
  ]);
  if (!dep) throw new NotFoundError("Department");
  if (!des) throw new NotFoundError("Designation");
  if (comps !== input.components.length) throw new ValidationError("One of the components is not available.");
}

/**
 * Save an employee and their recurring pay components. The recurring set is
 * replaced as a whole; payslips already generated keep their own lines, so
 * history is not rewritten.
 */
export async function saveEmployee(ctx: TenantContext, input: EmployeeInput) {
  if (input.id && !can(ctx.permissions, "employees", "edit")) throw new ForbiddenError();
  await assertRefs(ctx, input);
  const code = input.code.trim();
  const clash = await db.employee.findFirst({ where: { ...scope(ctx), code: { equals: code, mode: "insensitive" }, ...(input.id ? { NOT: { id: input.id } } : {}) }, select: { id: true } });
  if (clash) throw new ValidationError("Another employee has this code.", { code: ["Another employee has this code."] });

  return db.$transaction(async (tx) => {
    const data = {
      firstName: input.firstName,
      lastName: input.lastName,
      email: nullable(input.email),
      phone: nullable(input.phone),
      cnic: nullable(input.cnic),
      dateOfBirth: parseOptionalDate(input.dateOfBirth),
      gender: input.gender || null,
      addressLine1: nullable(input.addressLine1),
      city: nullable(input.city),
      departmentId: nullable(input.departmentId),
      designationId: nullable(input.designationId),
      joiningDate: parseDate(input.joiningDate),
      leavingDate: parseOptionalDate(input.leavingDate),
      status: input.status,
      bankName: nullable(input.bankName),
      bankAccountNumber: nullable(input.bankAccountNumber),
      iban: nullable(input.iban),
      basicSalary: decimalString(input.basicSalary),
      payFrequency: input.payFrequency,
      notes: nullable(input.notes),
    };
    let id = input.id;
    if (id) {
      const before = await tx.employee.findFirst({ where: { id, ...scope(ctx) } });
      if (!before) throw new NotFoundError("Employee");
      await tx.employee.update({ where: { id }, data: { ...data, code } });
      await tx.employeeSalaryComponent.deleteMany({ where: { employeeId: id, isRecurring: true } });
      await recordAudit(ctx, { action: "UPDATE", entity: "Employee", entityId: id, before, after: { ...data, components: input.components }, summary: `Updated employee ${code} ${input.firstName} ${input.lastName}`.trim() }, tx);
    } else {
      // Consume the series only when the suggested code was kept.
      const suggested = await peekNumber(tx, ctx.organizationId, "EMPLOYEE");
      if (suggested && suggested.toLowerCase() === code.toLowerCase()) await nextNumber(tx, ctx.organizationId, "EMPLOYEE");
      const finalCode = code;
      const row = await tx.employee.create({ data: { ...data, code: finalCode, organizationId: ctx.organizationId } });
      id = row.id;
      await recordAudit(ctx, { action: "CREATE", entity: "Employee", entityId: id, after: { ...data, components: input.components }, summary: `Added employee ${finalCode} ${input.firstName} ${input.lastName}`.trim() }, tx);
    }
    if (input.components.length) {
      await tx.employeeSalaryComponent.createMany({
        data: input.components.map((c) => ({ employeeId: id, componentId: c.componentId, calcType: c.calcType, value: decimalString(c.value), isRecurring: true, effectiveFrom: data.joiningDate })),
      });
    }
    return { id };
  });
}

export async function setEmployeeStatus(ctx: TenantContext, id: string, status: "ACTIVE" | "INACTIVE" | "TERMINATED", leavingDate?: string) {
  return db.$transaction(async (tx) => {
    const e = await tx.employee.findFirst({ where: { id, ...scope(ctx) } });
    if (!e) throw new NotFoundError("Employee");
    await tx.employee.update({ where: { id }, data: { status, ...(status === "TERMINATED" ? { leavingDate: leavingDate ? parseDate(leavingDate) : (e.leavingDate ?? new Date()) } : {}) } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Employee", entityId: id, before: { status: e.status }, after: { status }, summary: `Marked ${fullName(e)} ${status.toLowerCase()}` }, tx);
    return { id };
  });
}

/** The form's values for an employee, or for a new one. */
export async function employeeFormValues(ctx: TenantContext, id?: string): Promise<EmployeeInput> {
  if (!id) {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
    const settings = await db.payrollSettings.findUnique({ where: { organizationId: ctx.organizationId }, select: { payFrequency: true } });
    return {
      id: "", code: await suggestEmployeeCode(ctx) ?? "", firstName: "", lastName: "", email: "", phone: "", cnic: "", dateOfBirth: "", gender: "", addressLine1: "", city: "",
      departmentId: "", designationId: "", joiningDate: today, leavingDate: "", status: "ACTIVE", bankName: "", bankAccountNumber: "", iban: "", basicSalary: "",
      payFrequency: settings?.payFrequency ?? "MONTHLY", notes: "", components: [],
    };
  }
  const e = await getEmployee(ctx, id);
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  return {
    id: e.id, code: e.code, firstName: e.firstName, lastName: e.lastName, email: e.email ?? "", phone: e.phone ?? "", cnic: e.cnic ?? "", dateOfBirth: iso(e.dateOfBirth),
    gender: e.gender ?? "", addressLine1: e.addressLine1 ?? "", city: e.city ?? "", departmentId: e.departmentId ?? "", designationId: e.designationId ?? "",
    joiningDate: iso(e.joiningDate), leavingDate: iso(e.leavingDate), status: e.status, bankName: e.bankName ?? "", bankAccountNumber: e.bankAccountNumber ?? "", iban: e.iban ?? "",
    basicSalary: e.basicSalary.toString(), payFrequency: e.payFrequency, notes: e.notes ?? "",
    components: e.salaryComponents.map((c) => ({ componentId: c.componentId, calcType: c.calcType, value: c.value.toString() })),
  };
}

export async function orgUnitOptions(ctx: TenantContext) {
  const [d, g] = await Promise.all([
    db.department.findMany({ where: scope(ctx), orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.designation.findMany({ where: scope(ctx), orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { departments: d.map((x) => ({ value: x.id, label: x.name })), designations: g.map((x) => ({ value: x.id, label: x.name })) };
}
