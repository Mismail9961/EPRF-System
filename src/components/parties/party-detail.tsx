import Link from "next/link";
import { notFound } from "next/navigation";
import { FileDown, Pencil, Plus, ShieldCheck, Wallet } from "lucide-react";

import { DateRangeForm } from "@/components/common/date-range-form";
import { DetailList, Panel, Stat } from "@/components/common/display";
import { LinkTabs } from "@/components/common/link-tabs";
import { StatusBadge } from "@/components/common/status-badge";
import { FbrActionButton } from "@/components/fbr/fbr-controls";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { documentLabel } from "@/lib/document-types";
import { isAppError } from "@/lib/errors";
import { FBR_REGISTRATION_LABELS } from "@/lib/fbr/constants";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { documentHref, sourceHref } from "@/lib/source-links";
import { parseDate } from "@/lib/validations/common";
import { type PartyKind, formatAddress, readAddress } from "@/lib/validations/parties";
import { checkCustomerWithFbr } from "@/server/actions/fbr";
import { documentDue, partyDocuments, partyPayments, partyStatement, partySummary } from "@/server/services/party-activity";
import { getParty } from "@/server/services/parties";
import { fiscalYearFor } from "@/server/services/settings";
import type { TenantContext } from "@/server/tenant";

import { PartyNotes } from "./party-notes";
import { PARTY_COPY } from "./party-pages";

const TABS = ["overview", "transactions", "statement", "notes"] as const;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function PartyDetailPage({
  ctx,
  kind,
  id,
  searchParams,
}: {
  ctx: TenantContext;
  kind: PartyKind;
  id: string;
  searchParams: { tab?: string; from?: string; to?: string };
}) {
  const copy = PARTY_COPY[kind];
  const party = await getParty(ctx, kind, id).catch((e: unknown) => {
    if (isAppError(e) && e.status === 404) notFound();
    throw e;
  });
  const tab = (TABS as readonly string[]).includes(searchParams.tab ?? "") ? searchParams.tab! : "overview";
  const f = formatters(ctx);
  const base = `${copy.base}/${id}`;
  const canEdit = can(ctx.permissions, copy.module, "edit");

  const billing = formatAddress(readAddress(party.billingAddress));
  const shipping = formatAddress(readAddress(party.shippingAddress));

  return (
    <PageShell>
      <PageHeader
        title={party.displayName ?? party.name}
        description={`${copy.One} ${party.code}${party.type === "BOTH" ? (kind === "CUSTOMER" ? ", also a supplier" : ", also a customer") : ""}${party.isActive ? "" : " (inactive)"}`}
        actions={
          <>
            {party.type === "BOTH" ? (
              <Button asChild variant="outline">
                <Link href={`${kind === "CUSTOMER" ? "/suppliers" : "/customers"}/${id}`}>View as {kind === "CUSTOMER" ? "supplier" : "customer"}</Link>
              </Button>
            ) : null}
            {kind === "CUSTOMER" && party.isActive && can(ctx.permissions, "sales", "create") ? (
              <Button asChild variant="outline"><Link href={`/sales/invoice/new?party=${id}`}><Plus className="size-4" aria-hidden="true" />New invoice</Link></Button>
            ) : null}
            {kind === "SUPPLIER" && party.isActive && can(ctx.permissions, "purchase", "create") ? (
              <Button asChild variant="outline"><Link href={`/purchase/bill/new?party=${id}`}><Plus className="size-4" aria-hidden="true" />New bill</Link></Button>
            ) : null}
            {party.isActive && can(ctx.permissions, "bank", "create") ? (
              <Button asChild variant="outline"><Link href={`/bank/${kind === "CUSTOMER" ? "receive-payment" : "make-payment"}/new?party=${id}`}><Wallet className="size-4" aria-hidden="true" />{kind === "CUSTOMER" ? "Receive payment" : "Make payment"}</Link></Button>
            ) : null}
            {canEdit ? <Button asChild><Link href={`${base}/edit`}><Pencil className="size-4" aria-hidden="true" />Edit</Link></Button> : null}
          </>
        }
      />
      <LinkTabs
        label={`${copy.One} sections`}
        items={TABS.map((t) => ({ href: t === "overview" ? base : `${base}?tab=${t}`, label: t.charAt(0).toUpperCase() + t.slice(1), active: tab === t }))}
      />

      {tab === "overview" ? (
        <Overview ctx={ctx} kind={kind} party={party} billing={billing} shipping={shipping} f={f} />
      ) : tab === "transactions" ? (
        <Transactions ctx={ctx} kind={kind} id={id} f={f} />
      ) : tab === "statement" ? (
        <Statement ctx={ctx} kind={kind} id={id} base={base} searchParams={searchParams} f={f} />
      ) : (
        <PartyNotes id={id} kind={kind} notes={party.notes ?? ""} canEdit={canEdit} />
      )}
    </PageShell>
  );
}

type F = ReturnType<typeof formatters>;

async function Overview({
  ctx, kind, party, billing, shipping, f,
}: {
  ctx: TenantContext; kind: PartyKind; party: Awaited<ReturnType<typeof getParty>>; billing: string; shipping: string; f: F;
}) {
  const summary = await partySummary(ctx, kind, party.id);
  const copy = PARTY_COPY[kind];
  const overLimit = party.creditLimit && party.balance.greaterThan(party.creditLimit.toString());
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label={`${copy.balance} balance`} value={f.money(party.balance)} hint="From the ledger, including the opening balance." tone={overLimit ? "danger" : "default"} />
        <Stat label="Overdue" value={f.money(summary.overdue)} tone={summary.overdue.isZero() ? "default" : "danger"} hint={`${summary.openCount} open ${kind === "CUSTOMER" ? "invoice" : "bill"}${summary.openCount === 1 ? "" : "s"}`} />
        <Stat label="Credit limit" value={party.creditLimit ? f.money(party.creditLimit) : "None"} hint={overLimit ? "Balance is over the limit." : undefined} tone={overLimit ? "danger" : "default"} />
      </div>
      <Panel
        title="Details"
        actions={kind === "CUSTOMER" && ctx.fbrEnabled && can(ctx.permissions, "customers", "edit") && party.ntn ? (
          <FbrActionButton label="Check with FBR" icon={<ShieldCheck className="size-4" aria-hidden="true" />} action={checkCustomerWithFbr} input={{ id: party.id }} />
        ) : null}
      >
        <DetailList
          columns={3}
          items={[
            { label: "Email", value: party.email ? <a className="hover:underline" href={`mailto:${party.email}`}>{party.email}</a> : "—" },
            { label: "Phone", value: party.phone ?? "—" },
            { label: "Mobile", value: party.mobile ?? "—" },
            { label: "Website", value: party.website ?? "—" },
            { label: kind === "CUSTOMER" ? "NTN / CNIC" : "NTN", value: party.ntn ?? "—" },
            { label: "STRN", value: party.strn ?? "—" },
            { label: "Payment terms", value: party.paymentTerm?.name ?? "Due on receipt" },
            { label: "Currency", value: party.currency ?? ctx.baseCurrency },
            { label: "Opening balance", value: party.openingBalanceDate ? `${f.money(party.openingBalance)} as at ${f.date(party.openingBalanceDate)}` : "None" },
            { label: "Billing address", value: billing || "—", className: "sm:col-span-2 lg:col-span-1" },
            { label: "Shipping address", value: shipping || "—", className: "sm:col-span-2 lg:col-span-2" },
            ...(kind === "CUSTOMER" && (ctx.fbrEnabled || party.fbrProvince || party.fbrRegistrationType)
              ? [
                  { label: "FBR province", value: party.fbrProvince ?? "Not set" },
                  { label: "FBR registration", value: party.fbrRegistrationType ? FBR_REGISTRATION_LABELS[party.fbrRegistrationType] : "Not set" },
                  { label: "FBR active taxpayer check", value: party.fbrStatlCheckedAt ? `${party.fbrStatlStatus ?? "Unknown"}, ${f.dateTime(party.fbrStatlCheckedAt)}` : "Not checked" },
                ]
              : []),
          ]}
        />
      </Panel>
    </>
  );
}

async function Transactions({ ctx, kind, id, f }: { ctx: TenantContext; kind: PartyKind; id: string; f: F }) {
  const [docs, payments] = await Promise.all([partyDocuments(ctx, kind, id), partyPayments(ctx, kind, id)]);
  const paymentBase = kind === "CUSTOMER" ? "/bank/receive-payment" : "/bank/make-payment";
  return (
    <>
      <Panel title="Documents" bodyClassName="p-0">
        {docs.length === 0 ? (
          <p className="text-muted-foreground px-5 py-8 text-center text-sm">No documents yet.</p>
        ) : (
          <div className="relative overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead><TableHead>Type</TableHead><TableHead>Number</TableHead><TableHead>Status</TableHead>
                  <TableHead className="text-right">Total</TableHead><TableHead className="text-right">Due</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {docs.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>{f.date(d.date)}</TableCell>
                    <TableCell>{d.reference === "Opening balance" ? "Opening balance" : documentLabel(d.type)}</TableCell>
                    <TableCell><Link className="font-medium hover:underline" href={documentHref(d.type, d.id)}>{d.number}</Link></TableCell>
                    <TableCell><StatusBadge status={d.status} /></TableCell>
                    <TableCell className="tabular text-right">{f.amount(d.total)}</TableCell>
                    <TableCell className="tabular text-right">{d.status === "VOID" || d.status === "DRAFT" ? "—" : f.amount(documentDue(d))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
      <Panel title={kind === "CUSTOMER" ? "Payments received" : "Payments made"} bodyClassName="p-0">
        {payments.length === 0 ? (
          <p className="text-muted-foreground px-5 py-8 text-center text-sm">No payments yet.</p>
        ) : (
          <div className="relative overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Date</TableHead><TableHead>Number</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Unapplied</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{f.date(p.date)}</TableCell>
                    <TableCell><Link className="font-medium hover:underline" href={`${paymentBase}/${p.id}`}>{p.number}</Link></TableCell>
                    <TableCell><StatusBadge status={p.status} /></TableCell>
                    <TableCell className="tabular text-right">{f.amount(p.amount)}</TableCell>
                    <TableCell className="tabular text-right">{f.amount(p.unapplied)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
    </>
  );
}

async function Statement({
  ctx, kind, id, base, searchParams, f,
}: {
  ctx: TenantContext; kind: PartyKind; id: string; base: string; searchParams: { from?: string; to?: string }; f: F;
}) {
  const fy = await fiscalYearFor(ctx);
  const from = ISO.test(searchParams.from ?? "") ? searchParams.from! : fy.startDate.toISOString().slice(0, 10);
  const to = ISO.test(searchParams.to ?? "") ? searchParams.to! : new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  const st = await partyStatement(ctx, kind, id, { from: parseDate(from), to: parseDate(to) });
  const incLabel = kind === "CUSTOMER" ? "Invoiced" : "Billed";
  const decLabel = kind === "CUSTOMER" ? "Received" : "Paid";

  return (
    <Panel
      title={`Statement of account, ${f.date(from)} to ${f.date(to)}`}
      actions={
        <div className="flex flex-wrap items-end gap-2">
          <DateRangeForm action={base} from={from} to={to} hidden={{ tab: "statement" }} />
          <Button asChild variant="outline">
            <a href={`/api/pdf/statement/${id}?from=${from}&to=${to}`} target="_blank" rel="noopener noreferrer"><FileDown className="size-4" aria-hidden="true" />PDF</a>
          </Button>
        </div>
      }
      bodyClassName="p-0"
    >
      <div className="grid grid-cols-1 gap-4 border-b p-5 sm:grid-cols-4">
        <Stat label="Brought forward" value={f.money(st.opening)} />
        <Stat label={incLabel} value={f.money(st.charges)} />
        <Stat label={decLabel} value={f.money(st.settlements)} />
        <Stat label="Balance due" value={f.money(st.closing)} />
      </div>
      <div className="relative overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead><TableHead>Reference</TableHead><TableHead>Details</TableHead>
              <TableHead className="text-right">{incLabel}</TableHead><TableHead className="text-right">{decLabel}</TableHead><TableHead className="text-right">Balance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow className="bg-muted/40">
              <TableCell>{f.date(from)}</TableCell><TableCell colSpan={4} className="text-muted-foreground">Balance brought forward</TableCell>
              <TableCell className="tabular text-right">{f.signed(st.opening)}</TableCell>
            </TableRow>
            {st.rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap">{f.date(r.date)}</TableCell>
                <TableCell><Link className="font-medium hover:underline" href={sourceHref(r.entry, { type: kind })}>{r.reference}</Link></TableCell>
                <TableCell className="text-muted-foreground max-w-xs truncate">{r.description || "—"}</TableCell>
                <TableCell className="tabular text-right">{r.increase.isZero() ? "" : f.amount(r.increase)}</TableCell>
                <TableCell className="tabular text-right">{r.decrease.isZero() ? "" : f.amount(r.decrease)}</TableCell>
                <TableCell className="tabular text-right">{f.signed(r.running)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={5}>Balance due at {f.date(to)}</TableCell>
              <TableCell className="tabular text-right">{f.signed(st.closing)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </Panel>
  );
}
