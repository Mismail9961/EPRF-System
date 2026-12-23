import "server-only";

import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { formatters } from "@/lib/format";
import { ReportPdf } from "@/lib/pdf/report-pdf";
import type { ReportMeta } from "@/lib/reports/catalog";
import { formatCell } from "@/lib/reports/format";
import { type ReportResult, isNumeric } from "@/lib/reports/types";
import type { ReportParams } from "@/server/reports/shared";
import type { TenantContext } from "@/server/tenant";

import { company } from "./render";

export function periodLabel(ctx: TenantContext, meta: ReportMeta, p: ReportParams) {
  const f = formatters(ctx);
  return meta.period === "range" ? `${f.date(p.from)} to ${f.date(p.to)}` : meta.period === "asAt" ? `As at ${f.date(p.to)}` : "Current";
}

export async function renderReportPdf(ctx: TenantContext, meta: ReportMeta, p: ReportParams, r: ReportResult) {
  const f = formatters(ctx);
  const m = {
    company: await company(ctx),
    title: meta.title,
    period: periodLabel(ctx, meta, p),
    currency: ctx.baseCurrency,
    columns: r.columns.map((c, i) => ({ header: c.header, right: isNumeric(c.kind), wide: i === 0 || c.key === "description" || c.key === "account" })),
    rows: r.rows.map((row) => ({ kind: row.kind ?? "line", cells: r.columns.map((c) => formatCell(f, c.kind, row.cells[c.key])) })),
    notes: r.notes ?? [],
  };
  return renderToBuffer(createElement(ReportPdf, { m }) as Parameters<typeof renderToBuffer>[0]);
}
