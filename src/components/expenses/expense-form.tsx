"use client";

import { useRef, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Loader2, Paperclip, X } from "lucide-react";
import { toast } from "sonner";

import { ComboboxField, DateField, MoneyField, type Option, SelectField, TextField, TextareaField } from "@/components/forms/fields";
import { uploadFile } from "@/components/forms/file-upload";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { D, formatMoney, percentOf, toMoney } from "@/lib/money";
import { type ExpenseInput, expenseSchema } from "@/lib/validations/expenses";
import { createExpense } from "@/server/actions/expenses";

export interface ExpenseFormOptions {
  banks: Option[];
  accounts: Option[];
  taxRates: (Option & { rate: string })[];
  suppliers: Option[];
  jobs: Option[];
  currency: string;
  decimals: number;
}

const safe = (v: string | undefined) => {
  const n = (v ?? "").replace(/,/g, "").trim();
  return /^\d+(\.\d+)?$/.test(n) ? n : "0";
};

function Totals({ options }: { options: ExpenseFormOptions }) {
  const { control } = useFormContext<ExpenseInput>();
  const [amount, taxRateId] = useWatch({ control, name: ["amount", "taxRateId"] });
  const rate = options.taxRates.find((t) => t.value === taxRateId)?.rate;
  const net = toMoney(safe(amount));
  const tax = rate ? toMoney(percentOf(net, rate)) : D(0);
  const fmt = (v: { toString(): string }) => formatMoney(v, { currency: options.currency, decimalPlaces: options.decimals });
  return (
    <dl className="grid gap-1.5 rounded-lg border p-4 text-sm sm:col-span-2 sm:max-w-sm" aria-live="polite">
      <div className="flex justify-between"><dt className="text-muted-foreground">Amount</dt><dd className="tabular">{fmt(net)}</dd></div>
      <div className="flex justify-between"><dt className="text-muted-foreground">Tax</dt><dd className="tabular">{fmt(tax)}</dd></div>
      <div className="flex justify-between border-t pt-2 font-semibold"><dt>Total paid</dt><dd className="tabular">{fmt(net.plus(tax))}</dd></div>
    </dl>
  );
}

function ReceiptField() {
  const { control, setValue } = useFormContext<ExpenseInput>();
  const url = useWatch({ control, name: "receiptUrl" });
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const uploaded = await uploadFile(file, "receipt");
      setValue("receiptUrl", uploaded.url, { shouldDirty: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="space-y-2 sm:col-span-2">
      <p className="text-sm font-medium">Receipt</p>
      {url ? (
        <div className="flex items-center gap-2 text-sm">
          <a href={url} target="_blank" rel="noreferrer" className="text-primary truncate underline">View attached receipt</a>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove receipt" onClick={() => setValue("receiptUrl", "", { shouldDirty: true })}>
            <X className="size-4" />
          </Button>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Paperclip className="size-4" aria-hidden="true" />}
          {busy ? "Uploading…" : "Attach receipt"}
        </Button>
      )}
      <input ref={input} type="file" accept="image/*,application/pdf" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void pick(e.target.files?.[0])} />
    </div>
  );
}

export function ExpenseForm({ options, today }: { options: ExpenseFormOptions; today: string }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: expenseSchema,
    defaultValues: {
      date: today,
      bankAccountId: options.banks[0]?.value ?? "",
      expenseAccountId: "",
      amount: "",
      taxRateId: "",
      partyId: "",
      jobId: "",
      reference: "",
      description: "",
      receiptUrl: "",
    },
    action: createExpense,
    successMessage: "Expense posted.",
    redirectTo: (data) => `/expenses/${data.id}`,
  });

  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Post expense" cancelHref="/expenses">
      <FormSection title="Payment" description="Money that has already left a bank or cash account. For a supplier invoice you will pay later, enter a bill instead.">
        <DateField name="date" label="Date" required />
        <SelectField name="bankAccountId" label="Paid from" options={options.banks} required />
        <ComboboxField name="expenseAccountId" label="Expense account" options={options.accounts} placeholder="Choose account" required />
        <ComboboxField name="partyId" label="Supplier" options={options.suppliers} allowEmpty placeholder="Optional" />
        {options.jobs.length > 0 ? <ComboboxField name="jobId" label="Job" options={options.jobs} allowEmpty placeholder="Optional" /> : null}
        <MoneyField name="amount" label="Amount before tax" required />
        <SelectField name="taxRateId" label="Tax" options={options.taxRates} allowEmpty emptyLabel="No tax" />
        <Totals options={options} />
      </FormSection>
      <FormSection title="Details">
        <TextField name="reference" label="Reference" placeholder="Receipt or invoice no." />
        <TextareaField name="description" label="Description" rows={2} />
        <ReceiptField />
      </FormSection>
    </FormShell>
  );
}
