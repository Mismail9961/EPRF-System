import "server-only";

import type { LeaveRequestStatus, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { countByYear, leaveDates, weeklyOffDays } from "@/lib/leave";
import { type ListParams, paginate } from "@/lib/list-params";
import { D } from "@/lib/money";
import { LEAVE_STATUSES, type LeaveEntitlementInput, type LeaveRequestInput, type LeaveTypeInput } from "@/lib/validations/payroll";
import { decimalString, nullable, parseDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import type { Tx } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

import { lockingPeriod } from "./attendance";
import { fullName } from "./employees";
import { payrollSettings } from "./setup";

/**
 * Leave (PLAN.md D36). Approving a request writes LEAVE attendance for its
 * working days, and attendance is what payroll reads, so there is one record
 * of who was away. Days taken are counted from attendance, never stored.
 */
export const LEAVE_SORTS = ["startDate", "created"] as const;

export async function listLeaveRequests(ctx: TenantContext, p: ListParams<(typeof LEAVE_SORTS)[number]>) {
  const where: Prisma.LeaveRequestWhereInput = {
    ...scope(ctx),
    ...((LEAVE_STATUSES as readonly string[]).includes(p.status) ? { status: p.status as LeaveRequestStatus } : {}),
    ...(p.extra.type ? { leaveTypeId: p.extra.type } : {}),
    ...(p.from ? { endDate: { gte: parseDate(p.from) } } : {}),
    ...(p.to ? { startDate: { lte: parseDate(p.to) } } : {}),
    ...(p.q ? { employee: { OR: [{ firstName: { contains: p.q, mode: "insensitive" } }, { lastName: { contains: p.q, mode: "insensitive" } }, { code: { contains: p.q, mode: "insensitive" } }] } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.leaveRequest.findMany({ where, orderBy: p.sort === "created" ? { createdAt: p.dir } : { startDate: p.dir }, ...paginate(p), include: { employee: { select: { id: true, code: true, firstName: true, lastName: true } }, leaveType: { select: { name: true, isPaid: true } } } }),
    db.leaveRequest.count({ where }),
  ]);
  return { rows, total };
}

export async function listLeaveTypes(ctx: TenantContext, activeOnly = false) {
  return db.leaveType.findMany({ where: { ...scope(ctx), ...(activeOnly ? { isActive: true } : {}) }, orderBy: [{ isActive: "desc" }, { name: "asc" }] });
}

const yearRange = (year: number) => ({ gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) });

async function balanceIn(tx: Tx | typeof db, employeeId: string, type: { id: string; daysPerYear: { toString(): string } }, year: number) {
  const [own, taken] = await Promise.all([
    tx.leaveBalance.findUnique({ where: { employeeId_leaveTypeId_year: { employeeId, leaveTypeId: type.id, year } }, select: { entitled: true } }),
    tx.attendance.count({ where: { employeeId, leaveTypeId: type.id, status: "LEAVE", date: yearRange(year) } }),
  ]);
  const entitled = D(own?.entitled ?? type.daysPerYear);
  return { entitled, taken, left: entitled.minus(taken) };
}

/** Entitled, taken and left, per employee and paid leave type, for a calendar year. */
export async function leaveBalances(ctx: TenantContext, year: number) {
  const [employees, types, own, taken] = await Promise.all([
    db.employee.findMany({ where: { ...scope(ctx), status: "ACTIVE", joiningDate: { lte: yearRange(year).lte } }, orderBy: { code: "asc" }, select: { id: true, code: true, firstName: true, lastName: true } }),
    db.leaveType.findMany({ where: { ...scope(ctx), isActive: true }, orderBy: [{ isPaid: "desc" }, { name: "asc" }] }),
    db.leaveBalance.findMany({ where: { year, employee: scope(ctx) } }),
    db.attendance.groupBy({ by: ["employeeId", "leaveTypeId"], where: { ...scope(ctx), status: "LEAVE", leaveTypeId: { not: null }, date: yearRange(year) }, _count: { _all: true } }),
  ]);
  const key = (e: string, t: string | null) => `${e}|${t}`;
  const ownMap = new Map(own.map((o) => [key(o.employeeId, o.leaveTypeId), D(o.entitled)]));
  const takenMap = new Map(taken.map((t) => [key(t.employeeId, t.leaveTypeId), t._count._all]));
  return {
    types,
    rows: employees.map((e) => ({
      id: e.id,
      code: e.code,
      name: fullName(e),
      cells: types.map((t) => {
        const entitled = ownMap.get(key(e.id, t.id)) ?? D(t.daysPerYear);
        const used = takenMap.get(key(e.id, t.id)) ?? 0;
        return { typeId: t.id, entitled, taken: used, left: entitled.minus(used) };
      }),
    })),
  };
}

export async function createLeaveRequest(ctx: TenantContext, input: LeaveRequestInput) {
  const start = parseDate(input.startDate);
  const end = parseDate(input.endDate);
  const settings = await payrollSettings(ctx);
  const dates = leaveDates(start, end, weeklyOffDays(settings.workingDaysPerMonth));
  if (!dates.length) throw new ValidationError("Those dates are all days off.", { endDate: ["No working days in this range."] });
  return db.$transaction(async (tx) => {
    // Locking the employee keeps two overlapping requests from both getting in.
    await tx.$queryRaw`SELECT "id" FROM "employee" WHERE "id" = ${input.employeeId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
    const [employee, type] = await Promise.all([
      tx.employee.findFirst({ where: { id: input.employeeId, ...scope(ctx) } }),
      tx.leaveType.findFirst({ where: { id: input.leaveTypeId, ...scope(ctx), isActive: true } }),
    ]);
    if (!employee) throw new NotFoundError("Employee");
    if (!type) throw new NotFoundError("Leave type");
    if (start < employee.joiningDate || (employee.leavingDate && end > employee.leavingDate)) throw new ValidationError(`${fullName(employee)} is not employed for all of those dates.`, { startDate: ["Outside their employment."] });
    const overlap = await tx.leaveRequest.findFirst({ where: { employeeId: employee.id, status: { in: ["PENDING", "APPROVED"] }, startDate: { lte: end }, endDate: { gte: start } } });
    if (overlap) throw new ConflictError(`${fullName(employee)} already has ${overlap.status.toLowerCase()} leave in those dates.`);
    const row = await tx.leaveRequest.create({ data: { organizationId: ctx.organizationId, employeeId: employee.id, leaveTypeId: type.id, startDate: start, endDate: end, days: String(dates.length), reason: nullable(input.reason) } });
    await recordAudit(ctx, { action: "CREATE", entity: "LeaveRequest", entityId: row.id, after: row, summary: `Requested ${dates.length} day(s) of ${type.name} for ${fullName(employee)}` }, tx);
    return { id: row.id };
  });
}

async function lockRequest(tx: Tx, ctx: TenantContext, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "leave_request" WHERE "id" = ${id} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  const r = await tx.leaveRequest.findFirst({ where: { id, ...scope(ctx) }, include: { employee: true, leaveType: true } });
  if (!r) throw new NotFoundError("Leave request");
  return r;
}

async function assertUnlocked(tx: Tx, ctx: TenantContext, start: Date, end: Date) {
  const locked = await lockingPeriod(ctx, start, end, tx);
  if (locked) throw new ConflictError(`Payroll for ${locked} is approved or closed, so its attendance is fixed. Reopen the run to change it.`);
}

export async function approveLeave(ctx: TenantContext, id: string) {
  const settings = await payrollSettings(ctx);
  return db.$transaction(async (tx) => {
    const r = await lockRequest(tx, ctx, id);
    if (r.status !== "PENDING") throw new ConflictError(`This request is already ${r.status.toLowerCase()}.`);
    await assertUnlocked(tx, ctx, r.startDate, r.endDate);
    // Two requests of one person must not both see the same balance.
    await tx.$queryRaw`SELECT "id" FROM "employee" WHERE "id" = ${r.employeeId} FOR UPDATE`;
    const dates = leaveDates(r.startDate, r.endDate, weeklyOffDays(settings.workingDaysPerMonth));
    if (r.leaveType.isPaid) {
      for (const [year, days] of countByYear(dates)) {
        const already = await tx.attendance.count({ where: { employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, status: "LEAVE", date: { in: dates.filter((d) => d.getUTCFullYear() === year) } } });
        const b = await balanceIn(tx, r.employeeId, r.leaveType, year);
        if (b.left.plus(already).lessThan(days)) throw new ConflictError(`${fullName(r.employee)} has ${b.left.toString()} day(s) of ${r.leaveType.name} left in ${year}; this needs ${days}. Raise the entitlement or use unpaid leave.`);
      }
    }
    for (const date of dates) {
      const data = { status: "LEAVE" as const, leaveTypeId: r.leaveTypeId, overtimeHours: "0", hoursWorked: "0", note: r.reason };
      await tx.attendance.upsert({ where: { employeeId_date: { employeeId: r.employeeId, date } }, update: data, create: { ...data, organizationId: ctx.organizationId, employeeId: r.employeeId, date } });
    }
    await tx.leaveRequest.update({ where: { id }, data: { status: "APPROVED", decidedAt: new Date(), days: String(dates.length) } });
    await recordAudit(ctx, { action: "APPROVE", entity: "LeaveRequest", entityId: id, summary: `Approved ${dates.length} day(s) of ${r.leaveType.name} for ${fullName(r.employee)}` }, tx);
    return { id };
  });
}

export async function rejectLeave(ctx: TenantContext, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    const r = await lockRequest(tx, ctx, id);
    if (r.status !== "PENDING") throw new ConflictError(`This request is already ${r.status.toLowerCase()}.`);
    await tx.leaveRequest.update({ where: { id }, data: { status: "REJECTED", decidedAt: new Date() } });
    await recordAudit(ctx, { action: "UPDATE", entity: "LeaveRequest", entityId: id, summary: `Rejected ${r.leaveType.name} for ${fullName(r.employee)}: ${reason}` }, tx);
    return { id };
  });
}

/** Withdraw a request. Approved leave is also taken off the attendance sheet. */
export async function cancelLeave(ctx: TenantContext, id: string) {
  return db.$transaction(async (tx) => {
    const r = await lockRequest(tx, ctx, id);
    if (r.status !== "PENDING" && r.status !== "APPROVED") throw new ConflictError(`This request is already ${r.status.toLowerCase()}.`);
    if (r.status === "APPROVED") {
      await assertUnlocked(tx, ctx, r.startDate, r.endDate);
      await tx.attendance.deleteMany({ where: { ...scope(ctx), employeeId: r.employeeId, status: "LEAVE", leaveTypeId: r.leaveTypeId, date: { gte: r.startDate, lte: r.endDate } } });
    }
    await tx.leaveRequest.update({ where: { id }, data: { status: "CANCELLED", decidedAt: new Date() } });
    await recordAudit(ctx, { action: "UPDATE", entity: "LeaveRequest", entityId: id, before: { status: r.status }, after: { status: "CANCELLED" }, summary: `Cancelled ${r.leaveType.name} for ${fullName(r.employee)}` }, tx);
    return { id };
  });
}

export async function saveLeaveType(ctx: TenantContext, input: LeaveTypeInput) {
  return db.$transaction(async (tx) => {
    const clash = await tx.leaveType.findFirst({ where: { ...scope(ctx), name: { equals: input.name, mode: "insensitive" }, ...(input.id ? { NOT: { id: input.id } } : {}) } });
    if (clash) throw new ValidationError("Another leave type has this name.", { name: ["Already used."] });
    const data = { name: input.name, daysPerYear: decimalString(input.daysPerYear), isPaid: input.isPaid, isActive: input.isActive };
    const before = input.id ? await tx.leaveType.findFirst({ where: { id: input.id, ...scope(ctx) } }) : null;
    if (input.id && !before) throw new NotFoundError("Leave type");
    // Paid or unpaid decides pay, so it is fixed once anyone has taken the leave.
    if (before && before.isPaid !== input.isPaid && (await tx.attendance.count({ where: { leaveTypeId: before.id } }))) throw new ConflictError(`${before.name} has been taken, so it can't switch between paid and unpaid. Add a new leave type instead.`);
    const row = before ? await tx.leaveType.update({ where: { id: before.id }, data }) : await tx.leaveType.create({ data: { ...data, organizationId: ctx.organizationId } });
    await recordAudit(ctx, { action: before ? "UPDATE" : "CREATE", entity: "LeaveType", entityId: row.id, before, after: row, summary: `${before ? "Updated" : "Added"} leave type ${row.name}` }, tx);
    return { id: row.id };
  });
}

export async function saveEntitlement(ctx: TenantContext, input: LeaveEntitlementInput) {
  const [employee, type] = await Promise.all([
    db.employee.findFirst({ where: { id: input.employeeId, ...scope(ctx) }, select: { id: true, firstName: true, lastName: true } }),
    db.leaveType.findFirst({ where: { id: input.leaveTypeId, ...scope(ctx) }, select: { id: true, name: true } }),
  ]);
  if (!employee) throw new NotFoundError("Employee");
  if (!type) throw new NotFoundError("Leave type");
  return db.$transaction(async (tx) => {
    const where = { employeeId_leaveTypeId_year: { employeeId: employee.id, leaveTypeId: type.id, year: input.year } };
    const entitled = decimalString(input.entitled);
    const before = await tx.leaveBalance.findUnique({ where });
    const row = await tx.leaveBalance.upsert({ where, update: { entitled }, create: { employeeId: employee.id, leaveTypeId: type.id, year: input.year, entitled } });
    await recordAudit(ctx, { action: "UPDATE", entity: "LeaveBalance", entityId: row.id, before, after: row, summary: `Set ${fullName(employee)}'s ${type.name} for ${input.year} to ${entitled} days` }, tx);
    return { id: row.id };
  });
}
