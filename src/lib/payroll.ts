import { D, type Decimal, type Numericish, min, toMoney } from "@/lib/money";

/**
 * Payroll calculation (PLAN.md §3.8, D36). Pure and deterministic: the same
 * inputs always give the same payslip, so a draft run can be recalculated at
 * any time before it is approved.
 */

export type CalcType = "FIXED" | "PERCENT_OF_BASIC" | "PERCENT_OF_GROSS";
export type LineRole = "basic" | "component" | "overtime" | "absence" | "pf" | "tax" | "loan";

export interface ComponentInput {
  componentId: string;
  name: string;
  kind: "ADDITION" | "DEDUCTION";
  calcType: CalcType;
  value: Numericish;
  isTaxable: boolean;
  affectsOvertime: boolean;
  sortOrder: number;
}

export interface TaxSlab {
  from: Numericish;
  to: Numericish | null;
  rate: Numericish;
  fixed: Numericish;
}

export interface PayslipInput {
  /** Salary for one full pay period. */
  basic: Numericish;
  periodsPerYear: number;
  /** Working days in a full period (absence is priced per working day). */
  workingDays: Numericish;
  hoursPerDay: Numericish;
  /** Calendar days in the period, and how many of them the employee was employed. */
  daysInPeriod: number;
  employedDays: number;
  attendance: { absent: Numericish; halfDays: Numericish; late: Numericish; unpaidLeave: Numericish; overtimeHours: Numericish };
  rules: { halfDayFactor: Numericish; lateDaysPerAbsent: number; overtimeMultiplier: Numericish };
  components: ComponentInput[];
  /** Company provident fund rate on basic, when the employee has no PF component of their own. */
  pfPercent: Numericish;
  taxSlabs: TaxSlab[];
  loans: { loanId: string; installment: Numericish; balance: Numericish }[];
}

export interface PayslipLineOut {
  role: LineRole;
  componentId: string | null;
  loanId?: string;
  name: string;
  kind: "ADDITION" | "DEDUCTION";
  amount: Decimal;
}

export interface PayslipOut {
  basic: Decimal;
  lines: PayslipLineOut[];
  totalAdditions: Decimal;
  grossPay: Decimal;
  totalDeductions: Decimal;
  netPay: Decimal;
  unpaidDays: Decimal;
  daysWorked: Decimal;
  taxableAnnual: Decimal;
  annualTax: Decimal;
}

/** Progressive tax on an annual income: the slab's fixed amount plus its rate on the excess over its start. */
export function annualIncomeTax(income: Numericish, slabs: readonly TaxSlab[]): Decimal {
  const x = D(income);
  if (!x.greaterThan(0)) return D(0);
  const sorted = [...slabs].sort((a, b) => D(a.from).comparedTo(D(b.from)));
  for (const s of sorted) {
    const from = D(s.from);
    const to = s.to === null || s.to === "" ? null : D(s.to);
    if (x.greaterThan(from) && (to === null || x.lessThanOrEqualTo(to))) return toMoney(D(s.fixed).plus(x.minus(from).times(D(s.rate)).dividedBy(100)));
  }
  return D(0);
}

const pct = (base: Decimal, p: Numericish) => toMoney(base.times(D(p)).dividedBy(100));

export function calculatePayslip(input: PayslipInput): PayslipOut {
  const fullBasic = D(input.basic);
  const proration = input.daysInPeriod > 0 ? D(Math.min(input.employedDays, input.daysInPeriod)).dividedBy(input.daysInPeriod) : D(1);
  const basic = toMoney(fullBasic.times(proration));
  const lines: PayslipLineOut[] = [{ role: "basic", componentId: null, name: "Basic salary", kind: "ADDITION", amount: basic }];
  const comps = [...input.components].sort((a, b) => a.sortOrder - b.sortOrder);

  // Additions: fixed and %-of-basic first, then %-of-gross on that subtotal.
  const addAmount = new Map<string, Decimal>();
  for (const c of comps.filter((c) => c.kind === "ADDITION" && c.calcType !== "PERCENT_OF_GROSS")) {
    addAmount.set(c.componentId, c.calcType === "FIXED" ? toMoney(D(c.value).times(proration)) : pct(basic, c.value));
  }
  const firstPass = basic.plus([...addAmount.values()].reduce((s, v) => s.plus(v), D(0)));
  for (const c of comps.filter((c) => c.kind === "ADDITION" && c.calcType === "PERCENT_OF_GROSS")) addAmount.set(c.componentId, pct(firstPass, c.value));
  for (const c of comps.filter((c) => c.kind === "ADDITION")) {
    const amount = addAmount.get(c.componentId) ?? D(0);
    if (!amount.isZero()) lines.push({ role: "component", componentId: c.componentId, name: c.name, kind: "ADDITION", amount });
  }

  // Overtime on basic plus the allowances flagged for it, per working hour.
  const otHours = D(input.attendance.overtimeHours);
  let overtime = D(0);
  if (otHours.greaterThan(0)) {
    const otBase = fullBasic.plus(comps.filter((c) => c.kind === "ADDITION" && c.affectsOvertime).reduce((s, c) => s.plus(addAmount.get(c.componentId) ?? D(0)), D(0)));
    const hours = D(input.workingDays).times(D(input.hoursPerDay));
    if (hours.greaterThan(0)) overtime = toMoney(otBase.dividedBy(hours).times(D(input.rules.overtimeMultiplier)).times(otHours));
    if (!overtime.isZero()) lines.push({ role: "overtime", componentId: null, name: `Overtime (${otHours.toString()} h)`, kind: "ADDITION", amount: overtime });
  }

  const totalAdditions = lines.filter((l) => l.role !== "basic").reduce((s, l) => s.plus(l.amount), D(0));
  const grossPay = basic.plus(totalAdditions);

  // Unpaid days: absences, half days, every N late days, unpaid leave — priced per working day, never above basic.
  const a = input.attendance;
  const lateAsAbsent = input.rules.lateDaysPerAbsent > 0 ? D(Math.floor(D(a.late).toNumber() / input.rules.lateDaysPerAbsent)) : D(0);
  const unpaidDays = D(a.absent).plus(D(a.halfDays).times(D(input.rules.halfDayFactor))).plus(lateAsAbsent).plus(D(a.unpaidLeave));
  const dayRate = D(input.workingDays).greaterThan(0) ? fullBasic.dividedBy(D(input.workingDays)) : D(0);
  const absence = min(toMoney(dayRate.times(unpaidDays)), basic);
  const deductions: PayslipLineOut[] = [];
  if (absence.greaterThan(0)) deductions.push({ role: "absence", componentId: null, name: `Unpaid days (${unpaidDays.toString()})`, kind: "DEDUCTION", amount: absence });

  const earned = grossPay.minus(absence);
  for (const c of comps.filter((c) => c.kind === "DEDUCTION")) {
    const amount = c.calcType === "FIXED" ? toMoney(D(c.value).times(proration)) : c.calcType === "PERCENT_OF_BASIC" ? pct(basic, c.value) : pct(earned, c.value);
    if (!amount.isZero()) deductions.push({ role: "component", componentId: c.componentId, name: c.name, kind: "DEDUCTION", amount });
  }
  if (D(input.pfPercent).greaterThan(0)) deductions.push({ role: "pf", componentId: null, name: `Provident fund (${D(input.pfPercent).toString()}%)`, kind: "DEDUCTION", amount: pct(basic, input.pfPercent) });

  // Income tax: annualise this period's taxable pay, apply the slabs, take this period's share.
  const taxableAdds = comps.filter((c) => c.kind === "ADDITION" && c.isTaxable).reduce((s, c) => s.plus(addAmount.get(c.componentId) ?? D(0)), D(0));
  const taxablePeriod = basic.plus(taxableAdds).plus(overtime).minus(absence);
  const taxableAnnual = taxablePeriod.greaterThan(0) ? taxablePeriod.times(input.periodsPerYear) : D(0);
  const annualTax = annualIncomeTax(taxableAnnual, input.taxSlabs);
  const tax = toMoney(annualTax.dividedBy(input.periodsPerYear));
  if (tax.greaterThan(0)) deductions.push({ role: "tax", componentId: null, name: "Income tax", kind: "DEDUCTION", amount: tax });

  // Loans last, and only from what is left, so a loan never drives pay below zero.
  let left = grossPay.minus(deductions.reduce((s, d) => s.plus(d.amount), D(0)));
  for (const loan of input.loans) {
    const take = toMoney(min(min(D(loan.installment), D(loan.balance)), left.greaterThan(0) ? left : D(0)));
    if (take.greaterThan(0)) {
      deductions.push({ role: "loan", componentId: null, loanId: loan.loanId, name: "Loan repayment", kind: "DEDUCTION", amount: take });
      left = left.minus(take);
    }
  }

  const totalDeductions = deductions.reduce((s, d) => s.plus(d.amount), D(0));
  return {
    basic,
    lines: [...lines, ...deductions],
    totalAdditions,
    grossPay,
    totalDeductions,
    netPay: grossPay.minus(totalDeductions),
    unpaidDays,
    daysWorked: D(input.employedDays).minus(unpaidDays).greaterThan(0) ? D(input.employedDays).minus(unpaidDays) : D(0),
    taxableAnnual,
    annualTax,
  };
}

export const PERIODS_PER_YEAR = { MONTHLY: 12, FORTNIGHTLY: 26, WEEKLY: 52 } as const;

/** Working days in one period of this frequency, from the monthly figure in settings. */
export const workingDaysFor = (frequency: keyof typeof PERIODS_PER_YEAR, perMonth: Numericish) => D(perMonth).times(12).dividedBy(PERIODS_PER_YEAR[frequency]);
