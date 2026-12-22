"use client";

import { TextareaField } from "@/components/forms/fields";
import { FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { partyNotesSchema } from "@/lib/validations/parties";
import { updateCustomerNotes, updateSupplierNotes } from "@/server/actions/parties";

export function PartyNotes({ id, notes, kind, canEdit }: { id: string; notes: string; kind: "CUSTOMER" | "SUPPLIER"; canEdit: boolean }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: partyNotesSchema,
    defaultValues: { id, notes },
    action: kind === "CUSTOMER" ? updateCustomerNotes : updateSupplierNotes,
    successMessage: "Notes saved.",
  });
  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Save notes">
      <fieldset disabled={!canEdit}>
        <TextareaField name="notes" label="Notes" rows={10} description="Visible to your team only. Never printed on documents." />
      </fieldset>
    </FormShell>
  );
}
