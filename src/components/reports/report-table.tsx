import Link from "next/link";

import type { Formatters } from "@/lib/format";
import { formatCell } from "@/lib/reports/format";
import { type ReportResult, isNumeric } from "@/lib/reports/types";
import { cn } from "@/lib/utils";

/**
 * A detail report puts up to a thousand rows on screen, so what every row and
 * cell shares is styled once, on the table. Repeating it per cell made the
 * General Ledger page 2.8 MB.
 */
const TABLE = cn(
  "w-full text-sm",
  "[&_th]:text-foreground [&_th]:h-10 [&_th]:px-2 [&_th]:text-left [&_th]:font-medium [&_th]:whitespace-nowrap",
  "[&_td]:max-w-sm [&_td]:p-2 [&_td]:align-middle [&_tr]:border-b [&_tbody>tr]:hover:bg-muted/50 [&_tbody>tr:last-child]:border-b-0",
  "[&_.n]:max-w-none [&_.n]:text-right [&_.n]:whitespace-nowrap [&_.n]:tabular-nums [&_.d]:whitespace-nowrap [&_.neg]:text-destructive [&_a:hover]:underline",
  "[&_.section]:bg-muted/50 [&_.section]:font-medium [&_.subtotal]:font-medium [&_.total]:border-t-foreground/40 [&_.total]:border-t [&_.total]:font-semibold",
);

export function ReportTable({ title, result, f }: { title: string; result: ReportResult; f: Formatters }) {
  const sectioned = result.rows.some((r) => r.kind === "section");
  return (
    <div className="relative overflow-x-auto rounded-xl border">
      <table className={cn(TABLE, sectioned && "[&_.line>td:first-child]:pl-6")}>
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr>{result.columns.map((c) => <th key={c.key} scope="col" className={isNumeric(c.kind) ? "n" : undefined}>{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {result.rows.map((r) => (
            <tr key={r.id} className={r.kind ?? (sectioned ? "line" : undefined)}>
              {result.columns.map((c, i) => {
                const value = r.cells[c.key];
                const shown = formatCell(f, c.kind, value);
                const numeric = isNumeric(c.kind);
                return (
                  <td key={c.key} className={numeric ? (value?.startsWith("-") ? "n neg" : "n") : c.kind === "date" ? "d" : undefined}>
                    {i === 0 && r.href && shown ? <Link prefetch={false} href={r.href}>{shown}</Link> : shown}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
