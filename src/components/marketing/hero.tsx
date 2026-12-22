import type { CSSProperties } from "react";
import Link from "next/link";
import { Check } from "lucide-react";

import { Button } from "@/components/ui/button";

import { LedgerSheet, type JournalRow } from "./ledger-sheet";

const INVOICE_ROWS: readonly JournalRow[] = [
  { code: "1200", account: "Accounts receivable", debit: "118,000.00" },
  { code: "4100", account: "Sales revenue", credit: "100,000.00" },
  { code: "2200", account: "Output tax payable", credit: "18,000.00" },
];

const at = (s: number) => ({ "--d": `${s}s` }) as CSSProperties;

export function Hero() {
  return (
    <section className="relative overflow-hidden border-b">
      {/* Faint ledger ruling across the hero, fading out to the right */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"
        style={{
          backgroundImage:
            "linear-gradient(to bottom, var(--ledger-rule) 1px, transparent 1px)",
          backgroundSize: "100% 2.75rem",
          opacity: 0.55,
        }}
      />

      <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pt-16 pb-20 sm:px-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-12 lg:pt-24 lg:pb-28">
        <div>
          <h1 className="font-display text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.035em] text-balance sm:text-6xl lg:text-[4.25rem]">
            One ledger for the whole business.
          </h1>
          <p className="text-muted-foreground mt-6 max-w-[34rem] text-lg leading-relaxed text-pretty">
            Ledgerly turns quotations, invoices, bills, stock movements and
            payroll into balanced journal entries as you work. Every report
            reads the same books, so the numbers always agree.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg" className="h-12 px-6 text-[0.9375rem]">
              <Link href="/signup">Create your company</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 px-6 text-[0.9375rem]">
              <a href="#how-it-works">See how posting works</a>
            </Button>
          </div>
          <p className="text-muted-foreground mt-5 text-sm">
            Your chart of accounts, tax rates and document numbering are set up
            for you when you sign up.
          </p>
        </div>

        {/* The posting moment */}
        <figure className="ledger-rise relative mx-auto w-full max-w-[34rem] lg:mx-0 lg:justify-self-end">
          <div className="bg-card relative overflow-hidden rounded-2xl border shadow-[0_1px_0_0_var(--ledger-rule),0_24px_60px_-28px_color-mix(in_oklch,var(--primary)_45%,transparent)]">
            <div className="flex items-start justify-between gap-4 border-b px-5 py-4">
              <div>
                <p className="font-display text-base font-semibold">Invoice INV-0042</p>
                <p className="text-muted-foreground mt-0.5 text-sm">
                  Hamza Traders, due 21 January
                </p>
              </div>
              <span className="relative inline-grid text-xs font-medium">
                <span
                  style={at(2.05)}
                  className="ledger-swap-out bg-muted text-muted-foreground col-start-1 row-start-1 rounded-full px-2.5 py-1"
                >
                  Draft
                </span>
                <span
                  style={at(2.25)}
                  className="ledger-swap-in bg-primary/12 text-primary col-start-1 row-start-1 rounded-full px-2.5 py-1"
                >
                  Posted
                </span>
              </span>
            </div>

            <LedgerSheet
              rows={INVOICE_ROWS}
              total="118,000.00"
              rowClassName="ledger-write"
              start={0.6}
              step={0.35}
            />

            <div className="flex items-center justify-between gap-3 border-t px-5 py-3.5 text-sm">
              <span className="text-muted-foreground">Amounts in PKR</span>
              <span
                style={at(2.3)}
                className="ledger-stamp text-primary border-primary/40 inline-flex items-center gap-1.5 rounded-md border-2 px-2.5 py-1 font-semibold"
              >
                <Check className="size-4" strokeWidth={3} aria-hidden="true" />
                Balanced
              </span>
            </div>
          </div>
          <figcaption className="sr-only">
            Posting invoice INV-0042 debits accounts receivable 118,000 and
            credits sales revenue 100,000 and output tax payable 18,000. Debits equal
            credits.
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
