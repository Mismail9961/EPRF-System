"use client";

import { useFieldArray, useFormContext } from "react-hook-form";
import { Plus, Trash2 } from "lucide-react";

import { ComboboxField, DateField, MoneyField, TextField, TextareaField, type Option } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { D, formatMoney, sum } from "@/lib/money";
import { cn } from "@/lib/utils";
import { type JournalInput, journalSchema } from "@/lib/validations/accounts";
import { createJournal } from "@/server/actions/accounts";

const EMPTY_LINE = { accountId: "", description: "", debit: "", credit: "", partyId: "" };
const n = (v: string | undefined) => (v ?? "").replace(/,/g, "").trim() || "0";
const safe = (v: string | undefined) => (/^\d*\.?\d*$/.test(n(v)) ? n(v) : "0");

function Totals() {
  const { watch, formState } = useFormContext<JournalInput>();
  const lines = watch("lines");
  const dr = sum(lines.map((l) => safe(l.debit)));
  const cr = sum(lines.map((l) => safe(l.credit)));
  const diff = dr.minus(cr);
  const rootError = formState.errors.lines?.root?.message ?? formState.errors.lines?.message;
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-3 gap-4 rounded-lg border p-4 text-sm">
        <div><dt className="text-muted-foreground">Total debits</dt><dd className="tabular font-semibold">{formatMoney(dr, { withSymbol: false })}</dd></div>
        <div><dt className="text-muted-foreground">Total credits</dt><dd className="tabular font-semibold">{formatMoney(cr, { withSymbol: false })}</dd></div>
        <div>
          <dt className="text-muted-foreground">Difference</dt>
          <dd className={cn("tabular font-semibold", !diff.isZero() && "text-destructive")} aria-live="polite">
            {diff.isZero() ? "Balanced" : formatMoney(diff.abs(), { withSymbol: false })}
          </dd>
        </div>
      </dl>
      {rootError ? <p role="alert" className="text-destructive text-sm">{rootError}</p> : null}
    </div>
  );
}

function Lines({ accounts, parties }: { accounts: Option[]; parties: Option[] }) {
  const { control, getValues, setValue } = useFormContext<JournalInput>();
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });

  // Typing a debit clears the credit on the same line and vice versa.
  const exclusive = (i: number, side: "debit" | "credit") => {
    const other = side === "debit" ? "credit" : "debit";
    if (!D(safe(getValues(`lines.${i}.${side}`))).isZero()) setValue(`lines.${i}.${other}`, "");
  };

  return (
    <div className="space-y-3 sm:col-span-2">
      {fields.map((field, i) => (
        <div key={field.id} className="grid grid-cols-1 gap-3 rounded-lg border p-3 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.4fr)_8rem_8rem_auto] md:items-start md:border-0 md:p-0">
          <ComboboxField name={`lines.${i}.accountId`} label="Account" options={accounts} placeholder="Choose account" />
          <TextField name={`lines.${i}.description`} label="Description" />
          <ComboboxField name={`lines.${i}.partyId`} label="Customer / supplier" options={parties} allowEmpty placeholder="Optional" />
          <div onBlur={() => exclusive(i, "debit")}><MoneyField name={`lines.${i}.debit`} label="Debit" /></div>
          <div onBlur={() => exclusive(i, "credit")}><MoneyField name={`lines.${i}.credit`} label="Credit" /></div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="md:mt-6"
            aria-label={`Remove line ${i + 1}`}
            disabled={fields.length <= 2}
            onClick={() => remove(i)}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => append({ ...EMPTY_LINE })}>
        <Plus className="size-4" aria-hidden="true" />
        Add line
      </Button>
    </div>
  );
}

export function JournalForm({ accounts, parties, today }: { accounts: Option[]; parties: Option[]; today: string }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: journalSchema,
    defaultValues: { date: today, memo: "", lines: [{ ...EMPTY_LINE }, { ...EMPTY_LINE }] },
    action: createJournal,
    successMessage: "Journal posted.",
    redirectTo: (data) => `/accounts/journals/${data.id}`,
  });

  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Post journal" cancelHref="/accounts/journals">
      <FormSection title="Entry">
        <DateField name="date" label="Date" required />
        <TextareaField name="memo" label="Memo" rows={1} />
      </FormSection>
      <FormSection title="Lines" description="Each line takes a debit or a credit. The entry posts only when both sides are equal.">
        <Lines accounts={accounts} parties={parties} />
        <div className="sm:col-span-2"><Totals /></div>
      </FormSection>
    </FormShell>
  );
}
