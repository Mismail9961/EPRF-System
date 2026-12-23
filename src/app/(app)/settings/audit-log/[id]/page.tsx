import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { DetailList, Panel } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { auditEntry } from "@/server/services/audit-log";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Audit entry" };

const HIDDEN = new Set(["organizationId", "updatedAt", "createdAt"]);

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

export default async function AuditEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePagePermission("audit", "view");
  const { id } = await params;
  const entry = await auditEntry(ctx, id);
  if (!entry) notFound();
  const f = formatters(ctx);

  const before = asRecord(entry.before);
  const after = asRecord(entry.after);
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].filter((k) => !HIDDEN.has(k));
  const changed = before && after ? keys.filter((k) => show(before[k]) !== show(after[k])) : keys;

  return (
    <>
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/settings/audit-log"><ArrowLeft className="size-4" aria-hidden="true" />Audit log</Link>
        </Button>
      </div>
      <Panel title={entry.summary ?? `${entry.action} ${entry.entity}`}>
        <DetailList
          columns={3}
          items={[
            { label: "When", value: f.dateTime(entry.createdAt) },
            { label: "User", value: entry.user ? `${entry.user.name} (${entry.user.email})` : "System" },
            { label: "Action", value: <StatusBadge status={entry.action} /> },
            { label: "Record type", value: entry.entity },
            { label: "Record ID", value: <span className="font-mono text-xs">{entry.entityId}</span> },
            { label: "IP address", value: entry.ipAddress ?? "—" },
          ]}
        />
      </Panel>
      {changed.length > 0 ? (
        <Panel title={before && after ? `Changed fields (${changed.length})` : "Recorded values"} bodyClassName="p-0">
          <div className="relative overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Field</TableHead>
                  {before ? <TableHead>Before</TableHead> : null}
                  {after ? <TableHead>After</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {changed.map((k) => (
                  <TableRow key={k}>
                    <TableCell className="font-medium">{k}</TableCell>
                    {before ? <TableCell className="max-w-xs break-words whitespace-normal">{show(before[k])}</TableCell> : null}
                    {after ? <TableCell className="max-w-xs break-words whitespace-normal">{show(after[k])}</TableCell> : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Panel>
      ) : null}
    </>
  );
}
