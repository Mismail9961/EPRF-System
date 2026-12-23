"use client";

import { useWatch } from "react-hook-form";

import { DateField, type Option, SelectField, TextField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { Checkbox } from "@/components/ui/checkbox";
import { D, formatMoney } from "@/lib/money";
import { paySlipsSchema } from "@/lib/validations/payroll";
import { paySalaries } from "@/server/actions/payroll";

export interface PayableSlip {
  id: string;
  employee: string;
  code: string;
  period: string;
  bank: string;
  net: string;
}

export function PaySalaries({ slips, banks, today, currency, decimals }: { slips: PayableSlip[]; banks: Option[]; today: string; currency: string; decimals: number }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: paySlipsSchema,
    defaultValues: { payslipIds: slips.map((s) => s.id), bankAccountId: banks[0]?.value ?? "", date: today, reference: "" },
    action: paySalaries,
    successMessage: "Salaries paid.",
    onSuccess: () => form.reset({ ...form.getValues(), payslipIds: [] }),
  });
  const selected = useWatch({ control: form.control, name: "payslipIds" });
  const chosen = new Set(selected);
  const total = slips.filter((s) => chosen.has(s.id)).reduce((sum, s) => sum.plus(D(s.net)), D(0));
  const fmt = (v: string) => formatMoney(v, { currency, decimalPlaces: decimals });
  const set = (ids: string[]) => form.setValue("payslipIds", ids, { shouldDirty: true, shouldValidate: true });
  const all = chosen.size === slips.length && slips.length > 0;

  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel={`Pay ${chosen.size} ${chosen.size === 1 ? "salary" : "salaries"} · ${fmt(total.toString())}`}>
      <FormSection title="Waiting to be paid" description="Posted payslips. Each payment is its own bank entry, so it matches the bank statement line by line.">
        <div className="relative min-w-0 overflow-x-auto rounded-lg border sm:col-span-2">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
              <tr>
                <th className="w-10 px-3 py-2">
                  <Checkbox aria-label="Select every payslip" checked={all ? true : chosen.size ? "indeterminate" : false} onCheckedChange={(v) => set(v === true ? slips.map((s) => s.id) : [])} />
                </th>
                <th className="px-3 py-2 font-medium">Employee</th>
                <th className="px-3 py-2 font-medium">Period</th>
                <th className="px-3 py-2 font-medium">Bank details</th>
                <th className="px-3 py-2 text-right font-medium">Net pay</th>
              </tr>
            </thead>
            <tbody>
              {slips.map((s) => (
                <tr key={s.id} className="border-t">
                  <td className="px-3 py-2">
                    <Checkbox aria-label={`Pay ${s.employee}`} checked={chosen.has(s.id)} onCheckedChange={(v) => set(v === true ? [...selected, s.id] : selected.filter((x) => x !== s.id))} />
                  </td>
                  <td className="px-3 py-2"><span className="font-medium">{s.employee}</span><span className="text-muted-foreground ml-2 text-xs">{s.code}</span></td>
                  <td className="px-3 py-2">{s.period}</td>
                  <td className="text-muted-foreground px-3 py-2 text-xs">{s.bank || "—"}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular">{fmt(s.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {form.formState.errors.payslipIds ? <p className="text-destructive text-sm sm:col-span-2">{form.formState.errors.payslipIds.message}</p> : null}
      </FormSection>
      <FormSection title="Payment">
        <SelectField name="bankAccountId" label="Paid from" options={banks} required />
        <DateField name="date" label="Payment date" required />
        <TextField name="reference" label="Reference" placeholder="e.g. bulk transfer ID" className="sm:col-span-2" />
      </FormSection>
    </FormShell>
  );
}
