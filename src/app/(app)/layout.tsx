import Link from "next/link";

import { AppSidebar } from "@/components/layout/app-sidebar";
import { Topbar } from "@/components/layout/topbar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { recentNotifications } from "@/server/services/notifications";
import { getPlatformAdmin } from "@/server/platform";
import { getSession, listUserOrganizations, requireTenantPage } from "@/server/tenant";

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const ctx = await requireTenantPage();
  const [organizations, notifications, session, platformAdmin] = await Promise.all([
    listUserOrganizations(),
    recentNotifications(ctx),
    getSession(),
    getPlatformAdmin(),
  ]);

  const permissions = [...ctx.permissions];

  return (
    <SidebarProvider>
      <AppSidebar
        permissions={permissions}
        organizationName={ctx.organizationName}
      />
      <SidebarInset className="min-w-0">
        <Topbar
          permissions={permissions}
          organizations={organizations}
          activeOrganizationId={ctx.organizationId}
          user={{
            name: ctx.userName,
            email: ctx.userEmail,
            image: session?.user.image ?? null,
            role: ctx.role,
            emailVerified: ctx.emailVerified,
            platformAdmin: platformAdmin !== null,
          }}
          notifications={notifications.items}
          unreadCount={notifications.unreadCount}
        />
        {ctx.fbrEnabled && ctx.fbrEnvironment === "SANDBOX" ? (
          <div role="status" className="bg-warning/20 text-warning-foreground dark:text-warning border-b px-4 py-1.5 text-center text-xs font-medium">
            FBR sandbox: invoices are sent to FBR&apos;s test system and are not reported for tax.{" "}
            <Link className="underline" href="/settings/fbr">FBR settings</Link>
          </div>
        ) : null}
        <main className="min-w-0 flex-1">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
