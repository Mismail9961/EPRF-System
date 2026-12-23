"use client";

import type { ReactNode } from "react";

import { ComboboxField, DateField, MoneyField, type Option, SelectField, TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { bankEntrySchema, startReconciliationSchema } from "@/lib/validations/bank";
import { recordBankEntry, startReconciliation } from "@/server/actions/bank";

export function StartReconciliationDialog({ trigger, banks, defaultAccountId, today }: { trigger: ReactNode; banks: Option[]; defaultAccountId: string; today: string }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Reconcile an account"
      description="Enter the closing date and balance from the bank statement, then tick what appears on it."
      schema={startReconciliationSchema}
      defaultValues={{ bankAccountId: defaultAccountId || (banks[0]?.value ?? ""), statementDate: today, statementBalance: "" }}
      action={startReconciliation}
      submitLabel="Start"
      redirectTo={(data: { id: string }) => `/bank/reconciliation/${data.id}`}
    >
      <SelectField name="bankAccountId" label="Account" options={banks} required className="sm:col-span-2" />
      <DateField name="statementDate" label="Statement date" required />
      <MoneyField name="statementBalance" label="Closing balance" description="Negative if overdrawn." required />
    </FormDialog>
  );
}

/** Post a line that is on the statement but not in the books: bank charges, interest, a direct debit. */
export function BankEntryDialog({
  trigger,
  bankAccountId,
  accounts,
  defaults,
}: {
  trigger: ReactNode;
  bankAccountId: string;
  accounts: Option[];
  defaults: { statementLineId?: string; date: string; amount?: string; description?: string };
}) {
  return (
    <FormDialog
      trigger={trigger}
      title="Record a bank entry"
      description="Money the bank moved that is not in the books yet. Negative for money out (charges), positive for money in (interest)."
      schema={bankEntrySchema}
      defaultValues={{ bankAccountId, statementLineId: defaults.statementLineId ?? "", date: defaults.date, amount: defaults.amount ?? "", accountId: "", description: defaults.description ?? "" }}
      action={recordBankEntry}
      submitLabel="Post entry"
      successMessage="Entry posted."
    >
      <DateField name="date" label="Date" required />
      <MoneyField name="amount" label="Amount" required placeholder="-150.00" />
      <ComboboxField name="accountId" label="Account" options={accounts} placeholder="e.g. Bank Charges" required className="sm:col-span-2" />
      <TextField name="description" label="Description" className="sm:col-span-2" />
    </FormDialog>
  );
}
