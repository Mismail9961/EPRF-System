import "server-only";

import { type DocumentType, type PaymentDirection, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { type ListParams, dateRange, paginate } from "@/lib/list-params";
import { D, type Decimal, toDbString } from "@/lib/money";
import type { ApplyUnappliedInput, PaymentInput } from "@/lib/validations/bank";
import { decimalString, nullable, parseDate, parseOptionalDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { buildPaymentLines } from "@/server/posting/bank";
import { openAmount, refreshSettlement } from "@/server/services/documents/links";
import { postJournal, reverseJournal, systemAccountIds } from "@/server/services/ledger";
import { nextNumber } from "@/server/services/numbering";
import { rateFor } from "@/server/services/settings";
import { type TenantContext, scope } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

/** What a receipt or a payment can settle: what the party owes us, or we owe them (incl. refunds of credit notes). */
const SETTLES: Record<PaymentDirection, DocumentType[]> = {
  RECEIVE: ["INVOICE", "ADVANCE_INVOICE", "ARREARS_INVOICE", "REFUND_BILL"],
  PAY: ["BILL", "ADVANCE_BILL", "ARREARS_BILL", "REFUND_INVOICE"],
};
const OPEN = ["APPROVED", "SENT", "PARTIAL"] as const;
const SALES_TYPES = new Set<DocumentType>(["INVOICE", "ADVANCE_INVOICE", "ARREARS_INVOICE", "REFUND_INVOICE"]);

/** Credit notes are open by what is left to refund: total less what was applied or already refunded. */
const openOf = (d: { type: DocumentType; total: Prisma.Decimal; amountPaid: Prisma.Decimal; amountCredited: Prisma.Decimal }) => openAmount(d);

/** A remainder sits with the party's usual side: a customer's money in AR, a supplier's in AP. */
const remainderOnAr = (direction: PaymentDirection, partyType: string) => (direction === "RECEIVE" ? partyType !== "SUPPLIER" : partyType === "CUSTOMER");

export const PAYMENT_SORTS = ["date", "number", "amount"] as const;

export function paymentWhere(ctx: TenantContext, direction: PaymentDirection, p: ListParams): Prisma.PaymentWhereInput {
  const range = dateRange(p);
  return {
    ...scope(ctx),
    direction,
    ...(p.status === "POSTED" || p.status === "VOID" ? { status: p.status } : p.status === "unapplied" ? { status: "POSTED", unapplied: { gt: 0 } } : {}),
    ...(range ? { date: range } : {}),
    ...(p.party ? { partyId: p.party } : {}),
    ...(p.extra.account ? { bankAccountId: p.extra.account } : {}),
    ...(p.q ? { OR: [{ number: { contains: p.q, mode: "insensitive" } }, { reference: { contains: p.q, mode: "insensitive" } }, { party: { name: { contains: p.q, mode: "insensitive" } } }] } : {}),
  };
}

export async function listPayments(ctx: TenantContext, direction: PaymentDirection, p: ListParams<(typeof PAYMENT_SORTS)[number]>) {
  const where = paymentWhere(ctx, direction, p);
  const orderBy: Prisma.PaymentOrderByWithRelationInput[] = p.sort === "number" ? [{ number: p.dir }] : p.sort === "amount" ? [{ amount: p.dir }] : [{ date: p.dir }, { createdAt: p.dir }];
  const [rows, total] = await Promise.all([
    db.payment.findMany({ where, orderBy, ...paginate(p), include: { party: { select: { name: true } }, bankAccount: { select: { name: true } } } }),
    db.payment.count({ where }),
  ]);
  return { rows, total };
}

export async function getPayment(ctx: TenantContext, id: string) {
  const payment = await db.payment.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      party: { select: { id: true, name: true, type: true } },
      bankAccount: { select: { id: true, name: true } },
      allocations: { include: { document: { select: { id: true, type: true, number: true, date: true, total: true, currency: true } } } },
      cheques: { select: { id: true, chequeNumber: true, status: true } },
      journalEntry: { select: { id: true, entryNo: true, reversedBy: { select: { id: true, entryNo: true } } } },
    },
  });
  if (!payment) throw new NotFoundError("Payment");
  return payment;
}

/** Open documents a payment to or from this party can settle, oldest due first. */
export async function openDocumentsFor(ctx: TenantContext, direction: PaymentDirection, partyId: string, currency?: string) {
  const docs = await db.document.findMany({
    where: { ...scope(ctx), partyId, type: { in: SETTLES[direction] }, status: { in: [...OPEN] }, ...(currency ? { currency } : {}) },
    orderBy: [{ dueDate: "asc" }, { date: "asc" }],
    select: { id: true, type: true, number: true, date: true, dueDate: true, currency: true, exchangeRate: true, total: true, amountPaid: true, amountCredited: true },
  });
  return docs.map((d) => ({ ...d, open: openOf(d) })).filter((d) => d.open.greaterThan(0));
}

/** Everything the payment form needs: parties with their open documents. */
export async function paymentFormOptions(ctx: TenantContext, direction: PaymentDirection) {
  const [parties, wht, docs] = await Promise.all([
    db.party.findMany({ where: { ...scope(ctx), isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true, type: true, currency: true } }),
    db.taxRate.findMany({ where: { ...scope(ctx), isActive: true, kind: "WITHHOLDING" }, orderBy: { rate: "asc" }, select: { id: true, name: true, rate: true } }),
    db.document.findMany({
      where: { ...scope(ctx), type: { in: SETTLES[direction] }, status: { in: [...OPEN] } },
      orderBy: [{ dueDate: "asc" }, { date: "asc" }],
      select: { id: true, partyId: true, type: true, number: true, date: true, dueDate: true, currency: true, total: true, amountPaid: true, amountCredited: true },
    }),
  ]);
  const open = docs.map((d) => ({ ...d, open: openOf(d) })).filter((d) => d.open.greaterThan(0));
  // Receipts: customers first, plus suppliers refunding a debit note. Payments: the mirror.
  const primary = direction === "RECEIVE" ? ["CUSTOMER", "BOTH"] : ["SUPPLIER", "BOTH"];
  const withOpen = new Set(open.map((d) => d.partyId));
  return {
    parties: parties.filter((p) => primary.includes(p.type) || withOpen.has(p.id)).map((p) => ({ value: p.id, label: p.name, hint: p.code, currency: p.currency })),
    withholding: wht.map((w) => ({ value: w.id, label: w.name, rate: D(w.rate).toString() })),
    documents: open.map((d) => ({ id: d.id, partyId: d.partyId, type: d.type, number: d.number, date: d.date, dueDate: d.dueDate, currency: d.currency, open: d.open })),
  };
}

interface Allocation {
  doc: { id: string; type: DocumentType; number: string; exchangeRate: Prisma.Decimal; amountPaid: Prisma.Decimal };
  amount: Decimal;
}

/** Validate allocations against live documents: same party, same currency, the right types, within what is open. */
async function resolveAllocations(tx: Tx, ctx: TenantContext, direction: PaymentDirection, partyId: string, currency: string, wanted: { documentId: string; amount: string }[]): Promise<Allocation[]> {
  const out: Allocation[] = [];
  const live = wanted.filter((a) => /[1-9]/.test(a.amount));
  const ids = live.map((a) => a.documentId);
  if (new Set(ids).size !== ids.length) throw new ValidationError("A document appears twice in the allocation.");
  // Lock the documents so two payments cannot settle the same open amount at once.
  if (ids.length) await tx.$queryRaw`SELECT id FROM "document" WHERE "organizationId" = ${ctx.organizationId} AND id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
  for (const w of live) {
    const doc = await tx.document.findFirst({ where: { id: w.documentId, ...scope(ctx) } });
    if (!doc || doc.partyId !== partyId) throw new NotFoundError("Document for this customer or supplier");
    if (!SETTLES[direction].includes(doc.type)) throw new ConflictError(`${doc.number} cannot be settled by this payment.`);
    if (!(OPEN as readonly string[]).includes(doc.status)) throw new ConflictError(`${doc.number} is not open.`);
    if (doc.currency !== currency) throw new ConflictError(`${doc.number} is in ${doc.currency}; this payment is in ${currency}.`);
    const amount = D(decimalString(w.amount));
    const open = openOf(doc);
    if (amount.greaterThan(open)) throw new ValidationError(`${doc.number} has only ${open.toFixed(2)} open.`);
    out.push({ doc, amount });
  }
  return out;
}

async function settle(tx: Tx, allocations: Allocation[], sign: 1 | -1) {
  for (const a of allocations) {
    const fresh = await tx.document.findUnique({ where: { id: a.doc.id }, select: { amountPaid: true } });
    await tx.document.update({ where: { id: a.doc.id }, data: { amountPaid: toDbString(D(fresh?.amountPaid ?? 0).plus(sign === 1 ? a.amount : a.amount.negated())) } });
    await refreshSettlement(tx, a.doc.id);
  }
}

export async function createPayment(ctx: TenantContext, input: PaymentInput) {
  return db.$transaction(async (tx) => {
    const date = parseDate(input.date);
    const [party, bank] = await Promise.all([
      tx.party.findFirst({ where: { id: input.partyId, ...scope(ctx) }, select: { id: true, name: true, type: true } }),
      tx.bankAccount.findFirst({ where: { id: input.bankAccountId, ...scope(ctx) }, select: { id: true, name: true, isActive: true, currency: true, ledgerAccountId: true } }),
    ]);
    if (!party) throw new NotFoundError("Customer or supplier");
    if (!bank || !bank.isActive) throw new ValidationError("Choose an active bank or cash account.", { bankAccountId: ["Choose an active account."] });
    if (bank.currency !== input.currency) throw new ValidationError(`${bank.name} holds ${bank.currency}. Choose an account in ${input.currency}, or change the payment currency.`, { bankAccountId: [`Choose a ${input.currency} account.`] });

    const rate = D(input.currency === ctx.baseCurrency ? "1" : input.exchangeRate ? decimalString(input.exchangeRate) : await rateFor(ctx, input.currency, date));
    if (!rate.greaterThan(0)) throw new ValidationError("Enter the exchange rate.", { exchangeRate: ["Enter a rate above zero."] });
    const amount = D(decimalString(input.amount));
    const withholding = D(decimalString(input.withholdingTaxAmount));
    const whtRate = input.withholdingTaxRateId ? await tx.taxRate.findFirst({ where: { id: input.withholdingTaxRateId, ...scope(ctx), kind: "WITHHOLDING" }, select: { id: true } }) : null;
    if (input.withholdingTaxRateId && !whtRate) throw new NotFoundError("Withholding tax rate");

    const allocations = await resolveAllocations(tx, ctx, input.direction, party.id, input.currency, input.allocations);
    const allocated = allocations.reduce((s, a) => s.plus(a.amount), D(0));
    const gross = amount.plus(withholding);
    if (allocated.greaterThan(gross)) throw new ValidationError(`You allocated ${allocated.toFixed(2)} but the payment is ${gross.toFixed(2)}${withholding.isZero() ? "" : " including tax withheld"}.`);

    const acc = await systemAccountIds(tx, ctx.organizationId, ["ACCOUNTS_RECEIVABLE", "ACCOUNTS_PAYABLE", "WHT_RECEIVABLE", "WHT_PAYABLE", "EXCHANGE_GAIN_LOSS"]);
    const receive = input.direction === "RECEIVE";
    const unappliedControl = remainderOnAr(input.direction, party.type) ? acc.ACCOUNTS_RECEIVABLE : acc.ACCOUNTS_PAYABLE;
    const number = await nextNumber(tx, ctx.organizationId, receive ? "PAYMENT_RECEIVE" : "PAYMENT_PAY", date);

    const payment = await tx.payment.create({
      data: {
        ...scope(ctx),
        direction: input.direction,
        number,
        partyId: party.id,
        bankAccountId: bank.id,
        date,
        method: input.method,
        reference: nullable(input.reference),
        currency: input.currency,
        exchangeRate: rate.toString(),
        amount: toDbString(amount),
        unapplied: toDbString(gross.minus(allocated)),
        withholdingTaxAmount: toDbString(withholding),
        withholdingTaxRateId: whtRate?.id ?? null,
        notes: nullable(input.notes),
        status: "POSTED",
        allocations: { create: allocations.map((a) => ({ organizationId: ctx.organizationId, documentId: a.doc.id, amount: toDbString(a.amount) })) },
      },
    });
    await settle(tx, allocations, 1);

    const posted = await postJournal(tx, ctx, {
      date,
      source: "PAYMENT",
      sourceType: receive ? "PaymentReceive" : "PaymentPay",
      sourceId: payment.id,
      memo: `${receive ? "Received from" : "Paid to"} ${party.name} (${number})`,
      lines: buildPaymentLines({
        direction: input.direction,
        partyId: party.id,
        number,
        amount,
        withholding,
        withholdingTaxRateId: whtRate?.id,
        rate,
        allocations: allocations.map((a) => ({ controlAccountId: SALES_TYPES.has(a.doc.type) ? acc.ACCOUNTS_RECEIVABLE : acc.ACCOUNTS_PAYABLE, amount: a.amount, rate: a.doc.exchangeRate.toString() })),
        accounts: { bank: bank.ledgerAccountId, withholding: receive ? acc.WHT_RECEIVABLE : acc.WHT_PAYABLE, unappliedControl, exchange: acc.EXCHANGE_GAIN_LOSS },
      }),
    });
    await tx.payment.update({ where: { id: payment.id }, data: { journalEntryId: posted.id } });

    if (input.method === "CHEQUE" && input.chequeNumber) {
      const direction = receive ? "RECEIVED" : "ISSUED";
      const dup = await tx.cheque.findFirst({ where: { ...scope(ctx), direction, chequeNumber: input.chequeNumber }, select: { id: true } });
      if (dup) throw new ValidationError(`Cheque ${input.chequeNumber} is already in the register.`, { chequeNumber: ["This cheque number is already recorded."] });
      await tx.cheque.create({
        data: { ...scope(ctx), chequeNumber: input.chequeNumber, direction, bankAccountId: bank.id, partyId: party.id, paymentId: payment.id, amount: toDbString(amount), issueDate: date, dueDate: parseOptionalDate(input.chequeDueDate) ?? date },
      });
    }
    await recordAudit(ctx, { action: "POST", entity: "Payment", entityId: payment.id, after: { number, amount: amount.toString(), allocations: allocations.map((a) => ({ document: a.doc.number, amount: a.amount.toString() })) }, summary: `${receive ? "Received" : "Paid"} ${amount.toFixed(2)} ${input.currency} ${receive ? "from" : "to"} ${party.name} (${number})` }, tx);
    return { id: payment.id, number };
  });
}

/** Void a payment: mirror journal, allocations released, documents reopened, cheque cancelled (D10). */
export async function voidPaymentInTx(tx: Tx, ctx: TenantContext, id: string, reason: string) {
  const payment = await tx.payment.findFirst({ where: { id, ...scope(ctx) }, include: { allocations: { include: { document: true } } } });
  if (!payment) throw new NotFoundError("Payment");
  if (payment.status === "VOID") throw new ConflictError(`${payment.number} is already void.`);
  if (payment.journalEntryId) await reverseJournal(tx, ctx, payment.journalEntryId, { memo: `Void ${payment.number}: ${reason}` });
  await settle(tx, payment.allocations.map((a) => ({ doc: a.document, amount: D(a.amount) })), -1);
  // Allocations are links, not postings: removing them lets the documents be voided later.
  await tx.paymentAllocation.deleteMany({ where: { paymentId: payment.id } });
  await tx.cheque.updateMany({ where: { paymentId: payment.id, status: { in: ["PENDING", "DEPOSITED"] } }, data: { status: "CANCELLED" } });
  await tx.payment.update({ where: { id }, data: { status: "VOID", voidedAt: new Date(), unapplied: "0" } });
  await recordAudit(ctx, { action: "VOID", entity: "Payment", entityId: id, before: { allocations: payment.allocations.map((a) => ({ document: a.document.number, amount: a.amount.toString() })) }, summary: `Voided ${payment.number}: ${reason}` }, tx);
  return { id };
}

export const voidPayment = (ctx: TenantContext, id: string, reason: string) => db.$transaction((tx) => voidPaymentInTx(tx, ctx, id, reason));

/**
 * Apply what is left on a base-currency payment to more documents later. Both
 * sides already sit on the control account, so no journal is needed. Foreign
 * payments are allocated when recorded, because a later allocation would need
 * its own exchange difference.
 */
export async function applyUnapplied(ctx: TenantContext, input: ApplyUnappliedInput) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "payment" WHERE id = ${input.paymentId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
    const payment = await tx.payment.findFirst({ where: { id: input.paymentId, ...scope(ctx) } });
    if (!payment) throw new NotFoundError("Payment");
    if (payment.status !== "POSTED") throw new ConflictError(`${payment.number} is void.`);
    if (payment.currency !== ctx.baseCurrency) throw new ConflictError(`Foreign-currency payments are allocated when they are recorded. Void ${payment.number} and record it again to change its allocation.`);
    const allocations = await resolveAllocations(tx, ctx, payment.direction, payment.partyId, payment.currency, input.allocations);
    // A remainder held as AR can only settle sales documents, and AP purchase ones.
    const party = await tx.party.findFirst({ where: { id: payment.partyId, ...scope(ctx) }, select: { type: true } });
    const remainderIsAr = remainderOnAr(payment.direction, party?.type ?? "BOTH");
    for (const a of allocations) {
      if (SALES_TYPES.has(a.doc.type) !== remainderIsAr) throw new ConflictError(`${a.doc.number} sits on the other control account; record a separate payment for it.`);
    }
    const total = allocations.reduce((s, a) => s.plus(a.amount), D(0));
    if (total.greaterThan(D(payment.unapplied))) throw new ValidationError(`Only ${D(payment.unapplied).toFixed(2)} is unapplied on ${payment.number}.`);
    for (const a of allocations) {
      const existing = await tx.paymentAllocation.findUnique({ where: { paymentId_documentId: { paymentId: payment.id, documentId: a.doc.id } } });
      if (existing) await tx.paymentAllocation.update({ where: { id: existing.id }, data: { amount: toDbString(D(existing.amount).plus(a.amount)) } });
      else await tx.paymentAllocation.create({ data: { ...scope(ctx), paymentId: payment.id, documentId: a.doc.id, amount: toDbString(a.amount) } });
    }
    await settle(tx, allocations, 1);
    await tx.payment.update({ where: { id: payment.id }, data: { unapplied: toDbString(D(payment.unapplied).minus(total)) } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Payment", entityId: payment.id, after: { applied: allocations.map((a) => ({ document: a.doc.number, amount: a.amount.toString() })) }, summary: `Applied ${total.toFixed(2)} of ${payment.number}` }, tx);
    return { id: payment.id };
  });
}

/** Open documents the unapplied part of a payment can still settle: same party, currency and control account. */
export async function unappliedTargets(ctx: TenantContext, payment: { direction: PaymentDirection; partyId: string; currency: string; party: { type: string } }) {
  const docs = await openDocumentsFor(ctx, payment.direction, payment.partyId, payment.currency);
  const onAr = remainderOnAr(payment.direction, payment.party.type);
  return docs.filter((d) => SALES_TYPES.has(d.type) === onAr);
}
