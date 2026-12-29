import Link from "next/link";
import { notFound } from "next/navigation";
import { Wallet } from "lucide-react";

import { DetailList, Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { ApplyCreditDialog } from "@/components/documents/apply-credit-dialog";
import { DocumentActions, type DocumentActionHandlers } from "@/components/documents/document-actions";
import { DocumentFbrPanel } from "@/components/fbr/document-fbr-panel";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { daysOverdue } from "@/lib/aging";
import { type DocTypeConfig, configFor, docBasePath, statusLabel } from "@/lib/documents/config";
import { isAppError } from "@/lib/errors";
import { formatters } from "@/lib/format";
import { D, amountInWords } from "@/lib/money";
import { can } from "@/lib/permissions";
import { documentHref } from "@/lib/source-links";
import { formatAddress, readAddress } from "@/lib/validations/parties";
import { applicableInvoices, creditAvailable } from "@/server/services/documents/apply";
import { openAmount as openAmountOf } from "@/server/services/documents/links";
import { documentActivity, getDocument } from "@/server/services/documents/queries";
import { getOrganization } from "@/server/services/settings";
import type { TenantContext } from "@/server/tenant";

import { RemoveApplication } from "./remove-application";

export async function DocumentDetailPage({
  ctx,
  cfg,
  id,
  handlers,
  applyAction,
  removeApplicationAction,
}: {
  ctx: TenantContext;
  cfg: DocTypeConfig;
  id: string;
  handlers: DocumentActionHandlers;
  applyAction: Parameters<typeof ApplyCreditDialog>[0]["action"];
  removeApplicationAction: Parameters<typeof RemoveApplication>[0]["action"];
}) {
  const doc = await getDocument(ctx, id).catch((e: unknown) => {
    if (isAppError(e) && e.status === 404) notFound();
    throw e;
  });
  if (doc.type !== cfg.type) notFound();
  const f = formatters(ctx);
  const perm = cfg.direction === "SALES" ? "sales" : "purchase";
  const perms = { edit: can(ctx.permissions, perm, "edit"), create: can(ctx.permissions, perm, "create"), approve: can(ctx.permissions, perm, "approve"), delete: can(ctx.permissions, perm, "delete") };
  const money = (v: { toString(): string }) => f.money(v, doc.currency);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  const live = !["DRAFT", "VOID", "CANCELLED"].includes(doc.status);
  const late = cfg.receivable && ["APPROVED", "SENT", "PARTIAL"].includes(doc.status) ? daysOverdue(doc.dueDate, new Date(today)) : 0;

  // Open items are settled from the bank: invoices are received, bills paid; credit notes are refunded the other way.
  const open = ["APPROVED", "SENT", "PARTIAL"].includes(doc.status) && openAmountOf(doc).greaterThan(0);
  const inbound = cfg.direction === "SALES" ? cfg.receivable : cfg.credit;
  const settleHref = open && (cfg.receivable || cfg.credit) && can(ctx.permissions, "bank", "create") ? `/bank/${inbound ? "receive-payment" : "make-payment"}/new?document=${doc.id}` : null;
  const settleLabel = cfg.credit ? (inbound ? "Receive refund" : "Refund") : inbound ? "Receive payment" : "Make payment";
  const canApply = (cfg.credit || cfg.type === "ADVANCE_INVOICE" || cfg.type === "ADVANCE_BILL") && live && perms.edit;
  const [activity, credit, invoices] = await Promise.all([
    documentActivity(ctx, doc.id),
    canApply ? creditAvailable(ctx, doc.id) : Promise.resolve(null),
    canApply ? applicableInvoices(ctx, doc.id) : Promise.resolve([]),
  ]);

  const org = await getOrganization(ctx);
  const emailDefaults = {
    to: doc.party.email ?? "",
    subject: `${cfg.one} ${doc.number} from ${org.legalName || org.name}`,
    message: `Dear ${doc.party.name},\n\nPlease find ${cfg.one.toLowerCase()} ${doc.number}${cfg.priced ? ` for ${money(doc.total)}` : ""} attached.${doc.dueDate && cfg.receivable ? ` Payment is due by ${f.date(doc.dueDate)}.` : ""}\n\nThank you,\n${org.legalName || org.name}`,
  };
  const breakdown = new Map<string, { name: string; amount: ReturnType<typeof D> }>();
  for (const l of doc.lines) {
    if (!l.taxRate || D(l.taxAmount).isZero()) continue;
    const hit = breakdown.get(l.taxRate.id);
    breakdown.set(l.taxRate.id, { name: l.taxRate.name, amount: (hit?.amount ?? D(0)).plus(D(l.taxAmount)) });
  }
  const showDiscount = doc.lines.some((l) => !D(l.discountAmount).isZero());
  const showDelivered = cfg.targets.DELIVERY_NOTE || cfg.type === "DELIVERY_NOTE";

  return (
    <PageShell>
      <PageHeader
        title={doc.number}
        description={`${cfg.one} for ${doc.party.name}`}
        actions={
          <>
            {canApply && credit && credit.available.greaterThan(0) && invoices.length > 0 ? (
              <ApplyCreditDialog
                sourceId={doc.id}
                number={doc.number}
                available={credit.available.toFixed(2)}
                today={today}
                decimals={ctx.decimalPlaces}
                action={applyAction}
                noun={cfg.direction === "SALES" ? "invoice" : "bill"}
                invoices={invoices.map((i) => ({ id: i.id, number: i.number, date: f.date(i.date), due: i.dueDate ? f.date(i.dueDate) : "—", open: i.open.toFixed(2) }))}
              />
            ) : null}
            {settleHref ? <Button asChild variant="outline"><Link href={settleHref}><Wallet className="size-4" aria-hidden="true" />{settleLabel}</Link></Button> : null}
            <DocumentActions doc={{ id: doc.id, type: doc.type, number: doc.number, status: doc.status }} can={perms} handlers={handlers} emailDefaults={emailDefaults} />
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={doc.status} label={statusLabel(cfg, doc.status)} />
        {late > 0 ? <StatusBadge status="OVERDUE" label={`${late} days overdue`} /> : null}
        {doc.sentAt && cfg.posts ? <StatusBadge status="SENT" label={`Emailed ${f.date(doc.sentAt)}`} /> : null}
        {doc.fbrInvoiceNumber ? <StatusBadge status="ACCEPTED" label={`FBR ${doc.fbrInvoiceNumber}`} /> : doc.fbrStatus && doc.fbrStatus !== "ACCEPTED" ? <StatusBadge status={doc.fbrStatus} label={doc.fbrStatus === "REJECTED" ? "Refused by FBR" : "Not yet with FBR"} /> : null}
        {doc.status === "VOID" || doc.status === "CANCELLED" ? <span className="text-muted-foreground text-sm">{doc.voidReason}</span> : null}
      </div>

      {cfg.priced ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Stat label="Total" value={money(doc.total)} hint={doc.currency !== ctx.baseCurrency ? `${f.money(D(doc.total).times(D(doc.exchangeRate)))} at ${D(doc.exchangeRate).toString()}` : undefined} />
          {cfg.receivable || cfg.credit ? (
            <Stat label={cfg.credit ? "Unused credit" : "Balance due"} value={live ? money(doc.open) : "—"} tone={late > 0 ? "danger" : "default"} hint={!D(doc.amountPaid).isZero() || !D(doc.amountCredited).isZero() ? `${money(D(doc.amountPaid).plus(D(doc.amountCredited)))} settled` : undefined} />
          ) : (
            <Stat label="Tax" value={money(doc.taxTotal)} />
          )}
          <Stat label={doc.dueDate ? (cfg.type === "SALE_ORDER" ? "Expected" : "Due") : doc.validUntil ? "Valid until" : "Date"} value={f.date(doc.dueDate ?? doc.validUntil ?? doc.date)} />
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel title="Details">
          <DetailList
            items={[
              { label: cfg.direction === "SALES" ? "Customer" : "Supplier", value: <Link className="hover:underline" href={`/${cfg.direction === "SALES" ? "customers" : "suppliers"}/${doc.party.id}`}>{doc.party.name}</Link> },
              { label: "Date", value: f.date(doc.date) },
              { label: "Billing address", value: formatAddress(readAddress(doc.party.billingAddress)) || "—" },
              { label: "Reference", value: doc.reference ?? "—" },
              ...(doc.periodFrom && doc.periodTo ? [{ label: "Period", value: `${f.date(doc.periodFrom)} to ${f.date(doc.periodTo)}` }] : []),
              ...(doc.warehouse ? [{ label: "Warehouse", value: doc.warehouse.name }] : []),
              ...(doc.currency !== ctx.baseCurrency ? [{ label: "Currency", value: `${doc.currency} at ${D(doc.exchangeRate).toString()}` }] : []),
              { label: "Created by", value: doc.createdBy?.name ?? "—" },
              ...(doc.approvedBy ? [{ label: "Approved", value: `${doc.approvedBy.name}, ${f.dateTime(doc.approvedAt)}` }] : []),
              ...(doc.journalEntry ? [{ label: "Journal entry", value: <Link className="hover:underline" href={`/accounts/journals/${doc.journalEntry.id}`}>{doc.journalEntry.entryNo}</Link> }] : []),
            ]}
          />
        </Panel>
        <Panel title="Related">
          {doc.linksTo.length + doc.linksFrom.length + doc.advancesGiven.length + doc.advancesApplied.length + doc.allocations.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nothing yet. Documents converted from this one, credits and payments show here.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {doc.linksTo.map((l) => (
                <li key={l.id}>From <Link className="font-medium hover:underline" href={documentHref(l.fromDocument.type, l.fromDocument.id)}>{configFor(l.fromDocument.type).one} {l.fromDocument.number}</Link></li>
              ))}
              {doc.linksFrom.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-2">
                  <Link className="font-medium hover:underline" href={documentHref(l.toDocument.type, l.toDocument.id)}>{configFor(l.toDocument.type).one} {l.toDocument.number}</Link>
                  <StatusBadge status={l.toDocument.status} label={statusLabel(configFor(l.toDocument.type), l.toDocument.status)} />
                </li>
              ))}
              {doc.advancesGiven.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2">
                  Applied {money(a.amount)} to <Link className="font-medium hover:underline" href={documentHref(a.appliedToDocument.type, a.appliedToDocument.id)}>{a.appliedToDocument.number}</Link>
                  {perms.edit ? <RemoveApplication id={a.id} label={`${doc.number} from ${a.appliedToDocument.number}`} action={removeApplicationAction} /> : null}
                </li>
              ))}
              {doc.advancesApplied.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2">
                  {money(a.amount)} credited from <Link className="font-medium hover:underline" href={documentHref(a.advanceDocument.type, a.advanceDocument.id)}>{configFor(a.advanceDocument.type).one} {a.advanceDocument.number}</Link>
                  {perms.edit ? <RemoveApplication id={a.id} label={`${a.advanceDocument.number} from ${doc.number}`} action={removeApplicationAction} /> : null}
                </li>
              ))}
              {doc.allocations.map((a) => (
                <li key={a.id}>Payment <Link className="hover:underline" href={`/bank/${a.payment.direction === "RECEIVE" ? "receive-payment" : "make-payment"}/${a.payment.id}`}>{a.payment.number}</Link>, {f.date(a.payment.date)}: {money(a.amount)}</li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {cfg.direction === "SALES" ? <DocumentFbrPanel ctx={ctx} doc={doc} defaultScenario={org.fbrDefaultScenarioId} /> : null}

      <Panel title={cfg.priced ? "Items" : "Goods"} bodyClassName="p-0">
        <div className="relative overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                {showDelivered && live ? <TableHead className="text-right">Delivered</TableHead> : null}
                {cfg.completesOn === "qtyInvoiced" && live ? <TableHead className="text-right">{cfg.type === "QUOTATION" ? "Converted" : "Invoiced"}</TableHead> : null}
                {cfg.priced ? <TableHead className="text-right">Rate</TableHead> : null}
                {showDiscount ? <TableHead className="text-right">Discount</TableHead> : null}
                {cfg.tax ? <TableHead>Tax</TableHead> : null}
                {cfg.priced ? <TableHead className="text-right">Amount</TableHead> : null}
                {!cfg.priced && cfg.stock && live ? <TableHead className="text-right">Unit cost</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {doc.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="text-muted-foreground">{l.lineNo}</TableCell>
                  <TableCell className="whitespace-pre-line">
                    {l.item ? <Link className="font-medium hover:underline" href={`/items/${l.item.id}`}>{l.description.split("\n")[0]}</Link> : <span className="font-medium">{l.description.split("\n")[0]}</span>}
                    {l.description.includes("\n") ? <span className="text-muted-foreground block text-xs">{l.description.split("\n").slice(1).join("\n")}</span> : null}
                  </TableCell>
                  <TableCell className="tabular text-right whitespace-nowrap">{f.qty(l.quantity)} {l.unit?.symbol ?? ""}</TableCell>
                  {showDelivered && live ? <TableCell className="tabular text-right">{f.qty(l.qtyDelivered)}</TableCell> : null}
                  {cfg.completesOn === "qtyInvoiced" && live ? <TableCell className="tabular text-right">{f.qty(l.qtyInvoiced)}</TableCell> : null}
                  {cfg.priced ? <TableCell className="tabular text-right">{f.amount(l.rate)}</TableCell> : null}
                  {showDiscount ? <TableCell className="tabular text-right">{D(l.discountAmount).isZero() ? "" : l.discountType === "PERCENT" ? `${D(l.discountValue).toString()}%` : f.amount(l.discountAmount)}</TableCell> : null}
                  {cfg.tax ? <TableCell>{l.taxRate?.name ?? "—"}</TableCell> : null}
                  {cfg.priced ? <TableCell className="tabular text-right">{f.amount(D(l.lineTotal).minus(D(l.taxAmount)))}</TableCell> : null}
                  {!cfg.priced && cfg.stock && live ? <TableCell className="tabular text-right">{f.amount(l.unitCost)}</TableCell> : null}
                </TableRow>
              ))}
            </TableBody>
            {cfg.priced ? (
              <TableFooter>
                <TableRow><TableCell colSpan={99} className="p-0">
                  <dl className="ml-auto w-full max-w-sm space-y-1.5 px-4 py-3 text-sm font-normal">
                    <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="tabular">{money(doc.subtotal)}</dd></div>
                    {!D(doc.discountTotal).isZero() ? <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd className="tabular">-{money(doc.discountTotal)}</dd></div> : null}
                    {[...breakdown.values()].map((t) => <div key={t.name} className="flex justify-between"><dt className="text-muted-foreground">{t.name}</dt><dd className="tabular">{money(t.amount)}</dd></div>)}
                    <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular">{money(doc.total)}</dd></div>
                  </dl>
                  <p className="text-muted-foreground ml-auto w-full max-w-sm px-4 pb-3 text-xs font-normal">{amountInWords(doc.total.toString(), doc.currency)}</p>
                </TableCell></TableRow>
              </TableFooter>
            ) : null}
          </Table>
        </div>
      </Panel>

      {doc.notes || doc.terms || doc.internalNotes ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {doc.notes ? <Panel title={cfg.direction === "SALES" ? "Note to customer" : "Note to supplier"}><p className="text-sm whitespace-pre-line">{doc.notes}</p></Panel> : null}
          {doc.terms ? <Panel title="Terms"><p className="text-sm whitespace-pre-line">{doc.terms}</p></Panel> : null}
          {doc.internalNotes ? <Panel title="Internal note"><p className="text-sm whitespace-pre-line">{doc.internalNotes}</p></Panel> : null}
        </div>
      ) : null}

      <Panel title="Activity">
        <ol className="space-y-2 text-sm">
          {activity.map((a) => (
            <li key={a.id} className="flex flex-wrap gap-x-2">
              <span className="text-muted-foreground tabular whitespace-nowrap">{f.dateTime(a.createdAt)}</span>
              <span>{a.summary}</span>
              {a.user ? <span className="text-muted-foreground">by {a.user.name}</span> : null}
            </li>
          ))}
        </ol>
      </Panel>
      <p className="text-muted-foreground text-xs"><Link className="hover:underline" href={docBasePath(cfg)}>Back to {cfg.many.toLowerCase()}</Link></p>
    </PageShell>
  );
}
