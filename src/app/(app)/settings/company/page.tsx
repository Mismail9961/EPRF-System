import type { Metadata } from "next";

import { CompanyForm } from "@/components/settings/company-form";
import { can } from "@/lib/permissions";
import { getOrganization } from "@/server/services/settings";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Company profile" };

export default async function CompanySettingsPage() {
  const ctx = await requirePagePermission("settings", "view");
  const org = await getOrganization(ctx);

  return (
    <CompanyForm
      canEdit={can(ctx.permissions, "settings", "edit")}
      defaults={{
        name: org.name,
        legalName: org.legalName ?? "",
        ntn: org.ntn ?? "",
        strn: org.strn ?? "",
        addressLine1: org.addressLine1 ?? "",
        addressLine2: org.addressLine2 ?? "",
        city: org.city ?? "",
        state: org.state ?? "",
        postalCode: org.postalCode ?? "",
        phone: org.phone ?? "",
        email: org.email ?? "",
        website: org.website ?? "",
        logo: org.logo ?? "",
      }}
    />
  );
}
