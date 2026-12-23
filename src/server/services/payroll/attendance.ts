import "server-only";

import { db } from "@/lib/db";
import { ConflictError, ValidationError } from "@/lib/errors";
import { D } from "@/lib/money";
import type { AttendanceInput } from "@/lib/validations/payroll";
import { decimalString, nullable, parseDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import type { Tx } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

/** Employees on the books on `date`, with what is already recorded for them that day. */
export async function attendanceSheet(ctx: TenantContext, isoDate: string) {
  const date = parseDate(isoDate);
  const [employees, records, leaveTypes, lockedBy] = await Promise.all([
    db.employee.findMany({
      where: { ...scope(ctx), joiningDate: { lte: date }, status: { not: "INACTIVE" }, OR: [{ leavingDate: null }, { leavingDate: { gte: date } }] },
      orderBy: [{ code: "asc" }],
      select: { id: true, code: true, firstName: true, lastName: true, department: { select: { name: true } } },
    }),
    db.attendance.findMany({ where: { ...scope(ctx), date } }),
    db.leaveType.findMany({ where: { ...scope(ctx), isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, isPaid: true } }),
    lockingPeriod(ctx, date),
  ]);
  const byEmployee = new Map(records.map((r) => [r.employeeId, r]));
  return {
    lockedBy,
    leaveTypes,
    rows: employees.map((e) => {
      const r = byEmployee.get(e.id);
      return {
        employeeId: e.id,
        code: e.code,
        name: `${e.firstName} ${e.lastName}`.trim(),
        department: e.department?.name ?? "",
        recorded: Boolean(r),
        status: r?.status ?? "PRESENT",
        overtimeHours: r && !r.overtimeHours.isZero() ? r.overtimeHours.toString() : "",
        leaveTypeId: r?.leaveTypeId ?? "",
        note: r?.note ?? "",
      };
    }),
  };
}

/** Attendance feeds payroll, so once a period's run is approved its days are fixed until the run is reopened. */
export async function lockingPeriod(ctx: TenantContext, date: Date, until: Date = date, tx: Tx | typeof db = db) {
  const period = await tx.payrollPeriod.findFirst({
    where: { ...scope(ctx), startDate: { lte: until }, endDate: { gte: date }, OR: [{ status: "CLOSED" }, { runs: { some: { status: { in: ["APPROVED", "POSTED", "PAID"] } } } }] },
    select: { name: true },
  });
  return period?.name ?? null;
}

export async function saveAttendance(ctx: TenantContext, input: AttendanceInput) {
  const date = parseDate(input.date);
  const locked = await lockingPeriod(ctx, date);
  if (locked) throw new ConflictError(`Payroll for ${locked} is approved or closed, so its attendance is fixed. Reopen the run to change it.`);
  const ids = [...new Set(input.rows.map((r) => r.employeeId))];
  if (ids.length !== input.rows.length) throw new ValidationError("An employee appears twice.");
  const found = await db.employee.count({ where: { ...scope(ctx), id: { in: ids } } });
  if (found !== ids.length) throw new ValidationError("One of the employees was not found.");
  const leaveIds = [...new Set(input.rows.map((r) => r.leaveTypeId).filter(Boolean))];
  if (leaveIds.length && (await db.leaveType.count({ where: { ...scope(ctx), id: { in: leaveIds } } })) !== leaveIds.length) throw new ValidationError("Choose a valid leave type.");

  return db.$transaction(
    async (tx) => {
      for (const r of input.rows) {
        const data = {
          status: r.status,
          overtimeHours: decimalString(r.overtimeHours),
          leaveTypeId: r.status === "LEAVE" ? nullable(r.leaveTypeId) : null,
          note: nullable(r.note),
        };
        await tx.attendance.upsert({
          where: { employeeId_date: { employeeId: r.employeeId, date } },
          update: data,
          create: { ...data, organizationId: ctx.organizationId, employeeId: r.employeeId, date },
        });
      }
      const counts = input.rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});
      await recordAudit(ctx, { action: "UPDATE", entity: "Attendance", entityId: input.date, after: counts, summary: `Recorded attendance for ${input.date} (${input.rows.length} employees)` }, tx);
      return { count: input.rows.length };
    },
    { timeout: 60_000 },
  );
}

/** Per-employee totals for a date range: what payroll will see. */
export async function attendanceSummary(ctx: TenantContext, fromIso: string, toIso: string) {
  const from = parseDate(fromIso);
  const to = parseDate(toIso);
  const [rows, employees] = await Promise.all([
    db.attendance.findMany({ where: { ...scope(ctx), date: { gte: from, lte: to } }, select: { employeeId: true, status: true, overtimeHours: true, leaveType: { select: { isPaid: true } } } }),
    db.employee.findMany({ where: { ...scope(ctx), joiningDate: { lte: to }, OR: [{ leavingDate: null }, { leavingDate: { gte: from } }] }, orderBy: { code: "asc" }, select: { id: true, code: true, firstName: true, lastName: true } }),
  ]);
  return employees.map((e) => {
    const mine = rows.filter((r) => r.employeeId === e.id);
    const n = (s: string) => mine.filter((r) => r.status === s).length;
    return {
      id: e.id,
      code: e.code,
      name: `${e.firstName} ${e.lastName}`.trim(),
      recorded: mine.length,
      present: n("PRESENT"),
      late: n("LATE"),
      halfDay: n("HALF_DAY"),
      absent: n("ABSENT"),
      paidLeave: mine.filter((r) => r.status === "LEAVE" && (!r.leaveType || r.leaveType.isPaid)).length,
      unpaidLeave: mine.filter((r) => r.status === "LEAVE" && r.leaveType && !r.leaveType.isPaid).length,
      overtime: mine.reduce((s, r) => s.plus(D(r.overtimeHours)), D(0)),
    };
  });
}
