import Link from "next/link";
import { AlertTriangle } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export interface AgingRow {
  label: string;
  amount: string;
  /** 0–100, the bar's length relative to the largest bucket. */
  share: number;
}

/** Open receivables or payables by days past due, as labelled bars. */
export function AgingCard({
  title,
  description,
  total,
  rows,
  unallocated,
  overdue,
  href,
  linkLabel,
}: {
  title: string;
  description: string;
  total: string;
  rows: AgingRow[];
  /** Ledger balance not on an open document, already formatted; null when zero. */
  unallocated: string | null;
  /** "3 overdue · Rs 12,000.00"; null when nothing is overdue. */
  overdue: string | null;
  href: string;
  linkLabel: string;
}) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <CardTitle className="text-base">{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          <p className="tabular text-right text-lg font-semibold tracking-tight whitespace-nowrap">{total}</p>
        </div>
        {overdue ? (
          <p className="text-warning-foreground bg-warning/15 mt-2 inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium dark:text-warning">
            <AlertTriangle className="size-3.5" aria-hidden="true" />
            {overdue}
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] gap-x-3 gap-y-2.5 text-sm">
          {rows.map((r) => (
            <li key={r.label} className="col-span-3 grid grid-cols-subgrid items-center">
              <span className="text-muted-foreground">{r.label}</span>
              <span className="bg-muted h-2.5 overflow-hidden rounded-full" aria-hidden="true">
                <span className="bg-primary block h-full rounded-full" style={{ width: `${r.share}%` }} />
              </span>
              <span className="tabular text-right font-medium">{r.amount}</span>
            </li>
          ))}
        </ul>
        {unallocated ? (
          <p className="text-muted-foreground border-t pt-3 text-xs leading-relaxed">
            {unallocated} of the balance is not on an open document (opening balances or payments not yet
            applied).
          </p>
        ) : null}
        <Link href={href} className="text-primary inline-block text-sm font-medium hover:underline">
          {linkLabel}
        </Link>
      </CardContent>
    </Card>
  );
}
