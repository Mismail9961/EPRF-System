"use client";

import { Fragment } from "react";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import { Combobox } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { D, amountInWords, calculateDocumentTotals, calculateLine, formatMoney } from "@/lib/money";
import { FBR_DEFAULT_SALE_TYPE } from "@/lib/fbr/constants";
import { cn } from "@/lib/utils";
import { type DocumentInput, type DocumentLineInput, EMPTY_LINE } from "@/lib/validations/documents";

export interface LineOptions {
  items: { id: string; name: string; sku: string; stock: boolean; price: string; taxRateId: string; unitId: string; description: string }[];
  taxRates: { id: string; name: string; rate: string }[];
  units: { id: string; symbol: string }[];
  /** Accounts a line without an item can post to. Empty: no picker. */
  accounts: { id: string; label: string }[];
  /** Sales only: whether a customer can be typed in instead of picked. */
  typedParty: boolean;
  /** FBR Digital Invoicing (D43): lines without an item carry FBR details when on. */
  fbr: { enabled: boolean; provinces: string[]; uoms: string[]; saleTypes: string[] };
}


const num = (v: string | undefined) => (v ?? "").replace(/,/g, "").trim() || "0";
const safe = (v: string | undefined) => (/^-?\d+(\.\d+)?$/.test(num(v)) ? num(v) : "0");
const cell = "border-input bg-background focus-visible:ring-ring/50 h-9 w-full rounded-md border px-2 text-sm focus-visible:ring-[3px] focus-visible:outline-none aria-invalid:border-destructive";

function LineError({ index, field }: { index: number; field: keyof DocumentLineInput }) {
  const { formState } = useFormContext<DocumentInput>();
  const msg = formState.errors.lines?.[index]?.[field]?.message;
  return msg ? <p className="text-destructive mt-1 text-xs">{msg}</p> : null;
}

/** FBR details for a line typed without an item: FBR needs them on every invoice line (D43). */
function FbrLineFields({ index }: { index: number }) {
  const { register, formState } = useFormContext<DocumentInput>();
  const errors = formState.errors.lines?.[index];
  return (
    <div className="bg-muted/30 grid gap-2 rounded-md border border-dashed p-2 sm:grid-cols-[10rem_1fr_1fr]">
      <p className="text-muted-foreground text-xs sm:col-span-3">FBR details for this line (it has no product, so FBR needs them here)</p>
      <div>
        <input {...register(`lines.${index}.hsCode`)} placeholder="HS code 0101.2100" aria-label={`Line ${index + 1} HS code`} aria-invalid={!!errors?.hsCode} className={cell} />
        <LineError index={index} field="hsCode" />
      </div>
      <div>
        <input {...register(`lines.${index}.fbrUom`)} list="fbr-uoms" placeholder="FBR unit" aria-label={`Line ${index + 1} FBR unit`} aria-invalid={!!errors?.fbrUom} className={cell} />
        <LineError index={index} field="fbrUom" />
      </div>
      <div>
        <input {...register(`lines.${index}.fbrSaleType`)} list="fbr-sale-types" placeholder={FBR_DEFAULT_SALE_TYPE} aria-label={`Line ${index + 1} sale type`} title="Blank means goods at standard rate." className={cell} />
      </div>
    </div>
  );
}

export function LineEditor({ options, priced, tax, itemsOnly, currency, decimals }: { options: LineOptions; priced: boolean; tax: boolean; itemsOnly: boolean; currency: string; decimals: number }) {
  const { control, register, setValue, getValues, formState } = useFormContext<DocumentInput>();
  const { fields, append, remove, move } = useFieldArray({ control, name: "lines" });
  const lines = useWatch({ control, name: "lines" }) ?? [];
  const rateMap = new Map(options.taxRates.map((t) => [t.id, t]));
  const itemOptions = options.items.map((i) => ({ value: i.id, label: i.name, hint: i.sku }));
  const fmt = (v: { toString(): string }) => formatMoney(v, { withSymbol: false, decimalPlaces: decimals });

  const totals = calculateDocumentTotals(
    lines.map((l) => ({
      quantity: safe(l.quantity),
      rate: priced ? safe(l.rate) : "0",
      discountType: l.discountType,
      discountValue: priced ? safe(l.discountValue) : "0",
      taxPercent: tax && l.taxRateId ? (rateMap.get(l.taxRateId)?.rate ?? 0) : 0,
      taxRateId: tax ? l.taxRateId || null : null,
      taxName: rateMap.get(l.taxRateId)?.name,
    })),
  );

  const pickItem = (index: number, itemId: string) => {
    const item = options.items.find((i) => i.id === itemId);
    setValue(`lines.${index}.itemId`, itemId, { shouldDirty: true });
    if (!item) return;
    setValue(`lines.${index}.accountId`, "", { shouldDirty: true });
    setValue(`lines.${index}.description`, item.description ? `${item.name}\n${item.description}` : item.name, { shouldDirty: true });
    setValue(`lines.${index}.unitId`, item.unitId, { shouldDirty: true });
    if (priced) setValue(`lines.${index}.rate`, D(item.price).isZero() ? "" : item.price, { shouldDirty: true });
    if (tax) setValue(`lines.${index}.taxRateId`, item.taxRateId, { shouldDirty: true });
  };

  // #, item, description, qty, unit, actions, plus the priced and tax columns.
  const columns = 6 + (priced ? 3 : 0) + (tax ? 1 : 0);
  const rootError = formState.errors.lines?.message ?? formState.errors.lines?.root?.message;

  return (
    <div className="space-y-4">
      <div className="relative overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[70rem] text-sm">
          <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
            <tr>
              <th className="w-8 px-2 py-2 font-medium">#</th>
              <th className="w-56 px-2 py-2 font-medium">Item</th>
              <th className="min-w-56 px-2 py-2 font-medium">Description</th>
              <th className="w-24 px-2 py-2 text-right font-medium">Qty</th>
              <th className="w-24 px-2 py-2 font-medium">Unit</th>
              {priced ? <th className="w-28 px-2 py-2 text-right font-medium">Rate</th> : null}
              {priced ? <th className="w-36 px-2 py-2 font-medium">Discount</th> : null}
              {tax ? <th className="w-36 px-2 py-2 font-medium">Tax</th> : null}
              {priced ? <th className="w-28 px-2 py-2 text-right font-medium">Amount</th> : null}
              <th className="w-24 px-2 py-2"><span className="sr-only">Line actions</span></th>
            </tr>
          </thead>
          <tbody>
            {fields.map((f, i) => {
              const l = lines[i] ?? EMPTY_LINE;
              const amount = calculateLine({ quantity: safe(l.quantity), rate: priced ? safe(l.rate) : "0", discountType: l.discountType, discountValue: priced ? safe(l.discountValue) : "0" }).taxable;
              const errors = formState.errors.lines?.[i];
              const fbrRow = !l.itemId && options.fbr.enabled;
              return (
                <Fragment key={f.id}>
                <tr className="border-t align-top">
                  <td className="text-muted-foreground px-2 py-2 pt-4 text-xs tabular-nums">{i + 1}</td>
                  <td className="px-2 py-2">
                    <Combobox
                      value={l.itemId}
                      onChange={(v) => pickItem(i, v)}
                      options={itemOptions}
                      placeholder={itemsOnly ? "Choose an item" : "Item (optional)"}
                      allowEmpty={!itemsOnly}
                      ariaLabel={`Line ${i + 1} item`}
                    />
                    <LineError index={i} field="itemId" />
                  </td>
                  <td className="px-2 py-2">
                    <textarea {...register(`lines.${i}.description`)} rows={1} aria-label={`Line ${i + 1} description`} aria-invalid={!!errors?.description} className={cn(cell, "min-h-9 resize-y py-1.5")} />
                    <LineError index={i} field="description" />
                    {!l.itemId && options.accounts.length > 0 ? (
                      <>
                        <select {...register(`lines.${i}.accountId`)} aria-label={`Line ${i + 1} account`} aria-invalid={!!errors?.accountId} className={cn(cell, "mt-1.5")}>
                          <option value="">Account…</option>
                          {options.accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                        </select>
                        <LineError index={i} field="accountId" />
                      </>
                    ) : null}
                  </td>
                  <td className="px-2 py-2">
                    <input {...register(`lines.${i}.quantity`)} inputMode="decimal" aria-label={`Line ${i + 1} quantity`} aria-invalid={!!errors?.quantity} className={cn(cell, "text-right tabular-nums")} />
                    <LineError index={i} field="quantity" />
                  </td>
                  <td className="px-2 py-2">
                    <select {...register(`lines.${i}.unitId`)} aria-label={`Line ${i + 1} unit`} className={cell}>
                      <option value="">—</option>
                      {options.units.map((u) => <option key={u.id} value={u.id}>{u.symbol}</option>)}
                    </select>
                  </td>
                  {priced ? (
                    <td className="px-2 py-2">
                      <input {...register(`lines.${i}.rate`)} inputMode="decimal" placeholder="0.00" aria-label={`Line ${i + 1} rate`} aria-invalid={!!errors?.rate} className={cn(cell, "text-right tabular-nums")} />
                      <LineError index={i} field="rate" />
                    </td>
                  ) : null}
                  {priced ? (
                    <td className="px-2 py-2">
                      <div className="flex gap-1">
                        <input {...register(`lines.${i}.discountValue`)} inputMode="decimal" placeholder="0" aria-label={`Line ${i + 1} discount`} aria-invalid={!!errors?.discountValue} className={cn(cell, "text-right tabular-nums")} />
                        <select {...register(`lines.${i}.discountType`)} aria-label={`Line ${i + 1} discount type`} className={cn(cell, "w-16 px-1")}>
                          <option value="PERCENT">%</option>
                          <option value="AMOUNT">{currency}</option>
                        </select>
                      </div>
                      <LineError index={i} field="discountValue" />
                    </td>
                  ) : null}
                  {tax ? (
                    <td className="px-2 py-2">
                      <select {...register(`lines.${i}.taxRateId`)} aria-label={`Line ${i + 1} tax`} className={cell}>
                        <option value="">No tax</option>
                        {options.taxRates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                    </td>
                  ) : null}
                  {priced ? <td className="px-2 py-2 pt-4 text-right tabular-nums">{fmt(amount)}</td> : null}
                  <td className="px-1 py-2">
                    <div className="flex justify-end">
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move line ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="size-4" /></Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move line ${i + 1} down`} disabled={i === fields.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="size-4" /></Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove line ${i + 1}`} disabled={fields.length === 1} onClick={() => remove(i)}><Trash2 className="size-4" /></Button>
                    </div>
                  </td>
                </tr>
                {fbrRow ? (
                  <tr className="align-top">
                    <td />
                    <td colSpan={columns - 1} className="px-2 pb-3">
                      <FbrLineFields index={i} />
                    </td>
                  </tr>
                ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {options.fbr.enabled ? (
        <>
          <datalist id="fbr-uoms">{options.fbr.uoms.map((u) => <option key={u} value={u} />)}</datalist>
          <datalist id="fbr-sale-types">{options.fbr.saleTypes.map((t) => <option key={t} value={t} />)}</datalist>
        </>
      ) : null}
      {rootError ? <p className="text-destructive text-sm">{rootError}</p> : null}
      <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
        <Button type="button" variant="outline" size="sm" onClick={() => append({ ...EMPTY_LINE, taxRateId: getValues("lines.0.taxRateId") ?? "" })}>
          <Plus className="size-4" aria-hidden="true" />
          Add line
        </Button>
        {priced ? (
          <div className="w-full space-y-1.5 text-sm sm:w-80" aria-live="polite">
          <dl className="space-y-1.5">
            <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="tabular-nums">{fmt(totals.subtotal)}</dd></div>
            {!totals.discountTotal.isZero() ? <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd className="tabular-nums">-{fmt(totals.discountTotal)}</dd></div> : null}
            {totals.taxBreakdown.map((t) => (
              <div key={t.taxRateId ?? t.name} className="flex justify-between"><dt className="text-muted-foreground">{t.name}</dt><dd className="tabular-nums">{fmt(t.amount)}</dd></div>
            ))}
            <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Total ({currency})</dt><dd className="tabular-nums">{fmt(totals.total)}</dd></div>
          </dl>
            <p className="text-muted-foreground text-xs">{amountInWords(totals.total.toString(), currency)}</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

