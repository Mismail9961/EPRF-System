import Link from "next/link";
import { FileText, Plus } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { daysOverdue } from "@/lib/aging";
import { type DocTypeConfig, docBasePath, statusLabel } from "@/lib/documents/config";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { partyOptions } from "@/server/services/party-options";
import { DOCUMENT_SORTS, listDocuments } from "@/server/services/documents/queries";
import type { TenantContext } from "@/server/tenant";

const STATUS_FILTERS = (cfg: DocTypeConfig) => [
  ...(cfg.receivable || cfg.credit ? [{ value: "open", label: "Open" }] : []),
  ...(cfg.receivable ? [{ value: "overdue", label: "Overdue" }] : []),
  { value: "draft", label: "Draft" },
  { value: "approved", label: statusLabel(cfg, "APPROVED") },
  ...(!cfg.posts ? [{ value: "sent", label: "Sent" }] : []),
  { value: "partial", label: statusLabel(cfg, "PARTIAL") },
  ...(cfg.completesOn ? [{ value: "completed", label: cfg.completedLabel }] : []),
  ...(cfg.receivable || cfg.credit ? [{ value: "paid", label: statusLabel(cfg, "PAID") }] : []),
  { value: cfg.posts ? "void" : "cancelled", label: cfg.posts ? "Void" : "Cancelled" },
];

export async function DocumentListPage({ ctx, cfg, searchParams }: { ctx: TenantContext; cfg: DocTypeConfig; searchParams: SearchParams }) {
  const p = parseListParams(searchParams, { sorts: DOCUMENT_SORTS, defaultSort: "date", defaultDir: "desc", extra: ["party"] });
  const [{ rows, total, totals }, parties] = await Promise.all([listDocuments(ctx, cfg, p), partyOptions(ctx, cfg.direction === "SALES" ? "CUSTOMER" : "SUPPLIER")]);
  const f = formatters(ctx);
  const perm = cfg.direction === "SALES" ? "sales" : "purchase";
  const canCreate = can(ctx.permissions, perm, "create");
  const base = docBasePath(cfg);
  const today = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date()));
  const money = cfg.priced;
  const balance = cfg.receivable || cfg.credit;

  const columns: DataColumn[] = [
    { key: "number", header: "Number", sortKey: "number", mobile: "title" },
    { key: "party", header: cfg.direction === "SALES" ? "Customer" : "Supplier", mobile: "subtitle" },
    { key: "date", header: "Date", sortKey: "date", mobile: "field" },
    ...(cfg.dueDate ? [{ key: "due", header: cfg.type === "SALE_ORDER" ? "Expected" : "Due", sortKey: "dueDate", mobile: "hidden" as const }] : []),
    ...(cfg.validUntil ? [{ key: "valid", header: "Valid until", mobile: "hidden" as const }] : []),
    { key: "status", header: "Status", mobile: "field" },
    ...(money ? [{ key: "total", header: "Total", sortKey: "total", align: "right" as const, mobile: "field" as const }] : []),
    ...(balance ? [{ key: "open", header: cfg.credit ? "Unused" : "Balance due", align: "right" as const, mobile: "hidden" as const }] : []),
  ];

  const isEmpty = total === 0 && !p.q && !p.status && !p.from && !p.to && Object.keys(p.extra).length === 0;

  return (
    <PageShell>
      <PageHeader
        title={cfg.many}
        description={cfg.blurb}
        actions={canCreate ? <Button asChild><Link href={`${base}/new`}><Plus className="size-4" aria-hidden="true" />New {cfg.one.toLowerCase()}</Link></Button> : null}
      />
      {isEmpty ? (
        <EmptyState
          icon={FileText}
          title={`No ${cfg.many.toLowerCase()} yet`}
          description={cfg.blurb}
          action={canCreate ? <Button asChild><Link href={`${base}/new`}>Create a {cfg.one.toLowerCase()}</Link></Button> : undefined}
        />
      ) : (
        <>
          {money ? (
            <p className="text-muted-foreground text-sm">
              Total of these {total === 1 ? cfg.one.toLowerCase() : cfg.many.toLowerCase()}: <span className="text-foreground tabular-nums">{f.money(totals.total)}</span>
              {balance ? <>, of which {cfg.credit ? "unused" : "still due"}: <span className="text-foreground tabular-nums">{f.money(totals.open)}</span></> : null}
            </p>
          ) : null}
          <DataTable
            columns={columns}
            total={total}
            page={p.page}
            pageSize={p.pageSize}
            sort={p.sort}
            dir={p.dir}
            searchPlaceholder="Search number, reference or name"
            exportEntity={`documents-${cfg.slug}`}
            filters={[
              { kind: "select", param: "status", label: "Status", options: STATUS_FILTERS(cfg) },
              { kind: "select", param: "party", label: cfg.direction === "SALES" ? "Customer" : "Supplier", options: parties.map((x) => ({ value: x.value, label: x.label })) },
              { kind: "dateRange", label: "Date" },
            ]}
            rows={rows.map((r) => {
              const late = cfg.receivable && ["APPROVED", "SENT", "PARTIAL"].includes(r.status) && daysOverdue(r.dueDate, today) > 0;
              return {
                id: r.id,
                href: `${base}/${r.id}`,
                cells: {
                  number: <span className="font-medium">{r.number}</span>,
                  party: r.party.name,
                  date: <span className="whitespace-nowrap">{f.date(r.date)}</span>,
                  due: r.dueDate ? <span className={late ? "text-destructive whitespace-nowrap" : "whitespace-nowrap"}>{f.date(r.dueDate)}</span> : "—",
                  valid: r.validUntil ? f.date(r.validUntil) : "—",
                  status: (
                    <span className="inline-flex flex-wrap gap-1">
                      <StatusBadge status={r.status} label={statusLabel(cfg, r.status)} />
                      {late ? <StatusBadge status="OVERDUE" label={`${daysOverdue(r.dueDate, today)}d overdue`} /> : null}
                    </span>
                  ),
                  total: <span className="tabular">{f.money(r.total, r.currency)}</span>,
                  open: <span className="tabular">{["DRAFT", "VOID"].includes(r.status) ? "—" : f.amount(r.open)}</span>,
                },
              };
            })}
            empty="Nothing matches these filters."
          />
        </>
      )}
    </PageShell>
  );
}
