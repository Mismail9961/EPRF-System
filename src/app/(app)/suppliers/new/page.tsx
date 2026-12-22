import type { Metadata } from "next";

import { PageHeader, PageShell } from "@/components/layout/page-header";
import { PartyForm } from "@/components/parties/party-form";
import { partyDefaults } from "@/components/parties/party-pages";
import { nextPartyCode, partyFormOptions } from "@/server/services/parties";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "New supplier" };

export default async function Page() {
  const ctx = await requirePagePermission("suppliers", "create");
  const [{ terms, defaultTermId }, nextCode] = await Promise.all([partyFormOptions(ctx), nextPartyCode(ctx, "SUPPLIER")]);
  return (
    <PageShell>
      <PageHeader title="New supplier" />
      <PartyForm defaults={partyDefaults("SUPPLIER", undefined, defaultTermId)} terms={terms} nextCode={nextCode} openingLocked={false} />
    </PageShell>
  );
}
