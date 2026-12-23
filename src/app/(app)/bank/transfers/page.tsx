import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { bankAccountOptions } from "@/server/services/bank/accounts";
import { TRANSFER_SORTS, listTransfers } from "@/server/services/bank/transfers";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Transfers" };

const columns: DataColumn[] = [
  { key: "date", header: "Date", sortKey: "date", mobile: "subtitle" },
  { key: "number", header: "Number", sortKey: "number", mobile: "title" },
  { key: "from", header: "From", mobile: "field" },
  { key: "to", header: "To", mobile: "field" },
  { key: "status", header: "Status", mobile: "hidden" },
  { key: "fee", header: "Charges", align: "right", mobile: "hidden" },
  { key: "amount", header: "Amount", sortKey: "amount", align: "right", mobile: "field" },
];

export default async function TransfersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("bank", "view");
  const p = parseListParams(await searchParams, { sorts: TRANSFER_SORTS, defaultSort: "date", extra: ["account"] });
  const [{ rows, total }, banks] = await Promise.all([listTransfers(ctx, p), bankAccountOptions(ctx)]);
  const f = formatters(ctx);
  const canCreate = can(ctx.permissions, "bank", "create");
  return (
    <PageShell>
      <PageHeader
        title="Transfers"
        description="Money moved between your own bank and cash accounts. Each posts Dr destination, Cr source."
        actions={canCreate ? <Button asChild><Link href="/bank/transfers/new"><Plus className="size-4" aria-hidden="true" />New transfer</Link></Button> : null}
      />
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search number, reference or note"
        exportEntity="transfers"
        filters={[
          { kind: "select", param: "status", label: "Status", options: [{ value: "posted", label: "Posted" }, { value: "void", label: "Void" }] },
          { kind: "select", param: "account", label: "Account", options: banks.map((b) => ({ value: b.value, label: b.label })) },
          { kind: "dateRange" },
        ]}
        rows={rows.map((r) => ({
          id: r.id,
          href: `/bank/transfers/${r.id}`,
          cells: {
            date: f.date(r.date),
            number: <span className="font-medium">{r.number}</span>,
            from: r.fromBankAccount.name,
            to: r.toBankAccount.name,
            status: <StatusBadge status={r.voidedAt ? "VOID" : "POSTED"} label={r.voidedAt ? "Void" : "Posted"} />,
            fee: D(r.fee).isZero() ? <span className="text-muted-foreground">—</span> : <span className="tabular">{f.amount(r.fee)}</span>,
            amount: <span className="tabular">{f.money(r.amount)}</span>,
          },
        }))}
        empty={<span>No transfers yet.{canCreate ? <> <Link className="underline" href="/bank/transfers/new">Record one</Link></> : null}</span>}
      />
    </PageShell>
  );
}
