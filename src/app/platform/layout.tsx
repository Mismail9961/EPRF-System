import type { Metadata } from "next";
import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdminPage } from "@/server/platform";

export const metadata: Metadata = { title: { default: "Platform console", template: "%s · Platform console · Ledgerly" }, robots: { index: false } };

/** The operator's console (PLAN.md D45). Outside the tenant shell: it belongs to no company. */
export default async function PlatformLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const admin = await requirePlatformAdminPage();
  return (
    <div className="min-h-svh">
      <header className="bg-card border-b">
        <div className="mx-auto flex w-full max-w-[90rem] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/platform" aria-label="Platform console home"><Logo /></Link>
            <Badge variant="secondary">Platform console</Badge>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <span className="text-muted-foreground hidden truncate sm:inline">{admin.email}</span>
            <Link className="text-primary hover:underline" href="/home">Back to my company</Link>
          </div>
        </div>
      </header>
      <main className="min-w-0">{children}</main>
    </div>
  );
}
