import { NextResponse } from "next/server";

import { isAppError } from "@/lib/errors";
import { buildFullExport } from "@/server/services/data-export";
import { requirePermission } from "@/server/tenant";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const ctx = await requirePermission("settings", "edit");
    const body = await buildFullExport(ctx);
    const name = `${ctx.organizationSlug}-export-${new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date())}.xlsx`;
    return new NextResponse(new Uint8Array(body), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}"`,
      },
    });
  } catch (error) {
    if (isAppError(error)) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[data-export]", error);
    return NextResponse.json({ error: "Export failed." }, { status: 500 });
  }
}
