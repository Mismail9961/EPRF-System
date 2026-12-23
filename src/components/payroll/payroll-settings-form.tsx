"use client";

import { ComboboxField, MoneyField, type Option, SelectField, TextField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { FREQUENCY_LABELS, PAY_FREQUENCIES, type PayrollSettingsInput, payrollSettingsSchema } from "@/lib/validations/payroll";
import { savePayrollSettings } from "@/server/actions/payroll";

export function PayrollSettingsForm({ initial, expenseAccounts, liabilityAccounts, assetAccounts, readOnly }: { initial: PayrollSettingsInput; expenseAccounts: Option[]; liabilityAccounts: Option[]; assetAccounts: Option[]; readOnly: boolean }) {
  const { form, onSubmit, formError } = useActionForm({ schema: payrollSettingsSchema, defaultValues: initial, action: savePayrollSettings, successMessage: "Payroll settings saved." });
  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Save settings">
      <fieldset disabled={readOnly} className="contents">
        <FormSection title="Pay rules" description="Used every time payroll is calculated.">
          <SelectField name="payFrequency" label="Pay frequency" options={PAY_FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABELS[f] }))} required description="Payroll runs include employees paid at this frequency." />
          <TextField name="workingDaysPerMonth" label="Working days a month" inputMode="numeric" required description="A day's pay is basic ÷ this (scaled for weekly and fortnightly pay)." />
          <MoneyField name="workingHoursPerDay" label="Working hours a day" required />
          <MoneyField name="overtimeMultiplier" label="Overtime rate" required description="1.5 pays one and a half times the hourly rate." />
          <MoneyField name="halfDayDeductionFactor" label="Half day counts as" required description="0.5 deducts half a day's pay." />
          <TextField name="lateDaysPerAbsent" label="Late arrivals per day deducted" inputMode="numeric" required description="3 deducts a day for every third late arrival; 0 never deducts." />
          <MoneyField name="providentFundPercent" label="Provident fund (% of basic)" description="Withheld from everyone without a provident fund component of their own. 0 turns it off." />
        </FormSection>
        <FormSection title="Accounts" description="Where payroll posts. Payslips record the account of each line when they are calculated.">
          <ComboboxField name="salariesExpenseAccountId" label="Salaries expense" options={expenseAccounts} required />
          <ComboboxField name="salariesPayableAccountId" label="Salaries payable" options={liabilityAccounts} required />
          <ComboboxField name="taxPayableAccountId" label="Income tax withheld" options={liabilityAccounts} required />
          <ComboboxField name="pfPayableAccountId" label="Provident fund payable" options={liabilityAccounts} required />
          <ComboboxField name="loanReceivableAccountId" label="Employee loans" options={assetAccounts} required />
        </FormSection>
      </fieldset>
    </FormShell>
  );
}
