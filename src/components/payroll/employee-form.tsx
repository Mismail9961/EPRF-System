"use client";

import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { Plus, Trash2 } from "lucide-react";

import { Combobox, ComboboxField, DateField, MoneyField, type Option, SelectField, TextField, TextareaField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { D, formatMoney, toMoney } from "@/lib/money";
import { CALC_LABELS, CALC_TYPES, type EmployeeInput, FREQUENCY_LABELS, PAY_FREQUENCIES, employeeSchema } from "@/lib/validations/payroll";
import { saveEmployee } from "@/server/actions/payroll";

export interface ComponentOption extends Option {
  kind: "ADDITION" | "DEDUCTION";
  calcType: (typeof CALC_TYPES)[number];
  defaultValue: string;
  isRecurring: boolean;
}

const num = (v: string | undefined) => {
  const n = (v ?? "").replace(/,/g, "").trim();
  return /^-?\d+(\.\d+)?$/.test(n) ? n : "0";
};

function Components({ options, currency, decimals }: { options: ComponentOption[]; currency: string; decimals: number }) {
  const { control, register, setValue, formState } = useFormContext<EmployeeInput>();
  const { fields, append, remove } = useFieldArray({ control, name: "components" });
  const [rows, basic] = useWatch({ control, name: ["components", "basicSalary"] });
  const byId = new Map(options.map((o) => [o.value, o]));
  const fmt = (v: string) => formatMoney(toMoney(D(v)), { currency, decimalPlaces: decimals });
  const errors = formState.errors.components;

  // A preview only: percent-of-gross and attendance are settled when payroll runs.
  const estimate = (row: EmployeeInput["components"][number] | undefined) => {
    if (!row) return "";
    if (row.calcType === "FIXED") return fmt(num(row.value));
    if (row.calcType === "PERCENT_OF_BASIC") return fmt(D(num(basic)).times(num(row.value)).dividedBy(100).toString());
    return "On gross";
  };

  return (
    <div className="min-w-0 space-y-3 sm:col-span-2">
      {fields.length ? (
        <div className="relative overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
              <tr>
                <th className="px-3 py-2 font-medium">Component</th>
                <th className="w-40 px-3 py-2 font-medium">Calculated as</th>
                <th className="w-32 px-3 py-2 text-right font-medium">Value</th>
                <th className="w-32 px-3 py-2 text-right font-medium">Per period</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {fields.map((f, i) => {
                const row = rows[i];
                const comp = row ? byId.get(row.componentId) : undefined;
                const err = errors?.[i];
                return (
                  <tr key={f.id} className="border-t align-top">
                    <td className="min-w-48 px-3 py-1.5">
                      <Combobox
                        value={row?.componentId ?? ""}
                        ariaLabel={`Component on line ${i + 1}`}
                        options={options.map((o) => ({ ...o, hint: o.kind === "ADDITION" ? "Addition" : "Deduction" }))}
                        onChange={(v) => {
                          const o = byId.get(v);
                          setValue(`components.${i}.componentId`, v, { shouldDirty: true, shouldValidate: true });
                          if (o) {
                            setValue(`components.${i}.calcType`, o.calcType, { shouldDirty: true });
                            setValue(`components.${i}.value`, D(o.defaultValue).isZero() ? "" : o.defaultValue, { shouldDirty: true });
                          }
                        }}
                      />
                      {err?.componentId ? <p className="text-destructive mt-1 text-xs">{err.componentId.message}</p> : comp ? <p className="text-muted-foreground mt-1 text-xs">{comp.kind === "ADDITION" ? "Addition" : "Deduction"}</p> : null}
                    </td>
                    <td className="px-3 py-1.5">
                      <select aria-label={`Calculation on line ${i + 1}`} className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm" {...register(`components.${i}.calcType`)}>
                        {CALC_TYPES.map((c) => (
                          <option key={c} value={c}>{CALC_LABELS[c]}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-1.5">
                      <Input aria-label={`Value on line ${i + 1}`} inputMode="decimal" className="text-right tabular" placeholder={row?.calcType === "FIXED" ? "0.00" : "%"} {...register(`components.${i}.value`)} />
                      {err?.value ? <p className="text-destructive mt-1 text-xs">{err.value.message}</p> : null}
                    </td>
                    <td className={`whitespace-nowrap px-3 py-2.5 text-right tabular ${comp?.kind === "DEDUCTION" ? "text-destructive" : ""}`}>{estimate(row)}</td>
                    <td className="px-1 py-1.5">
                      <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} onClick={() => remove(i)}>
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">No allowances or deductions. Basic salary only.</p>
      )}
      <Button type="button" variant="outline" size="sm" onClick={() => append({ componentId: "", calcType: "FIXED", value: "" })} disabled={!options.length}>
        <Plus className="size-4" aria-hidden="true" />
        Add allowance or deduction
      </Button>
      <p className="text-muted-foreground text-xs">Income tax, overtime, unpaid days, provident fund and loan recovery are worked out by payroll.</p>
    </div>
  );
}

export function EmployeeForm({
  initial,
  departments,
  designations,
  components,
  currency,
  decimals,
}: {
  initial: EmployeeInput;
  departments: Option[];
  designations: Option[];
  components: ComponentOption[];
  currency: string;
  decimals: number;
}) {
  const { form, onSubmit, formError } = useActionForm({
    schema: employeeSchema,
    defaultValues: initial,
    action: saveEmployee,
    successMessage: initial.id ? "Employee saved." : "Employee added.",
    redirectTo: (data) => `/employees/${data.id}`,
  });
  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel={initial.id ? "Save employee" : "Add employee"} cancelHref={initial.id ? `/employees/${initial.id}` : "/employees"}>
      <FormSection title="Person">
        <TextField name="code" label="Employee code" required />
        <SelectField name="status" label="Status" options={[{ value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Inactive" }, { value: "TERMINATED", label: "Left the company" }]} required />
        <TextField name="firstName" label="First name" required autoComplete="off" />
        <TextField name="lastName" label="Last name" autoComplete="off" />
        <TextField name="email" label="Email" type="email" />
        <TextField name="phone" label="Phone" type="tel" />
        <TextField name="cnic" label="CNIC / national ID" />
        <DateField name="dateOfBirth" label="Date of birth" />
        <SelectField name="gender" label="Gender" allowEmpty emptyLabel="Not stated" options={[{ value: "MALE", label: "Male" }, { value: "FEMALE", label: "Female" }, { value: "OTHER", label: "Other" }]} />
        <TextField name="city" label="City" />
        <TextField name="addressLine1" label="Address" className="sm:col-span-2" />
      </FormSection>
      <FormSection title="Employment">
        <ComboboxField name="departmentId" label="Department" options={departments} allowEmpty emptyText="No departments yet. Add them in Payroll Settings." />
        <ComboboxField name="designationId" label="Designation" options={designations} allowEmpty emptyText="No designations yet. Add them in Payroll Settings." />
        <DateField name="joiningDate" label="Joining date" required />
        <DateField name="leavingDate" label="Leaving date" description="The last day paid." />
      </FormSection>
      <FormSection title="Pay" description="Basic salary is for one full pay period. Payroll prorates it for joiners and leavers.">
        <MoneyField name="basicSalary" label={`Basic salary (${currency})`} required />
        <SelectField name="payFrequency" label="Paid" options={PAY_FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABELS[f] }))} required />
        <Components options={components} currency={currency} decimals={decimals} />
      </FormSection>
      <FormSection title="Bank details" description="Printed on the payslip and the salary transfer list.">
        <TextField name="bankName" label="Bank" />
        <TextField name="bankAccountNumber" label="Account number" />
        <TextField name="iban" label="IBAN" className="sm:col-span-2" />
      </FormSection>
      <FormSection title="Notes">
        <TextareaField name="notes" label="Notes" rows={2} className="sm:col-span-2" />
      </FormSection>
    </FormShell>
  );
}
