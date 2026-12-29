import { AppSidebar } from "@/components/layout/app-sidebar";
import { Topbar } from "@/components/layout/topbar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { recentNotifications } from "@/server/services/notifications";
import { getSession, listUserOrganizations, requireTenantPage } from "@/server/tenant";

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const ctx = await requireTenantPage();
  const [organizations, notifications, session] = await Promise.all([
    listUserOrganizations(),
    recentNotifications(ctx),
    getSession(),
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
          }}
          notifications={notifications.items}
          unreadCount={notifications.unreadCount}
        />
        <main className="min-w-0 flex-1">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
