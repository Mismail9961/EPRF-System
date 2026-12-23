import type { Metadata } from "next";
import Link from "next/link";

import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { PaySalaries } from "@/components/payroll/pay-salaries";
import { Button } from "@/components/ui/button";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { bankAccountOptions } from "@/server/services/bank/accounts";
import { fullName } from "@/server/services/payroll/employees";
import { PAID_SORTS, listPaidSlips, payableSlips } from "@/server/services/payroll/payments";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Salary payments" };

const columns: DataColumn[] = [
  { key: "paidAt", header: "Paid", sortKey: "paidAt", mobile: "subtitle" },
  { key: "employee", header: "Employee", sortKey: "employee", mobile: "title" },
  { key: "period", header: "Period", mobile: "field" },
  { key: "bank", header: "From", mobile: "hidden" },
  { key: "reference", header: "Reference", mobile: "hidden" },
  { key: "net", header: "Amount", sortKey: "net", align: "right", mobile: "field" },
];

export default async function SalaryPaymentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("payroll", "view");
  const p = parseListParams(await searchParams, { sorts: PAID_SORTS, defaultSort: "paidAt", extra: ["bank"] });
  const canPay = can(ctx.permissions, "payroll", "approve");
  const [payable, paid, banks] = await Promise.all([canPay ? payableSlips(ctx) : Promise.resolve([]), listPaidSlips(ctx, p), bankAccountOptions(ctx)]);
  const baseBanks = banks.filter((b) => b.currency === ctx.baseCurrency);
  const f = formatters(ctx);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());

  return (
    <PageShell>
      <PageHeader title="Salary payments" description="Pay posted payroll from a bank or cash account, and see every salary paid." />
      {canPay && payable.length ? (
        baseBanks.length ? (
          <PaySalaries
            banks={baseBanks}
            today={today}
            currency={ctx.baseCurrency}
            decimals={ctx.decimalPlaces}
            slips={payable.map((s) => ({ id: s.id, employee: fullName(s.employee), code: s.employee.code, period: s.run.period.name, bank: [s.employee.bankName, s.employee.iban ?? s.employee.bankAccountNumber].filter(Boolean).join(" · "), net: s.netPay.toString() }))}
          />
        ) : (
          <EmptyState title={`No ${ctx.baseCurrency} bank or cash account`} description="Salaries are paid from an account in the base currency." action={<Button asChild><Link href="/bank/accounts">Bank accounts</Link></Button>} />
        )
      ) : null}
      <h2 className="text-sm font-semibold">Paid</h2>
      <DataTable
        columns={columns}
        total={paid.total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search employee or reference"
        filters={[{ kind: "select", param: "bank", label: "From", options: banks.map((b) => ({ value: b.value, label: b.label })) }, { kind: "dateRange" }]}
        rows={paid.rows.map((s) => ({
          id: s.id,
          href: `/employees/salary-payments/${s.id}`,
          disableSelect: true,
          cells: {
            paidAt: s.paidAt ? f.date(s.paidAt) : "—",
            employee: <span className="font-medium">{fullName(s.employee)}</span>,
            period: s.run.period.name,
            bank: s.bankAccount?.name ?? "—",
            reference: s.paymentReference ?? "—",
            net: <span className="tabular">{f.amount(s.netPay)}</span>,
          },
        }))}
        empty={payable.length ? "Nothing paid yet." : "No salaries paid yet. Post a payroll run to pay it here."}
      />
    </PageShell>
  );
}
