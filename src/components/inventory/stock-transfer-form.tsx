"use client";

import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { Plus, Trash2 } from "lucide-react";

import { Combobox, DateField, type Option, SelectField, TextareaField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { D, formatQuantity } from "@/lib/money";
import { type StockTransferInput, stockTransferSchema } from "@/lib/validations/inventory";
import { createStockTransfer } from "@/server/actions/inventory";

import type { StockItemOption } from "./adjustment-form";

function Lines({ items }: { items: StockItemOption[] }) {
  const { control, register, setValue, formState } = useFormContext<StockTransferInput>();
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  const [from, to, lines] = useWatch({ control, name: ["fromWarehouseId", "toWarehouseId", "lines"] });
  const byId = new Map(items.map((i) => [i.value, i]));
  // Only what the source warehouse holds can move.
  const available = items.filter((i) => D(i.onHand[from] ?? 0).greaterThan(0));
  const errors = formState.errors.lines;
  return (
    <div className="min-w-0 space-y-3 sm:col-span-2">
      <div className="relative overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[36rem] text-sm">
          <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
            <tr>
              <th className="px-3 py-2 font-medium">Item</th>
              <th className="px-3 py-2 text-right font-medium">At source</th>
              <th className="px-3 py-2 text-right font-medium">At destination</th>
              <th className="w-32 px-3 py-2 text-right font-medium">Move</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {fields.map((f, i) => {
              const item = byId.get(lines[i]?.itemId ?? "");
              const err = errors?.[i];
              const src = D(item?.onHand[from] ?? 0);
              const over = D((lines[i]?.quantity ?? "").replace(/,/g, "") || 0).greaterThan(src);
              return (
                <tr key={f.id} className="border-t align-top">
                  <td className="min-w-52 px-3 py-1.5">
                    <Combobox value={lines[i]?.itemId ?? ""} onChange={(v) => setValue(`lines.${i}.itemId`, v, { shouldValidate: true, shouldDirty: true })} options={available} placeholder="Choose item" emptyText="Nothing in stock at the source." ariaLabel={`Item on line ${i + 1}`} />
                    {err?.itemId ? <p className="text-destructive mt-1 text-xs">{err.itemId.message}</p> : null}
                  </td>
                  <td className="tabular px-3 py-2.5 text-right">{item ? formatQuantity(src) : "—"}</td>
                  <td className="tabular px-3 py-2.5 text-right">{item ? formatQuantity(item.onHand[to] ?? 0) : "—"}</td>
                  <td className="px-3 py-1.5">
                    <Input {...register(`lines.${i}.quantity`)} inputMode="decimal" className="tabular h-8 text-right" aria-label={`Quantity on line ${i + 1}`} aria-invalid={over || undefined} />
                    {err?.quantity ? <p className="text-destructive mt-1 text-xs">{err.quantity.message}</p> : over ? <p className="text-destructive mt-1 text-xs">More than the source holds.</p> : null}
                  </td>
                  <td className="px-1 py-1.5">
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove line ${i + 1}`} disabled={fields.length === 1} onClick={() => remove(i)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => append({ itemId: "", quantity: "" })}>
        <Plus className="size-4" aria-hidden="true" />Add item
      </Button>
      {typeof errors?.message === "string" ? <p className="text-destructive text-sm">{errors.message}</p> : null}
    </div>
  );
}

export function StockTransferForm({ warehouses, items, today }: { warehouses: Option[]; items: StockItemOption[]; today: string }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: stockTransferSchema,
    defaultValues: { date: today, fromWarehouseId: warehouses[0]?.value ?? "", toWarehouseId: warehouses[1]?.value ?? "", note: "", lines: [{ itemId: "", quantity: "" }] },
    action: createStockTransfer,
    successMessage: "Stock moved.",
    redirectTo: (data) => `/inventory/transfers/${data.id}`,
  });
  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Move stock" cancelHref="/inventory/transfers">
      <FormSection title="Transfer" description="Moves stock between warehouses at its average cost. Nothing posts to the ledger: the value stays in Inventory.">
        <SelectField name="fromWarehouseId" label="From" options={warehouses} required />
        <SelectField name="toWarehouseId" label="To" options={warehouses} required />
        <DateField name="date" label="Date" required />
        <Lines items={items} />
      </FormSection>
      <FormSection title="Details">
        <TextareaField name="note" label="Note" rows={2} className="sm:col-span-2" />
      </FormSection>
    </FormShell>
  );
}
