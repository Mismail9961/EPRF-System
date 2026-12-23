import Link from "next/link";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Formatters } from "@/lib/format";
import { formatCell } from "@/lib/reports/format";
import { type ReportResult, isNumeric } from "@/lib/reports/types";
import { cn } from "@/lib/utils";

export function ReportTable({ title, result, f }: { title: string; result: ReportResult; f: Formatters }) {
  return (
    <div className="relative overflow-x-auto rounded-xl border">
      <Table>
        <caption className="sr-only">{title}</caption>
        <TableHeader>
          <TableRow>
            {result.columns.map((c) => <TableHead key={c.key} className={cn(isNumeric(c.kind) && "text-right")}>{c.header}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {result.rows.map((r) => (
            <TableRow key={r.id} data-row={r.kind ?? "line"} className={cn(r.kind === "section" && "bg-muted/50 font-medium", r.kind === "subtotal" && "font-medium", r.kind === "total" && "border-t-foreground/40 border-t font-semibold")}>
              {result.columns.map((c, i) => {
                const value = r.cells[c.key];
                const shown = formatCell(f, c.kind, value);
                const indent = i === 0 && (r.kind ?? "line") === "line";
                return (
                  <TableCell key={c.key} className={cn(isNumeric(c.kind) ? "tabular text-right whitespace-nowrap" : c.kind === "date" ? "whitespace-nowrap" : "max-w-sm", indent && result.rows.some((x) => x.kind === "section") && "pl-6", isNumeric(c.kind) && value?.startsWith("-") && "text-destructive")}>
                    {i === 0 && r.href && shown ? <Link className="hover:underline" href={r.href}>{shown}</Link> : shown}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
