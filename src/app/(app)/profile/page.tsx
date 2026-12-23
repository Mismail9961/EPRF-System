import type { Metadata } from "next";

import { ChangePasswordForm, ProfileForm } from "@/components/auth/profile-forms";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { hasPassword } from "@/server/services/profile";
import { requireTenantPage } from "@/server/tenant";

export const metadata: Metadata = { title: "My profile" };

/** Open to every role: it only changes the signed-in person's own account. */
export default async function ProfilePage() {
  const ctx = await requireTenantPage();
  return (
    <PageShell>
      <PageHeader title="My profile" description="Your name and password, in every company you belong to." />
      <div className="max-w-3xl space-y-8">
        <ProfileForm name={ctx.userName} email={ctx.userEmail} />
        {(await hasPassword(ctx)) ? <ChangePasswordForm /> : <p className="text-muted-foreground text-sm">You sign in with Google, so there is no Ledgerly password to change.</p>}
      </div>
    </PageShell>
  );
}
