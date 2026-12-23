import { z } from "zod";

import { isoDate, money, optionalEmail, optionalId, optionalIsoDate, optionalMoney, optionalText, positiveMoney, requiredId, requiredText } from "./common";

export const PAY_FREQUENCIES = ["MONTHLY", "FORTNIGHTLY", "WEEKLY"] as const;
export const FREQUENCY_LABELS: Record<(typeof PAY_FREQUENCIES)[number], string> = { MONTHLY: "Monthly", FORTNIGHTLY: "Fortnightly", WEEKLY: "Weekly" };
export const CALC_TYPES = ["FIXED", "PERCENT_OF_BASIC", "PERCENT_OF_GROSS"] as const;
export const CALC_LABELS: Record<(typeof CALC_TYPES)[number], string> = { FIXED: "Fixed amount", PERCENT_OF_BASIC: "% of basic", PERCENT_OF_GROSS: "% of gross" };
export const ATTENDANCE_STATUSES = ["PRESENT", "ABSENT", "LEAVE", "HALF_DAY", "LATE", "HOLIDAY", "WEEKEND"] as const;
export const ATTENDANCE_LABELS: Record<(typeof ATTENDANCE_STATUSES)[number], string> = {
  PRESENT: "Present",
  ABSENT: "Absent",
  LEAVE: "Leave",
  HALF_DAY: "Half day",
  LATE: "Late",
  HOLIDAY: "Holiday",
  WEEKEND: "Weekend",
};

const percentOk = (v: string) => v === "" || Number(v.replace(/,/g, "")) <= 100;

export const employeeComponentSchema = z.object({
  componentId: requiredId("Component"),
  calcType: z.enum(CALC_TYPES),
  value: money("Value"),
});

export const employeeSchema = z
  .object({
    id: z.string().trim(),
    code: requiredText("Employee code", 20),
    firstName: requiredText("First name", 80),
    lastName: optionalText("Last name", 80),
    email: optionalEmail(),
    phone: optionalText("Phone", 40),
    cnic: optionalText("CNIC", 20),
    dateOfBirth: optionalIsoDate("Date of birth"),
    gender: z.enum(["", "MALE", "FEMALE", "OTHER"]),
    addressLine1: optionalText("Address", 200),
    city: optionalText("City", 80),
    departmentId: optionalId(),
    designationId: optionalId(),
    joiningDate: isoDate("Joining date"),
    leavingDate: optionalIsoDate("Leaving date"),
    status: z.enum(["ACTIVE", "INACTIVE", "TERMINATED"]),
    bankName: optionalText("Bank", 120),
    bankAccountNumber: optionalText("Account number", 60),
    iban: optionalText("IBAN", 40),
    basicSalary: money("Basic salary"),
    payFrequency: z.enum(PAY_FREQUENCIES),
    notes: optionalText("Notes", 2000),
    components: z.array(employeeComponentSchema).max(50),
  })
  .superRefine((v, ctx) => {
    if (v.leavingDate && v.leavingDate < v.joiningDate) ctx.addIssue({ code: "custom", message: "Leaving date is before the joining date.", path: ["leavingDate"] });
    const seen = new Set<string>();
    v.components.forEach((c, i) => {
      if (seen.has(c.componentId)) ctx.addIssue({ code: "custom", message: "Already added.", path: ["components", i, "componentId"] });
      seen.add(c.componentId);
      if (c.calcType !== "FIXED" && !percentOk(c.value)) ctx.addIssue({ code: "custom", message: "At most 100%.", path: ["components", i, "value"] });
    });
  });
export type EmployeeInput = z.infer<typeof employeeSchema>;

export const salaryComponentSchema = z
  .object({
    id: z.string().trim(),
    name: requiredText("Name", 80),
    kind: z.enum(["ADDITION", "DEDUCTION"]),
    calcType: z.enum(CALC_TYPES),
    defaultValue: optionalMoney("Default value"),
    isRecurring: z.boolean(),
    isTaxable: z.boolean(),
    affectsOvertime: z.boolean(),
    ledgerAccountId: optionalId(),
    sortOrder: z.coerce.number().int().min(0).max(9999),
  })
  .refine((v) => v.calcType === "FIXED" || percentOk(v.defaultValue), { message: "At most 100%.", path: ["defaultValue"] });
export type SalaryComponentInput = z.infer<typeof salaryComponentSchema>;

export const payrollSettingsSchema = z.object({
  payFrequency: z.enum(PAY_FREQUENCIES),
  workingDaysPerMonth: z.coerce.number().int().min(1, "At least 1.").max(31, "At most 31."),
  workingHoursPerDay: positiveMoney("Hours per day"),
  overtimeMultiplier: positiveMoney("Overtime multiplier"),
  halfDayDeductionFactor: money("Half-day deduction").refine((v) => Number(v) <= 1, "Between 0 and 1."),
  lateDaysPerAbsent: z.coerce.number().int().min(0).max(31),
  providentFundPercent: money("Provident fund").refine(percentOk, "At most 100%."),
  salariesExpenseAccountId: requiredId("Salaries expense account"),
  salariesPayableAccountId: requiredId("Salaries payable account"),
  taxPayableAccountId: requiredId("Tax payable account"),
  pfPayableAccountId: requiredId("Provident fund account"),
  loanReceivableAccountId: requiredId("Employee loans account"),
});
export type PayrollSettingsInput = z.infer<typeof payrollSettingsSchema>;

export const taxSlabsSchema = z.object({
  fiscalYearId: requiredId("Fiscal year"),
  slabs: z
    .array(z.object({ from: money("From"), to: optionalMoney("To"), rate: money("Rate").refine(percentOk, "At most 100%."), fixed: optionalMoney("Fixed tax") }))
    .max(30),
});
export type TaxSlabsInput = z.infer<typeof taxSlabsSchema>;

export const orgUnitSchema = z.object({ kind: z.enum(["department", "designation"]), id: z.string().trim(), name: requiredText("Name", 80) });
export type OrgUnitInput = z.infer<typeof orgUnitSchema>;

export const periodSchema = z
  .object({ id: z.string().trim(), name: requiredText("Name", 60), startDate: isoDate("Start"), endDate: isoDate("End"), payDate: isoDate("Pay date") })
  .superRefine((v, ctx) => {
    if (v.endDate < v.startDate) ctx.addIssue({ code: "custom", message: "Ends before it starts.", path: ["endDate"] });
    if (v.payDate < v.startDate) ctx.addIssue({ code: "custom", message: "Pay date is before the period starts.", path: ["payDate"] });
  });
export type PeriodInput = z.infer<typeof periodSchema>;

export const generatePeriodsSchema = z.object({ year: z.coerce.number().int().min(2000).max(2100), payDay: z.coerce.number().int().min(0).max(31) });

export const runPayrollSchema = z.object({ periodId: requiredId("Period") });

export const oneOffSchema = z.object({
  runId: z.string().min(1),
  employeeId: requiredId("Employee"),
  componentId: requiredId("Component"),
  amount: positiveMoney("Amount"),
  note: optionalText("Note", 200),
});
export type OneOffInput = z.infer<typeof oneOffSchema>;

export const paySlipsSchema = z.object({
  payslipIds: z.array(z.string().min(1)).min(1, "Choose at least one payslip.").max(1000),
  bankAccountId: requiredId("Bank account"),
  date: isoDate("Date"),
  reference: optionalText("Reference", 120),
});
export type PaySlipsInput = z.infer<typeof paySlipsSchema>;

export const loanSchema = z
  .object({
    employeeId: requiredId("Employee"),
    principal: positiveMoney("Amount"),
    installmentAmount: positiveMoney("Monthly recovery"),
    startDate: isoDate("Date"),
    bankAccountId: requiredId("Paid from"),
    note: optionalText("Note", 500),
  })
  .refine((v) => Number(v.installmentAmount.replace(/,/g, "")) <= Number(v.principal.replace(/,/g, "")), { message: "More than the loan.", path: ["installmentAmount"] });
export type LoanInput = z.infer<typeof loanSchema>;

export const attendanceSchema = z.object({
  date: isoDate("Date"),
  rows: z
    .array(
      z.object({
        employeeId: z.string().min(1),
        status: z.enum(ATTENDANCE_STATUSES),
        overtimeHours: optionalMoney("Overtime"),
        leaveTypeId: optionalId(),
        note: optionalText("Note", 200),
      }),
    )
    .min(1)
    .max(2000),
});
export type AttendanceInput = z.infer<typeof attendanceSchema>;

export const LEAVE_STATUSES = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"] as const;

export const leaveRequestSchema = z
  .object({ employeeId: requiredId("Employee"), leaveTypeId: requiredId("Leave type"), startDate: isoDate("First day"), endDate: isoDate("Last day"), reason: optionalText("Reason", 500) })
  .refine((v) => v.endDate >= v.startDate, { message: "Ends before it starts.", path: ["endDate"] })
  .refine((v) => Date.parse(v.endDate) - Date.parse(v.startDate) <= 366 * 86_400_000, { message: "A request can cover at most a year.", path: ["endDate"] });
export type LeaveRequestInput = z.infer<typeof leaveRequestSchema>;

export const leaveTypeSchema = z.object({
  id: z.string().trim(),
  name: requiredText("Name", 80),
  daysPerYear: money("Days per year").refine((v) => Number(v.replace(/,/g, "")) <= 366, "At most 366."),
  isPaid: z.boolean(),
  isActive: z.boolean(),
});
export type LeaveTypeInput = z.infer<typeof leaveTypeSchema>;

export const leaveEntitlementSchema = z.object({
  employeeId: z.string().min(1),
  leaveTypeId: z.string().min(1),
  year: z.coerce.number().int().min(2000).max(2100),
  entitled: money("Days").refine((v) => Number(v.replace(/,/g, "")) <= 366, "At most 366."),
});
export type LeaveEntitlementInput = z.infer<typeof leaveEntitlementSchema>;

export const payslipJobSchema = z.object({ id: z.string().min(1), payslipId: z.string().min(1), jobId: optionalId() });
export type PayslipJobInput = z.infer<typeof payslipJobSchema>;

export const reasonSchema = z.object({ id: z.string().min(1), reason: z.string().trim().min(3, "Say why, in a few words.").max(500) });
