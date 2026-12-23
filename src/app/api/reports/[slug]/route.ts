import { type NextRequest, NextResponse } from "next/server";

import { isAppError } from "@/lib/errors";
import { isNumeric } from "@/lib/reports/types";
import { recordAudit } from "@/server/audit";
import { EXPORT_LIMIT } from "@/server/exports/types";
import { toCsv, toXlsx } from "@/server/exports/writers";
import { renderReportPdf } from "@/server/pdf/report";
import { runReport } from "@/server/reports/run";
import { requirePermission } from "@/server/tenant";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Laying out more rows than this as a PDF takes too long; the file says so and points to Excel. */
const PDF_LIMIT = 1_000;
const TYPES = { csv: "text/csv; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" };

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  try {
    const ctx = await requirePermission("reports", "view");
    const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
    const format = sp.format === "xlsx" || sp.format === "pdf" ? sp.format : "csv";
    const { meta, params: p, result } = await runReport(ctx, slug, sp, format === "pdf" ? PDF_LIMIT : EXPORT_LIMIT);

    const columns = result.columns.map((c) => ({ key: c.key, header: c.header, numeric: isNumeric(c.kind) }));
    const rows = result.rows.map((r) => r.cells);
    const body = format === "pdf" ? await renderReportPdf(ctx, meta, p, result) : format === "xlsx" ? await toXlsx(meta.title, columns, rows) : toCsv(columns, rows);
    await recordAudit(ctx, { action: "EXPORT", entity: `report:${slug}`, entityId: format, summary: `Exported ${meta.title} as ${format.toUpperCase()}` });

    const name = `${slug}-${meta.period === "range" ? `${p.fromIso}-to-` : ""}${p.toIso}.${format}`;
    return new NextResponse(typeof body === "string" ? body : new Uint8Array(body), {
      headers: { "Content-Type": TYPES[format], "Content-Disposition": `${format === "pdf" ? "inline" : "attachment"}; filename="${name}"`, "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (isAppError(error)) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[report]", error);
    return NextResponse.json({ error: "The report could not be exported." }, { status: 500 });
  }
}
