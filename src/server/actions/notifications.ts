"use server";

import { db } from "@/lib/db";
import { type ActionResult, actionError } from "@/lib/errors";
import { requireTenant, scope } from "@/server/tenant";

export async function markNotificationsReadAction(): Promise<ActionResult<{ updated: number }>> {
  try {
    const ctx = await requireTenant();
    const result = await db.notification.updateMany({
      where: { ...scope(ctx), userId: ctx.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { ok: true, data: { updated: result.count } };
  } catch (error) {
    return actionError(error);
  }
}
