import type { Metadata } from "next";
import Link from "next/link";
import { CalendarOff, Plus } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { LinkTabs } from "@/components/common/link-tabs";
import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { EntitlementDialog, LeaveRequestDialog, LeaveTypeDialog } from "@/components/payroll/leave-dialogs";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { LEAVE_STATUSES } from "@/lib/validations/payroll";
import { approveLeave, cancelLeave, rejectLeave } from "@/server/actions/payroll";
import { employeeOptions, fullName } from "@/server/services/payroll/employees";
import { LEAVE_SORTS, leaveBalances, listLeaveRequests, listLeaveTypes } from "@/server/services/payroll/leave";
import { type TenantContext, requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Leave" };

const TABS = ["requests", "balances", "types"] as const;
const columns: DataColumn[] = [
  { key: "employee", header: "Employee", mobile: "title" },
  { key: "type", header: "Leave type", mobile: "subtitle" },
  { key: "dates", header: "Dates", sortKey: "startDate", mobile: "field" },
  { key: "days", header: "Days", align: "right", mobile: "field" },
  { key: "reason", header: "Reason", mobile: "hidden" },
  { key: "status", header: "Status", mobile: "field" },
  { key: "actions", header: "", align: "right", mobile: "field" },
];

async function Requests({ ctx, sp }: { ctx: TenantContext; sp: SearchParams }) {
  const p = parseListParams(sp, { sorts: LEAVE_SORTS, defaultSort: "startDate", extra: ["type"] });
  const [{ rows, total }, types] = await Promise.all([listLeaveRequests(ctx, p), listLeaveTypes(ctx)]);
  const f = formatters(ctx);
  const canDecide = can(ctx.permissions, "payroll", "approve");
  return (
    <DataTable
      columns={columns}
      total={total}
      page={p.page}
      pageSize={p.pageSize}
      sort={p.sort}
      dir={p.dir}
      searchPlaceholder="Search employee"
      filters={[
        { kind: "select", param: "status", label: "Status", options: LEAVE_STATUSES.map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase() })) },
        { kind: "select", param: "type", label: "Leave type", options: types.map((t) => ({ value: t.id, label: t.name })) },
      ]}
      rows={rows.map((r) => {
        const who = fullName(r.employee);
        const live = r.status === "PENDING" || r.status === "APPROVED";
        return {
          id: r.id,
          disableSelect: true,
          cells: {
            employee: <Link className="font-medium hover:underline" href={`/employees/${r.employee.id}`}>{who}</Link>,
            type: r.leaveType.isPaid ? r.leaveType.name : `${r.leaveType.name} (unpaid)`,
            dates: `${f.date(r.startDate)} – ${f.date(r.endDate)}`,
            days: <span className="tabular">{f.qty(r.days)}</span>,
            reason: r.reason ?? "",
            status: <StatusBadge status={r.status} />,
            actions: canDecide && live ? (
              <span className="flex flex-wrap justify-end gap-1">
                {r.status === "PENDING" ? (
                  <>
                    <ConfirmAction label="Approve" size="sm" title={`Approve ${who}'s leave?`} description="Marks the working days in these dates as leave on the attendance sheet." action={approveLeave} input={{ id: r.id }} successMessage="Leave approved." />
                    <ConfirmAction label="Reject" size="sm" variant="ghost" title={`Reject ${who}'s leave?`} description="Attendance does not change." requireReason action={rejectLeave} input={{ id: r.id }} successMessage="Leave rejected." />
                  </>
                ) : (
                  <ConfirmAction label="Cancel leave" size="sm" variant="ghost" title={`Cancel ${who}'s leave?`} description="Removes these leave days from the attendance sheet and gives the days back." confirmLabel="Cancel leave" action={cancelLeave} input={{ id: r.id }} successMessage="Leave cancelled." />
                )}
              </span>
            ) : null,
          },
        };
      })}
      empty={<EmptyState title="No leave requests" description="Requests appear here for approval. Approved days go on the attendance sheet." />}
    />
  );
}

async function Balances({ ctx, year }: { ctx: TenantContext; year: number }) {
  const { types, rows } = await leaveBalances(ctx, year);
  const f = formatters(ctx);
  const canEdit = can(ctx.permissions, "payroll", "edit");
  return (
    <>
      <div className="flex items-center gap-2">
        <Button asChild variant="outline" size="sm"><Link href={`/employees/leave?tab=balances&year=${year - 1}`}>{year - 1}</Link></Button>
        <span className="tabular px-2 font-semibold" aria-current="true">{year}</span>
        <Button asChild variant="outline" size="sm"><Link href={`/employees/leave?tab=balances&year=${year + 1}`}>{year + 1}</Link></Button>
      </div>
      {rows.length === 0 || types.length === 0 ? (
        <EmptyState icon={CalendarOff} title="No balances to show" description="Balances need at least one active employee and one leave type in use." />
      ) : (
        <div className="relative overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                {types.map((t) => <TableHead key={t.id} className="text-right">{t.name}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell><span className="font-medium">{r.name}</span> <span className="text-muted-foreground text-xs">{r.code}</span></TableCell>
                  {r.cells.map((c, i) => {
                    const t = types[i]!;
                    if (!t.isPaid) return <TableCell key={c.typeId} className="tabular text-right">{c.taken} taken</TableCell>;
                    const text = (
                      <>
                        <span className={c.left.isNegative() ? "text-destructive font-medium" : "font-medium"}>{f.qty(c.left)} left</span>
                        <span className="text-muted-foreground block text-xs">{c.taken} of {f.qty(c.entitled)} taken</span>
                      </>
                    );
                    return (
                      <TableCell key={c.typeId} className="tabular text-right">
                        {canEdit ? (
                          <EntitlementDialog
                            title={`${r.name}: ${t.name}, ${year}`}
                            employeeId={r.id}
                            leaveTypeId={t.id}
                            year={year}
                            entitled={c.entitled.toString()}
                            trigger={<button type="button" aria-label={`Change ${t.name} entitlement for ${r.name}`} className="focus-visible:ring-ring/60 hover:bg-muted -m-1 rounded p-1 text-right focus-visible:ring-2 focus-visible:outline-none">{text}</button>}
                          />
                        ) : text}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}

async function Types({ ctx }: { ctx: TenantContext }) {
  const types = await listLeaveTypes(ctx);
  const f = formatters(ctx);
  const canEdit = can(ctx.permissions, "payroll", "edit");
  return (
    <div className="relative overflow-x-auto rounded-xl border">
      <Table>
        <TableHeader><TableRow><TableHead>Name</TableHead><TableHead className="text-right">Days per year</TableHead><TableHead>Pay</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {types.map((t) => (
            <TableRow key={t.id}>
              <TableCell className="font-medium">{t.name}</TableCell>
              <TableCell className="tabular text-right">{t.isPaid ? f.qty(t.daysPerYear) : "No limit"}</TableCell>
              <TableCell>{t.isPaid ? "Paid" : "Unpaid"}</TableCell>
              <TableCell><StatusBadge status={t.isActive ? "ACTIVE" : "INACTIVE"} /></TableCell>
              <TableCell className="text-right">
                {canEdit ? <LeaveTypeDialog trigger={<Button variant="ghost" size="sm" aria-label={`Edit ${t.name}`}>Edit</Button>} leaveType={{ id: t.id, name: t.name, daysPerYear: t.daysPerYear.toString(), isPaid: t.isPaid, isActive: t.isActive }} /> : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export default async function LeavePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("payroll", "view");
  const sp = await searchParams;
  const tab = TABS.find((t) => t === sp.tab) ?? "requests";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  const y = Number(sp.year);
  const year = Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : Number(today.slice(0, 4));
  const canCreate = can(ctx.permissions, "payroll", "create");
  const [employees, types] = tab === "requests" && canCreate ? await Promise.all([employeeOptions(ctx), listLeaveTypes(ctx, true)]) : [[], []];

  return (
    <PageShell>
      <PageHeader
        title="Leave"
        description="Requests, what each employee has left, and the kinds of leave you offer."
        actions={
          tab === "requests" && canCreate ? (
            <LeaveRequestDialog trigger={<Button><Plus className="size-4" aria-hidden="true" />New request</Button>} employees={employees} leaveTypes={types.map((t) => ({ value: t.id, label: t.isPaid ? t.name : `${t.name} (unpaid)` }))} today={today} />
          ) : tab === "types" && can(ctx.permissions, "payroll", "edit") ? (
            <LeaveTypeDialog trigger={<Button><Plus className="size-4" aria-hidden="true" />New leave type</Button>} />
          ) : null
        }
      />
      <LinkTabs label="Leave sections" items={TABS.map((t) => ({ href: t === "requests" ? "/employees/leave" : `/employees/leave?tab=${t}`, label: { requests: "Requests", balances: "Balances", types: "Leave types" }[t], active: t === tab }))} />
      {tab === "requests" ? <Requests ctx={ctx} sp={sp} /> : tab === "balances" ? <Balances ctx={ctx} year={year} /> : <Types ctx={ctx} />}
    </PageShell>
  );
}
