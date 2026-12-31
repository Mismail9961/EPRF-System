import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { CommandPalette } from "@/components/layout/command-palette";
import {
  type NotificationItem,
  NotificationsMenu,
} from "@/components/layout/notifications-menu";
import { type OrgSummary, OrgSwitcher } from "@/components/layout/org-switcher";
import { QuickCreate } from "@/components/layout/quick-create";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import type { Role } from "@/lib/permissions";

export function Topbar({
  permissions,
  organizations,
  activeOrganizationId,
  user,
  notifications,
  unreadCount,
}: {
  permissions: string[];
  organizations: OrgSummary[];
  activeOrganizationId: string;
  user: {
    name: string;
    email: string;
    image?: string | null;
    role: Role;
    emailVerified: boolean;
    platformAdmin?: boolean;
  };
  notifications: NotificationItem[];
  unreadCount: number;
}) {
  return (
    <header className="bg-background/85 supports-[backdrop-filter]:bg-background/70 sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b px-3 backdrop-blur-sm sm:px-4">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-1 !h-5" />

      <OrgSwitcher
        organizations={organizations}
        activeId={activeOrganizationId}
      />

      <Separator orientation="vertical" className="mx-1 !h-5 hidden md:block" />
      <div className="min-w-0 flex-1 overflow-hidden">
        <Breadcrumbs />
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <CommandPalette permissions={permissions} />
        <QuickCreate permissions={permissions} />
        <NotificationsMenu
          notifications={notifications}
          unreadCount={unreadCount}
        />
        <ThemeToggle />
        <UserMenu {...user} />
      </div>
    </header>
  );
}
