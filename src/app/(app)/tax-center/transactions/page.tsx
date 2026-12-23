import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DateRangeForm } from "@/components/common/date-range-form";
import { Panel } from "@/components/common/display";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { SOURCE_LABELS, sourceHref } from "@/lib/source-links";
import { parseDate } from "@/lib/validations/common";
import { taxTransactions } from "@/server/services/tax";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Tax transactions" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export default async function TaxTransactionsPage({ searchParams }: { searchParams: Promise<{ rate?: string; from?: string; to?: string }> }) {
  const ctx = await requirePagePermission("tax", "view");
  const sp = await searchParams;
  if (!sp.rate || !ISO.test(sp.from ?? "") || !ISO.test(sp.to ?? "")) notFound();
  const { rate, lines } = await taxTransactions(ctx, sp.rate, parseDate(sp.from!), parseDate(sp.to!)).catch((e: unknown) => {
    if (isAppError(e) && e.status === 404) notFound();
    throw e;
  });
  const f = formatters(ctx);
  const dr = lines.reduce((a, l) => a.plus(D(l.debit)), D(0));
  const cr = lines.reduce((a, l) => a.plus(D(l.credit)), D(0));

  return (
    <PageShell>
      <PageHeader title={rate.name} description={`Ledger lines tagged with this rate, ${f.date(parseDate(sp.from!))} to ${f.date(parseDate(sp.to!))}.`} />
      <DateRangeForm action="/tax-center/transactions" from={sp.from!} to={sp.to!} hidden={{ rate: rate.id }} />
      <Panel bodyClassName="p-0">
        <div className="relative overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead><TableHead>Entry</TableHead><TableHead>Source</TableHead><TableHead>Party</TableHead><TableHead>Account</TableHead>
                <TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Credit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-muted-foreground py-6 text-center">No tax was posted at this rate in these dates.</TableCell></TableRow>
              ) : (
                lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-nowrap">{f.date(l.date)}</TableCell>
                    <TableCell><Link className="font-mono text-xs hover:underline" href={`/accounts/journals/${l.journalEntry.id}`}>{l.journalEntry.entryNo}</Link></TableCell>
                    <TableCell>
                      <Link className="hover:underline" href={sourceHref({ id: l.journalEntry.id, sourceType: l.journalEntry.sourceType, sourceId: l.journalEntry.sourceId }, l.party)}>
                        {SOURCE_LABELS[l.journalEntry.source] ?? l.journalEntry.source}
                      </Link>
                      {l.journalEntry.memo ? <span className="text-muted-foreground block max-w-64 truncate text-xs">{l.journalEntry.memo}</span> : null}
                    </TableCell>
                    <TableCell>{l.party?.name ?? "—"}</TableCell>
                    <TableCell>{l.ledgerAccount.code} {l.ledgerAccount.name}</TableCell>
                    <TableCell className="tabular text-right">{D(l.debit).isZero() ? "" : f.amount(l.debit)}</TableCell>
                    <TableCell className="tabular text-right">{D(l.credit).isZero() ? "" : f.amount(l.credit)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
            <TableFooter>
              <TableRow><TableCell colSpan={5}>Total</TableCell><TableCell className="tabular text-right">{f.amount(dr)}</TableCell><TableCell className="tabular text-right">{f.amount(cr)}</TableCell></TableRow>
            </TableFooter>
          </Table>
        </div>
      </Panel>
    </PageShell>
  );
}
