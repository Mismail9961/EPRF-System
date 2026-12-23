import "server-only";

import { db } from "@/lib/db";
import type { TenantContext } from "@/server/tenant";

/** False for people who only ever signed in with Google: they have no password to change. */
export async function hasPassword(ctx: TenantContext): Promise<boolean> {
  return (await db.account.count({ where: { userId: ctx.userId, password: { not: null } } })) > 0;
}
