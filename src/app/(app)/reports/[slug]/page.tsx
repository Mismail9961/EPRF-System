import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FileDown, FileText } from "lucide-react";

import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { ReportFilters } from "@/components/reports/report-filters";
import { ReportTable } from "@/components/reports/report-table";
import { Button } from "@/components/ui/button";
import { todayIn } from "@/lib/dashboard";
import { formatters } from "@/lib/format";
import type { SearchParams } from "@/lib/list-params";
import { reportBySlug } from "@/lib/reports/catalog";
import { datePresets } from "@/lib/reports/presets";
import { periodLabel } from "@/server/pdf/report";
import { canSeeReport, filterOptions, runReport } from "@/server/reports/run";
import { yearStart } from "@/server/reports/shared";
import { requirePagePermission } from "@/server/tenant";

const SCREEN_LIMIT = 1_000;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return { title: reportBySlug((await params).slug)?.title ?? "Report" };
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<SearchParams> }) {
  const { slug } = await params;
  const meta = reportBySlug(slug);
  if (!meta) notFound();
  const ctx = await requirePagePermission("reports", "view");
  if (!canSeeReport(ctx, meta)) redirect(`/forbidden?module=${meta.module}&action=view`);

  const today = todayIn(ctx.timezone);
  const [{ params: p, result }, choices, fyStart] = await Promise.all([runReport(ctx, slug, await searchParams, SCREEN_LIMIT), filterOptions(ctx, meta.filters ?? []), yearStart(ctx, today)]);
  const path = `/reports/${slug}`;
  const query = (from: string, to: string) => new URLSearchParams({ ...(meta.period === "range" ? { from } : {}), ...(meta.period !== "now" ? { to } : {}), ...p.filters }).toString();
  const file = (format: string) => `/api/reports/${slug}?${query(p.fromIso, p.toIso)}&format=${format}`;

  return (
    <PageShell>
      <PageHeader
        title={meta.title}
        description={`${periodLabel(ctx, meta, p)}. Amounts in ${ctx.baseCurrency}.`}
        actions={
          <>
            <Button asChild variant="outline"><a href={file("pdf")} target="_blank" rel="noreferrer"><FileText className="size-4" aria-hidden="true" />PDF</a></Button>
            <Button asChild variant="outline"><a href={file("xlsx")} download><FileDown className="size-4" aria-hidden="true" />Excel</a></Button>
            <Button asChild variant="outline"><a href={file("csv")} download><FileDown className="size-4" aria-hidden="true" />CSV</a></Button>
          </>
        }
      />
      <ReportFilters
        action={path}
        period={meta.period}
        from={p.fromIso}
        to={p.toIso}
        choices={choices.map((c) => ({ ...c, value: p.filters[c.key] ?? "" }))}
        presets={datePresets(today, fyStart, meta.period).map((x) => ({ label: x.label, href: `${path}?${query(x.from, x.to)}`, active: x.to === p.toIso && (meta.period === "asAt" || x.from === p.fromIso) }))}
      />
      {result.rows.length === 0 ? (
        <EmptyState icon={FileText} title={meta.period === "now" ? "Nothing to show" : "Nothing to show for these dates"} description={meta.slug === "low-stock" ? "No item is at or below its reorder level." : "Try other dates or clear the filters."} />
      ) : (
        <ReportTable title={meta.title} result={result} f={formatters(ctx)} />
      )}
      {result.notes?.map((n) => <p key={n} className="text-muted-foreground text-sm">{n}</p>)}
      <p className="text-sm"><Link className="text-muted-foreground hover:underline" href="/reports">All reports</Link></p>
    </PageShell>
  );
}
