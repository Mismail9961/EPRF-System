import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader, PageShell } from "@/components/layout/page-header";
import { PartyForm } from "@/components/parties/party-form";
import { partyDefaults } from "@/components/parties/party-pages";
import { isAppError } from "@/lib/errors";
import { getParty, openingLocked, partyFormOptions } from "@/server/services/parties";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Edit customer" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePagePermission("customers", "edit");
  const { id } = await params;
  const party = await getParty(ctx, "CUSTOMER", id).catch((e: unknown) => {
    if (isAppError(e) && e.status === 404) notFound();
    throw e;
  });
  const [{ terms, provinces }, locked] = await Promise.all([partyFormOptions(ctx), openingLocked(ctx, "CUSTOMER", id)]);
  return (
    <PageShell>
      <PageHeader title={`Edit ${party.name}`} />
      <PartyForm defaults={partyDefaults("CUSTOMER", party)} terms={terms} nextCode={null} provinces={provinces} openingLocked={locked} />
    </PageShell>
  );
}
