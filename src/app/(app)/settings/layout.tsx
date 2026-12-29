import { PageHeader, PageShell } from "@/components/layout/page-header";
import { type SettingsLink, SettingsNav } from "@/components/settings/settings-nav";
import { can } from "@/lib/permissions";
import { requirePagePermission } from "@/server/tenant";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePagePermission("settings", "view");

  const links: SettingsLink[] = [
    { href: "/settings/company", title: "Company profile" },
    { href: "/settings/preferences", title: "Preferences" },
    { href: "/settings/currencies", title: "Currencies" },
    { href: "/settings/fiscal-years", title: "Fiscal years & locking" },
    { href: "/settings/numbering", title: "Document numbers" },
    { href: "/settings/pdf", title: "PDF template" },
    { href: "/settings/fbr", title: "FBR Digital Invoicing" },
    { href: "/settings/masters", title: "Units, terms & categories" },
    ...(can(ctx.permissions, "users", "view") ? [{ href: "/settings/users", title: "Users & roles" }] : []),
    { href: "/settings/email", title: "Email" },
    ...(can(ctx.permissions, "audit", "view") ? [{ href: "/settings/audit-log", title: "Audit log" }] : []),
    { href: "/settings/data-export", title: "Data export" },
  ];

  return (
    <PageShell>
      <PageHeader title="Settings" description={`Configuration for ${ctx.organizationName}.`} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <aside>
          <SettingsNav links={links} />
        </aside>
        <div className="min-w-0 space-y-6">{children}</div>
      </div>
    </PageShell>
  );
}
