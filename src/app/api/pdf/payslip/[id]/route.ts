import { type NextRequest, NextResponse } from "next/server";

import { isAppError } from "@/lib/errors";
import { renderPayslipPdf } from "@/server/pdf/payslip";
import { requirePermission } from "@/server/tenant";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const ctx = await requirePermission("payroll", "view");
    const { buffer, fileName } = await renderPayslipPdf(ctx, id);
    return new NextResponse(new Uint8Array(buffer), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${fileName.replace(/"/g, "")}"`, "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (isAppError(error)) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
