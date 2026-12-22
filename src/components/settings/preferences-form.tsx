"use client";

import { SelectField, TextField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { CURRENCIES } from "@/lib/countries";
import { DATE_FORMATS } from "@/lib/dates";
import { type PreferencesInput, preferencesSchema } from "@/lib/validations/settings";
import { updatePreferences } from "@/server/actions/settings";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function PreferencesForm({
  defaults,
  canEdit,
  currencyLocked,
}: {
  defaults: PreferencesInput;
  canEdit: boolean;
  currencyLocked: boolean;
}) {
  const { form, onSubmit, formError } = useActionForm({
    schema: preferencesSchema,
    defaultValues: defaults,
    action: updatePreferences,
    successMessage: "Preferences saved.",
  });

  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Save preferences">
      <fieldset disabled={!canEdit} className="space-y-6">
        <FormSection title="Currency" description="Every ledger balance and report is held in the base currency.">
          <SelectField
            name="baseCurrency"
            label="Base currency"
            disabled={currencyLocked}
            options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` }))}
            description={currencyLocked ? "Locked because transactions have been posted." : "Can change until the first transaction is posted."}
          />
          <SelectField
            name="decimalPlaces"
            label="Decimal places"
            options={[{ value: "0", label: "0 (1,235)" }, { value: "2", label: "2 (1,234.56)" }, { value: "3", label: "3 (1,234.567)" }]}
          />
        </FormSection>
        <FormSection title="Formats and fiscal year">
          <SelectField name="dateFormat" label="Date format" options={DATE_FORMATS.map((f) => ({ value: f.value, label: f.label }))} />
          <SelectField
            name="numberFormat"
            label="Number format"
            options={[{ value: "1,234.56", label: "1,234.56" }, { value: "1.234,56", label: "1.234,56" }, { value: "1 234.56", label: "1 234.56" }]}
          />
          <TextField name="timezone" label="Time zone" description="IANA name, e.g. Asia/Karachi" />
          <SelectField
            name="fiscalYearStartMonth"
            label="Fiscal year starts in"
            options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))}
            description="Pakistan's fiscal year runs July to June."
          />
        </FormSection>
      </fieldset>
    </FormShell>
  );
}
