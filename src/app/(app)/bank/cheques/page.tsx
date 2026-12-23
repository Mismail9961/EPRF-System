import type { Metadata } from "next";
import Link from "next/link";

import { ChequeStatusDialog } from "@/components/bank/cheque-status-dialog";
import { Stat } from "@/components/common/display";
import { StatusBadge, humanize } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { CHEQUE_SORTS, listCheques } from "@/server/services/bank/transfers";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Cheque register" };

const NEXT = {
  PENDING: ["DEPOSITED", "CLEARED", "BOUNCED", "CANCELLED"],
  DEPOSITED: ["CLEARED", "BOUNCED"],
  CLEARED: [],
  BOUNCED: [],
  CANCELLED: [],
} as const;

export default async function ChequesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("bank", "view");
  const p = parseListParams(await searchParams, { sorts: CHEQUE_SORTS, defaultSort: "dueDate", defaultDir: "asc", extra: ["direction"] });
  const { rows, total, pending } = await listCheques(ctx, p);
  const f = formatters(ctx);
  const canEdit = can(ctx.permissions, "bank", "edit");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  const columns: DataColumn[] = [
    { key: "dueDate", header: "Cheque date", sortKey: "dueDate", mobile: "subtitle" },
    { key: "number", header: "Cheque no.", mobile: "title" },
    { key: "direction", header: "Type", mobile: "field" },
    { key: "party", header: "Party", mobile: "field" },
    { key: "payment", header: "Payment", mobile: "hidden" },
    { key: "status", header: "Status", mobile: "field" },
    { key: "amount", header: "Amount", sortKey: "amount", align: "right", mobile: "field" },
    ...(canEdit ? [{ key: "actions", header: "", mobile: "hidden" as const }] : []),
  ];

  return (
    <PageShell>
      <PageHeader title="Cheque register" description="Cheques written on payments are recorded here. Mark them deposited and cleared as the bank processes them; a bounced cheque voids its payment." />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Stat label="Received, not yet cleared" value={f.money(pending.RECEIVED?.amount ?? 0)} hint={`${pending.RECEIVED?.count ?? 0} cheques`} />
        <Stat label="Issued, not yet cleared" value={f.money(pending.ISSUED?.amount ?? 0)} hint={`${pending.ISSUED?.count ?? 0} cheques`} />
      </div>
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search cheque number or party"
        filters={[
          { kind: "select", param: "direction", label: "Type", options: [{ value: "RECEIVED", label: "Received" }, { value: "ISSUED", label: "Issued" }] },
          { kind: "select", param: "status", label: "Status", options: ["PENDING", "DEPOSITED", "CLEARED", "BOUNCED", "CANCELLED"].map((s) => ({ value: s, label: humanize(s) })) },
          { kind: "dateRange" },
        ]}
        rows={rows.map((r) => ({
          id: r.id,
          disableSelect: true,
          cells: {
            dueDate: f.date(r.dueDate ?? r.issueDate),
            number: <span className="font-medium">{r.chequeNumber}</span>,
            direction: r.direction === "RECEIVED" ? "Received" : "Issued",
            party: r.party?.name ?? "—",
            payment: r.payment ? <Link className="hover:underline" href={`/bank/${r.payment.direction === "RECEIVE" ? "receive-payment" : "make-payment"}/${r.payment.id}`}>{r.payment.number}</Link> : "—",
            status: <StatusBadge status={r.status} />,
            amount: <span className="tabular">{f.money(r.amount)}</span>,
            actions: canEdit ? <ChequeStatusDialog id={r.id} chequeNumber={r.chequeNumber} next={[...NEXT[r.status]]} today={today} hasPayment={r.payment?.status === "POSTED"} /> : null,
          },
        }))}
        empty="No cheques yet. Choose Cheque as the method when you receive or make a payment."
      />
    </PageShell>
  );
}
