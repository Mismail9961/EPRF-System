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
import { SOURCE_LABELS } from "@/lib/source-links";
import { JOURNAL_SORTS, listJournals } from "@/server/services/journals";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Journal entries" };

const columns: DataColumn[] = [
  { key: "date", header: "Date", sortKey: "date", mobile: "subtitle" },
  { key: "entryNo", header: "Entry", sortKey: "entryNo", mobile: "title" },
  { key: "source", header: "Source", mobile: "field" },
  { key: "memo", header: "Memo", mobile: "hidden", className: "max-w-sm truncate" },
  { key: "amount", header: "Amount", align: "right", mobile: "field" },
  { key: "by", header: "Posted by", mobile: "hidden" },
];

export default async function JournalsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("accounts", "view");
  const p = parseListParams(await searchParams, { sorts: JOURNAL_SORTS, defaultSort: "date", extra: ["account"] });
  const { rows, total } = await listJournals(ctx, p);
  const f = formatters(ctx);

  return (
    <PageShell>
      <PageHeader
        title="Journal entries"
        description="Every posting in the ledger: manual journals and the entries documents write."
        actions={
          can(ctx.permissions, "accounts", "create") ? (
            <Button asChild><Link href="/accounts/journals/new"><Plus className="size-4" aria-hidden="true" />New journal</Link></Button>
          ) : null
        }
      />
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search entry number or memo"
        exportEntity="journals"
        filters={[
          { kind: "select", param: "status", label: "Source", options: Object.entries(SOURCE_LABELS).map(([value, label]) => ({ value, label })) },
          { kind: "dateRange" },
        ]}
        rows={rows.map((r) => ({
          id: r.id,
          href: `/accounts/journals/${r.id}`,
          cells: {
            date: f.date(r.date),
            entryNo: (
              <span className="inline-flex items-center gap-2 font-medium">
                {r.entryNo}
                {r.reversedBy ? <StatusBadge status="VOID" label="Reversed" /> : null}
              </span>
            ),
            source: SOURCE_LABELS[r.source] ?? r.source,
            memo: r.memo ?? "—",
            amount: <span className="tabular">{f.amount(r.amount)}</span>,
            by: r.postedBy?.name ?? "System",
          },
        }))}
        empty={
          <span>
            No journal entries yet.{" "}
            {can(ctx.permissions, "accounts", "create") ? <Link className="underline" href="/accounts/journals/new">Post the first one</Link> : null}
          </span>
        }
      />
    </PageShell>
  );
}
