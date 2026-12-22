"use client";

import { useFormContext } from "react-hook-form";

import { TextField, TextareaField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { type PdfSettingsInput, pdfSettingsSchema } from "@/lib/validations/settings";
import { updatePdfSettings } from "@/server/actions/settings";

function Preview({ company }: { company: string }) {
  const { watch } = useFormContext<PdfSettingsInput>();
  const color = /^#[0-9a-fA-F]{6}$/.test(watch("pdfAccentColor")) ? watch("pdfAccentColor") : "#0f766e";
  const footer = watch("pdfFooter");
  return (
    <div className="sm:col-span-2">
      <p className="mb-2 text-sm font-medium">Preview</p>
      <div className="overflow-hidden rounded-lg border bg-white text-[11px] text-zinc-800 shadow-sm">
        <div className="flex items-center justify-between px-4 py-3" style={{ borderTop: `4px solid ${color}` }}>
          <span className="font-semibold">{company}</span>
          <span className="font-semibold" style={{ color }}>INVOICE</span>
        </div>
        <div className="mx-4 mb-3 grid grid-cols-[1fr_auto] gap-y-1 border-t pt-2">
          <span>Item description</span><span>10,000.00</span>
          <span className="font-semibold" style={{ color }}>Total</span><span className="font-semibold">11,800.00</span>
        </div>
        <div className="border-t px-4 py-2 text-[10px] text-zinc-500">{footer || "Footer text appears here."}</div>
      </div>
    </div>
  );
}

export function PdfForm({ defaults, canEdit, company }: { defaults: PdfSettingsInput; canEdit: boolean; company: string }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: pdfSettingsSchema,
    defaultValues: defaults,
    action: updatePdfSettings,
    successMessage: "PDF template saved.",
  });

  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Save template">
      <fieldset disabled={!canEdit} className="space-y-6">
        <FormSection title="Look" description="Applies to invoices, bills, statements and payslips.">
          <TextField name="pdfAccentColor" label="Accent colour" placeholder="#0f766e" description="Hex colour for headings and rules." />
          <TextField name="pdfFooter" label="Footer" placeholder="Thank you for your business." />
          <Preview company={company} />
        </FormSection>
        <FormSection title="Default terms" description="Pre-filled on new documents; you can edit them per document.">
          <TextareaField name="defaultSalesTerms" label="Sales terms" rows={4} className="sm:col-span-2" />
          <TextareaField name="defaultPurchaseTerms" label="Purchase terms" rows={4} className="sm:col-span-2" />
        </FormSection>
      </fieldset>
    </FormShell>
  );
}
