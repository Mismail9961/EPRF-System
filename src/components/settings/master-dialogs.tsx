"use client";

import { Pencil, Plus } from "lucide-react";

import { SelectField, SwitchField, TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { categorySchema, paymentTermSchema, unitSchema } from "@/lib/validations/masters";
import { numberSeriesSchema } from "@/lib/validations/settings";
import { saveCategory, savePaymentTerm, saveUnit } from "@/server/actions/masters";
import { updateNumberSeries } from "@/server/actions/settings";

/** Spreads the props DialogTrigger's asChild passes in (onClick, ref, aria). */
function Trigger({ editing, label, ...props }: { editing: boolean; label: string } & React.ComponentProps<typeof Button>) {
  return editing ? (
    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${label}`} {...props}>
      <Pencil className="size-4" />
    </Button>
  ) : (
    <Button size="sm" variant="outline" {...props}>
      <Plus className="size-4" aria-hidden="true" />
      Add {label}
    </Button>
  );
}

export function UnitDialog({ unit }: { unit?: { id: string; name: string; symbol: string; precision: number } }) {
  return (
    <FormDialog
      trigger={<Trigger editing={!!unit} label="unit" />}
      title={unit ? `Edit ${unit.name}` : "Add unit"}
      schema={unitSchema}
      defaultValues={{ id: unit?.id ?? "", name: unit?.name ?? "", symbol: unit?.symbol ?? "", precision: String(unit?.precision ?? 2) as "2" }}
      action={saveUnit}
      successMessage="Unit saved."
    >
      <TextField name="name" label="Name" required placeholder="Kilogram" />
      <TextField name="symbol" label="Symbol" required placeholder="kg" />
      <SelectField
        name="precision"
        label="Decimal places in quantities"
        options={["0", "1", "2", "3", "4"].map((v) => ({ value: v, label: v }))}
      />
    </FormDialog>
  );
}

export function TermDialog({ term }: { term?: { id: string; name: string; days: number; isDefault: boolean } }) {
  return (
    <FormDialog
      trigger={<Trigger editing={!!term} label="term" />}
      title={term ? `Edit ${term.name}` : "Add payment term"}
      schema={paymentTermSchema}
      defaultValues={{ id: term?.id ?? "", name: term?.name ?? "", days: String(term?.days ?? 30), isDefault: term?.isDefault ?? false }}
      action={savePaymentTerm}
      successMessage="Payment term saved."
    >
      <TextField name="name" label="Name" required placeholder="Net 30" />
      <TextField name="days" label="Days until due" required inputMode="numeric" />
      <SwitchField name="isDefault" label="Default for new customers and suppliers" className="sm:col-span-2" />
    </FormDialog>
  );
}

export function CategoryDialog({ category }: { category?: { id: string; name: string; description: string | null } }) {
  return (
    <FormDialog
      trigger={<Trigger editing={!!category} label="category" />}
      title={category ? `Edit ${category.name}` : "Add item category"}
      schema={categorySchema}
      defaultValues={{ id: category?.id ?? "", name: category?.name ?? "", description: category?.description ?? "" }}
      action={saveCategory}
      successMessage="Category saved."
    >
      <TextField name="name" label="Name" required />
      <TextField name="description" label="Description" />
    </FormDialog>
  );
}

export function NumberSeriesDialog({
  series,
}: {
  series: { id: string; docType: string; prefix: string; nextNumber: number; padding: number; resetPolicy: "NEVER" | "YEARLY" | "MONTHLY" };
}) {
  return (
    <FormDialog
      trigger={<Trigger editing label={series.docType} />}
      title="Edit numbering"
      description="Numbers already issued do not change. Lowering the next number can collide with an existing document and will be refused at save time."
      schema={numberSeriesSchema}
      defaultValues={{
        id: series.id,
        prefix: series.prefix,
        nextNumber: String(series.nextNumber),
        padding: String(series.padding) as "4",
        resetPolicy: series.resetPolicy,
      }}
      action={updateNumberSeries}
      successMessage="Numbering saved."
    >
      <TextField name="prefix" label="Prefix" placeholder="INV-" />
      <TextField name="nextNumber" label="Next number" inputMode="numeric" />
      <SelectField name="padding" label="Digits" options={["1", "2", "3", "4", "5", "6"].map((v) => ({ value: v, label: `${v} (${"0".repeat(Number(v) - 1)}1)` }))} />
      <SelectField
        name="resetPolicy"
        label="Restart numbering"
        options={[{ value: "NEVER", label: "Never" }, { value: "YEARLY", label: "Every year" }, { value: "MONTHLY", label: "Every month" }]}
      />
    </FormDialog>
  );
}
