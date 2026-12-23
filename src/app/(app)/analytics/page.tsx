import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3 } from "lucide-react";

import { Panel, Stat } from "@/components/common/display";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { RankedBars } from "@/components/reports/ranked-bars";
import { TrendChart } from "@/components/reports/trend-chart-lazy";
import { topWithRest } from "@/lib/analytics";
import { formatters } from "@/lib/format";
import { type Decimal, sum, toNumber } from "@/lib/money";
import { toIsoDate } from "@/lib/validations/common";
import { analytics } from "@/server/services/analytics";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Analytical reports" };

const signedPct = (v: Decimal) => `${v.isNegative() ? "−" : "+"}${v.abs().toFixed(1)}%`;

export default async function AnalyticsPage() {
  const ctx = await requirePagePermission("reports", "view");
  const a = await analytics(ctx);
  const f = formatters(ctx);
  const k = a.kpis;
  const range = `from=${toIsoDate(a.window.from)}&to=${toIsoDate(a.window.to)}`;

  if (!a.months.length) {
    return (
      <PageShell>
        <PageHeader title="Analytical reports" description="Trends, margins and cash runway." />
        <EmptyState icon={BarChart3} title="No postings yet" description="Trends appear once invoices, bills or expenses are approved." />
      </PageShell>
    );
  }

  const ranked = (rows: { id: string | null; name: string; amount: Decimal }[], href: (id: string) => string) => {
    const total = sum(rows.map((r) => r.amount));
    const { top, rest } = topWithRest(rows, 6);
    const largest = top[0]?.amount;
    const row = (key: string, name: string, amount: Decimal, link?: string) => ({ key, name, href: link, text: f.amount(amount), share: `${toNumber(amount.times(100).dividedBy(total)).toFixed(1)}%`, width: largest && key !== "rest" ? toNumber(amount.times(100).dividedBy(largest)) : null });
    return [...top.map((r) => row(r.id ?? "none", r.name, r.amount, r.id ? href(r.id) : undefined)), ...(rest ? [row("rest", `${rest.count} others`, rest.amount)] : [])];
  };
  const trend = (value: (m: (typeof a.months)[number]) => Decimal | null, text: (v: Decimal) => string) =>
    a.months.map((m) => {
      const v = value(m);
      return { key: m.key, label: m.key === a.months.at(-1)!.key ? `${m.label} so far` : m.label, short: m.short, value: v ? toNumber(v) : null, text: v ? text(v) : "No sales" };
    });
  const change = [k.revenueMoM ? `${signedPct(k.revenueMoM)} on the month before` : null, k.revenueYoY ? `${signedPct(k.revenueYoY)} on a year earlier` : null].filter(Boolean).join(", ");

  return (
    <PageShell>
      <PageHeader title="Analytical reports" description={`Headline figures are for ${a.lastMonth.label}, the last complete month. Amounts in ${ctx.baseCurrency}.`} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Revenue" value={f.amount(k.revenue)} hint={change || "No earlier month to compare with"} />
        <Stat label="Gross margin" value={k.margin ? `${k.margin.toFixed(1)}%` : "No sales"} hint={k.marginBefore ? `${k.marginBefore.toFixed(1)}% the month before` : undefined} />
        <Stat label="Net profit" value={f.signed(k.net)} tone={k.net.isNegative() ? "danger" : "default"} hint={`${f.signed(k.netBefore)} the month before`} />
        <Stat
          label="Cash runway"
          value={k.months ? `${k.months.toFixed(1)} months` : "Not falling"}
          tone={k.months?.lessThan(3) ? "danger" : "default"}
          hint={`${f.signed(k.cash)} in cash and bank today. ${k.burnMonths ? `Changed by ${f.signed(k.average)} a month on average over the last ${k.burnMonths === 1 ? "month" : `${k.burnMonths} months`}.` : "No complete month yet."}`}
        />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Revenue"><TrendChart name="Revenue" kind="bar" rows={trend((m) => m.revenue, f.signed)} /></Panel>
        <Panel title="Net profit"><TrendChart name="Net profit" kind="bar" rows={trend((m) => m.net, f.signed)} /></Panel>
        <Panel title="Gross margin"><TrendChart name="Gross margin" kind="line" percent rows={trend((m) => m.margin, (v) => `${v.toFixed(1)}%`)} /></Panel>
        <Panel title="Cash and bank at month end"><TrendChart name="Cash and bank" kind="line" rows={trend((m) => m.cashEnd, f.signed)} /></Panel>
      </div>
      <p className="text-muted-foreground text-sm">Below: {f.date(a.window.from)} to {f.date(a.window.to)}.</p>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">
        {a.customers ? <Panel title="Top customers by sales" actions={<Link className="text-sm whitespace-nowrap hover:underline" href={`/reports/sales-by-customer?${range}`}>Full report</Link>}><RankedBars rows={ranked(a.customers, (id) => `/customers/${id}`)} empty="No sales in this period." /></Panel> : null}
        {a.items ? <Panel title="Top items by gross profit" actions={<Link className="text-sm whitespace-nowrap hover:underline" href={`/reports/sales-by-item?${range}`}>Full report</Link>}><RankedBars rows={ranked(a.items, (id) => `/items/${id}`)} empty="No profitable items in this period." /></Panel> : null}
        <Panel title="Largest expenses" actions={<Link className="text-sm whitespace-nowrap hover:underline" href={`/reports/expense-analysis?${range}`}>Full report</Link>}><RankedBars rows={ranked(a.expenses, (id) => `/accounts/${id}?${range}`)} empty="No expenses in this period." /></Panel>
      </div>
    </PageShell>
  );
}
