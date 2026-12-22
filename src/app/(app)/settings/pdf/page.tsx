import type { Metadata } from "next";

import { PdfForm } from "@/components/settings/pdf-form";
import { can } from "@/lib/permissions";
import { getOrganization } from "@/server/services/settings";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "PDF template" };

export default async function PdfSettingsPage() {
  const ctx = await requirePagePermission("settings", "view");
  const org = await getOrganization(ctx);
  return (
    <PdfForm
      company={org.name}
      canEdit={can(ctx.permissions, "settings", "edit")}
      defaults={{
        pdfAccentColor: org.pdfAccentColor,
        pdfFooter: org.pdfFooter ?? "",
        defaultSalesTerms: org.defaultSalesTerms ?? "",
        defaultPurchaseTerms: org.defaultPurchaseTerms ?? "",
      }}
    />
  );
}
