import "server-only";

import type { PartyType, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { FBR_PROVINCES } from "@/lib/fbr/constants";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { type ListParams, paginate } from "@/lib/list-params";
import { D, type Decimal, isZero, toDbString } from "@/lib/money";
import { decimalString, nullable, parseDate } from "@/lib/validations/common";
import { EMPTY_ADDRESS, type PartyInput, type PartyKind } from "@/lib/validations/parties";
import { recordAudit } from "@/server/audit";
import { buildPartyOpeningLines } from "@/server/posting/party-opening";
import { postJournal, reverseJournal, systemAccountIds } from "@/server/services/ledger";
import { nextNumber, peekNumber } from "@/server/services/numbering";
import { type TenantContext, scope } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

export const PARTY_SORTS = ["name", "code", "createdAt"] as const;

export const typesFor = (kind: PartyKind): PartyType[] => [kind, "BOTH"];

/** Receivable for customers, payable for suppliers, read from the ledger. */
export async function partyBalances(ctx: TenantContext, kind: PartyKind, partyIds: string[]): Promise<Map<string, Decimal>> {
  if (partyIds.length === 0) return new Map();
  const key = kind === "CUSTOMER" ? "ACCOUNTS_RECEIVABLE" : "ACCOUNTS_PAYABLE";
  const account = await db.ledgerAccount.findFirst({ where: { ...scope(ctx), systemKey: key }, select: { id: true } });
  if (!account) return new Map();
  const groups = await db.journalLine.groupBy({
    by: ["partyId"],
    where: { ...scope(ctx), ledgerAccountId: account.id, partyId: { in: partyIds } },
    _sum: { debit: true, credit: true },
  });
  return new Map(
    groups.map((g) => {
      const dr = D(g._sum.debit ?? 0);
      const cr = D(g._sum.credit ?? 0);
      return [g.partyId as string, kind === "CUSTOMER" ? dr.minus(cr) : cr.minus(dr)];
    }),
  );
}

export function partyWhere(ctx: TenantContext, kind: PartyKind, p: ListParams): Prisma.PartyWhereInput {
  return {
    ...scope(ctx),
    type: { in: typesFor(kind) },
    ...(p.status === "inactive" ? { isActive: false } : p.status === "all" ? {} : { isActive: true }),
    ...(p.q
      ? {
          OR: [
            { name: { contains: p.q, mode: "insensitive" } },
            { code: { contains: p.q, mode: "insensitive" } },
            { email: { contains: p.q, mode: "insensitive" } },
            { phone: { contains: p.q } },
            { mobile: { contains: p.q } },
            { ntn: { contains: p.q } },
          ],
        }
      : {}),
  };
}

export async function listParties(ctx: TenantContext, kind: PartyKind, p: ListParams<(typeof PARTY_SORTS)[number]>) {
  const where = partyWhere(ctx, kind, p);
  const [rows, total] = await Promise.all([
    db.party.findMany({ where, orderBy: { [p.sort]: p.dir }, ...paginate(p), include: { paymentTerm: { select: { name: true } } } }),
    db.party.count({ where }),
  ]);
  const balances = await partyBalances(ctx, kind, rows.map((r) => r.id));
  return { rows: rows.map((r) => ({ ...r, balance: balances.get(r.id) ?? D(0) })), total };
}

export async function getParty(ctx: TenantContext, kind: PartyKind, id: string) {
  const party = await db.party.findFirst({
    where: { id, ...scope(ctx), type: { in: typesFor(kind) } },
    include: { paymentTerm: { select: { id: true, name: true, days: true } } },
  });
  if (!party) throw new NotFoundError(kind === "CUSTOMER" ? "Customer" : "Supplier");
  const balances = await partyBalances(ctx, kind, [id]);
  return { ...party, balance: balances.get(id) ?? D(0) };
}

// ---------------------------------------------------------------------------
// Opening balance as an open invoice/bill (PLAN.md D20)
// ---------------------------------------------------------------------------

const OPENING_REF = "Opening balance";

async function openingDocument(tx: Tx, ctx: TenantContext, partyId: string, kind: PartyKind) {
  return tx.document.findFirst({
    where: { ...scope(ctx), partyId, type: kind === "CUSTOMER" ? "INVOICE" : "BILL", reference: OPENING_REF, status: { not: "VOID" } },
    include: { _count: { select: { allocations: true } } },
  });
}

async function voidOpening(tx: Tx, ctx: TenantContext, doc: { id: string; journalEntryId: string | null; number: string }) {
  if (doc.journalEntryId) await reverseJournal(tx, ctx, doc.journalEntryId, { memo: `Opening balance ${doc.number} replaced` });
  await tx.document.update({ where: { id: doc.id }, data: { status: "VOID", voidedAt: new Date(), voidReason: "Opening balance changed" } });
}

async function postOpening(tx: Tx, ctx: TenantContext, party: { id: string; code: string; name: string }, kind: PartyKind, amount: string, date: Date) {
  const acc = await systemAccountIds(tx, ctx.organizationId, ["ACCOUNTS_RECEIVABLE", "ACCOUNTS_PAYABLE", "OPENING_BALANCE_EQUITY"]);
  const type = kind === "CUSTOMER" ? "INVOICE" : "BILL";
  // OB- numbers keep opening items out of the regular invoice sequence.
  const taken = await tx.document.count({ where: { ...scope(ctx), type, number: { startsWith: `OB-${party.code}` } } });
  const number = taken === 0 ? `OB-${party.code}` : `OB-${party.code}-${taken + 1}`;
  const value = toDbString(amount);

  const doc = await tx.document.create({
    data: {
      ...scope(ctx),
      direction: kind === "CUSTOMER" ? "SALES" : "PURCHASE",
      type,
      number,
      partyId: party.id,
      date,
      dueDate: date,
      reference: OPENING_REF,
      currency: ctx.baseCurrency,
      status: "APPROVED",
      subtotal: value,
      total: value,
      createdById: ctx.userId,
      approvedById: ctx.userId,
      approvedAt: new Date(),
      lines: {
        create: [{
          organizationId: ctx.organizationId,
          lineNo: 1,
          description: `Opening balance as at ${date.toISOString().slice(0, 10)}`,
          quantity: "1",
          rate: value,
          lineTotal: value,
          ledgerAccountId: acc.OPENING_BALANCE_EQUITY,
        }],
      },
    },
  });

  const posted = await postJournal(tx, ctx, {
    date,
    source: "OPENING_BALANCE",
    sourceType: type,
    sourceId: doc.id,
    memo: `Opening balance for ${party.name}`,
    lines: buildPartyOpeningLines({
      kind,
      amount: value,
      partyId: party.id,
      receivableId: acc.ACCOUNTS_RECEIVABLE,
      payableId: acc.ACCOUNTS_PAYABLE,
      openingEquityId: acc.OPENING_BALANCE_EQUITY,
    }),
  });
  await tx.document.update({ where: { id: doc.id }, data: { journalEntryId: posted.id } });
}

// ---------------------------------------------------------------------------
// Create / update
// ---------------------------------------------------------------------------

function partyData(input: PartyInput) {
  return {
    name: input.name,
    displayName: nullable(input.displayName),
    email: nullable(input.email),
    phone: nullable(input.phone),
    mobile: nullable(input.mobile),
    website: nullable(input.website),
    ntn: nullable(input.ntn),
    strn: nullable(input.strn),
    billingAddress: input.billingAddress,
    shippingAddress: input.shippingSame ? input.billingAddress : input.shippingAddress,
    paymentTermId: nullable(input.paymentTermId),
    creditLimit: input.creditLimit ? decimalString(input.creditLimit) : null,
    currency: nullable(input.currency),
    notes: nullable(input.notes),
    fbrProvince: nullable(input.fbrProvince),
    fbrRegistrationType: input.fbrRegistrationType || null,
  };
}

function resolveType(kind: PartyKind, alsoOther: boolean, existing?: PartyType): PartyType {
  if (alsoOther) return "BOTH";
  if (existing === "BOTH") return "BOTH"; // unticking happens from the other side's form only when unused
  return kind;
}

async function assertTerm(tx: Tx, ctx: TenantContext, id: string) {
  if (!id) return;
  const term = await tx.paymentTerm.findFirst({ where: { id, ...scope(ctx) }, select: { id: true } });
  if (!term) throw new NotFoundError("Payment term");
}

export async function saveParty(ctx: TenantContext, input: PartyInput) {
  const kind = input.kind;
  const label = kind === "CUSTOMER" ? "customer" : "supplier";

  try {
    return await db.$transaction(async (tx) => {
      await assertTerm(tx, ctx, input.paymentTermId);
      const opening = D(input.openingBalance.replace(/,/g, "") || "0");
      const openingDate = input.openingBalanceDate ? parseDate(input.openingBalanceDate) : null;

      if (!input.id) {
        const code = input.code || (await nextNumber(tx, ctx.organizationId, kind, new Date()));
        const created = await tx.party.create({
          data: {
            ...scope(ctx),
            ...partyData(input),
            type: resolveType(kind, input.alsoOther),
            code,
            openingBalance: toDbString(opening),
            openingBalanceDate: openingDate,
          },
        });
        if (!isZero(opening) && openingDate) await postOpening(tx, ctx, created, kind, opening.toString(), openingDate);
        await recordAudit(ctx, { action: "CREATE", entity: "Party", entityId: created.id, after: created, summary: `Added ${label} ${created.name}` }, tx);
        return { id: created.id };
      }

      const before = await tx.party.findFirst({ where: { id: input.id, ...scope(ctx), type: { in: typesFor(kind) } } });
      if (!before) throw new NotFoundError(label === "customer" ? "Customer" : "Supplier");

      const after = await tx.party.update({
        where: { id: before.id },
        data: {
          ...partyData(input),
          type: input.alsoOther ? "BOTH" : before.type === "BOTH" ? kind : before.type,
          code: input.code || before.code,
          openingBalance: toDbString(opening),
          openingBalanceDate: openingDate,
        },
      });

      const openingChanged =
        !D(before.openingBalance).equals(opening) ||
        (before.openingBalanceDate?.getTime() ?? 0) !== (openingDate?.getTime() ?? 0);
      if (openingChanged) {
        const existing = await openingDocument(tx, ctx, before.id, kind);
        if (existing && (existing._count.allocations > 0 || !D(existing.amountPaid).isZero())) {
          throw new ConflictError("Payments are already applied to this opening balance. Remove them before changing it.");
        }
        if (existing) await voidOpening(tx, ctx, existing);
        if (!isZero(opening) && openingDate) await postOpening(tx, ctx, after, kind, opening.toString(), openingDate);
      }

      await recordAudit(ctx, { action: "UPDATE", entity: "Party", entityId: after.id, before, after, summary: `Updated ${label} ${after.name}` }, tx);
      return { id: after.id };
    });
  } catch (e) {
    if (e && typeof e === "object" && "code" in e && (e as { code: string }).code === "P2002") {
      throw new ConflictError(`The code ${input.code} is already used by another customer or supplier.`);
    }
    throw e;
  }
}

export async function setPartyActive(ctx: TenantContext, kind: PartyKind, ids: string[], isActive: boolean) {
  return db.$transaction(async (tx) => {
    const rows = await tx.party.findMany({ where: { id: { in: ids }, ...scope(ctx), type: { in: typesFor(kind) } } });
    if (rows.length === 0) throw new NotFoundError(kind === "CUSTOMER" ? "Customer" : "Supplier");
    await tx.party.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { isActive } });
    for (const r of rows) {
      await recordAudit(ctx, { action: "UPDATE", entity: "Party", entityId: r.id, before: { isActive: r.isActive }, after: { isActive }, summary: `${isActive ? "Reactivated" : "Deactivated"} ${r.name}` }, tx);
    }
    return { count: rows.length };
  });
}

/** Only a party with no documents, payments or postings can be deleted; otherwise deactivate. */
export async function deleteParties(ctx: TenantContext, kind: PartyKind, ids: string[]) {
  return db.$transaction(async (tx) => {
    const rows = await tx.party.findMany({
      where: { id: { in: ids }, ...scope(ctx), type: { in: typesFor(kind) } },
      include: { _count: { select: { documents: true, payments: true, journalLines: true, expenses: true, cheques: true } } },
    });
    const blocked = rows.filter((r) => Object.values(r._count).some((n) => n > 0));
    if (blocked.length > 0) {
      throw new ConflictError(
        `${blocked.map((b) => b.name).slice(0, 3).join(", ")}${blocked.length > 3 ? " and others" : ""} have transactions. Make them inactive instead.`,
      );
    }
    for (const r of rows) {
      const { _count: _ignored, ...row } = r;
      await tx.party.delete({ where: { id: r.id } });
      await recordAudit(ctx, { action: "DELETE", entity: "Party", entityId: r.id, before: row, summary: `Deleted ${r.name}` }, tx);
    }
    return { count: rows.length };
  });
}

export async function updatePartyNotes(ctx: TenantContext, kind: PartyKind, id: string, notes: string) {
  return db.$transaction(async (tx) => {
    const before = await tx.party.findFirst({ where: { id, ...scope(ctx), type: { in: typesFor(kind) } }, select: { id: true, notes: true, name: true } });
    if (!before) throw new NotFoundError(kind === "CUSTOMER" ? "Customer" : "Supplier");
    await tx.party.update({ where: { id }, data: { notes: nullable(notes) } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Party", entityId: id, before: { notes: before.notes }, after: { notes }, summary: `Updated notes for ${before.name}` }, tx);
    return { id };
  });
}

export async function partyFormOptions(ctx: TenantContext) {
  const [terms, provinces] = await Promise.all([
    db.paymentTerm.findMany({ where: { ...scope(ctx), isActive: true }, orderBy: { days: "asc" } }),
    db.fbrReference.findMany({ where: { ...scope(ctx), kind: "PROVINCE" }, orderBy: { description: "asc" }, select: { description: true } }),
  ]);
  return {
    terms,
    defaultTermId: terms.find((t) => t.isDefault)?.id ?? "",
    /** PRAL's spelling once synced (D43), else FBR's published list. */
    provinces: provinces.length > 0 ? provinces.map((p) => p.description) : [...FBR_PROVINCES],
  };
}

export { EMPTY_ADDRESS };

export function nextPartyCode(ctx: TenantContext, kind: PartyKind) {
  return peekNumber(db, ctx.organizationId, kind);
}

/** Whether payments already settle part of the party's opening balance. */
export async function openingLocked(ctx: TenantContext, kind: PartyKind, partyId: string): Promise<boolean> {
  const doc = await openingDocument(db, ctx, partyId, kind);
  return !!doc && (doc._count.allocations > 0 || !D(doc.amountPaid).isZero());
}
