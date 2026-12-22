import "server-only";

import type { PartyType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { type TenantContext, scope } from "@/server/tenant";

/** Active customers and/or suppliers for pickers. */
export async function partyOptions(ctx: TenantContext, kind?: "CUSTOMER" | "SUPPLIER") {
  const types: PartyType[] = kind ? [kind, "BOTH"] : ["CUSTOMER", "SUPPLIER", "BOTH"];
  const rows = await db.party.findMany({
    where: { ...scope(ctx), isActive: true, type: { in: types } },
    orderBy: { name: "asc" },
    select: { id: true, code: true, name: true, type: true },
    take: 5000,
  });
  return rows.map((p) => ({
    value: p.id,
    label: p.name,
    hint: p.code,
    group: p.type === "SUPPLIER" ? "Suppliers" : p.type === "CUSTOMER" ? "Customers" : "Customers & suppliers",
  }));
}
