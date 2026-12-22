import type { Metadata } from "next";

import { Panel } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { AUDIT_SORTS, auditFilterOptions, listAuditLog } from "@/server/services/audit-log";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Audit log" };

const ACTIONS = ["CREATE", "UPDATE", "DELETE", "VOID", "APPROVE", "POST", "LOGIN", "EXPORT", "IMPORT"];

const columns: DataColumn[] = [
  { key: "when", header: "When", sortKey: "createdAt", mobile: "subtitle", className: "whitespace-nowrap" },
  { key: "user", header: "User", mobile: "field" },
  { key: "action", header: "Action", mobile: "field" },
  { key: "summary", header: "What changed", mobile: "title" },
];

export default async function AuditLogPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("audit", "view");
  const p = parseListParams(await searchParams, { sorts: AUDIT_SORTS, defaultSort: "createdAt", extra: ["user", "entity"] });
  const [{ rows, total }, options] = await Promise.all([listAuditLog(ctx, p), auditFilterOptions(ctx)]);
  const f = formatters(ctx);

  return (
    <Panel title="Audit log" bodyClassName="p-4">
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search summaries and record IDs"
        exportEntity="audit-log"
        filters={[
          { kind: "select", param: "status", label: "Action", options: ACTIONS.map((a) => ({ value: a, label: a.charAt(0) + a.slice(1).toLowerCase() })) },
          { kind: "select", param: "user", label: "User", options: options.users },
          { kind: "select", param: "entity", label: "Record type", options: options.entities },
          { kind: "dateRange" },
        ]}
        rows={rows.map((r) => ({
          id: r.id,
          href: `/settings/audit-log/${r.id}`,
          cells: {
            when: f.dateTime(r.createdAt),
            user: r.user?.name ?? "System",
            action: <StatusBadge status={r.action} tone={r.action === "DELETE" || r.action === "VOID" ? "danger" : r.action === "CREATE" ? "success" : "neutral"} />,
            summary: (
              <span>
                <span className="text-muted-foreground">{r.entity}</span> {r.summary ?? r.entityId}
              </span>
            ),
          },
        }))}
        empty="Nothing matches these filters."
      />
    </Panel>
  );
}
