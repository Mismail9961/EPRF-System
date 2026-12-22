"use client";

import { Plus } from "lucide-react";

import { DateField, MoneyField, SelectField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { CURRENCIES } from "@/lib/countries";
import { todayISO } from "@/lib/dates";
import { exchangeRateSchema } from "@/lib/validations/settings";
import { saveExchangeRate } from "@/server/actions/settings";

const OPTIONS = CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` }));

export function AddExchangeRate({ baseCurrency }: { baseCurrency: string }) {
  return (
    <FormDialog
      trigger={
        <Button size="sm">
          <Plus className="size-4" aria-hidden="true" />
          Add rate
        </Button>
      }
      title="Add exchange rate"
      description={`How many ${baseCurrency} one unit of the foreign currency buys on this date. Documents use the latest rate on or before their date.`}
      schema={exchangeRateSchema}
      defaultValues={{ fromCurrency: baseCurrency === "USD" ? "EUR" : "USD", toCurrency: baseCurrency, rate: "", date: todayISO() }}
      action={saveExchangeRate}
      successMessage="Exchange rate saved."
    >
      <SelectField name="fromCurrency" label="Foreign currency" options={OPTIONS} />
      <SelectField name="toCurrency" label="Converts to" options={OPTIONS} />
      <MoneyField name="rate" label="Rate" required />
      <DateField name="date" label="Effective date" required />
    </FormDialog>
  );
}
