"use client";

import { useFormContext } from "react-hook-form";

import { TextField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { ImageUpload } from "@/components/forms/file-upload";
import { useActionForm } from "@/components/forms/use-action-form";
import { type CompanyProfileInput, companyProfileSchema } from "@/lib/validations/settings";
import { updateCompanyProfile } from "@/server/actions/settings";

function LogoField({ disabled }: { disabled: boolean }) {
  const { watch, setValue } = useFormContext<CompanyProfileInput>();
  return (
    <div className="space-y-2 sm:col-span-2">
      <p className="text-sm font-medium">Logo</p>
      {disabled ? null : (
        <ImageUpload
          kind="logo"
          label="Company logo"
          value={watch("logo")}
          onChange={(url) => setValue("logo", url, { shouldDirty: true })}
        />
      )}
      <p className="text-muted-foreground text-xs">Use a picture under 4 MB. PNG or JPG is best: WebP and SVG logos may not print on invoices, statements and payslips.</p>
    </div>
  );
}

export function CompanyForm({ defaults, canEdit }: { defaults: CompanyProfileInput; canEdit: boolean }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: companyProfileSchema,
    defaultValues: defaults,
    action: updateCompanyProfile,
    successMessage: "Company profile saved.",
  });

  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Save profile">
      <fieldset disabled={!canEdit} className="space-y-6">
        <FormSection title="Business details" description="How the company appears on documents.">
          <TextField name="name" label="Company name" required />
          <TextField name="legalName" label="Legal name" />
          <TextField name="ntn" label="NTN" inputMode="numeric" autoComplete="off" placeholder="1234567" description="7-digit National Tax Number exactly as in IRIS (or the owner's 13-digit CNIC for a sole proprietor). Sent to FBR on every invoice; locked while FBR reporting is on." />
          <TextField name="strn" label="STRN" inputMode="numeric" autoComplete="off" description="13-digit Sales Tax Registration Number from the sales tax certificate." />
          <LogoField disabled={!canEdit} />
        </FormSection>
        <FormSection title="Address and contact">
          <TextField name="addressLine1" label="Address" className="sm:col-span-2" />
          <TextField name="addressLine2" label="Address line 2" className="sm:col-span-2" />
          <TextField name="city" label="City" />
          <TextField name="state" label="Province" />
          <TextField name="postalCode" label="Postal code" />
          <TextField name="phone" label="Phone" type="tel" />
          <TextField name="email" label="Email" type="email" />
          <TextField name="website" label="Website" type="url" />
        </FormSection>
      </fieldset>
    </FormShell>
  );
}
