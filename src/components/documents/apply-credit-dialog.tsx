"use client";

import { useFormContext, useWatch } from "react-hook-form";
import { HandCoins } from "lucide-react";

import { DateField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/errors";
import { D, formatMoney } from "@/lib/money";
import { type ApplyCreditInput, applyCreditSchema } from "@/lib/validations/documents";

interface OpenInvoice {
  id: string;
  number: string;
  date: string;
  due: string;
  open: string;
}

function Trigger({ noun, ...props }: React.ComponentProps<typeof Button> & { noun: string }) {
  return <Button variant="outline" {...props}><HandCoins className="size-4" aria-hidden="true" />Apply to {noun}s</Button>;
}

function Allocations({ invoices, available, decimals }: { invoices: OpenInvoice[]; available: string; decimals: number }) {
  const { register, control, setValue, formState } = useFormContext<ApplyCreditInput>();
  const rows = useWatch({ control, name: "allocations" }) ?? [];
  const fmt = (v: { toString(): string }) => formatMoney(v, { withSymbol: false, decimalPlaces: decimals });
  const used = rows.reduce((a, r) => a.plus(/^\d+(\.\d+)?$/.test((r.amount ?? "").replace(/,/g, "")) ? D(r.amount.replace(/,/g, "")) : D(0)), D(0));
  const left = D(available).minus(used);

  const autoFill = () => {
    let rest = D(available);
    invoices.forEach((inv, i) => {
      const amount = rest.greaterThan(0) ? (rest.lessThan(D(inv.open)) ? rest : D(inv.open)) : D(0);
      rest = rest.minus(amount);
      setValue(`allocations.${i}.amount`, amount.isZero() ? "" : amount.toFixed(2), { shouldDirty: true });
    });
  };

  return (
    <div className="space-y-3 sm:col-span-2">
      <div className="flex items-center justify-between text-sm">
        <span>Available: <strong className="tabular-nums">{fmt(available)}</strong></span>
        <Button type="button" variant="ghost" size="sm" onClick={autoFill}>Fill oldest first</Button>
      </div>
      <div className="relative max-h-72 overflow-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-muted-foreground text-xs">
            <tr><th className="px-3 py-2 text-left font-medium">Invoice</th><th className="px-3 py-2 text-left font-medium">Due</th><th className="px-3 py-2 text-right font-medium">Open</th><th className="w-36 px-3 py-2 text-right font-medium">Apply</th></tr>
          </thead>
          <tbody>
            {invoices.map((inv, i) => (
              <tr key={inv.id} className="border-t">
                <td className="px-3 py-2 font-medium">{inv.number}<span className="text-muted-foreground block text-xs">{inv.date}</span></td>
                <td className="px-3 py-2">{inv.due}</td>
                <td className="px-3 py-2 text-right tabular-nums">{fmt(inv.open)}</td>
                <td className="px-3 py-2">
                  <input type="hidden" {...register(`allocations.${i}.documentId`)} />
                  <input {...register(`allocations.${i}.amount`)} inputMode="decimal" placeholder="0.00" aria-label={`Amount to apply to ${inv.number}`} className="border-input bg-background focus-visible:ring-ring/50 h-9 w-full rounded-md border px-2 text-right text-sm tabular-nums focus-visible:ring-[3px] focus-visible:outline-none" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={left.isNegative() ? "text-destructive text-sm" : "text-muted-foreground text-sm"}>{left.isNegative() ? `That is ${fmt(left.abs())} more than is available.` : `${fmt(left)} left after this.`}</p>
      {formState.errors.allocations?.message ? <p className="text-destructive text-sm">{formState.errors.allocations.message}</p> : null}
    </div>
  );
}

export function ApplyCreditDialog({
  sourceId,
  number,
  available,
  invoices,
  today,
  decimals,
  action,
  noun = "invoice",
}: {
  /** What the credit settles: "invoice" for sales, "bill" for purchases. */
  noun?: "invoice" | "bill";
  sourceId: string;
  number: string;
  available: string;
  invoices: OpenInvoice[];
  today: string;
  decimals: number;
  action: (input: ApplyCreditInput) => Promise<ActionResult<{ id: string }>>;
}) {
  return (
    <FormDialog
      trigger={<Trigger noun={noun} />}
      title={`Apply ${number}`}
      description={`Settle open ${noun}s with this credit.`}
      schema={applyCreditSchema}
      defaultValues={{ sourceId, date: today, allocations: invoices.map((i) => ({ documentId: i.id, amount: "" })) }}
      action={action}
      submitLabel="Apply"
      successMessage="Applied."
      wide
    >
      <DateField name="date" label="Date" />
      <div />
      <Allocations invoices={invoices} available={available} decimals={decimals} />
    </FormDialog>
  );
}
