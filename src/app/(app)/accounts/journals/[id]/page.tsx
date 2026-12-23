import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ReverseJournalDialog } from "@/components/accounts/reverse-journal";
import { DetailList, Panel } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { sum } from "@/lib/money";
import { can } from "@/lib/permissions";
import { SOURCE_LABELS, sourceHref } from "@/lib/source-links";
import { getJournal } from "@/server/services/journals";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Journal entry" };

export default async function JournalPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePagePermission("accounts", "view");
  const { id } = await params;
  const entry = await getJournal(ctx, id).catch((e: unknown) => {
    if (isAppError(e) && e.status === 404) notFound();
    throw e;
  });
  const f = formatters(ctx);
  const reversible =
    can(ctx.permissions, "accounts", "delete") &&
    !entry.isReversal &&
    !entry.reversedBy &&
    (entry.source === "MANUAL" || entry.source === "OPENING_BALANCE");
  const fromDocument = entry.sourceType && entry.sourceId && entry.source !== "MANUAL";
  const firstParty = entry.lines.find((l) => l.party)?.party ?? null;

  return (
    <PageShell>
      <PageHeader
        title={`Journal ${entry.entryNo}`}
        description={entry.memo ?? undefined}
        actions={
          <>
            {fromDocument ? (
              <Button asChild variant="outline"><Link href={sourceHref(entry, firstParty)}>Open source</Link></Button>
            ) : null}
            {reversible ? (
              <ReverseJournalDialog id={entry.id} entryNo={entry.entryNo} date={entry.date.toISOString().slice(0, 10)} />
            ) : null}
          </>
        }
      />
      <Panel>
        <DetailList
          columns={4}
          items={[
            { label: "Date", value: f.date(entry.date) },
            { label: "Source", value: SOURCE_LABELS[entry.source] ?? entry.source },
            { label: "Posted by", value: `${entry.postedBy?.name ?? "System"}, ${f.dateTime(entry.createdAt)}` },
            {
              label: "Status",
              value: entry.reversedBy ? (
                <span className="inline-flex items-center gap-2"><StatusBadge status="VOID" label="Reversed" /> by <Link className="underline" href={`/accounts/journals/${entry.reversedBy.id}`}>{entry.reversedBy.entryNo}</Link></span>
              ) : entry.reverses ? (
                <span>Reverses <Link className="underline" href={`/accounts/journals/${entry.reverses.id}`}>{entry.reverses.entryNo}</Link></span>
              ) : (
                <StatusBadge status="POSTED" />
              ),
            },
          ]}
        />
      </Panel>
      <Panel title="Lines" bodyClassName="p-0">
        <div className="relative overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="hidden md:table-cell">Customer / supplier</TableHead>
                <TableHead className="text-right">Debit</TableHead>
                <TableHead className="text-right">Credit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entry.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell><Link href={`/accounts/${l.ledgerAccount.id}`} className="hover:underline">{l.ledgerAccount.code} {l.ledgerAccount.name}</Link></TableCell>
                  <TableCell className="text-muted-foreground">{l.description ?? "—"}</TableCell>
                  <TableCell className="hidden md:table-cell">
                    {l.party ? <Link className="hover:underline" href={l.party.type === "SUPPLIER" ? `/suppliers/${l.party.id}` : `/customers/${l.party.id}`}>{l.party.name}</Link> : "—"}
                  </TableCell>
                  <TableCell className="tabular text-right">{l.debit.isZero() ? "" : f.amount(l.debit)}</TableCell>
                  <TableCell className="tabular text-right">{l.credit.isZero() ? "" : f.amount(l.credit)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3}>Total</TableCell>
                <TableCell className="tabular text-right">{f.amount(sum(entry.lines.map((l) => l.debit)))}</TableCell>
                <TableCell className="tabular text-right">{f.amount(sum(entry.lines.map((l) => l.credit)))}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      </Panel>
    </PageShell>
  );
}
