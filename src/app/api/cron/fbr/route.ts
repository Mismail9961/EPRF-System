import { timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";

import { runFbrCron } from "@/server/services/fbr/cron";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorised(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Vercel Cron (vercel.json) calls this with `Authorization: Bearer $CRON_SECRET`.
 * It sends every FBR document whose next try is due, alerts admins about
 * anything waiting over an hour, and refreshes each company's FBR reference
 * data once a day (D43).
 */
export async function GET(request: NextRequest) {
  if (!authorised(request)) return NextResponse.json({ error: "Not authorised." }, { status: 401 });
  return NextResponse.json(await runFbrCron());
}
