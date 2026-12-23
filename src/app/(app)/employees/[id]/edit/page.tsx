import type { Metadata } from "next";

import { PageHeader, PageShell } from "@/components/layout/page-header";
import { EmployeeForm } from "@/components/payroll/employee-form";
import { employeeFormValues, orgUnitOptions } from "@/server/services/payroll/employees";
import { assignableComponents } from "@/server/services/payroll/setup";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Edit employee" };

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("employees", "edit");
  const [initial, units, components] = await Promise.all([employeeFormValues(ctx, id), orgUnitOptions(ctx), assignableComponents(ctx)]);
  return (
    <PageShell>
      <PageHeader title={`Edit ${initial.firstName} ${initial.lastName}`.trim()} description="Changes apply from the next payroll run. Payslips already generated keep their figures." />
      <EmployeeForm initial={initial} departments={units.departments} designations={units.designations} components={components} currency={ctx.baseCurrency} decimals={ctx.decimalPlaces} />
    </PageShell>
  );
}
