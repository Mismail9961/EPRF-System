"use client";

import { FormSection, FormShell } from "@/components/forms/form-shell";
import { TextField } from "@/components/forms/fields";
import { useActionForm } from "@/components/forms/use-action-form";
import { authClient } from "@/lib/auth-client";
import type { ActionResult } from "@/lib/errors";
import { changePasswordSchema, profileSchema } from "@/lib/validations/auth";

const settle = (error: { message?: string } | null): ActionResult =>
  error ? { ok: false, error: error.message ?? "Could not save that. Please try again." } : { ok: true, data: undefined };

export function ProfileForm({ name, email }: { name: string; email: string }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: profileSchema,
    defaultValues: { name },
    action: async (values) => settle((await authClient.updateUser({ name: values.name.trim() })).error),
    successMessage: "Name saved.",
  });
  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Save name">
      <FormSection title="You" description={`Signed in as ${email}.`}>
        <TextField name="name" label="Full name" autoComplete="name" required className="sm:col-span-2" />
      </FormSection>
    </FormShell>
  );
}

export function ChangePasswordForm() {
  const { form, onSubmit, formError } = useActionForm({
    schema: changePasswordSchema,
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
    action: async ({ currentPassword, newPassword }) =>
      settle((await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true })).error),
    successMessage: "Password changed. Other devices were signed out.",
    onSuccess: () => form.reset(),
  });
  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Change password">
      <FormSection title="Password" description="At least 8 characters, with upper and lower case letters and a number. Changing it signs you out on every other device.">
        <TextField name="currentPassword" label="Current password" type="password" autoComplete="current-password" required className="sm:col-span-2" />
        <TextField name="newPassword" label="New password" type="password" autoComplete="new-password" required />
        <TextField name="confirmPassword" label="New password again" type="password" autoComplete="new-password" required />
      </FormSection>
    </FormShell>
  );
}
