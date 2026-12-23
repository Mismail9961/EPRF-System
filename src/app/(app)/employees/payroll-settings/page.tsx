import type { Metadata } from "next";

import { Panel } from "@/components/common/display";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { OrgUnits } from "@/components/payroll/org-units";
import { PayrollSettingsForm } from "@/components/payroll/payroll-settings-form";
import { TaxSlabsForm } from "@/components/payroll/tax-slabs-form";
import { can } from "@/lib/permissions";
import { accountOptions } from "@/server/services/accounts";
import { orgUnits, payrollSettings, taxSlabs } from "@/server/services/payroll/setup";
import { fiscalYearFor, listFiscalYears } from "@/server/services/settings";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Payroll settings" };

export default async function PayrollSettingsPage({ searchParams }: { searchParams: Promise<{ fy?: string }> }) {
  const ctx = await requirePagePermission("payroll", "view");
  const { fy } = await searchParams;
  const [settings, accounts, { years }, current, units] = await Promise.all([payrollSettings(ctx), accountOptions(ctx), listFiscalYears(ctx), fiscalYearFor(ctx).catch(() => null), orgUnits(ctx)]);
  const year = years.find((y) => y.id === fy) ?? years.find((y) => current && y.startDate.getTime() === current.startDate.getTime()) ?? years[0];
  const slabs = year ? await taxSlabs(ctx, year.id) : [];
  const readOnly = !can(ctx.permissions, "payroll", "edit");
  const opts = (types: string[]) => accounts.filter((a) => types.includes(a.type)).map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }));
  const canEditUnits = can(ctx.permissions, "employees", "edit");

  return (
    <PageShell>
      <PageHeader title="Payroll settings" description="Pay rules, the accounts payroll posts to, income tax slabs, and how staff are organised." />
      <PayrollSettingsForm
        readOnly={readOnly}
        expenseAccounts={opts(["EXPENSE"])}
        liabilityAccounts={opts(["LIABILITY"])}
        assetAccounts={opts(["ASSET"])}
        initial={{
          payFrequency: settings.payFrequency,
          workingDaysPerMonth: settings.workingDaysPerMonth,
          workingHoursPerDay: settings.workingHoursPerDay.toString(),
          overtimeMultiplier: settings.overtimeMultiplier.toString(),
          halfDayDeductionFactor: settings.halfDayDeductionFactor.toString(),
          lateDaysPerAbsent: settings.lateDaysPerAbsent,
          providentFundPercent: settings.providentFundPercent.toString(),
          salariesExpenseAccountId: settings.salariesExpenseAccountId ?? "",
          salariesPayableAccountId: settings.salariesPayableAccountId ?? "",
          taxPayableAccountId: settings.taxPayableAccountId ?? "",
          pfPayableAccountId: settings.pfPayableAccountId ?? "",
          loanReceivableAccountId: settings.loanReceivableAccountId ?? "",
        }}
      />
      {year ? (
        <TaxSlabsForm
          key={year.id}
          readOnly={readOnly}
          currency={ctx.baseCurrency}
          decimals={ctx.decimalPlaces}
          fiscalYears={years.map((y) => ({ value: y.id, label: y.name }))}
          initial={{ fiscalYearId: year.id, slabs: slabs.map((s) => ({ from: s.fromAmount.toString(), to: s.toAmount?.toString() ?? "", rate: s.rate.toString(), fixed: s.fixedAmount.toString() })) }}
        />
      ) : null}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Departments">
          <OrgUnits kind="department" canEdit={canEditUnits} units={units.departments.map((d) => ({ id: d.id, name: d.name, count: d._count.employees }))} />
        </Panel>
        <Panel title="Designations">
          <OrgUnits kind="designation" canEdit={canEditUnits} units={units.designations.map((d) => ({ id: d.id, name: d.name, count: d._count.employees }))} />
        </Panel>
      </div>
    </PageShell>
  );
}
