"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

import { LedgerSheet, type JournalRow } from "./ledger-sheet";

type Step = {
  name: string;
  what: string;
  rows: readonly JournalRow[];
  total?: string;
};

const FLOWS: Record<"sales" | "purchase", { label: string; steps: readonly Step[] }> = {
  sales: {
    label: "Sales",
    steps: [
      {
        name: "Quotation",
        what: "A price offer with a validity date. It commits nobody, so nothing reaches the ledger.",
        rows: [],
      },
      {
        name: "Sale order",
        what: "The customer accepts. Ledgerly tracks how much has been delivered and invoiced against each line.",
        rows: [],
      },
      {
        name: "Delivery note",
        what: "Goods leave the warehouse at weighted-average cost, and the cost of the sale is recognised.",
        rows: [
          { code: "5100", account: "Cost of goods sold", debit: "72,000.00" },
          { code: "1300", account: "Inventory asset", credit: "72,000.00" },
        ],
        total: "72,000.00",
      },
      {
        name: "Invoice",
        what: "The customer owes you. Sales and output tax are recorded, and the due date follows their terms.",
        rows: [
          { code: "1200", account: "Accounts receivable", debit: "118,000.00" },
          { code: "4100", account: "Sales revenue", credit: "100,000.00" },
          { code: "2200", account: "Output tax payable", credit: "18,000.00" },
        ],
        total: "118,000.00",
      },
      {
        name: "Payment",
        what: "Money arrives in the bank. One payment can settle several invoices at once.",
        rows: [
          { code: "1110", account: "Bank accounts", debit: "118,000.00" },
          { code: "1200", account: "Accounts receivable", credit: "118,000.00" },
        ],
        total: "118,000.00",
      },
    ],
  },
  purchase: {
    label: "Purchase",
    steps: [
      {
        name: "Requisition",
        what: "Someone asks to buy. It waits for approval from a role allowed to approve purchases.",
        rows: [],
      },
      {
        name: "Purchase order",
        what: "The order goes to the supplier. Received and billed quantities are tracked per line.",
        rows: [],
      },
      {
        name: "Goods received",
        what: "Stock arrives and is valued. The liability waits in a clearing account until the bill comes.",
        rows: [
          { code: "1300", account: "Inventory asset", debit: "50,000.00" },
          { code: "2150", account: "Goods received not invoiced", credit: "50,000.00" },
        ],
        total: "50,000.00",
      },
      {
        name: "Bill",
        what: "The supplier's bill clears the receipt and records the input tax you can claim back.",
        rows: [
          { code: "2150", account: "Goods received not invoiced", debit: "50,000.00" },
          { code: "1420", account: "Input tax receivable", debit: "9,000.00" },
          { code: "2100", account: "Accounts payable", credit: "59,000.00" },
        ],
        total: "59,000.00",
      },
      {
        name: "Payment",
        what: "You pay the supplier from a bank or cash account, against one bill or many.",
        rows: [
          { code: "2100", account: "Accounts payable", debit: "59,000.00" },
          { code: "1110", account: "Bank accounts", credit: "59,000.00" },
        ],
        total: "59,000.00",
      },
    ],
  },
};

export function Workflow() {
  const [flow, setFlow] = useState<keyof typeof FLOWS>("sales");
  const [index, setIndex] = useState(3);
  const steps = FLOWS[flow].steps;
  // Both flows always have five steps; index is clamped to them.
  const step = steps[Math.min(index, steps.length - 1)] as Step;

  return (
    <section id="how-it-works" className="scroll-mt-16 border-b bg-[var(--paper)]">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-28">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl leading-[1.1] font-semibold tracking-[-0.025em] text-balance sm:text-[2.625rem]">
              Each document converts into the next.
            </h2>
            <p className="text-muted-foreground mt-4 text-base leading-relaxed">
              Pick a step to see the entry it writes. Partial quantities carry
              forward, so ordering 10 and delivering 6 leaves 4 to deliver.
            </p>
          </div>

          <div role="radiogroup" aria-label="Document flow" className="bg-background inline-flex self-start rounded-lg border p-1 sm:self-auto">
            {(Object.keys(FLOWS) as (keyof typeof FLOWS)[]).map((key) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={flow === key}
                onClick={() => {
                  setFlow(key);
                  setIndex(3);
                }}
                className={cn(
                  "focus-visible:ring-ring/60 rounded-md px-4 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none",
                  flow === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {FLOWS[key].label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-12">
          <ol className="relative space-y-1">
            <span aria-hidden="true" className="bg-border absolute top-5 bottom-5 left-[1.1875rem] w-px" />
            {steps.map((s, i) => {
              const active = i === index;
              return (
                <li key={s.name} className="relative">
                  <button
                    type="button"
                    aria-current={active ? "step" : undefined}
                    onClick={() => setIndex(i)}
                    className={cn(
                      "focus-visible:ring-ring/60 flex w-full items-center gap-4 rounded-xl px-0 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none",
                      active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "tabular relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full border text-sm font-semibold transition-colors",
                        active ? "bg-primary text-primary-foreground border-primary" : "bg-background",
                      )}
                    >
                      {i + 1}
                    </span>
                    <span className="text-[0.9375rem] font-medium">{s.name}</span>
                    {s.rows.length === 0 ? (
                      <span className="text-muted-foreground ml-auto text-xs">No entry</span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ol>

          <div className="bg-card overflow-hidden rounded-2xl border" aria-live="polite">
            <div className="border-b px-5 py-4">
              <p className="font-display text-lg font-semibold">{step.name}</p>
              <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{step.what}</p>
            </div>
            {step.rows.length > 0 ? (
              <LedgerSheet
                key={`${flow}-${index}`}
                rows={step.rows}
                total={step.total}
                rowClassName="entry-enter"
                step={0.12}
              />
            ) : (
              <div className="text-muted-foreground flex min-h-48 items-center justify-center bg-[var(--paper)] px-6 py-10 text-center text-sm">
                Nothing posts yet. The ledger only changes when goods, money or an
                obligation actually moves.
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
