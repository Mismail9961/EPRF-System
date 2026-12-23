"use client";

import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Button } from "@/components/ui/button";

/** One measure by month. `value` only sizes the mark; people read `text`, formatted from exact decimals. */
export interface TrendRow {
  key: string;
  label: string;
  short: string;
  value: number | null;
  text: string;
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const tick = { fill: "var(--color-muted-foreground)", fontSize: 12 };

export function TrendChart({ rows, name, kind, percent = false }: { rows: TrendRow[]; name: string; kind: "bar" | "line"; percent?: boolean }) {
  const [table, setTable] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" aria-pressed={table} onClick={() => setTable(!table)}>
          {table ? "Show as chart" : "Show as table"}<span className="sr-only">: {name}</span>
        </Button>
      </div>
      {table ? (
        <div className="relative max-h-60 overflow-auto rounded-lg border">
          <table className="w-full text-sm">
            <caption className="sr-only">{name} by month</caption>
            <thead className="bg-muted/50 text-muted-foreground sticky top-0">
              <tr><th scope="col" className="px-3 py-2 text-left font-medium">Month</th><th scope="col" className="px-3 py-2 text-right font-medium">{name}</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => <tr key={r.key} className="border-t"><th scope="row" className="px-3 py-2 text-left font-normal">{r.label}</th><td className="tabular px-3 py-2 text-right">{r.text}</td></tr>)}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-60 w-full" role="img" aria-label={`${name} by month. Use Show as table for exact figures.`}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeWidth={1} />
              <XAxis dataKey="short" tickLine={false} axisLine={false} tickMargin={8} tick={tick} />
              <YAxis width={48} tickLine={false} axisLine={false} tick={tick} tickFormatter={(v: number) => (percent ? `${v}%` : compact.format(v))} />
              {rows.some((r) => (r.value ?? 0) < 0) ? <ReferenceLine y={0} stroke="var(--color-muted-foreground)" strokeWidth={1} /> : null}
              <Tooltip
                cursor={kind === "bar" ? { fill: "var(--color-muted)", opacity: 0.6 } : { stroke: "var(--color-muted-foreground)", strokeWidth: 1 }}
                content={({ active, payload }) => {
                  const row = active ? (payload?.[0]?.payload as TrendRow | undefined) : undefined;
                  return row ? (
                    <div className="bg-popover text-popover-foreground rounded-lg border px-3 py-2 text-xs shadow-md">
                      <p className="text-muted-foreground">{row.label}</p>
                      <p className="tabular mt-0.5 font-medium">{row.text}</p>
                    </div>
                  ) : null;
                }}
              />
              {kind === "bar" ? (
                <Bar isAnimationActive={false} dataKey="value" name={name} fill="var(--color-chart-1)" radius={[4, 4, 0, 0]} maxBarSize={24} />
              ) : (
                <Line isAnimationActive={false} dataKey="value" name={name} type="linear" stroke="var(--color-chart-1)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" dot={{ r: 4, fill: "var(--color-chart-1)", stroke: "var(--color-card)", strokeWidth: 2 }} activeDot={{ r: 5, stroke: "var(--color-card)", strokeWidth: 2 }} />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
