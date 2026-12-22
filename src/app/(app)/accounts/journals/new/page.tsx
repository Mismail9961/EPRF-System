import type { Metadata } from "next";

import { JournalForm } from "@/components/accounts/journal-form";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { accountOptions } from "@/server/services/accounts";
import { partyOptions } from "@/server/services/party-options";
import { requirePagePermission } from "@/server/tenant";
import { TYPE_LABELS } from "@/components/accounts/labels";

export const metadata: Metadata = { title: "New journal" };

export default async function NewJournalPage() {
  const ctx = await requirePagePermission("accounts", "create");
  const [accounts, parties] = await Promise.all([accountOptions(ctx), partyOptions(ctx)]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());

  return (
    <PageShell>
      <PageHeader title="New journal entry" description="For adjustments, accruals, depreciation and corrections that no document covers." />
      <JournalForm
        today={today}
        parties={parties}
        accounts={accounts.map((a) => ({ value: a.id, label: `${a.code} ${a.name}`, group: TYPE_LABELS[a.type] }))}
      />
    </PageShell>
  );
}
