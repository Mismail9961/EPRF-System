import "server-only";

import { db } from "@/lib/db";
import { formatRelative } from "@/lib/dates";
import type { NotificationItem } from "@/components/layout/notifications-menu";
import type { TenantContext } from "@/server/tenant";

export async function recentNotifications(
  ctx: TenantContext,
  take = 10,
): Promise<{ items: NotificationItem[]; unreadCount: number }> {
  const [rows, unreadCount] = await Promise.all([
    db.notification.findMany({
      where: { organizationId: ctx.organizationId, userId: ctx.userId },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        title: true,
        body: true,
        link: true,
        createdAt: true,
        readAt: true,
      },
    }),
    db.notification.count({
      where: {
        organizationId: ctx.organizationId,
        userId: ctx.userId,
        readAt: null,
      },
    }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      link: row.link,
      createdAt: formatRelative(row.createdAt),
      read: row.readAt !== null,
    })),
    unreadCount,
  };
}
