import type { Metadata } from "next";

import { Panel } from "@/components/common/display";
import { humanize } from "@/components/common/status-badge";
import { NumberSeriesDialog } from "@/components/settings/master-dialogs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can } from "@/lib/permissions";
import { listNumberSeries } from "@/server/services/settings";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Document numbers" };

const RESET: Record<string, string> = { NEVER: "Never", YEARLY: "Yearly", MONTHLY: "Monthly" };

export default async function NumberingPage() {
  const ctx = await requirePagePermission("settings", "view");
  const series = await listNumberSeries(ctx);
  const canEdit = can(ctx.permissions, "settings", "edit");

  return (
    <Panel title="Document numbers" bodyClassName="p-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Document</TableHead>
            <TableHead>Next number</TableHead>
            <TableHead>Restarts</TableHead>
            <TableHead className="w-12"><span className="sr-only">Edit</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {series.map((s) => (
            <TableRow key={s.id}>
              <TableCell className="font-medium">{humanize(s.docType)}</TableCell>
              <TableCell className="tabular">{s.prefix}{String(s.nextNumber).padStart(s.padding, "0")}</TableCell>
              <TableCell>{RESET[s.resetPolicy]}</TableCell>
              <TableCell>{canEdit ? <NumberSeriesDialog series={s} /> : null}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}
