"use client";

import { Lock, Plus } from "lucide-react";

import { DateField, TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { todayISO } from "@/lib/dates";
import { fiscalYearSchema, periodLockSchema } from "@/lib/validations/settings";
import { createFiscalYear, lockPeriod } from "@/server/actions/settings";

export function AddFiscalYear({ suggested }: { suggested: { name: string; startDate: string; endDate: string } }) {
  return (
    <FormDialog
      trigger={<Button size="sm"><Plus className="size-4" aria-hidden="true" />Add fiscal year</Button>}
      title="Add fiscal year"
      schema={fiscalYearSchema}
      defaultValues={suggested}
      action={createFiscalYear}
      successMessage="Fiscal year added."
    >
      <TextField name="name" label="Name" required className="sm:col-span-2" />
      <DateField name="startDate" label="Starts" required />
      <DateField name="endDate" label="Ends" required />
    </FormDialog>
  );
}

export function LockBooks() {
  return (
    <FormDialog
      trigger={<Button size="sm" variant="outline"><Lock className="size-4" aria-hidden="true" />Lock books</Button>}
      title="Lock books through a date"
      description="Nothing dated on or before this day can be posted, edited or voided. Use it after filing a return or closing a month."
      schema={periodLockSchema}
      defaultValues={{ lockedThrough: todayISO(), note: "" }}
      action={lockPeriod}
      submitLabel="Lock"
      successMessage="Books locked."
    >
      <DateField name="lockedThrough" label="Lock through" required />
      <TextField name="note" label="Note" />
    </FormDialog>
  );
}
