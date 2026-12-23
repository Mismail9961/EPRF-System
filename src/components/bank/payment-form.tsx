"use client";

import { useEffect, useMemo } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Wand2 } from "lucide-react";

import { ComboboxField, DateField, MoneyField, type Option, SelectField, TextField, TextareaField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { allocateOldestFirst } from "@/lib/allocation";
import { formatDate } from "@/lib/dates";
import { DOC_TYPES } from "@/lib/documents/config";
import { D, formatMoney, percentOf, toMoney } from "@/lib/money";
import { METHOD_LABELS, PAYMENT_METHODS, type PaymentInput, paymentSchema } from "@/lib/validations/bank";
import { createPayment } from "@/server/actions/bank";

export interface OpenDocument {
  id: string;
  partyId: string;
  type: string;
  number: string;
  date: string;
  dueDate: string | null;
  currency: string;
  open: string;
}

export interface PaymentFormOptions {
  parties: Option[];
  banks: (Option & { currency: string })[];
  withholding: (Option & { rate: string })[];
  documents: OpenDocument[];
  baseCurrency: string;
  decimals: number;
  dateFormat: string;
}

const num = (v: string | undefined) => {
  const n = (v ?? "").replace(/,/g, "").trim();
  return /^\d+(\.\d+)?$/.test(n) ? n : "0";
};

function useDocs(documents: OpenDocument[]) {
  const { control } = useFormContext<PaymentInput>();
  const [partyId, currency] = useWatch({ control, name: ["partyId", "currency"] });
  return useMemo(() => documents.filter((d) => d.partyId === partyId && d.currency === currency), [documents, partyId, currency]);
}

/** Keeps the currency on the bank account, and one allocation row per open document of the party. */
function Sync({ options }: { options: PaymentFormOptions }) {
  const { control, setValue, getValues } = useFormContext<PaymentInput>();
  const bankAccountId = useWatch({ control, name: "bankAccountId" });
  const docs = useDocs(options.documents);
  useEffect(() => {
    const bank = options.banks.find((b) => b.value === bankAccountId);
    if (bank && getValues("currency") !== bank.currency) setValue("currency", bank.currency);
  }, [bankAccountId, options.banks, getValues, setValue]);
  useEffect(() => {
    const keep = new Map(getValues("allocations").map((a) => [a.documentId, a.amount]));
    setValue("allocations", docs.map((d) => ({ documentId: d.id, amount: keep.get(d.id) ?? "" })));
  }, [docs, getValues, setValue]);
  return null;
}

function Allocations({ options, receive }: { options: PaymentFormOptions; receive: boolean }) {
  const { control, setValue, register } = useFormContext<PaymentInput>();
  const [amount, wht, allocations, currency, partyId] = useWatch({ control, name: ["amount", "withholdingTaxAmount", "allocations", "currency", "partyId"] });
  const docs = useDocs(options.documents);
  const fmt = (v: { toString(): string }) => formatMoney(v, { currency, decimalPlaces: options.decimals });
  const gross = toMoney(num(amount)).plus(toMoney(num(wht)));
  const allocated = allocations.reduce((s, a) => s.plus(toMoney(num(a.amount))), D(0));
  const left = gross.minus(allocated);

  const auto = () => {
    const { amounts } = allocateOldestFirst(gross, docs);
    setValue("allocations", docs.map((d) => ({ documentId: d.id, amount: amounts.get(d.id)?.toFixed(2) ?? "" })), { shouldDirty: true });
  };
  const payAll = () => {
    const total = docs.reduce((s, d) => s.plus(D(d.open)), D(0)).minus(toMoney(num(wht)));
    setValue("amount", toMoney(total.isNegative() ? 0 : total).toFixed(2), { shouldDirty: true });
    setValue("allocations", docs.map((d) => ({ documentId: d.id, amount: D(d.open).toFixed(2) })), { shouldDirty: true });
  };

  if (!partyId) return <p className="text-muted-foreground text-sm sm:col-span-2">Choose who the payment is {receive ? "from" : "to"} to see what they have open.</p>;
  if (docs.length === 0) {
    return (
      <p className="text-muted-foreground text-sm sm:col-span-2">
        Nothing open in {currency} for this {receive ? "customer" : "supplier"}. The whole amount is held as {receive ? "an advance from them" : "an advance to them"} and can be applied later.
      </p>
    );
  }

  return (
    <div className="space-y-3 sm:col-span-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={auto} disabled={!gross.greaterThan(0)}><Wand2 className="size-4" aria-hidden="true" />Allocate oldest first</Button>
        <Button type="button" variant="outline" size="sm" onClick={payAll}>Settle everything open</Button>
      </div>
      <div className="relative overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
            <tr>
              <th className="px-3 py-2 font-medium">Document</th>
              <th className="hidden px-3 py-2 font-medium sm:table-cell">Due</th>
              <th className="px-3 py-2 text-right font-medium">Open</th>
              <th className="w-32 min-w-28 px-3 py-2 text-right font-medium">Allocate</th>
            </tr>
          </thead>
          <tbody>
            {docs.map((d, i) => (
              <tr key={d.id} className="border-t">
                <td className="px-3 py-2">
                  <span className="font-medium">{d.number}</span>
                  <span className="text-muted-foreground block text-xs">{DOC_TYPES[d.type as keyof typeof DOC_TYPES]?.one ?? d.type} · {formatDate(d.date, options.dateFormat)}</span>
                </td>
                <td className="hidden px-3 py-2 sm:table-cell">{d.dueDate ? formatDate(d.dueDate, options.dateFormat) : "—"}</td>
                <td className="tabular px-3 py-2 text-right whitespace-nowrap">{fmt(D(d.open))}</td>
                <td className="px-3 py-1.5">
                  <Input {...register(`allocations.${i}.amount`)} inputMode="decimal" placeholder="0.00" aria-label={`Amount for ${d.number}`} className="tabular h-8 text-right" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="grid max-w-sm gap-1.5 text-sm" aria-live="polite">
        <div className="flex justify-between"><dt className="text-muted-foreground">{receive ? "Received" : "Paid"}{toMoney(num(wht)).isZero() ? "" : " incl. tax withheld"}</dt><dd className="tabular">{fmt(gross)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted-foreground">Allocated</dt><dd className="tabular">{fmt(allocated)}</dd></div>
        <div className={`flex justify-between border-t pt-2 font-semibold ${left.isNegative() ? "text-destructive" : ""}`}>
          <dt>{left.isNegative() ? "Over-allocated" : "Unapplied"}</dt>
          <dd className="tabular">{fmt(left.abs())}</dd>
        </div>
      </dl>
    </div>
  );
}

function Withholding({ options }: { options: PaymentFormOptions }) {
  const { control, setValue } = useFormContext<PaymentInput>();
  const [rateId, allocations] = useWatch({ control, name: ["withholdingTaxRateId", "allocations"] });
  const rate = options.withholding.find((w) => w.value === rateId)?.rate;
  const allocated = allocations.reduce((s, a) => s.plus(toMoney(num(a.amount))), D(0));
  if (options.withholding.length === 0) return null;
  return (
    <>
      <SelectField name="withholdingTaxRateId" label="Tax withheld" options={options.withholding} allowEmpty emptyLabel="None" />
      <div className="flex items-end gap-2">
        <MoneyField name="withholdingTaxAmount" label="Amount withheld" className="flex-1" />
        {rate && allocated.greaterThan(0) ? (
          <Button type="button" variant="outline" size="sm" className="mb-0.5" onClick={() => setValue("withholdingTaxAmount", toMoney(percentOf(allocated, rate)).toFixed(2), { shouldDirty: true })}>
            {D(rate).toString()}% of allocated
          </Button>
        ) : null}
      </div>
    </>
  );
}

function MethodFields({ baseCurrency }: { baseCurrency: string }) {
  const { control } = useFormContext<PaymentInput>();
  const [method, currency] = useWatch({ control, name: ["method", "currency"] });
  return (
    <>
      {method === "CHEQUE" ? (
        <>
          <TextField name="chequeNumber" label="Cheque number" required />
          <DateField name="chequeDueDate" label="Cheque date" description="When it can be presented." />
        </>
      ) : null}
      {currency && currency !== baseCurrency ? <MoneyField name="exchangeRate" label={`Rate (${currency} → ${baseCurrency})`} description="Leave blank for the latest rate in Settings." /> : null}
    </>
  );
}

export function PaymentForm({ direction, options, today, defaults }: { direction: "RECEIVE" | "PAY"; options: PaymentFormOptions; today: string; defaults: { partyId: string; documentId: string } }) {
  const receive = direction === "RECEIVE";
  const firstBank = options.banks[0];
  const preset = defaults.documentId ? options.documents.find((d) => d.id === defaults.documentId) : undefined;
  const bank = preset ? (options.banks.find((b) => b.currency === preset.currency) ?? firstBank) : firstBank;
  const { form, onSubmit, formError } = useActionForm({
    schema: paymentSchema,
    defaultValues: {
      direction,
      partyId: preset?.partyId ?? defaults.partyId,
      bankAccountId: bank?.value ?? "",
      date: today,
      method: "BANK_TRANSFER",
      reference: "",
      chequeNumber: "",
      chequeDueDate: "",
      currency: bank?.currency ?? options.baseCurrency,
      exchangeRate: "",
      amount: preset ? D(preset.open).toFixed(2) : "",
      withholdingTaxRateId: "",
      withholdingTaxAmount: "",
      notes: "",
      allocations: preset ? [{ documentId: preset.id, amount: D(preset.open).toFixed(2) }] : [],
    },
    action: createPayment,
    successMessage: receive ? "Payment received." : "Payment made.",
    redirectTo: (data) => `/bank/${receive ? "receive-payment" : "make-payment"}/${data.id}`,
  });

  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel={receive ? "Receive payment" : "Make payment"} cancelHref={receive ? "/bank/receive-payment" : "/bank/make-payment"}>
      <Sync options={options} />
      <FormSection title="Payment" description={receive ? "Money in from a customer, or a refund from a supplier." : "Money out to a supplier, or a refund to a customer."}>
        <ComboboxField name="partyId" label={receive ? "Received from" : "Paid to"} options={options.parties} placeholder="Search customers and suppliers" required />
        <DateField name="date" label="Date" required />
        <SelectField name="bankAccountId" label={receive ? "Deposit to" : "Paid from"} options={options.banks} required />
        <SelectField name="method" label="Method" options={PAYMENT_METHODS.map((m) => ({ value: m, label: METHOD_LABELS[m] }))} required />
        <MethodFields baseCurrency={options.baseCurrency} />
        <MoneyField name="amount" label={receive ? "Amount received" : "Amount paid"} description="What actually went through the account." required />
        <Withholding options={options} />
      </FormSection>
      <FormSection title="Allocation" description="Which invoices or bills this settles. Anything left over stays on the account as unapplied.">
        <Allocations options={options} receive={receive} />
      </FormSection>
      <FormSection title="Details">
        <TextField name="reference" label="Reference" placeholder="Bank reference or receipt no." />
        <TextareaField name="notes" label="Notes" rows={2} />
      </FormSection>
    </FormShell>
  );
}
