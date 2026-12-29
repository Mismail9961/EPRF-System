import type { Metadata } from "next";

import { PageHeader, PageShell } from "@/components/layout/page-header";
import { PartyForm } from "@/components/parties/party-form";
import { partyDefaults } from "@/components/parties/party-pages";
import { nextPartyCode, partyFormOptions } from "@/server/services/parties";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "New customer" };

export default async function Page() {
  const ctx = await requirePagePermission("customers", "create");
  const [{ terms, defaultTermId, provinces }, nextCode] = await Promise.all([partyFormOptions(ctx), nextPartyCode(ctx, "CUSTOMER")]);
  return (
    <PageShell>
      <PageHeader title="New customer" />
      <PartyForm defaults={partyDefaults("CUSTOMER", undefined, defaultTermId)} terms={terms} nextCode={nextCode} provinces={provinces} openingLocked={false} />
    </PageShell>
  );
}
