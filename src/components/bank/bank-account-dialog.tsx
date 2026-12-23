"use client";

import type { ReactNode } from "react";
import { useFormContext, useWatch } from "react-hook-form";

import { DateField, MoneyField, SelectField, SwitchField, TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { CURRENCIES } from "@/lib/countries";
import { type BankAccountInput, bankAccountSchema } from "@/lib/validations/bank";
import { saveBankAccount } from "@/server/actions/bank";

export interface BankAccountValues {
  id: string;
  name: string;
  kind: "BANK" | "CASH";
  bankName: string;
  accountNumber: string;
  iban: string;
  branch: string;
  currency: string;
  isDefault: boolean;
}

function BankDetails() {
  const { control } = useFormContext<BankAccountInput>();
  const kind = useWatch({ control, name: "kind" });
  if (kind !== "BANK") return null;
  return (
    <>
      <TextField name="bankName" label="Bank" placeholder="e.g. Meezan Bank" />
      <TextField name="branch" label="Branch" />
      <TextField name="accountNumber" label="Account number" />
      <TextField name="iban" label="IBAN" />
    </>
  );
}

export function BankAccountDialog({ trigger, account, baseCurrency, today }: { trigger: ReactNode; account?: BankAccountValues; baseCurrency: string; today: string }) {
  const editing = Boolean(account);
  return (
    <FormDialog
      trigger={trigger}
      title={editing ? `Edit ${account?.name}` : "New bank or cash account"}
      description={editing ? undefined : "Each account gets its own ledger account under Cash & Bank, so its balance always comes from the ledger."}
      schema={bankAccountSchema}
      defaultValues={{
        id: account?.id ?? "",
        name: account?.name ?? "",
        kind: account?.kind ?? "BANK",
        bankName: account?.bankName ?? "",
        accountNumber: account?.accountNumber ?? "",
        iban: account?.iban ?? "",
        branch: account?.branch ?? "",
        currency: account?.currency ?? baseCurrency,
        openingBalance: "",
        openingDate: today,
        isDefault: account?.isDefault ?? false,
      }}
      action={saveBankAccount}
      successMessage={editing ? "Account saved." : "Account created."}
      submitLabel={editing ? "Save" : "Create account"}
      wide
    >
      <TextField name="name" label="Name" required placeholder="e.g. Meezan Current" />
      <SelectField name="kind" label="Type" options={[{ value: "BANK", label: "Bank account" }, { value: "CASH", label: "Cash / petty cash" }]} disabled={editing} required />
      <SelectField name="currency" label="Currency" options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` }))} required />
      <BankDetails />
      {editing ? null : (
        <>
          <MoneyField name="openingBalance" label="Opening balance" description="Posts against Opening Balance Equity. Negative if overdrawn." />
          <DateField name="openingDate" label="Balance as at" />
        </>
      )}
      <SwitchField name="isDefault" label="Default account" description="Pre-selected on payments and expenses." className="sm:col-span-2" />
    </FormDialog>
  );
}
