"use client";

import { ComboboxField, DateField, MoneyField, type Option, SelectField, TextField, TextareaField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { JOB_STATUSES, JOB_STATUS_LABELS, type JobInput, jobSchema } from "@/lib/validations/jobs";
import { saveJob } from "@/server/actions/jobs";

export function JobForm({ defaults, customers, nextCode }: { defaults: JobInput; customers: Option[]; nextCode: string | null }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: jobSchema,
    defaultValues: defaults,
    action: saveJob,
    successMessage: defaults.id ? "Job saved." : "Job created.",
    redirectTo: (data) => `/jobs/${data.id}`,
  });
  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel={defaults.id ? "Save changes" : "Create job"} cancelHref={defaults.id ? `/jobs/${defaults.id}` : "/jobs"}>
      <FormSection title="Job" description="Tag invoices, bills, expenses and payslips with this job to see what it earns.">
        <TextField name="name" label="Name" required placeholder="Shop fit-out, Block 7" />
        <TextField name="code" label="Code" placeholder={nextCode ?? undefined} description={defaults.id ? undefined : "Leave blank to use the next number."} />
        <ComboboxField name="partyId" label="Customer" options={customers} allowEmpty placeholder="Optional" />
        <SelectField name="status" label="Status" options={JOB_STATUSES.map((s) => ({ value: s, label: JOB_STATUS_LABELS[s] }))} required />
        <DateField name="startDate" label="Start date" />
        <DateField name="endDate" label="End date" />
        <MoneyField name="budget" label="Cost budget" description="What you expect the job to cost." />
        <TextareaField name="description" label="Description" rows={3} className="sm:col-span-2" />
      </FormSection>
    </FormShell>
  );
}
