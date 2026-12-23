"use client";

import { useFormContext, useWatch } from "react-hook-form";

import { ComboboxField, DateField, MoneyField, type Option, SelectField, TextField, TextareaField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { D, formatMoney, toMoney } from "@/lib/money";
import { type TransferInput, transferSchema } from "@/lib/validations/bank";
import { createTransfer } from "@/server/actions/bank";

const num = (v: string | undefined) => {
  const n = (v ?? "").replace(/,/g, "").trim();
  return /^\d+(\.\d+)?$/.test(n) ? n : "0";
};

function Summary({ currency, decimals }: { currency: string; decimals: number }) {
  const { control } = useFormContext<TransferInput>();
  const [amount, fee] = useWatch({ control, name: ["amount", "fee"] });
  const fmt = (v: { toString(): string }) => formatMoney(v, { currency, decimalPlaces: decimals });
  const a = toMoney(num(amount));
  const c = toMoney(num(fee));
  return (
    <dl className="grid gap-1.5 rounded-lg border p-4 text-sm sm:col-span-2 sm:max-w-sm" aria-live="polite">
      <div className="flex justify-between"><dt className="text-muted-foreground">Arrives</dt><dd className="tabular">{fmt(a)}</dd></div>
      <div className="flex justify-between"><dt className="text-muted-foreground">Bank charges</dt><dd className="tabular">{fmt(c)}</dd></div>
      <div className="flex justify-between border-t pt-2 font-semibold"><dt>Leaves the source</dt><dd className="tabular">{fmt(a.plus(c).isZero() ? D(0) : a.plus(c))}</dd></div>
    </dl>
  );
}

export function TransferForm({ banks, feeAccounts, defaultFeeAccountId, defaultFrom, today, currency, decimals }: { banks: Option[]; feeAccounts: Option[]; defaultFeeAccountId: string; defaultFrom: string; today: string; currency: string; decimals: number }) {
  const from = banks.some((b) => b.value === defaultFrom) ? defaultFrom : (banks[0]?.value ?? "");
  const { form, onSubmit, formError } = useActionForm({
    schema: transferSchema,
    defaultValues: {
      date: today,
      fromBankAccountId: from,
      toBankAccountId: banks.find((b) => b.value !== from)?.value ?? "",
      amount: "",
      fee: "",
      feeAccountId: defaultFeeAccountId,
      reference: "",
      note: "",
    },
    action: createTransfer,
    successMessage: "Transfer posted.",
    redirectTo: (data) => `/bank/transfers/${data.id}`,
  });

  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Post transfer" cancelHref="/bank/transfers">
      <FormSection title="Transfer" description="Moves money between two of your own accounts: a bank deposit of cash, a withdrawal, or bank to bank.">
        <SelectField name="fromBankAccountId" label="From" options={banks} required />
        <SelectField name="toBankAccountId" label="To" options={banks} required />
        <DateField name="date" label="Date" required />
        <MoneyField name="amount" label="Amount" required />
        <MoneyField name="fee" label="Bank charges" description="Taken from the source account on top of the amount." />
        <ComboboxField name="feeAccountId" label="Charges account" options={feeAccounts} allowEmpty placeholder="Expense account" />
        <Summary currency={currency} decimals={decimals} />
      </FormSection>
      <FormSection title="Details">
        <TextField name="reference" label="Reference" />
        <TextareaField name="note" label="Note" rows={2} />
      </FormSection>
    </FormShell>
  );
}
