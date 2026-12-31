import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { FBR_PROVINCES } from "@/lib/fbr/constants";
import { type TenantContext, scope } from "@/server/tenant";

type Client = Prisma.TransactionClient | typeof db;

/** PRAL's spelling once synced (D43), else FBR's published list. */
export async function fbrProvinceList(ctx: TenantContext, client: Client = db): Promise<string[]> {
  const rows = await client.fbrReference.findMany({ where: { ...scope(ctx), kind: "PROVINCE" }, orderBy: { description: "asc" }, select: { description: true } });
  return rows.length > 0 ? rows.map((r) => r.description) : [...FBR_PROVINCES];
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

/**
 * A province typed or picked on a form, checked against the list FBR accepts
 * and returned in FBR's spelling. Anything else is refused: FBR rejects an
 * invoice whose seller or buyer province it does not know.
 */
export async function canonicalFbrProvince(ctx: TenantContext, value: string, field: string, client: Client = db): Promise<string | null> {
  const v = value.trim();
  if (!v) return null;
  const list = await fbrProvinceList(ctx, client);
  const match = list.find((p) => key(p) === key(v));
  if (!match) throw new ValidationError("Please check the highlighted fields.", { [field]: [`“${v}” is not a province FBR knows. Choose one from the list.`] });
  return match;
}
