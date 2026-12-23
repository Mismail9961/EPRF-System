"use client";

import type { ReactNode } from "react";
import { useFormContext, useWatch } from "react-hook-form";

import { ComboboxField, MoneyField, type Option, SelectField, SwitchField, TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { CALC_LABELS, CALC_TYPES, type SalaryComponentInput, salaryComponentSchema } from "@/lib/validations/payroll";
import { saveComponent } from "@/server/actions/payroll";

function Fields({ accounts, system, overtime }: { accounts: Option[]; system: boolean; overtime: boolean }) {
  const { control } = useFormContext<SalaryComponentInput>();
  const [kind, calcType] = useWatch({ control, name: ["kind", "calcType"] });
  return (
    <>
      <TextField name="name" label="Name" required disabled={system} className="sm:col-span-2" />
      <SelectField name="kind" label="Type" options={[{ value: "ADDITION", label: "Addition (adds to pay)" }, { value: "DEDUCTION", label: "Deduction (comes off pay)" }]} required disabled={system} />
      <SelectField name="calcType" label="Calculated as" options={CALC_TYPES.map((c) => ({ value: c, label: CALC_LABELS[c] }))} required disabled={system} />
      <MoneyField name="defaultValue" label={calcType === "FIXED" ? "Default amount" : "Default %"} disabled={system} description="Pre-filled when the component is given to an employee." />
      <TextField name="sortOrder" label="Order on payslip" inputMode="numeric" />
      <ComboboxField
        name="ledgerAccountId"
        label="Posts to"
        options={accounts}
        allowEmpty
        disabled={system && !overtime}
        className="sm:col-span-2"
        description={system && !overtime ? "Set in Payroll Settings." : kind === "ADDITION" ? "The expense account it is charged to. Empty means Salaries Expense." : "Where the amount withheld is owed, e.g. a fund payable. Empty reduces Salaries Expense."}
      />
      {!system ? (
        <>
          <SwitchField name="isRecurring" label="Every pay period" description="Off for one-off items such as a bonus, added to a single run." className="sm:col-span-2" />
          {kind === "ADDITION" ? (
            <>
              <SwitchField name="isTaxable" label="Taxable" description="Counted in income for the tax slabs." />
              <SwitchField name="affectsOvertime" label="Counts for overtime" description="Included in the hourly rate overtime is paid on." />
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}

export function ComponentDialog({ trigger, accounts, component, system = false }: { trigger: ReactNode; accounts: Option[]; component?: SalaryComponentInput; system?: boolean }) {
  return (
    <FormDialog
      trigger={trigger}
      title={component ? `Edit ${component.name}` : "New addition or deduction"}
      description={system ? "Payroll calculates this itself. Only its place on the payslip can change (and, for overtime, its account)." : undefined}
      schema={salaryComponentSchema}
      defaultValues={component ?? { id: "", name: "", kind: "ADDITION", calcType: "FIXED", defaultValue: "", isRecurring: true, isTaxable: true, affectsOvertime: false, ledgerAccountId: "", sortOrder: 100 }}
      action={saveComponent}
      successMessage="Component saved."
      submitLabel={component ? "Save" : "Create"}
    >
      <Fields accounts={accounts} system={system} overtime={component?.name === "Overtime"} />
    </FormDialog>
  );
}
