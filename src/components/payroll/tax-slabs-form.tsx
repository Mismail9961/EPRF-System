"use client";

import { useRouter } from "next/navigation";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { Plus, Trash2 } from "lucide-react";

import { type Option } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/money";
import { annualIncomeTax } from "@/lib/payroll";
import { type TaxSlabsInput, taxSlabsSchema } from "@/lib/validations/payroll";
import { saveTaxSlabs } from "@/server/actions/payroll";

const num = (v: string | undefined) => {
  const n = (v ?? "").replace(/,/g, "").trim();
  return /^\d+(\.\d+)?$/.test(n) ? n : "0";
};

function Slabs({ currency, decimals }: { currency: string; decimals: number }) {
  const { control, register, formState } = useFormContext<TaxSlabsInput>();
  const { fields, append, remove } = useFieldArray({ control, name: "slabs" });
  const slabs = useWatch({ control, name: "slabs" });
  const errors = formState.errors.slabs;
  const parsed = slabs.map((s) => ({ from: num(s.from), to: s.to.trim() ? num(s.to) : null, rate: num(s.rate), fixed: num(s.fixed) }));
  const examples = ["600000", "1200000", "2400000", "6000000"];
  return (
    <div className="min-w-0 space-y-3 sm:col-span-2">
      <div className="relative overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[38rem] text-sm">
          <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
            <tr>
              <th className="px-3 py-2 text-right font-medium">Annual income above</th>
              <th className="px-3 py-2 text-right font-medium">Up to</th>
              <th className="px-3 py-2 text-right font-medium">Fixed tax</th>
              <th className="px-3 py-2 text-right font-medium">Rate on the excess</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {fields.map((f, i) => {
              const err = errors?.[i];
              return (
                <tr key={f.id} className="border-t align-top">
                  {(["from", "to", "fixed", "rate"] as const).map((k) => (
                    <td key={k} className="px-3 py-1.5">
                      <Input aria-label={`${k === "from" ? "From" : k === "to" ? "Up to" : k === "fixed" ? "Fixed tax" : "Rate %"} on slab ${i + 1}`} inputMode="decimal" className="text-right tabular" placeholder={k === "to" ? "No limit" : k === "rate" ? "%" : "0"} {...register(`slabs.${i}.${k}`)} />
                      {err?.[k] ? <p className="text-destructive mt-1 text-xs">{err[k]?.message}</p> : null}
                    </td>
                  ))}
                  <td className="px-1 py-1.5">
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove slab ${i + 1}`} onClick={() => remove(i)}>
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => append({ from: slabs.at(-1)?.to ?? "", to: "", rate: "", fixed: "" })}>
        <Plus className="size-4" aria-hidden="true" />
        Add slab
      </Button>
      <div className="text-muted-foreground grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
        {examples.map((x) => (
          <p key={x}>
            On {formatMoney(x, { currency, decimalPlaces: 0 })} a year: <span className="text-foreground tabular">{formatMoney(annualIncomeTax(x, parsed), { currency, decimalPlaces: decimals })}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

export function TaxSlabsForm({ fiscalYears, initial, currency, decimals, readOnly }: { fiscalYears: Option[]; initial: TaxSlabsInput; currency: string; decimals: number; readOnly: boolean }) {
  const router = useRouter();
  const { form, onSubmit, formError } = useActionForm({ schema: taxSlabsSchema, defaultValues: initial, action: saveTaxSlabs, successMessage: "Tax slabs saved." });
  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Save slabs">
      <fieldset disabled={readOnly} className="contents">
        <FormSection title="Income tax slabs" description="Payroll annualises each period's taxable pay, applies these slabs, and withholds the period's share.">
          <label className="grid gap-1.5 text-sm font-medium sm:col-span-2 sm:max-w-xs">
            Fiscal year
            <select className="border-input bg-background h-9 rounded-md border px-2 text-sm font-normal" value={initial.fiscalYearId} onChange={(e) => router.push(`?fy=${e.target.value}`)}>
              {fiscalYears.map((y) => (
                <option key={y.value} value={y.value}>{y.label}</option>
              ))}
            </select>
          </label>
          <Slabs currency={currency} decimals={decimals} />
        </FormSection>
      </fieldset>
    </FormShell>
  );
}
