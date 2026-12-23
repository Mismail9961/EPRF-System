"use client";

import type { ReactNode } from "react";
import { FormProvider } from "react-hook-form";

import { ComboboxField, MoneyField, type Option, SelectField, TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { oneOffSchema, runPayrollSchema } from "@/lib/validations/payroll";
import { addOneOff, generateRun } from "@/server/actions/payroll";

export function GenerateRunForm({ periods }: { periods: Option[] }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: runPayrollSchema,
    defaultValues: { periodId: periods[0]?.value ?? "" },
    action: generateRun,
    successMessage: "Draft payroll ready.",
    redirectTo: (data) => `/employees/generation/${data.id}`,
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <SelectField name="periodId" label="Period" options={periods} required className="sm:w-72" />
        <Button type="submit" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? "Calculating…" : "Calculate payroll"}</Button>
      </form>
      {formError ? <p role="alert" className="text-destructive mt-2 text-sm">{formError}</p> : null}
    </FormProvider>
  );
}

export function OneOffDialog({ trigger, runId, employees, components }: { trigger: ReactNode; runId: string; employees: Option[]; components: Option[] }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Add a one-off item"
      description="A bonus, arrear, fine or advance recovery for this period only. The employee's payslip is recalculated."
      schema={oneOffSchema}
      defaultValues={{ runId, employeeId: "", componentId: components[0]?.value ?? "", amount: "", note: "" }}
      action={addOneOff}
      successMessage="Added and recalculated."
      submitLabel="Add"
    >
      <ComboboxField name="employeeId" label="Employee" options={employees} required className="sm:col-span-2" />
      <SelectField name="componentId" label="Component" options={components} required />
      <MoneyField name="amount" label="Amount" required />
      <TextField name="note" label="Note" placeholder="Shown on the payslip, e.g. Eid bonus" className="sm:col-span-2" />
    </FormDialog>
  );
}
