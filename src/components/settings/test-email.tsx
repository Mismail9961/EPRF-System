"use client";

import { Send } from "lucide-react";

import { TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { testEmailSchema } from "@/lib/validations/settings";
import { sendTestEmail } from "@/server/actions/settings";

export function TestEmailDialog({ defaultTo }: { defaultTo: string }) {
  return (
    <FormDialog
      trigger={<Button size="sm" variant="outline"><Send className="size-4" aria-hidden="true" />Send test email</Button>}
      title="Send a test email"
      schema={testEmailSchema}
      defaultValues={{ to: defaultTo }}
      action={sendTestEmail}
      submitLabel="Send"
      successMessage="Test email sent."
    >
      <TextField name="to" label="Send to" type="email" required className="sm:col-span-2" />
    </FormDialog>
  );
}
