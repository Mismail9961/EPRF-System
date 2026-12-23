import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { FREQUENCY_LABELS } from "@/lib/validations/payroll";
import { EMPLOYEE_SORTS, fullName, listEmployees, orgUnitOptions } from "@/server/services/payroll/employees";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Employees" };

const columns: DataColumn[] = [
  { key: "code", header: "Code", sortKey: "code", mobile: "subtitle" },
  { key: "name", header: "Name", sortKey: "name", mobile: "title" },
  { key: "department", header: "Department", mobile: "field" },
  { key: "designation", header: "Designation", mobile: "hidden" },
  { key: "joined", header: "Joined", sortKey: "joiningDate", mobile: "hidden" },
  { key: "status", header: "Status", mobile: "field" },
  { key: "basic", header: "Basic salary", sortKey: "basicSalary", align: "right", mobile: "field" },
];

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("employees", "view");
  const p = parseListParams(await searchParams, { sorts: EMPLOYEE_SORTS, defaultSort: "code", defaultDir: "asc", extra: ["department", "designation"] });
  const [{ rows, total }, units] = await Promise.all([listEmployees(ctx, p), orgUnitOptions(ctx)]);
  const f = formatters(ctx);
  const canCreate = can(ctx.permissions, "employees", "create");
  return (
    <PageShell>
      <PageHeader
        title="Employees"
        description="Everyone on the payroll, with their pay, department and bank details."
        actions={canCreate ? <Button asChild><Link href="/employees/new"><Plus className="size-4" aria-hidden="true" />New employee</Link></Button> : null}
      />
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search name, code, phone or CNIC"
        exportEntity="employees"
        filters={[
          { kind: "select", param: "status", label: "Status", options: [{ value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Inactive" }, { value: "TERMINATED", label: "Left" }] },
          { kind: "select", param: "department", label: "Department", options: units.departments },
          { kind: "select", param: "designation", label: "Designation", options: units.designations },
        ]}
        rows={rows.map((e) => ({
          id: e.id,
          href: `/employees/${e.id}`,
          disableSelect: true,
          cells: {
            code: e.code,
            name: <span className="font-medium">{fullName(e)}</span>,
            department: e.department?.name ?? "—",
            designation: e.designation?.name ?? "—",
            joined: f.date(e.joiningDate),
            status: <StatusBadge status={e.status} label={e.status === "TERMINATED" ? "Left" : undefined} />,
            basic: (
              <span className="tabular">
                {f.amount(e.basicSalary)}
                <span className="text-muted-foreground ml-1 text-xs">{FREQUENCY_LABELS[e.payFrequency].toLowerCase()}</span>
              </span>
            ),
          },
        }))}
        empty={<span>No employees yet.{canCreate ? <> <Link className="underline" href="/employees/new">Add the first one</Link></> : null}</span>}
      />
    </PageShell>
  );
}
