import type { Metadata } from "next";
import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { AdminNav, AdminSignOut } from "@/components/platform/admin-nav";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdminPage } from "@/server/platform";

export const metadata: Metadata = { title: { default: "Ledgerly Admin", template: "%s · Ledgerly Admin" }, robots: { index: false } };

/** Ledgerly Admin (PLAN.md D45). Outside the tenant shell: it belongs to no company. */
export default async function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const admin = await requirePlatformAdminPage();
  return (
    <div className="min-h-svh">
      <header className="bg-card border-b">
        <div className="mx-auto w-full max-w-[90rem] px-4 sm:px-6">
          <div className="flex items-center justify-between gap-3 py-3">
            <div className="flex items-center gap-3">
              <Link href="/admin" aria-label="Ledgerly Admin home"><Logo /></Link>
              <Badge variant="secondary">Admin</Badge>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground hidden truncate sm:inline">{admin.email}</span>
              <AdminSignOut />
            </div>
          </div>
          <AdminNav />
        </div>
      </header>
      <main className="min-w-0">{children}</main>
    </div>
  );
}
