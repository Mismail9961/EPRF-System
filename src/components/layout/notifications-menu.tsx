"use client";

import Link from "next/link";
import { Bell } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { markNotificationsReadAction } from "@/server/actions/notifications";

export interface NotificationItem {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  read: boolean;
}

export function NotificationsMenu({
  notifications,
  unreadCount,
}: {
  notifications: NotificationItem[];
  unreadCount: number;
}) {
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open && unreadCount > 0) void markNotificationsReadAction();
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={
            unreadCount > 0
              ? `Notifications, ${unreadCount > 9 ? "9+" : unreadCount} unread`
              : "Notifications"
          }
        >
          <Bell className="size-[1.1rem]" aria-hidden="true" />
          {unreadCount > 0 ? (
            <span aria-hidden="true" className="bg-destructive text-destructive-foreground absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full px-1 text-[0.625rem] leading-4 font-semibold">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        <DropdownMenuSeparator />

        {notifications.length === 0 ? (
          <p className="text-muted-foreground px-2 py-6 text-center text-sm">
            Nothing to catch up on.
          </p>
        ) : (
          notifications.map((notification) => {
            const content = (
              <div className="flex w-full flex-col items-start gap-0.5">
                <span className="text-sm font-medium">{notification.title}</span>
                {notification.body ? (
                  <span className="text-muted-foreground text-xs leading-snug">
                    {notification.body}
                  </span>
                ) : null}
                <span className="text-muted-foreground text-[0.6875rem]">
                  {notification.createdAt}
                </span>
              </div>
            );

            return (
              <DropdownMenuItem
                key={notification.id}
                asChild={Boolean(notification.link)}
                className="items-start py-2.5"
              >
                {notification.link ? (
                  <Link href={notification.link}>{content}</Link>
                ) : (
                  content
                )}
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
