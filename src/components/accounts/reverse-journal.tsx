"use client";

import { Undo2 } from "lucide-react";

import { DateField, TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { reverseJournalSchema } from "@/lib/validations/accounts";
import { reverseJournal } from "@/server/actions/accounts";

export function ReverseJournalDialog({ id, entryNo, date }: { id: string; entryNo: string; date: string }) {
  return (
    <FormDialog
      trigger={<Button variant="outline"><Undo2 className="size-4" aria-hidden="true" />Reverse</Button>}
      title={`Reverse ${entryNo}`}
      description="Posts the mirror image of this entry. The original stays in the ledger; nothing is deleted."
      schema={reverseJournalSchema}
      defaultValues={{ id, date, reason: "" }}
      action={reverseJournal}
      submitLabel="Post reversal"
      successMessage="Reversal posted."
    >
      <DateField name="date" label="Reversal date" required />
      <TextField name="reason" label="Reason" required />
    </FormDialog>
  );
}
