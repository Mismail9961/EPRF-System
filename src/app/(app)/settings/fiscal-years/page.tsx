import type { Metadata } from "next";

import { ConfirmAction } from "@/components/common/confirm-action";
import { Panel } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { AddFiscalYear, LockBooks } from "@/components/settings/fiscal-dialogs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { closeFiscalYear, reopenFiscalYear, unlockPeriods } from "@/server/actions/settings";
import { getOrganization, listFiscalYears } from "@/server/services/settings";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Fiscal years & locking" };

function nextYear(latestEnd: Date | undefined, startMonth: number) {
  const start = latestEnd
    ? new Date(latestEnd.getTime() + 86_400_000)
    : new Date(Date.UTC(new Date().getUTCFullYear(), startMonth - 1, 1));
  const end = new Date(Date.UTC(start.getUTCFullYear() + 1, start.getUTCMonth(), 0));
  const y1 = start.getUTCFullYear();
  const y2 = end.getUTCFullYear();
  return {
    name: y1 === y2 ? `FY ${y1}` : `FY ${y1}-${String(y2).slice(2)}`,
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

export default async function FiscalYearsPage() {
  const ctx = await requirePagePermission("settings", "view");
  const [{ years, lock }, org] = await Promise.all([listFiscalYears(ctx), getOrganization(ctx)]);
  const f = formatters(ctx);
  const canEdit = can(ctx.permissions, "settings", "edit");
  const canClose = can(ctx.permissions, "accounts", "approve");

  return (
    <>
      <Panel title="Period lock" actions={canClose ? <LockBooks /> : null}>
        {lock ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              Books are locked through <strong>{f.date(lock.lockedThrough)}</strong>
              {lock.lockedBy ? ` by ${lock.lockedBy.name}` : ""}
              {lock.note ? `: ${lock.note}` : "."}
            </p>
            {canClose ? (
              <ConfirmAction
                label="Unlock"
                title="Unlock all periods?"
                description="Earlier dates become editable again. The lock history stays in the audit log."
                action={unlockPeriods}
                input={{}}
                successMessage="Periods unlocked."
              />
            ) : null}
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">No period is locked. Every date can still be posted to.</p>
        )}
      </Panel>

      <Panel
        title="Fiscal years"
        actions={canEdit ? <AddFiscalYear suggested={nextYear(years[0]?.endDate, org.fiscalYearStartMonth)} /> : null}
        bodyClassName="p-0"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Starts</TableHead>
              <TableHead>Ends</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {years.map((y) => (
              <TableRow key={y.id}>
                <TableCell className="font-medium">{y.name}</TableCell>
                <TableCell>{f.date(y.startDate)}</TableCell>
                <TableCell>{f.date(y.endDate)}</TableCell>
                <TableCell><StatusBadge status={y.status} /></TableCell>
                <TableCell className="text-right">
                  {canClose ? (
                    y.status === "OPEN" ? (
                      <ConfirmAction
                        label="Close year"
                        size="sm"
                        title={`Close ${y.name}?`}
                        description="Postings dated in a closed year are refused until it is reopened."
                        action={closeFiscalYear}
                        input={{ id: y.id }}
                        successMessage="Fiscal year closed."
                      />
                    ) : (
                      <ConfirmAction
                        label="Reopen"
                        size="sm"
                        title={`Reopen ${y.name}?`}
                        description="Postings in this year will be allowed again."
                        action={reopenFiscalYear}
                        input={{ id: y.id }}
                        successMessage="Fiscal year reopened."
                      />
                    )
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </>
  );
}
