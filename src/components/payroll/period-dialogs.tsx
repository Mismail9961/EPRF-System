"use client";

import type { ReactNode } from "react";

import { DateField, SelectField, TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { generatePeriodsSchema, periodSchema } from "@/lib/validations/payroll";
import { generatePeriods, savePeriod } from "@/server/actions/payroll";

export function PeriodDialog({ trigger, period }: { trigger: ReactNode; period?: { id: string; name: string; startDate: string; endDate: string; payDate: string } }) {
  return (
    <FormDialog
      trigger={trigger}
      title={period ? `Edit ${period.name}` : "New payroll period"}
      schema={periodSchema}
      defaultValues={period ?? { id: "", name: "", startDate: "", endDate: "", payDate: "" }}
      action={savePeriod}
      successMessage="Period saved."
      submitLabel={period ? "Save" : "Add period"}
    >
      <TextField name="name" label="Name" required placeholder="e.g. January 2027" className="sm:col-span-2" />
      <DateField name="startDate" label="Starts" required />
      <DateField name="endDate" label="Ends" required description="Payroll is posted on this date." />
      <DateField name="payDate" label="Pay date" required />
    </FormDialog>
  );
}

export function GenerateYearDialog({ trigger, year, frequency }: { trigger: ReactNode; year: number; frequency: string }) {
  const monthly = frequency === "MONTHLY";
  return (
    <FormDialog
      trigger={trigger}
      title="Add a year of periods"
      description={monthly ? "One period per calendar month. Months that already exist are skipped." : `Consecutive ${frequency.toLowerCase()} periods from 1 January, each paid on its last day. Existing periods are skipped.`}
      schema={generatePeriodsSchema}
      defaultValues={{ year, payDay: 0 }}
      action={generatePeriods}
      successMessage="Periods added."
      submitLabel="Add periods"
    >
      <TextField name="year" label="Year" inputMode="numeric" required />
      {monthly ? (
        <SelectField
          name="payDay"
          label="Paid on"
          options={[{ value: "0", label: "The last day of the month" }, ...[1, 5, 7, 10, 15, 25, 28].map((d) => ({ value: String(d), label: `Day ${d} of the month` }))]}
          required
        />
      ) : null}
    </FormDialog>
  );
}
