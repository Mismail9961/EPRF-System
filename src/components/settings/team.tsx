"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { toast } from "sonner";

import { SelectField, TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from "@/lib/permissions";
import { inviteSchema } from "@/lib/validations/settings";
import { changeMemberRole, inviteMember } from "@/server/actions/settings";
import { reach } from "@/lib/reach";

export function InviteDialog({ roles }: { roles: readonly Role[] }) {
  return (
    <FormDialog
      trigger={<Button size="sm"><UserPlus className="size-4" aria-hidden="true" />Invite user</Button>}
      title="Invite a user"
      description="They get an email with a link that is valid for 48 hours."
      schema={inviteSchema}
      defaultValues={{ email: "", role: roles.includes("accountant") ? "accountant" : roles[0] ?? "viewer" }}
      action={inviteMember}
      submitLabel="Send invitation"
      successMessage="Invitation sent."
    >
      <TextField name="email" label="Email" type="email" required className="sm:col-span-2" />
      <SelectField
        name="role"
        label="Role"
        className="sm:col-span-2"
        options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r], hint: ROLE_DESCRIPTIONS[r] }))}
      />
    </FormDialog>
  );
}

export function RoleSelect({ memberId, role, roles, disabled }: { memberId: string; role: Role; roles: readonly Role[]; disabled?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const options = roles.includes(role) ? roles : [role, ...roles];

  return (
    <Select
      value={role}
      disabled={disabled || pending}
      onValueChange={(value) =>
        start(async () => {
          const result = await reach(changeMemberRole({ memberId, role: value }));
          if (!result.ok) toast.error(result.error);
          else toast.success(`Role changed to ${ROLE_LABELS[value as Role]}.`);
          router.refresh();
        })
      }
    >
      <SelectTrigger size="sm" className="w-40" aria-label="Role">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((r) => (
          <SelectItem key={r} value={r} disabled={!roles.includes(r)}>{ROLE_LABELS[r]}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
