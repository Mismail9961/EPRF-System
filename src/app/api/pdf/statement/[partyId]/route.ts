import { type NextRequest, NextResponse } from "next/server";

import { isAppError } from "@/lib/errors";
import { parseDate } from "@/lib/validations/common";
import { renderStatementPdf } from "@/server/pdf/render";
import { partyTypeOf } from "@/server/services/documents/queries";
import { fiscalYearFor } from "@/server/services/settings";
import { requirePermission, requireTenant } from "@/server/tenant";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest, { params }: { params: Promise<{ partyId: string }> }) {
  const { partyId } = await params;
  try {
    const tenant = await requireTenant();
    const partyType = await partyTypeOf(tenant, partyId);
    if (!partyType) return NextResponse.json({ error: "Not found." }, { status: 404 });
    const ctx = await requirePermission(partyType === "SUPPLIER" ? "suppliers" : "customers", "view");
    const sp = request.nextUrl.searchParams;
    const fy = await fiscalYearFor(ctx);
    const from = ISO.test(sp.get("from") ?? "") ? parseDate(sp.get("from")!) : fy.startDate;
    const to = ISO.test(sp.get("to") ?? "") ? parseDate(sp.get("to")!) : parseDate(new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date()));
    const { buffer, fileName } = await renderStatementPdf(ctx, partyId, { from, to });
    return new NextResponse(new Uint8Array(buffer), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${fileName}"`, "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (isAppError(error)) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
