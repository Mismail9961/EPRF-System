"use client";

import { type ReactNode, useEffect } from "react";
import { useFormContext } from "react-hook-form";

import { ComboboxField, SelectField, TextField, TextareaField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { ACCOUNT_TYPES, type AccountInput, type AccountTypeValue, SUBTYPES_BY_TYPE, accountSchema } from "@/lib/validations/accounts";
import { saveAccount } from "@/server/actions/accounts";

import { SUBTYPE_LABELS, TYPE_LABELS } from "./labels";

export interface ParentOption {
  id: string;
  code: string;
  name: string;
  type: string;
}

const NO_SUBTYPES: readonly string[] = [];

function TypeFields({ parents, locked }: { parents: ParentOption[]; locked: boolean }) {
  const { watch, setValue, getValues } = useFormContext<AccountInput>();
  const type = watch("type") as AccountTypeValue;
  const subTypes: readonly string[] = SUBTYPES_BY_TYPE[type] ?? NO_SUBTYPES;

  // Keep the pair valid when the type changes.
  useEffect(() => {
    if (!subTypes.includes(getValues("subType"))) {
      setValue("subType", subTypes[0] ?? "", { shouldDirty: true });
    }
    const parentId = getValues("parentId");
    if (parentId && parents.find((p) => p.id === parentId)?.type !== type) setValue("parentId", "");
  }, [type, subTypes, getValues, setValue, parents]);

  return (
    <>
      <SelectField
        name="type"
        label="Account type"
        disabled={locked}
        description={locked ? "Locked: the account has postings or is used by the system." : undefined}
        options={ACCOUNT_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] ?? t }))}
      />
      <SelectField name="subType" label="Detail type" options={subTypes.map((s) => ({ value: s, label: SUBTYPE_LABELS[s] ?? s }))} />
      <ComboboxField
        name="parentId"
        label="Sub-account of"
        className="sm:col-span-2"
        allowEmpty
        placeholder="None (top level)"
        options={parents.filter((p) => p.type === type).map((p) => ({ value: p.id, label: `${p.code} ${p.name}` }))}
      />
    </>
  );
}

export function AccountDialog({
  trigger,
  account,
  parents,
  typeLocked = false,
}: {
  trigger: ReactNode;
  account?: AccountInput;
  parents: ParentOption[];
  typeLocked?: boolean;
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={account?.id ? `Edit ${account.code} ${account.name}` : "New account"}
      schema={accountSchema}
      defaultValues={account ?? { id: "", code: "", name: "", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentId: "", description: "" }}
      action={saveAccount}
      successMessage="Account saved."
      wide
    >
      <TextField name="code" label="Code" required placeholder="6250" />
      <TextField name="name" label="Name" required placeholder="Office supplies" />
      <TypeFields parents={parents.filter((p) => p.id !== account?.id)} locked={typeLocked} />
      <TextareaField name="description" label="Description" rows={2} className="sm:col-span-2" />
    </FormDialog>
  );
}
