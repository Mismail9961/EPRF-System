"use client";

import { useFormContext, useWatch } from "react-hook-form";
import { toast } from "sonner";

import { ComboboxField, DateField, SelectField, TextField, TextareaField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { configFor, docBasePath } from "@/lib/documents/config";
import type { ActionResult } from "@/lib/errors";
import { type DocumentInput, documentSchema } from "@/lib/validations/documents";

import { LineEditor, type LineOptions } from "./line-editor";

export interface DocumentFormOptions extends LineOptions {
  parties: { id: string; name: string; code: string; currency: string | null; termDays: number | null }[];
  warehouses: { id: string; name: string }[];
  currencies: string[];
  baseCurrency: string;
  decimals: number;
}

const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

function Header({ options, locked }: { options: DocumentFormOptions; locked: boolean }) {
  const { setValue, getValues, control } = useFormContext<DocumentInput>();
  const cfg = configFor(getValues("type"));
  const currency = useWatch({ control, name: "currency" });
  const partyLabel = cfg.direction === "SALES" ? "Customer" : "Supplier";

  const pickParty = (id: string) => {
    const p = options.parties.find((x) => x.id === id);
    if (!p) return;
    if (p.currency) setValue("currency", p.currency, { shouldDirty: true });
    if (cfg.dueDate && p.termDays !== null) setValue("dueDate", addDays(getValues("date"), p.termDays), { shouldDirty: true });
  };

  return (
    <FormSection title={cfg.one}>
      <ComboboxField
        name="partyId"
        label={partyLabel}
        required
        disabled={locked}
        options={options.parties.map((p) => ({ value: p.id, label: p.name, hint: p.code }))}
        placeholder={`Choose a ${partyLabel.toLowerCase()}`}
        onSelect={pickParty}
        description={locked ? `Fixed by the document this was converted from.` : undefined}
      />
      <TextField name="reference" label="Reference" placeholder={cfg.direction === "SALES" ? "Customer PO no." : "Supplier ref."} />
      <DateField name="date" label="Date" />
      {cfg.dueDate ? <DateField name="dueDate" label={cfg.type === "SALE_ORDER" ? "Expected delivery" : "Due date"} /> : null}
      {cfg.validUntil ? <DateField name="validUntil" label="Valid until" /> : null}
      {cfg.period ? <DateField name="periodFrom" label="Period from" /> : null}
      {cfg.period ? <DateField name="periodTo" label="Period to" /> : null}
      {cfg.stock && options.warehouses.length > 1 ? <SelectField name="warehouseId" label="Warehouse" options={options.warehouses.map((w) => ({ value: w.id, label: w.name }))} /> : null}
      {cfg.priced ? <SelectField name="currency" label="Currency" options={options.currencies.map((c) => ({ value: c, label: c }))} /> : null}
      {cfg.priced && currency !== options.baseCurrency ? (
        <TextField name="exchangeRate" label={`Rate: 1 ${currency} in ${options.baseCurrency}`} inputMode="decimal" description="Blank uses the latest rate from Settings → Currencies." />
      ) : null}
    </FormSection>
  );
}

export function DocumentForm({
  defaults,
  options,
  action,
  canApprove,
}: {
  defaults: DocumentInput;
  options: DocumentFormOptions;
  action: (input: DocumentInput) => Promise<ActionResult<{ id: string; number: string; notice?: string }>>;
  canApprove: boolean;
}) {
  const cfg = configFor(defaults.type);
  const base = docBasePath(cfg);
  const { form, onSubmit, formError } = useActionForm({
    schema: documentSchema,
    defaultValues: defaults,
    action,
    successMessage: `${cfg.one} saved.`,
    redirectTo: (data) => `${base}/${data.id}`,
    // FBR's answer on "Save and approve" (D43): accepted, issued offline, or kept as a draft and why.
    onSuccess: (data) => {
      if (data.notice) toast.info(data.notice, { duration: 12_000 });
    },
  });
  const submit = (approve: boolean) => {
    form.setValue("approve", approve);
    void onSubmit();
  };
  const currency = useWatch({ control: form.control, name: "currency" });
  const approveLabel = cfg.posts ? "Save and approve" : cfg.type === "QUOTATION" ? "Save and accept" : "Save and confirm";

  return (
    <FormShell
      form={form}
      onSubmit={async (e) => {
        e?.preventDefault();
        submit(canApprove);
      }}
      formError={formError}
      submitLabel={canApprove ? approveLabel : "Save draft"}
      cancelHref={defaults.id ? `${base}/${defaults.id}` : base}
      secondaryActions={
        canApprove ? (
          <Button type="button" variant="outline" disabled={form.formState.isSubmitting} onClick={() => submit(false)}>
            Save draft
          </Button>
        ) : null
      }
    >
      <Header options={options} locked={!!defaults.fromDocumentId} />
      <FormSection title={cfg.priced ? "Items" : "Goods"} description={cfg.stock === "out" && cfg.type === "INVOICE" ? "Stock items not already delivered leave the warehouse when this is approved." : undefined}>
        <div className="sm:col-span-2">
          <LineEditor options={options} priced={cfg.priced} tax={cfg.tax} itemsOnly={cfg.itemsOnly} currency={currency} decimals={options.decimals} />
        </div>
      </FormSection>
      <FormSection title="Notes and terms">
        <TextareaField name="notes" label={cfg.direction === "SALES" ? "Note to customer" : "Note to supplier"} rows={3} description="Printed on the document." />
        <TextareaField name="internalNotes" label="Internal note" rows={3} description="Only your team sees this." />
        {cfg.priced ? <TextareaField name="terms" label="Terms and conditions" rows={3} className="sm:col-span-2" /> : null}
      </FormSection>
    </FormShell>
  );
}
