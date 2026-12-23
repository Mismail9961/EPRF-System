"use client";

import { useFormContext, useWatch } from "react-hook-form";

import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { allocateOldestFirst } from "@/lib/allocation";
import { D, formatMoney, toMoney } from "@/lib/money";
import { type ApplyUnappliedInput, applyUnappliedSchema } from "@/lib/validations/bank";
import { applyUnapplied } from "@/server/actions/bank";

interface Target {
  id: string;
  number: string;
  date: string;
  open: string;
}

const num = (v: string | undefined) => {
  const n = (v ?? "").replace(/,/g, "").trim();
  return /^\d+(\.\d+)?$/.test(n) ? n : "0";
};

function Rows({ targets, unapplied, currency, decimals }: { targets: Target[]; unapplied: string; currency: string; decimals: number }) {
  const { control, register, setValue } = useFormContext<ApplyUnappliedInput>();
  const allocations = useWatch({ control, name: "allocations" });
  const used = allocations.reduce((s, a) => s.plus(toMoney(num(a.amount))), D(0));
  const left = D(unapplied).minus(used);
  const fmt = (v: { toString(): string }) => formatMoney(v, { currency, decimalPlaces: decimals });
  return (
    <div className="space-y-3 sm:col-span-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          const { amounts } = allocateOldestFirst(unapplied, targets);
          setValue("allocations", targets.map((t) => ({ documentId: t.id, amount: amounts.get(t.id)?.toFixed(2) ?? "" })), { shouldDirty: true });
        }}
      >
        Allocate oldest first
      </Button>
      <ul className="divide-y rounded-lg border">
        {targets.map((t, i) => (
          <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span>
              <span className="font-medium">{t.number}</span>
              <span className="text-muted-foreground block text-xs">{fmt(D(t.open))} open</span>
            </span>
            <Input {...register(`allocations.${i}.amount`)} inputMode="decimal" placeholder="0.00" aria-label={`Amount for ${t.number}`} className="tabular h-8 w-32 text-right" />
          </li>
        ))}
      </ul>
      <p className={`text-sm ${left.isNegative() ? "text-destructive" : "text-muted-foreground"}`} aria-live="polite">
        {left.isNegative() ? `${fmt(left.abs())} more than is unapplied` : `${fmt(left)} left unapplied`}
      </p>
    </div>
  );
}

export function ApplyUnappliedDialog({ paymentId, unapplied, targets, currency, decimals }: { paymentId: string; unapplied: string; targets: Target[]; currency: string; decimals: number }) {
  return (
    <FormDialog
      trigger={<Button variant="outline">Apply unapplied</Button>}
      title="Apply the unapplied amount"
      description="Settle more of this party's open documents with what is left on the payment."
      schema={applyUnappliedSchema}
      defaultValues={{ paymentId, allocations: targets.map((t) => ({ documentId: t.id, amount: "" })) }}
      action={applyUnapplied}
      submitLabel="Apply"
      successMessage="Applied."
    >
      <Rows targets={targets} unapplied={unapplied} currency={currency} decimals={decimals} />
    </FormDialog>
  );
}
