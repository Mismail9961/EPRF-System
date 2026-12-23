"use client";

import { useFormContext, useWatch } from "react-hook-form";

import { DateField, SelectField, TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { type ChequeStatusInput, chequeStatusSchema } from "@/lib/validations/bank";
import { updateChequeStatus } from "@/server/actions/bank";

type Next = "DEPOSITED" | "CLEARED" | "BOUNCED" | "CANCELLED";
const LABEL: Record<Next, string> = { DEPOSITED: "Deposited", CLEARED: "Cleared", BOUNCED: "Bounced", CANCELLED: "Cancelled" };

function Warning({ hasPayment }: { hasPayment: boolean }) {
  const { control } = useFormContext<ChequeStatusInput>();
  const status = useWatch({ control, name: "status" });
  if (!hasPayment || (status !== "BOUNCED" && status !== "CANCELLED")) return null;
  return (
    <p role="note" className="text-destructive text-sm sm:col-span-2">
      The payment on this cheque will be voided: its journal is reversed and the documents it settled are open again.
    </p>
  );
}

export function ChequeStatusDialog({ id, chequeNumber, next, today, hasPayment }: { id: string; chequeNumber: string; next: Next[]; today: string; hasPayment: boolean }) {
  if (next.length === 0) return null;
  return (
    <FormDialog
      trigger={<Button variant="outline" size="sm">Update</Button>}
      title={`Cheque ${chequeNumber}`}
      schema={chequeStatusSchema}
      defaultValues={{ id, status: next[0], date: today, reason: "" }}
      action={updateChequeStatus}
      submitLabel="Save"
      successMessage="Cheque updated."
    >
      <SelectField name="status" label="Status" options={next.map((n) => ({ value: n, label: LABEL[n] }))} required />
      <DateField name="date" label="Date" required />
      <TextField name="reason" label="Note" className="sm:col-span-2" placeholder="e.g. insufficient funds" />
      <Warning hasPayment={hasPayment} />
    </FormDialog>
  );
}
