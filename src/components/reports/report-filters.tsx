import Link from "next/link";

import { Button } from "@/components/ui/button";

const input = "border-input bg-background focus-visible:ring-ring/50 h-9 max-w-56 rounded-md border px-2 text-sm focus-visible:ring-[3px] focus-visible:outline-none";
const LABELS: Record<string, [label: string, all: string]> = { account: ["Account", "All accounts"], customer: ["Customer", "All customers"], supplier: ["Supplier", "All suppliers"], item: ["Item", "All items"], warehouse: ["Warehouse", "All warehouses"], compare: ["Compare with", "Nothing"] };

export interface FilterChoice {
  key: string;
  value: string;
  options: { value: string; label: string }[];
}

/** A plain GET form, so a filtered report is a link that can be shared. */
export function ReportFilters({ action, period, from, to, choices, presets }: { action: string; period: "range" | "asAt" | "now"; from: string; to: string; choices: FilterChoice[]; presets: { label: string; href: string; active: boolean }[] }) {
  if (period === "now" && choices.length === 0) return null;
  return (
    <div className="space-y-3">
      {presets.length ? (
        <nav aria-label="Common dates" className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <Button key={p.label} asChild size="sm" variant={p.active ? "secondary" : "ghost"}>
              <Link href={p.href} aria-current={p.active ? "true" : undefined}>{p.label}</Link>
            </Button>
          ))}
        </nav>
      ) : null}
      <form action={action} className="flex flex-wrap items-end gap-2">
        {period === "range" ? (
          <label className="grid gap-1 text-xs"><span className="text-muted-foreground">From</span><input key={from} type="date" name="from" defaultValue={from} className={input} /></label>
        ) : null}
        {period !== "now" ? (
          <label className="grid gap-1 text-xs"><span className="text-muted-foreground">{period === "asAt" ? "As at" : "To"}</span><input key={to} type="date" name="to" defaultValue={to} className={input} /></label>
        ) : null}
        {choices.map((c) => (
          <label key={c.key} className="grid gap-1 text-xs">
            <span className="text-muted-foreground">{LABELS[c.key]?.[0]}</span>
            <select key={c.value} name={c.key} defaultValue={c.value} className={input}>
              <option value="">{LABELS[c.key]?.[1]}</option>
              {c.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        ))}
        <Button type="submit" variant="secondary">Apply</Button>
      </form>
    </div>
  );
}
