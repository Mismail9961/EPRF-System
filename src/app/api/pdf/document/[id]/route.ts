import { type NextRequest, NextResponse } from "next/server";

import { configFor } from "@/lib/documents/config";
import { isAppError } from "@/lib/errors";
import { renderDocumentPdf } from "@/server/pdf/render";
import { documentTypeOf } from "@/server/services/documents/queries";
import { requirePermission, requireTenant } from "@/server/tenant";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const tenant = await requireTenant();
    const type = await documentTypeOf(tenant, id);
    if (!type) return NextResponse.json({ error: "Not found." }, { status: 404 });
    const ctx = await requirePermission(configFor(type).direction === "SALES" ? "sales" : "purchase", "view");
    const { buffer, fileName } = await renderDocumentPdf(ctx, id);
    const disposition = request.nextUrl.searchParams.get("download") ? "attachment" : "inline";
    return new NextResponse(new Uint8Array(buffer), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `${disposition}; filename="${fileName}"`, "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (isAppError(error)) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
