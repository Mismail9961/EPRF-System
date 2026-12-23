"use client";

import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { Plus, Trash2 } from "lucide-react";

import { Combobox, DateField, type Option, SelectField, TextareaField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { D, type Decimal, formatMoney, formatQuantity, toMoney } from "@/lib/money";
import { ADJUSTMENT_REASONS, type AdjustmentInput, REASON_LABELS, adjustmentSchema } from "@/lib/validations/inventory";
import { createAdjustment } from "@/server/actions/inventory";

export interface StockItemOption extends Option {
  avgCost: string;
  onHand: Record<string, string>;
}

const num = (v: string | undefined) => {
  const n = (v ?? "").replace(/,/g, "").trim();
  return /^-?\d+(\.\d+)?$/.test(n) ? n : "0";
};

function lineValue(reason: string, line: AdjustmentInput["lines"][number], item: StockItemOption | undefined, total: Decimal): Decimal {
  if (!item) return D(0);
  if (reason === "REVALUATION") return /[0-9]/.test(line.newUnitCost) ? total.times(D(num(line.newUnitCost)).minus(D(item.avgCost))) : D(0);
  const qty = D(num(line.quantity));
  const cost = qty.isPositive() && /[0-9]/.test(line.unitCost) ? D(num(line.unitCost)) : D(item.avgCost);
  return qty.times(cost);
}

function Lines({ items, currency, decimals }: { items: StockItemOption[]; currency: string; decimals: number }) {
  const { control, register, setValue, formState } = useFormContext<AdjustmentInput>();
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  const [reason, warehouseId, lines] = useWatch({ control, name: ["reason", "warehouseId", "lines"] });
  const byId = new Map(items.map((i) => [i.value, i]));
  const revalue = reason === "REVALUATION";
  const count = reason === "STOCK_COUNT";
  const fmt = (v: Decimal) => formatMoney(toMoney(v), { currency, decimalPlaces: decimals });
  const errors = formState.errors.lines;
  let total = D(0);

  return (
    <div className="min-w-0 space-y-3 sm:col-span-2">
      <div className="relative overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[44rem] text-sm">
          <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
            <tr>
              <th className="px-3 py-2 font-medium">Item</th>
              <th className="px-3 py-2 text-right font-medium">{revalue ? "On hand (all)" : "On hand here"}</th>
              {revalue ? (
                <>
                  <th className="px-3 py-2 text-right font-medium">Current cost</th>
                  <th className="w-36 px-3 py-2 text-right font-medium">New cost</th>
                </>
              ) : (
                <>
                  {count ? <th className="w-28 px-3 py-2 text-right font-medium">Counted</th> : null}
                  <th className="w-28 px-3 py-2 text-right font-medium">Change</th>
                  <th className="w-32 px-3 py-2 text-right font-medium">Unit cost</th>
                </>
              )}
              <th className="px-3 py-2 text-right font-medium">Value</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {fields.map((f, i) => {
              const line = lines[i];
              const item = line ? byId.get(line.itemId) : undefined;
              const here = item ? D(item.onHand[warehouseId] ?? 0) : D(0);
              const all = item ? Object.values(item.onHand).reduce((s, q) => s.plus(D(q)), D(0)) : D(0);
              const value = line ? lineValue(reason, line, item, all) : D(0);
              total = total.plus(value);
              const err = errors?.[i];
              const increase = D(num(line?.quantity)).isPositive();
              return (
                <tr key={f.id} className="border-t align-top">
                  <td className="min-w-52 px-3 py-1.5">
                    <Combobox value={line?.itemId ?? ""} onChange={(v) => setValue(`lines.${i}.itemId`, v, { shouldValidate: true, shouldDirty: true })} options={items} placeholder="Choose item" ariaLabel={`Item on line ${i + 1}`} />
                    {err?.itemId ? <p className="text-destructive mt-1 text-xs">{err.itemId.message}</p> : null}
                  </td>
                  <td className="tabular px-3 py-2.5 text-right">{item ? formatQuantity(revalue ? all : here) : "—"}</td>
                  {revalue ? (
                    <>
                      <td className="tabular px-3 py-2.5 text-right">{item ? fmt(D(item.avgCost)) : "—"}</td>
                      <td className="px-3 py-1.5">
                        <Input {...register(`lines.${i}.newUnitCost`)} inputMode="decimal" className="tabular h-8 text-right" aria-label={`New cost on line ${i + 1}`} />
                        {err?.newUnitCost ? <p className="text-destructive mt-1 text-xs">{err.newUnitCost.message}</p> : null}
                      </td>
                    </>
                  ) : (
                    <>
                      {count ? (
                        <td className="px-3 py-1.5">
                          <Input
                            inputMode="decimal"
                            className="tabular h-8 text-right"
                            aria-label={`Counted on line ${i + 1}`}
                            placeholder={item ? formatQuantity(here) : ""}
                            onChange={(e) => {
                              const v = num(e.target.value);
                              if (e.target.value.trim() === "") return;
                              setValue(`lines.${i}.quantity`, D(v).minus(here).toString(), { shouldValidate: true, shouldDirty: true });
                            }}
                          />
                        </td>
                      ) : null}
                      <td className="px-3 py-1.5">
                        <Input {...register(`lines.${i}.quantity`)} inputMode="decimal" placeholder="+5 / -3" className="tabular h-8 text-right" aria-label={`Change on line ${i + 1}`} />
                        {err?.quantity ? <p className="text-destructive mt-1 text-xs">{err.quantity.message}</p> : null}
                      </td>
                      <td className="px-3 py-1.5">
                        <Input {...register(`lines.${i}.unitCost`)} inputMode="decimal" disabled={!increase} placeholder={item ? D(item.avgCost).toFixed(2) : "Average"} className="tabular h-8 text-right" aria-label={`Unit cost on line ${i + 1}`} />
                      </td>
                    </>
                  )}
                  <td className={`tabular px-3 py-2.5 text-right whitespace-nowrap ${value.isNegative() ? "text-destructive" : ""}`}>{fmt(value)}</td>
                  <td className="px-1 py-1.5">
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove line ${i + 1}`} disabled={fields.length === 1} onClick={() => remove(i)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t font-semibold">
              <td className="px-3 py-2" colSpan={revalue ? 4 : count ? 5 : 4}>{total.isNegative() ? "Written down" : "Written up"}</td>
              <td className={`tabular px-3 py-2 text-right whitespace-nowrap ${total.isNegative() ? "text-destructive" : ""}`}>{fmt(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => append({ itemId: "", quantity: "", unitCost: "", newUnitCost: "", note: "" })}>
        <Plus className="size-4" aria-hidden="true" />Add item
      </Button>
      {typeof errors?.message === "string" ? <p className="text-destructive text-sm">{errors.message}</p> : null}
    </div>
  );
}

export function AdjustmentForm({ warehouses, items, today, currency, decimals, defaultWarehouseId }: { warehouses: Option[]; items: StockItemOption[]; today: string; currency: string; decimals: number; defaultWarehouseId: string }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: adjustmentSchema,
    defaultValues: { date: today, warehouseId: defaultWarehouseId || (warehouses[0]?.value ?? ""), reason: "STOCK_COUNT", note: "", lines: [{ itemId: "", quantity: "", unitCost: "", newUnitCost: "", note: "" }] },
    action: createAdjustment,
    successMessage: "Adjustment posted.",
    redirectTo: (data) => `/inventory/adjustments/${data.id}`,
  });
  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Post adjustment" cancelHref="/inventory/adjustments">
      <FormSection title="Adjustment" description="Write stock up or down outside a purchase or sale. The change in value posts against Stock Adjustment.">
        <SelectField name="reason" label="Reason" options={ADJUSTMENT_REASONS.map((r) => ({ value: r, label: REASON_LABELS[r] }))} required />
        <DateField name="date" label="Date" required />
        <SelectField name="warehouseId" label="Warehouse" options={warehouses} required />
        <Lines items={items} currency={currency} decimals={decimals} />
      </FormSection>
      <FormSection title="Details">
        <TextareaField name="note" label="Note" rows={2} className="sm:col-span-2" />
      </FormSection>
    </FormShell>
  );
}
