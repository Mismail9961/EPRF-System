import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/lib/utils";

export type JournalRow = {
  account: string;
  code: string;
  debit?: string;
  credit?: string;
};

type Props = {
  rows: readonly JournalRow[];
  total?: string;
  /** Animation class applied to each row ("ledger-write" on load, "entry-enter" on change). */
  rowClassName?: string;
  /** Seconds before the first row writes, and between rows. */
  start?: number;
  step?: number;
  footer?: ReactNode;
  className?: string;
};

const delay = (s: number) => ({ "--d": `${s}s` }) as CSSProperties;

/**
 * Journal lines drawn on ledger paper: green column rules, a red margin line,
 * and the accountant's double rule under the totals.
 */
export function LedgerSheet({
  rows,
  total,
  rowClassName,
  start = 0,
  step = 0.35,
  footer,
  className,
}: Props) {
  const totalsAt = start + rows.length * step + 0.05;

  return (
    <div className={cn("bg-[var(--paper)] text-sm", className)}>
      <div
        role="table"
        aria-label="Journal entry"
        className="tabular border-[var(--ledger-rule)]"
      >
        <div
          role="row"
          className="text-muted-foreground grid grid-cols-[minmax(0,1fr)_6.25rem_6.25rem] border-b-2 border-[var(--ledger-rule)] text-xs font-medium sm:grid-cols-[minmax(0,1fr)_8.75rem_8.75rem]"
        >
          <span role="columnheader" className="border-l-2 border-[var(--ledger-margin)] px-4 py-2.5">
            Account
          </span>
          <span role="columnheader" className="border-l border-[var(--ledger-rule)] px-3 py-2.5 text-right">
            Debit
          </span>
          <span role="columnheader" className="border-l border-[var(--ledger-rule)] px-3 py-2.5 text-right">
            Credit
          </span>
        </div>

        {rows.map((row, i) => (
          <div
            key={`${row.code}-${row.account}`}
            role="row"
            style={delay(start + i * step)}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_6.25rem_6.25rem] border-b border-[var(--ledger-rule)] sm:grid-cols-[minmax(0,1fr)_8.75rem_8.75rem]",
              rowClassName,
            )}
          >
            <span role="cell" className={cn("border-l-2 border-[var(--ledger-margin)] py-3 leading-snug", row.credit ? "pr-3 pl-6 sm:pr-4 sm:pl-9" : "px-3 sm:px-4")}>
              <span className="text-muted-foreground mr-2 hidden text-xs sm:inline">{row.code}</span>{" "}
              {row.account}
            </span>
            <span role="cell" className="border-l border-[var(--ledger-rule)] px-2 py-3 text-right sm:px-3">
              {row.debit ?? ""}
            </span>
            <span role="cell" className="border-l border-[var(--ledger-rule)] px-2 py-3 text-right sm:px-3">
              {row.credit ?? ""}
            </span>
          </div>
        ))}

        {total ? (
          <div
            role="row"
            style={delay(totalsAt)}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_6.25rem_6.25rem] font-semibold sm:grid-cols-[minmax(0,1fr)_8.75rem_8.75rem]",
              rowClassName,
            )}
          >
            <span role="cell" className="border-l-2 border-[var(--ledger-margin)] px-4 py-3">
              Total
            </span>
            {[0, 1].map((col) => (
              <span key={col} role="cell" className="relative border-l border-[var(--ledger-rule)] px-2 py-3 text-right sm:px-3">
                {total}
                <span
                  aria-hidden="true"
                  style={delay(totalsAt + 0.15)}
                  className={cn(
                    "absolute inset-x-2 bottom-1.5 sm:inset-x-3 h-[5px] border-y-[1.5px] border-current",
                    rowClassName === "ledger-write" && "ledger-rule-draw",
                  )}
                />
              </span>
            ))}
          </div>
        ) : null}
      </div>
      {footer}
    </div>
  );
}
