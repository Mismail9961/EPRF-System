"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { orgUnitSchema } from "@/lib/validations/payroll";
import { deleteOrgUnit, saveOrgUnit } from "@/server/actions/payroll";

type Unit = { id: string; name: string; count: number };

function UnitDialog({ kind, unit, trigger }: { kind: "department" | "designation"; unit?: Unit; trigger: React.ReactNode }) {
  return (
    <FormDialog trigger={trigger} title={unit ? `Rename ${unit.name}` : `New ${kind}`} schema={orgUnitSchema} defaultValues={{ kind, id: unit?.id ?? "", name: unit?.name ?? "" }} action={saveOrgUnit} successMessage="Saved." submitLabel={unit ? "Save" : "Add"}>
      <TextField name="name" label="Name" required className="sm:col-span-2" />
    </FormDialog>
  );
}

export function OrgUnits({ kind, units, canEdit }: { kind: "department" | "designation"; units: Unit[]; canEdit: boolean }) {
  return (
    <div className="space-y-2">
      <ul className="divide-y rounded-lg border">
        {units.length === 0 ? <li className="text-muted-foreground px-3 py-3 text-sm">None yet.</li> : null}
        {units.map((u) => (
          <li key={u.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
            <span className="flex-1 font-medium">{u.name}</span>
            <span className="text-muted-foreground text-xs tabular">{u.count} {u.count === 1 ? "employee" : "employees"}</span>
            {canEdit ? (
              <>
                <UnitDialog kind={kind} unit={u} trigger={<Button variant="ghost" size="icon" aria-label={`Rename ${u.name}`}><Pencil className="size-4" aria-hidden="true" /></Button>} />
                <ConfirmAction label="" ariaLabel={`Remove ${u.name}`} title={`Remove ${u.name}?`} description={u.count ? `${u.count} employees will have no ${kind}.` : "Nobody is assigned to it."} action={deleteOrgUnit} input={{ id: u.id, kind }} size="icon" variant="ghost" destructive icon={<Trash2 className="size-4" />} successMessage="Removed." />
              </>
            ) : null}
          </li>
        ))}
      </ul>
      {canEdit ? <UnitDialog kind={kind} trigger={<Button variant="outline" size="sm"><Plus className="size-4" aria-hidden="true" />Add {kind}</Button>} /> : null}
    </div>
  );
}
