import type { Metadata } from "next";

import { PreferencesForm } from "@/components/settings/preferences-form";
import { can } from "@/lib/permissions";
import { getOrganization, hasPostedTransactions } from "@/server/services/settings";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Preferences" };

export default async function PreferencesPage() {
  const ctx = await requirePagePermission("settings", "view");
  const [org, locked] = await Promise.all([getOrganization(ctx), hasPostedTransactions(ctx)]);

  return (
    <PreferencesForm
      canEdit={can(ctx.permissions, "settings", "edit")}
      currencyLocked={locked}
      defaults={{
        baseCurrency: org.baseCurrency,
        timezone: org.timezone,
        dateFormat: org.dateFormat,
        numberFormat: org.numberFormat as "1,234.56",
        decimalPlaces: String(org.decimalPlaces) as "2",
        fiscalYearStartMonth: String(org.fiscalYearStartMonth) as "7",
      }}
    />
  );
}
