import { type NextRequest, NextResponse } from "next/server";

import { isAppError } from "@/lib/errors";
import { exporters } from "@/server/exports/registry";
import { toCsv, toXlsx } from "@/server/exports/writers";
import { recordAudit } from "@/server/audit";
import { requirePermission } from "@/server/tenant";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ entity: string }> },
) {
  const { entity } = await params;
  const exporter = exporters[entity];
  if (!exporter) return NextResponse.json({ error: "Unknown export." }, { status: 404 });

  try {
    const ctx = await requirePermission(exporter.module, "view");
    const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
    const format = sp.format === "xlsx" ? "xlsx" : "csv";
    const rows = await exporter.rows(ctx, sp);

    await recordAudit(ctx, {
      action: "EXPORT",
      entity,
      entityId: format,
      summary: `Exported ${rows.length} ${exporter.title.toLowerCase()} rows as ${format.toUpperCase()}`,
    });

    const stamp = new Date().toISOString().slice(0, 10);
    const name = `${exporter.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${stamp}`;

    if (format === "xlsx") {
      const body = await toXlsx(exporter.title, exporter.columns, rows);
      return new NextResponse(new Uint8Array(body), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${name}.xlsx"`,
        },
      });
    }

    return new NextResponse(toCsv(exporter.columns, rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}.csv"`,
      },
    });
  } catch (error) {
    if (isAppError(error)) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[export]", error);
    return NextResponse.json({ error: "Export failed." }, { status: 500 });
  }
}
