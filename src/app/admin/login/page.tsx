import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LoginForm } from "@/components/auth/login-form";
import { Logo } from "@/components/brand/logo";
import { getPlatformAdmin } from "@/server/platform";
import { getSession } from "@/server/tenant";

export const metadata: Metadata = { title: "Ledgerly Admin sign in", robots: { index: false } };

/** The administrator's own way in (PLAN.md D45): straight to /admin, never through company onboarding. */
export default async function AdminLoginPage() {
  if (await getPlatformAdmin()) redirect("/admin");
  const session = await getSession();
  return (
    <div className="flex min-h-svh flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm space-y-8">
        <Logo />
        {session?.user ? (
          <p className="text-muted-foreground text-sm">
            You are signed in as {session.user.email}, which is not an administrator account. Sign in below with the administrator&apos;s email instead.
          </p>
        ) : null}
        <LoginForm googleEnabled={false} variant="admin" />
      </div>
    </div>
  );
}
