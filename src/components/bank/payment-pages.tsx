import Link from "next/link";
import { notFound } from "next/navigation";
import { Ban, Landmark, Plus } from "lucide-react";

import { ApplyUnappliedDialog } from "@/components/bank/apply-unapplied-dialog";
import { PaymentForm } from "@/components/bank/payment-form";
import { ConfirmAction } from "@/components/common/confirm-action";
import { DetailList, Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { type DataColumn, DataTable } from "@/components/data-table/data-table";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DOC_TYPES } from "@/lib/documents/config";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { D } from "@/lib/money";
import { can } from "@/lib/permissions";
import { documentHref } from "@/lib/source-links";
import { METHOD_LABELS } from "@/lib/validations/bank";
import { toIsoDate } from "@/lib/validations/common";
import { voidPayment } from "@/server/actions/bank";
import { bankAccountOptions } from "@/server/services/bank/accounts";
import { PAYMENT_SORTS, getPayment, listPayments, paymentFormOptions, unappliedTargets } from "@/server/services/bank/payments";
import { requirePagePermission } from "@/server/tenant";

type Direction = "RECEIVE" | "PAY";
const COPY = {
  RECEIVE: { title: "Receive payment", base: "/bank/receive-payment", party: "Received from", verb: "Received", blurb: "Money in from customers, allocated to their invoices. Tax they withheld is recorded as WHT receivable." },
  PAY: { title: "Make payment", base: "/bank/make-payment", party: "Paid to", verb: "Paid", blurb: "Money out to suppliers, allocated to their bills. Tax you withhold is recorded as WHT payable." },
} as const;

const columns: DataColumn[] = [
  { key: "date", header: "Date", sortKey: "date", mobile: "subtitle" },
  { key: "number", header: "Number", sortKey: "number", mobile: "title" },
  { key: "party", header: "Party", mobile: "field" },
  { key: "account", header: "Account", mobile: "hidden" },
  { key: "method", header: "Method", mobile: "hidden" },
  { key: "status", header: "Status", mobile: "field" },
  { key: "unapplied", header: "Unapplied", align: "right", mobile: "hidden" },
  { key: "amount", header: "Amount", sortKey: "amount", align: "right", mobile: "field" },
];

export async function PaymentListPage({ direction, searchParams }: { direction: Direction; searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("bank", "view");
  const copy = COPY[direction];
  const p = parseListParams(await searchParams, { sorts: PAYMENT_SORTS, defaultSort: "date", extra: ["account"] });
  const [{ rows, total }, banks] = await Promise.all([listPayments(ctx, direction, p), bankAccountOptions(ctx)]);
  const f = formatters(ctx);
  const canCreate = can(ctx.permissions, "bank", "create");
  return (
    <PageShell>
      <PageHeader
        title={copy.title}
        description={copy.blurb}
        actions={canCreate ? <Button asChild><Link href={`${copy.base}/new`}><Plus className="size-4" aria-hidden="true" />{copy.title}</Link></Button> : null}
      />
      <DataTable
        columns={columns}
        total={total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        dir={p.dir}
        searchPlaceholder="Search number, reference or party"
        exportEntity={direction === "RECEIVE" ? "payments-received" : "payments-made"}
        filters={[
          { kind: "select", param: "status", label: "Status", options: [{ value: "POSTED", label: "Posted" }, { value: "unapplied", label: "With unapplied" }, { value: "VOID", label: "Void" }] },
          { kind: "select", param: "account", label: "Account", options: banks.map((b) => ({ value: b.value, label: b.label })) },
          { kind: "dateRange" },
        ]}
        rows={rows.map((r) => ({
          id: r.id,
          href: `${copy.base}/${r.id}`,
          cells: {
            date: f.date(r.date),
            number: <span className="font-medium">{r.number}</span>,
            party: r.party.name,
            account: r.bankAccount.name,
            method: METHOD_LABELS[r.method],
            status: <StatusBadge status={r.status} label={r.status === "VOID" ? "Void" : "Posted"} />,
            unapplied: D(r.unapplied).isZero() ? <span className="text-muted-foreground">—</span> : <span className="tabular">{f.amount(r.unapplied)}</span>,
            amount: <span className="tabular">{f.money(r.amount, r.currency)}</span>,
          },
        }))}
        empty={<span>No payments yet.{canCreate ? <> <Link className="underline" href={`${copy.base}/new`}>Record the first one</Link></> : null}</span>}
      />
    </PageShell>
  );
}

export async function NewPaymentPage({ direction, searchParams }: { direction: Direction; searchParams: Promise<SearchParams> }) {
  const ctx = await requirePagePermission("bank", "create");
  const sp = await searchParams;
  const pick = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const [options, banks] = await Promise.all([paymentFormOptions(ctx, direction), bankAccountOptions(ctx)]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  const copy = COPY[direction];
  return (
    <PageShell>
      <PageHeader title={copy.title} description="Posting writes the journal and settles the documents straight away. A mistake is voided, which reverses both." />
      {banks.length === 0 ? (
        <EmptyState icon={Landmark} title="No bank or cash account" description="Payments go through a bank or cash account. Add one first." action={<Button asChild><Link href="/bank/accounts">Bank and cash accounts</Link></Button>} />
      ) : (
        <PaymentForm
          direction={direction}
          today={today}
          defaults={{ partyId: pick("party"), documentId: pick("document") }}
          options={{
            parties: options.parties,
            banks,
            withholding: options.withholding,
            documents: options.documents.map((d) => ({ id: d.id, partyId: d.partyId, type: d.type, number: d.number, date: toIsoDate(d.date), dueDate: d.dueDate ? toIsoDate(d.dueDate) : null, currency: d.currency, open: d.open.toFixed(4) })),
            baseCurrency: ctx.baseCurrency,
            decimals: ctx.decimalPlaces,
            dateFormat: ctx.dateFormat,
          }}
        />
      )}
    </PageShell>
  );
}

export async function PaymentDetailPage({ direction, params }: { direction: Direction; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("bank", "view");
  const p = await getPayment(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  if (p.direction !== direction) notFound();
  const copy = COPY[direction];
  const f = formatters(ctx);
  const money = (v: Parameters<typeof f.money>[0]) => f.money(v, p.currency);
  const canSeeLedger = can(ctx.permissions, "accounts", "view");
  const unapplied = D(p.unapplied);
  const canApply = p.status === "POSTED" && unapplied.greaterThan(0) && p.currency === ctx.baseCurrency && can(ctx.permissions, "bank", "edit");
  const targets = canApply ? await unappliedTargets(ctx, p) : [];
  const partyHref = p.party.type === "SUPPLIER" ? `/suppliers/${p.party.id}` : `/customers/${p.party.id}`;

  return (
    <PageShell>
      <PageHeader
        title={p.number}
        description={`${copy.verb} ${direction === "RECEIVE" ? "from" : "to"} ${p.party.name} on ${f.date(p.date)}`}
        actions={
          <>
            {canApply && targets.length > 0 ? (
              <ApplyUnappliedDialog paymentId={p.id} unapplied={unapplied.toFixed(4)} currency={p.currency} decimals={ctx.decimalPlaces} targets={targets.map((t) => ({ id: t.id, number: t.number, date: toIsoDate(t.date), open: t.open.toFixed(4) }))} />
            ) : null}
            {p.status === "POSTED" && can(ctx.permissions, "bank", "delete") ? (
              <ConfirmAction
                label="Void"
                title={`Void ${p.number}?`}
                description="A reversing journal entry cancels it, and the invoices or bills it settled are open again. A cheque on it is cancelled."
                confirmLabel="Void payment"
                action={voidPayment}
                input={{ id: p.id }}
                requireReason
                successMessage="Payment voided."
                destructive
                icon={<Ban className="size-4" />}
              />
            ) : null}
          </>
        }
      />
      <div className="flex items-center gap-2">
        <StatusBadge status={p.status} label={p.status === "VOID" ? "Void" : "Posted"} />
        {unapplied.greaterThan(0) ? <StatusBadge status="UNAPPLIED" label={`${f.amount(unapplied)} unapplied`} /> : null}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label={direction === "RECEIVE" ? "Received" : "Paid"} value={money(p.amount)} hint={p.bankAccount.name} />
        <Stat label="Tax withheld" value={money(p.withholdingTaxAmount)} />
        <Stat label="Unapplied" value={money(p.unapplied)} />
      </div>
      <Panel title="Details">
        <DetailList
          columns={3}
          items={[
            { label: copy.party, value: <Link className="hover:underline" href={partyHref}>{p.party.name}</Link> },
            { label: "Account", value: <Link className="hover:underline" href={`/bank/accounts/${p.bankAccount.id}`}>{p.bankAccount.name}</Link> },
            { label: "Method", value: METHOD_LABELS[p.method] },
            { label: "Reference", value: p.reference ?? "—" },
            { label: "Currency", value: p.currency === ctx.baseCurrency ? p.currency : `${p.currency} at ${D(p.exchangeRate).toString()}` },
            { label: "Cheque", value: p.cheques.length ? p.cheques.map((c) => <Link key={c.id} className="hover:underline" href={`/bank/cheques?q=${encodeURIComponent(c.chequeNumber)}`}>{c.chequeNumber} <StatusBadge status={c.status} /></Link>) : "—" },
            {
              label: "Journal",
              value: p.journalEntry ? (
                <span className="space-x-2">
                  {canSeeLedger ? <Link className="hover:underline" href={`/accounts/journals/${p.journalEntry.id}`}>{p.journalEntry.entryNo}</Link> : p.journalEntry.entryNo}
                  {p.journalEntry.reversedBy ? <span className="text-muted-foreground">reversed by {p.journalEntry.reversedBy.entryNo}</span> : null}
                </span>
              ) : "—",
            },
            { label: "Notes", value: p.notes ?? "—" },
          ]}
        />
      </Panel>
      <Panel title="Allocation" bodyClassName="p-0">
        {p.allocations.length === 0 ? (
          <p className="text-muted-foreground px-5 py-6 text-sm">{p.status === "VOID" ? "Released when the payment was voided." : "Not allocated to any document."}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Document</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Allocated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.allocations.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <Link className="font-medium hover:underline" href={documentHref(a.document.type, a.document.id)}>{a.document.number}</Link>
                    <span className="text-muted-foreground block text-xs">{DOC_TYPES[a.document.type]?.one ?? a.document.type}</span>
                  </TableCell>
                  <TableCell>{f.date(a.document.date)}</TableCell>
                  <TableCell className="tabular text-right">{f.amount(a.document.total)}</TableCell>
                  <TableCell className="tabular text-right font-medium">{f.amount(a.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </PageShell>
  );
}
