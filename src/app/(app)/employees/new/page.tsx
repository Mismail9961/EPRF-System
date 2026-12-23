import type { Metadata } from "next";

import { PageHeader, PageShell } from "@/components/layout/page-header";
import { EmployeeForm } from "@/components/payroll/employee-form";
import { employeeFormValues, orgUnitOptions } from "@/server/services/payroll/employees";
import { assignableComponents } from "@/server/services/payroll/setup";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "New employee" };

export default async function NewEmployeePage() {
  const ctx = await requirePagePermission("employees", "create");
  const [initial, units, components] = await Promise.all([employeeFormValues(ctx), orgUnitOptions(ctx), assignableComponents(ctx)]);
  // Start new staff with the company's standard recurring allowances; the form lets each one be changed or removed.
  initial.components = components.filter((c) => c.isRecurring && c.kind === "ADDITION" && !/^0(\.0+)?$/.test(c.defaultValue)).map((c) => ({ componentId: c.value, calcType: c.calcType, value: c.defaultValue }));
  return (
    <PageShell>
      <PageHeader title="New employee" description="Set up their pay once; every payroll run uses it." />
      <EmployeeForm initial={initial} departments={units.departments} designations={units.designations} components={components} currency={ctx.baseCurrency} decimals={ctx.decimalPlaces} />
    </PageShell>
  );
}
