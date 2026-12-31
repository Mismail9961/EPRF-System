"use client";

import { useFormContext } from "react-hook-form";

import { DateField, MoneyField, SelectField, SwitchField, TextField, TextareaField } from "@/components/forms/fields";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { CURRENCIES } from "@/lib/countries";
import { FBR_REGISTRATION_LABELS, FBR_REGISTRATION_TYPES } from "@/lib/fbr/constants";
import { type PartyInput, partySchema } from "@/lib/validations/parties";
import { createCustomer, createSupplier, saveCustomer, saveSupplier } from "@/server/actions/parties";

function AddressFields({ prefix }: { prefix: "billingAddress" | "shippingAddress" }) {
  return (
    <>
      <TextField name={`${prefix}.line1`} label="Address" className="sm:col-span-2" />
      <TextField name={`${prefix}.line2`} label="Address line 2" className="sm:col-span-2" />
      <TextField name={`${prefix}.city`} label="City" />
      <TextField name={`${prefix}.state`} label="Province" />
      <TextField name={`${prefix}.postalCode`} label="Postal code" />
      <TextField name={`${prefix}.country`} label="Country" />
    </>
  );
}

function Shipping() {
  const { watch } = useFormContext<PartyInput>();
  return (
    <>
      <SwitchField name="shippingSame" label="Same as billing address" className="sm:col-span-2" />
      {watch("shippingSame") ? null : <AddressFields prefix="shippingAddress" />}
    </>
  );
}

export function PartyForm({
  defaults,
  terms,
  nextCode,
  openingLocked,
  provinces = [],
}: {
  defaults: PartyInput;
  terms: { id: string; name: string }[];
  nextCode: string | null;
  /** Payments are applied to the opening balance, so it cannot change here. */
  openingLocked: boolean;
  /** FBR province names, from PRAL's list when the company has synced it. */
  provinces?: readonly string[];
}) {
  const kind = defaults.kind;
  const isNew = !defaults.id;
  const noun = kind === "CUSTOMER" ? "customer" : "supplier";
  const action = kind === "CUSTOMER" ? (isNew ? createCustomer : saveCustomer) : isNew ? createSupplier : saveSupplier;
  const base = kind === "CUSTOMER" ? "/customers" : "/suppliers";

  const { form, onSubmit, formError } = useActionForm({
    schema: partySchema,
    defaultValues: defaults,
    action,
    successMessage: isNew ? `${noun.charAt(0).toUpperCase()}${noun.slice(1)} added.` : "Changes saved.",
    redirectTo: (data) => `${base}/${data.id}`,
  });

  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel={isNew ? `Save ${noun}` : "Save changes"} cancelHref={isNew ? base : `${base}/${defaults.id}`}>
      <FormSection title="Basic details">
        <TextField name="name" label={kind === "CUSTOMER" ? "Customer name" : "Supplier name"} required />
        <TextField name="displayName" label="Name on documents" description="Leave blank to use the name above." />
        <TextField name="code" label="Code" placeholder={nextCode ?? undefined} description={isNew ? "Leave blank to number automatically." : undefined} />
        <SwitchField
          name="alsoOther"
          label={kind === "CUSTOMER" ? "Also a supplier" : "Also a customer"}
          description="One record, listed in both Customers and Suppliers."
        />
      </FormSection>
      <FormSection title="Contact">
        <TextField name="email" label="Email" type="email" description="Invoices and statements are emailed here." />
        <TextField name="phone" label="Phone" type="tel" />
        <TextField name="mobile" label="Mobile" type="tel" />
        <TextField name="website" label="Website" type="url" />
      </FormSection>
      <FormSection title="Tax registration">
        <TextField name="ntn" label="NTN / CNIC" inputMode="numeric" autoComplete="off" description="7-digit NTN, or 13-digit CNIC for an individual. Digits only; spaces and dashes are fine." />
        <TextField name="strn" label="STRN" inputMode="numeric" autoComplete="off" description="13-digit Sales Tax Registration Number, if registered for sales tax." />
      </FormSection>
      {kind === "CUSTOMER" ? (
        <FormSection title="FBR Digital Invoicing" description="Printed on invoices reported to FBR. Use the customer's province and registration as FBR has them.">
          <SelectField name="fbrProvince" label="Province" allowEmpty emptyLabel="Not set" options={[...new Set([...provinces, ...(defaults.fbrProvince ? [defaults.fbrProvince] : [])])].map((p) => ({ value: p, label: p }))} />
          <SelectField name="fbrRegistrationType" label="Sales tax registration" allowEmpty emptyLabel="Not set" options={FBR_REGISTRATION_TYPES.map((t) => ({ value: t, label: FBR_REGISTRATION_LABELS[t] }))} />
        </FormSection>
      ) : null}
      <FormSection title="Billing address">
        <AddressFields prefix="billingAddress" />
      </FormSection>
      <FormSection title="Shipping address">
        <Shipping />
      </FormSection>
      <FormSection title="Terms">
        <SelectField name="paymentTermId" label="Payment terms" allowEmpty emptyLabel="Due on receipt" options={terms.map((t) => ({ value: t.id, label: t.name }))} />
        <MoneyField name="creditLimit" label="Credit limit" />
        <SelectField
          name="currency"
          label="Currency"
          allowEmpty
          emptyLabel="Company base currency"
          options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` }))}
        />
      </FormSection>
      <FormSection
        title="Opening balance"
        description={
          kind === "CUSTOMER"
            ? "What this customer owed you when you started using Ledgerly. It becomes an open item payments can be applied to."
            : "What you owed this supplier when you started using Ledgerly. It becomes an open item payments can be applied to."
        }
      >
        <MoneyField name="openingBalance" label="Amount" disabled={openingLocked} />
        <DateField name="openingBalanceDate" label="As at" disabled={openingLocked} />
        {openingLocked ? <p className="text-muted-foreground text-sm sm:col-span-2">Payments are applied to the opening balance, so it is locked.</p> : null}
      </FormSection>
      <FormSection title="Notes">
        <TextareaField name="notes" label="Internal notes" rows={3} className="sm:col-span-2" />
      </FormSection>
    </FormShell>
  );
}
