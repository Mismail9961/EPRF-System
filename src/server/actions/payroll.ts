"use server";

import { z } from "zod";

import { isoDate } from "@/lib/validations/common";
import {
  attendanceSchema,
  employeeSchema,
  generatePeriodsSchema,
  leaveEntitlementSchema,
  leaveRequestSchema,
  leaveTypeSchema,
  payslipJobSchema,
  loanSchema,
  oneOffSchema,
  orgUnitSchema,
  paySlipsSchema,
  payrollSettingsSchema,
  periodSchema,
  reasonSchema,
  runPayrollSchema,
  salaryComponentSchema,
  taxSlabsSchema,
} from "@/lib/validations/payroll";
import { defineAction, idInput } from "@/server/action";
import * as attendance from "@/server/services/payroll/attendance";
import * as employees from "@/server/services/payroll/employees";
import * as leave from "@/server/services/payroll/leave";
import * as payments from "@/server/services/payroll/payments";
import * as periods from "@/server/services/payroll/periods";
import * as runs from "@/server/services/payroll/runs";
import * as setup from "@/server/services/payroll/setup";

// Employees
export const saveEmployee = defineAction(employeeSchema, ["employees", "create"], async (ctx, input) => employees.saveEmployee(ctx, input));
export const setEmployeeStatus = defineAction(
  z.object({ id: z.string().min(1), status: z.enum(["ACTIVE", "INACTIVE", "TERMINATED"]), leavingDate: z.union([isoDate("Leaving date"), z.literal("")]).optional() }),
  ["employees", "edit"],
  async (ctx, { id, status, leavingDate }) => employees.setEmployeeStatus(ctx, id, status, leavingDate || undefined),
);

// Setup
export const savePayrollSettings = defineAction(payrollSettingsSchema, ["payroll", "edit"], async (ctx, input) => setup.savePayrollSettings(ctx, input));
export const saveTaxSlabs = defineAction(taxSlabsSchema, ["payroll", "edit"], async (ctx, input) => setup.saveTaxSlabs(ctx, input));
export const saveOrgUnit = defineAction(orgUnitSchema, ["employees", "edit"], async (ctx, input) => setup.saveOrgUnit(ctx, input));
export const deleteOrgUnit = defineAction(z.object({ id: z.string().min(1), kind: z.enum(["department", "designation"]) }), ["employees", "edit"], async (ctx, { id, kind }) => setup.deleteOrgUnit(ctx, kind, id));
export const saveComponent = defineAction(salaryComponentSchema, ["payroll", "edit"], async (ctx, input) => setup.saveComponent(ctx, input));
export const setComponentActive = defineAction(z.object({ id: z.string().min(1), isActive: z.boolean() }), ["payroll", "edit"], async (ctx, { id, isActive }) => setup.setComponentActive(ctx, id, isActive));

// Periods
export const savePeriod = defineAction(periodSchema, ["payroll", "edit"], async (ctx, input) => periods.savePeriod(ctx, input));
export const generatePeriods = defineAction(generatePeriodsSchema, ["payroll", "edit"], async (ctx, { year, payDay }) => periods.generateYear(ctx, year, payDay));
export const deletePeriod = defineAction(idInput, ["payroll", "delete"], async (ctx, { id }) => periods.deletePeriod(ctx, id));
export const closePeriod = defineAction(idInput, ["payroll", "approve"], async (ctx, { id }) => periods.setPeriodClosed(ctx, id, true));
export const reopenPeriod = defineAction(idInput, ["payroll", "approve"], async (ctx, { id }) => periods.setPeriodClosed(ctx, id, false));

// Runs
export const generateRun = defineAction(runPayrollSchema, ["payroll", "create"], async (ctx, { periodId }) => runs.generateRun(ctx, periodId));
export const recalculateRun = defineAction(z.object({ id: z.string().min(1), employeeId: z.string().optional() }), ["payroll", "create"], async (ctx, { id, employeeId }) => runs.recalculateRun(ctx, id, employeeId || undefined));
export const removeFromRun = defineAction(z.object({ id: z.string().min(1), payslipId: z.string().min(1) }), ["payroll", "create"], async (ctx, { id, payslipId }) => runs.removeFromRun(ctx, id, payslipId));
export const addOneOff = defineAction(oneOffSchema, ["payroll", "create"], async (ctx, input) => runs.addOneOff(ctx, input));
export const removeOneOff = defineAction(z.object({ id: z.string().min(1), oneOffId: z.string().min(1) }), ["payroll", "create"], async (ctx, { id, oneOffId }) => runs.removeOneOff(ctx, id, oneOffId));
export const approveRun = defineAction(idInput, ["payroll", "approve"], async (ctx, { id }) => runs.approveRun(ctx, id));
export const reopenRun = defineAction(idInput, ["payroll", "approve"], async (ctx, { id }) => runs.reopenRun(ctx, id));
export const postRun = defineAction(idInput, ["payroll", "approve"], async (ctx, { id }) => runs.postRun(ctx, id));
export const voidRun = defineAction(reasonSchema, ["payroll", "delete"], async (ctx, { id, reason }) => runs.voidRun(ctx, id, reason));
export const discardRun = defineAction(idInput, ["payroll", "delete"], async (ctx, { id }) => runs.discardRun(ctx, id));

// Payments and loans
export const paySalaries = defineAction(paySlipsSchema, ["payroll", "approve"], async (ctx, input) => payments.paySlips(ctx, input));
export const voidSalaryPayment = defineAction(reasonSchema, ["payroll", "delete"], async (ctx, { id, reason }) => payments.voidSalaryPayment(ctx, id, reason));
export const createLoan = defineAction(loanSchema, ["payroll", "create"], async (ctx, input) => payments.createLoan(ctx, input));
export const cancelLoan = defineAction(reasonSchema, ["payroll", "delete"], async (ctx, { id, reason }) => payments.cancelLoan(ctx, id, reason));

// Attendance
export const saveAttendance = defineAction(attendanceSchema, ["payroll", "create"], async (ctx, input) => attendance.saveAttendance(ctx, input));
export const setPayslipJob = defineAction(payslipJobSchema, ["payroll", "create"], async (ctx, input) => runs.setPayslipJob(ctx, input));

// Leave
export const createLeaveRequest = defineAction(leaveRequestSchema, ["payroll", "create"], async (ctx, input) => leave.createLeaveRequest(ctx, input));
export const approveLeave = defineAction(idInput, ["payroll", "approve"], async (ctx, { id }) => leave.approveLeave(ctx, id));
export const rejectLeave = defineAction(reasonSchema, ["payroll", "approve"], async (ctx, { id, reason }) => leave.rejectLeave(ctx, id, reason));
export const cancelLeave = defineAction(idInput, ["payroll", "approve"], async (ctx, { id }) => leave.cancelLeave(ctx, id));
export const saveLeaveType = defineAction(leaveTypeSchema, ["payroll", "edit"], async (ctx, input) => leave.saveLeaveType(ctx, input));
export const saveLeaveEntitlement = defineAction(leaveEntitlementSchema, ["payroll", "edit"], async (ctx, input) => leave.saveEntitlement(ctx, input));
