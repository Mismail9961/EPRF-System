"use client";

import type { ReactNode } from "react";

import { DateField, MoneyField, type Option, SelectField, TextareaField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { loanSchema } from "@/lib/validations/payroll";
import { createLoan } from "@/server/actions/payroll";

export function LoanDialog({ trigger, employeeId, employeeName, banks, today }: { trigger: ReactNode; employeeId: string; employeeName: string; banks: Option[]; today: string }) {
  return (
    <FormDialog
      trigger={trigger}
      title={`Lend to ${employeeName}`}
      description="The money leaves the account now. Payroll recovers the monthly amount from each payslip until the loan is repaid."
      schema={loanSchema}
      defaultValues={{ employeeId, principal: "", installmentAmount: "", startDate: today, bankAccountId: banks[0]?.value ?? "", note: "" }}
      action={createLoan}
      successMessage="Loan recorded."
      submitLabel="Record loan"
    >
      <MoneyField name="principal" label="Amount" required />
      <MoneyField name="installmentAmount" label="Recover each pay period" required />
      <DateField name="startDate" label="Date" required description="Recovery starts with the first payroll on or after this date." />
      <SelectField name="bankAccountId" label="Paid from" options={banks} required />
      <TextareaField name="note" label="Note" rows={2} className="sm:col-span-2" />
    </FormDialog>
  );
}
