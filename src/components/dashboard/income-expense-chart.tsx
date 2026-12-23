"use client";

import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Button } from "@/components/ui/button";

/**
 * Income vs expenses by month. Amounts arrive twice: as numbers, used only to
 * size the bars, and as strings formatted on the server from exact decimals,
 * which is what the reader sees in the tooltip and the table.
 */
export interface IncomeExpenseRow {
  key: string;
  label: string;
  short: string;
  income: number;
  expense: number;
  incomeText: string;
  expenseText: string;
  netText: string;
  netNegative: boolean;
}

const SERIES = [
  { key: "income", name: "Income", color: "var(--color-chart-income)" },
  { key: "expense", name: "Expenses", color: "var(--color-chart-expense)" },
] as const;

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

export function IncomeExpenseChart({ rows }: { rows: IncomeExpenseRow[] }) {
  const [view, setView] = useState<"chart" | "table">("chart");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="flex items-center gap-4 text-sm" aria-label="Legend">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
              <span className="text-muted-foreground">{s.name}</span>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setView(view === "chart" ? "table" : "chart")}
          aria-pressed={view === "table"}
        >
          {view === "chart" ? "Show as table" : "Show as chart"}
        </Button>
      </div>

      {view === "chart" ? (
        <div className="h-72 w-full" role="img" aria-label="Monthly income and expenses for the last 12 months. Use Show as table for exact figures.">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2} barCategoryGap="24%">
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeWidth={1} />
              <XAxis
                dataKey="short"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                tick={{ fill: "var(--color-muted-foreground)", fontSize: 12 }}
              />
              <YAxis
                width={48}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => compact.format(v)}
                tick={{ fill: "var(--color-muted-foreground)", fontSize: 12 }}
              />
              <Tooltip
                cursor={{ fill: "var(--color-muted)", opacity: 0.6 }}
                content={({ active, payload }) => {
                  const row = active ? (payload?.[0]?.payload as IncomeExpenseRow | undefined) : undefined;
                  if (!row) return null;
                  return (
                    <div className="bg-popover text-popover-foreground min-w-44 rounded-lg border px-3 py-2 text-xs shadow-md">
                      <p className="mb-1.5 font-medium">{row.label}</p>
                      <dl className="space-y-1">
                        {SERIES.map((s) => (
                          <div key={s.key} className="flex items-center justify-between gap-4">
                            <dt className="flex items-center gap-1.5">
                              <span className="size-2 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
                              {s.name}
                            </dt>
                            <dd className="tabular font-medium">{s.key === "income" ? row.incomeText : row.expenseText}</dd>
                          </div>
                        ))}
                        <div className="flex items-center justify-between gap-4 border-t pt-1">
                          <dt>Net</dt>
                          <dd className={row.netNegative ? "tabular text-destructive font-medium" : "tabular font-medium"}>{row.netText}</dd>
                        </div>
                      </dl>
                    </div>
                  );
                }}
              />
              {SERIES.map((s) => (
                <Bar key={s.key} isAnimationActive={false} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={24} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="relative max-h-72 overflow-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-muted-foreground sticky top-0 text-left">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Month</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Income</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Expenses</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Net</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t">
                  <th scope="row" className="px-3 py-2 text-left font-normal">{r.label}</th>
                  <td className="tabular px-3 py-2 text-right">{r.incomeText}</td>
                  <td className="tabular px-3 py-2 text-right">{r.expenseText}</td>
                  <td className={r.netNegative ? "tabular text-destructive px-3 py-2 text-right" : "tabular px-3 py-2 text-right"}>{r.netText}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
