import type { Metadata } from "next";
import { Pencil, Plus } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { ComponentDialog } from "@/components/payroll/component-dialog";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { CALC_LABELS } from "@/lib/validations/payroll";
import { setComponentActive } from "@/server/actions/payroll";
import { accountOptions } from "@/server/services/accounts";
import { listComponents } from "@/server/services/payroll/setup";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Additions & deductions" };

export default async function ComponentsPage() {
  const ctx = await requirePagePermission("payroll", "view");
  const canEdit = can(ctx.permissions, "payroll", "edit");
  const [components, accounts] = await Promise.all([listComponents(ctx), canEdit ? accountOptions(ctx) : Promise.resolve([])]);
  const options = accounts.filter((a) => ["EXPENSE", "LIABILITY", "ASSET"].includes(a.type)).map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }));
  const f = formatters(ctx);
  const groups = [
    { title: "Additions", rows: components.filter((c) => c.kind === "ADDITION") },
    { title: "Deductions", rows: components.filter((c) => c.kind === "DEDUCTION") },
  ];
  return (
    <PageShell>
      <PageHeader
        title="Additions & deductions"
        description="Allowances, bonuses and deductions that make up pay. Give recurring ones to employees on their record; add one-off items to a payroll run."
        actions={canEdit ? <ComponentDialog accounts={options} trigger={<Button><Plus className="size-4" aria-hidden="true" />New component</Button>} /> : null}
      />
      {groups.map((g) => (
        <section key={g.title} className="space-y-2">
          <h2 className="text-sm font-semibold">{g.title}</h2>
          <div className="relative overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Calculated as</TableHead>
                  <TableHead className="text-right">Default</TableHead>
                  <TableHead>Posts to</TableHead>
                  <TableHead>Applies</TableHead>
                  <TableHead className="text-right">Employees</TableHead>
                  <TableHead className="w-28" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {g.rows.map((c) => (
                  <TableRow key={c.id} className={c.isActive ? "" : "opacity-60"}>
                    <TableCell className="font-medium">
                      {c.name}
                      {c.isSystem ? <span className="text-muted-foreground ml-2 text-xs">calculated by payroll</span> : null}
                      {!c.isActive ? <span className="ml-2"><StatusBadge status="INACTIVE" /></span> : null}
                    </TableCell>
                    <TableCell>{c.isSystem ? "—" : CALC_LABELS[c.calcType]}</TableCell>
                    <TableCell className="text-right tabular">{c.isSystem ? "—" : c.calcType === "FIXED" ? f.amount(c.defaultValue) : `${D(c.defaultValue).toString()}%`}</TableCell>
                    <TableCell className="text-muted-foreground">{c.ledgerAccount ? `${c.ledgerAccount.code} ${c.ledgerAccount.name}` : c.kind === "ADDITION" ? "Salaries Expense" : "—"}</TableCell>
                    <TableCell className="text-muted-foreground text-xs">{[c.isRecurring ? "Every period" : "One-off", c.kind === "ADDITION" ? (c.isTaxable ? "taxable" : "tax-free") : null, c.affectsOvertime ? "counts for overtime" : null].filter(Boolean).join(", ")}</TableCell>
                    <TableCell className="text-right tabular">{c._count.employeeComponents}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {canEdit ? (
                        <>
                          <ComponentDialog
                            accounts={options}
                            system={c.isSystem}
                            component={{ id: c.id, name: c.name, kind: c.kind, calcType: c.calcType, defaultValue: c.defaultValue.toString(), isRecurring: c.isRecurring, isTaxable: c.isTaxable, affectsOvertime: c.affectsOvertime, ledgerAccountId: c.ledgerAccountId ?? "", sortOrder: c.sortOrder }}
                            trigger={<Button variant="ghost" size="icon" aria-label={`Edit ${c.name}`}><Pencil className="size-4" aria-hidden="true" /></Button>}
                          />
                          {!c.isSystem ? (
                            <ConfirmAction label={c.isActive ? "Deactivate" : "Activate"} title={`${c.isActive ? "Deactivate" : "Activate"} ${c.name}?`} description={c.isActive ? "Employees who have it stop receiving it from the next run." : "Employees who have it receive it again from the next run."} action={setComponentActive} input={{ id: c.id, isActive: !c.isActive }} size="sm" variant="ghost" successMessage="Saved." />
                          ) : null}
                        </>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      ))}
    </PageShell>
  );
}
