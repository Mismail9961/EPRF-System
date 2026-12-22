"use client";

import { CalendarPlus, Pencil, Plus } from "lucide-react";

import { DateField, type Option, SelectField, SwitchField, TextField, TextareaField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { TAX_KINDS, TAX_KIND_LABELS, type TaxRateInput, filingPeriodSchema, filingStepSchema, taxRateSchema } from "@/lib/validations/tax";
import { advanceFiling, createFilingPeriod, saveTaxRate } from "@/server/actions/tax";

function RateTrigger({ editing, name, ...props }: { editing: boolean; name?: string } & React.ComponentProps<typeof Button>) {
  return editing ? (
    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${name}`} {...props}><Pencil className="size-4" /></Button>
  ) : (
    <Button size="sm" {...props}><Plus className="size-4" aria-hidden="true" />Add tax rate</Button>
  );
}

export function TaxRateDialog({ rate, liabilities, assets, defaultAccounts }: { rate?: TaxRateInput; liabilities: Option[]; assets: Option[]; defaultAccounts?: { output: string; input: string } }) {
  return (
    <FormDialog
      trigger={<RateTrigger editing={!!rate} name={rate?.name} />}
      title={rate ? `Edit ${rate.name}` : "Add tax rate"}
      description="Tax charged on sales posts to the collected account; tax paid on purchases to the paid account."
      schema={taxRateSchema}
      defaultValues={rate ?? { id: "", name: "", rate: "", kind: "SALES", isCompound: false, outputAccountId: defaultAccounts?.output ?? "", inputAccountId: defaultAccounts?.input ?? "", isDefault: false }}
      action={saveTaxRate}
      successMessage="Tax rate saved."
      wide
    >
      <TextField name="name" label="Name" required placeholder="Sales Tax 18%" />
      <TextField name="rate" label="Rate (%)" required inputMode="decimal" />
      <SelectField name="kind" label="Kind" options={TAX_KINDS.map((k) => ({ value: k, label: TAX_KIND_LABELS[k] }))} />
      <div />
      <SelectField name="outputAccountId" label="Tax collected account" allowEmpty emptyLabel="Not collected on sales" options={liabilities} />
      <SelectField name="inputAccountId" label="Tax paid account" allowEmpty emptyLabel="Not claimable on purchases" options={assets} />
      <SwitchField name="isCompound" label="Compound" description="Charged on the amount plus earlier taxes on the line." />
      <SwitchField name="isDefault" label="Default for new items" />
    </FormDialog>
  );
}

function PeriodTrigger(props: React.ComponentProps<typeof Button>) {
  return <Button size="sm" {...props}><CalendarPlus className="size-4" aria-hidden="true" />Add period</Button>;
}

export function FilingPeriodDialog({ defaults }: { defaults: { name: string; startDate: string; endDate: string } }) {
  return (
    <FormDialog
      trigger={<PeriodTrigger />}
      title="Add tax period"
      description="The window a return covers, usually a month or a quarter."
      schema={filingPeriodSchema}
      defaultValues={defaults}
      action={createFilingPeriod}
      successMessage="Tax period added."
    >
      <TextField name="name" label="Name" required className="sm:col-span-2" />
      <DateField name="startDate" label="From" />
      <DateField name="endDate" label="To" />
    </FormDialog>
  );
}

const STEP_COPY = {
  FILED: { button: "Mark filed", title: "Mark this return filed", description: "Freezes the period's totals as the figures you filed.", success: "Marked filed." },
  PAID: { button: "Mark paid", title: "Mark this return paid", description: "Record the payment itself from Banking as a payment to the tax account.", success: "Marked paid." },
  REOPEN: { button: "Reopen", title: "Reopen this period", description: "Clears the filed totals so the period shows live figures again.", success: "Period reopened." },
} as const;

function StepTrigger({ label, ...props }: { label: string } & React.ComponentProps<typeof Button>) {
  return <Button size="sm" variant="outline" {...props}>{label}</Button>;
}

export function FilingStepDialog({ id, step, today, periodName }: { id: string; step: keyof typeof STEP_COPY; today: string; periodName: string }) {
  const c = STEP_COPY[step];
  return (
    <FormDialog
      trigger={<StepTrigger label={c.button} aria-label={`${c.button}: ${periodName}`} />}
      title={`${c.title}: ${periodName}`}
      description={c.description}
      schema={filingStepSchema}
      defaultValues={{ id, step, date: today, reference: "", note: "" }}
      action={advanceFiling}
      submitLabel={c.button}
      successMessage={c.success}
    >
      {step === "REOPEN" ? (
        <TextareaField name="note" label="Why" rows={2} className="sm:col-span-2" />
      ) : (
        <>
          <DateField name="date" label={step === "FILED" ? "Filed on" : "Paid on"} />
          <TextField name="reference" label={step === "FILED" ? "Acknowledgement no." : "Payment reference"} />
          <TextareaField name="note" label="Note" rows={2} className="sm:col-span-2" />
        </>
      )}
    </FormDialog>
  );
}
