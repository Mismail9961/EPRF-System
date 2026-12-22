"use client";

import { useFormContext } from "react-hook-form";

import { DateField, MoneyField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { formatMoney, sum } from "@/lib/money";
import { type OpeningBalancesInput, openingBalancesSchema } from "@/lib/validations/accounts";
import { saveOpeningBalances } from "@/server/actions/accounts";

export interface OpeningRow {
  accountId: string;
  label: string;
  group: string;
  debit: string;
  credit: string;
}

const safe = (v: string) => {
  const c = (v ?? "").replace(/,/g, "").trim() || "0";
  return /^\d*\.?\d*$/.test(c) ? c : "0";
};

function Difference() {
  const { watch } = useFormContext<OpeningBalancesInput>();
  const lines = watch("lines");
  const diff = sum(lines.map((l) => safe(l.debit))).minus(sum(lines.map((l) => safe(l.credit))));
  return (
    <p className="text-sm" aria-live="polite">
      {diff.isZero()
        ? "Debits equal credits; nothing goes to Opening Balance Equity."
        : `${formatMoney(diff.abs(), { withSymbol: false })} will be ${diff.isNegative() ? "debited" : "credited"} to Opening Balance Equity to balance the entry.`}
    </p>
  );
}

export function OpeningBalancesForm({ rows, date }: { rows: OpeningRow[]; date: string }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: openingBalancesSchema,
    defaultValues: { date, lines: rows.map((r) => ({ accountId: r.accountId, debit: r.debit, credit: r.credit })) },
    action: saveOpeningBalances,
    successMessage: "Opening balances posted.",
  });

  const groups = [...new Set(rows.map((r) => r.group))];

  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Post opening balances">
      <FormSection title="Conversion date" description="Usually the last day before you started using Ledgerly. Balances are posted as at this date.">
        <DateField name="date" label="As at" required />
        <div className="self-end"><Difference /></div>
      </FormSection>
      {groups.map((g) => (
        <FormSection key={g} title={g}>
          <div className="space-y-2 sm:col-span-2">
            {rows.map((r, i) =>
              r.group !== g ? null : (
                <div key={r.accountId} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_9rem]">
                  <p className="text-sm font-medium">{r.label}</p>
                  <MoneyField name={`lines.${i}.debit`} label={`${r.label} debit`} />
                  <MoneyField name={`lines.${i}.credit`} label={`${r.label} credit`} />
                </div>
              ),
            )}
          </div>
        </FormSection>
      ))}
    </FormShell>
  );
}
