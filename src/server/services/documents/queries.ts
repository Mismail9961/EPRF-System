import "server-only";

import type { DocumentStatus, DocumentType, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { type DocTypeConfig, configFor, isMeasure } from "@/lib/documents/config";
import { carriedTaxRateId } from "@/lib/documents/convert";
import { NotFoundError } from "@/lib/errors";
import { FBR_PROVINCES } from "@/lib/fbr/constants";
import { type ListParams, dateRange, paginate } from "@/lib/list-params";
import { D } from "@/lib/money";
import { type TenantContext, scope } from "@/server/tenant";

import { openAmount } from "./links";
import { lineAccountTypes, remaining } from "./lines";

export const DOCUMENT_SORTS = ["date", "number", "total", "dueDate", "createdAt"] as const;

export function documentWhere(ctx: TenantContext, cfg: DocTypeConfig, p: ListParams): Prisma.DocumentWhereInput {
  const today = new Date(new Date().toISOString().slice(0, 10));
  const status = p.status;
  return {
    ...scope(ctx),
    type: cfg.type as DocumentType,
    // Opening-balance items live on the customer, not in the invoice register.
    ...(cfg.receivable ? { NOT: { reference: "Opening balance", number: { startsWith: "OB-" } } } : {}),
    ...(status === "overdue"
      ? { status: { in: ["APPROVED", "SENT", "PARTIAL"] }, dueDate: { lt: today } }
      : status === "open"
        ? { status: { in: ["APPROVED", "SENT", "PARTIAL"] } }
        : status
          ? { status: status.toUpperCase() as DocumentStatus }
          : {}),
    ...(p.extra.party ? { partyId: p.extra.party } : {}),
    ...(p.from || p.to ? { date: dateRange(p) } : {}),
    ...(p.q
      ? {
          OR: [
            { number: { contains: p.q, mode: "insensitive" } },
            { reference: { contains: p.q, mode: "insensitive" } },
            { party: { name: { contains: p.q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
}

export async function listDocuments(ctx: TenantContext, cfg: DocTypeConfig, p: ListParams<(typeof DOCUMENT_SORTS)[number]>) {
  const where = documentWhere(ctx, cfg, p);
  const [rows, total, sums] = await Promise.all([
    db.document.findMany({
      where,
      orderBy: [{ [p.sort]: p.dir }, { number: p.dir }],
      ...paginate(p),
      include: { party: { select: { id: true, name: true } } },
    }),
    db.document.count({ where }),
    db.document.aggregate({ where, _sum: { total: true, amountPaid: true, amountCredited: true } }),
  ]);
  const s = sums._sum;
  return {
    rows: rows.map((r) => ({ ...r, open: openAmount(r) })),
    total,
    totals: { total: D(s.total ?? 0), open: D(s.total ?? 0).minus(D(s.amountPaid ?? 0)).minus(D(s.amountCredited ?? 0)) },
  };
}

export async function getDocument(ctx: TenantContext, id: string) {
  const doc = await db.document.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      party: { select: { id: true, name: true, code: true, email: true, phone: true, ntn: true, strn: true, billingAddress: true, shippingAddress: true, type: true } },
      warehouse: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
      approvedBy: { select: { name: true } },
      journalEntry: { select: { id: true, entryNo: true } },
      lines: {
        orderBy: { lineNo: "asc" },
        include: {
          item: { select: { id: true, name: true, sku: true, type: true } },
          unit: { select: { symbol: true } },
          taxRate: { select: { id: true, name: true, rate: true } },
          linksTo: { select: { fromLineId: true }, take: 1 },
        },
      },
      linksTo: { include: { fromDocument: { select: { id: true, type: true, number: true, status: true } } }, distinct: ["fromDocumentId"] },
      linksFrom: { include: { toDocument: { select: { id: true, type: true, number: true, status: true, date: true, total: true } } }, distinct: ["toDocumentId"] },
      advancesGiven: { include: { appliedToDocument: { select: { id: true, type: true, number: true } } }, orderBy: { createdAt: "asc" } },
      advancesApplied: { include: { advanceDocument: { select: { id: true, type: true, number: true } } }, orderBy: { createdAt: "asc" } },
      allocations: { include: { payment: { select: { id: true, number: true, date: true, status: true, direction: true } } } },
    },
  });
  if (!doc) throw new NotFoundError("Document");
  return { ...doc, open: openAmount(doc) };
}

export async function documentActivity(ctx: TenantContext, id: string) {
  return db.auditLog.findMany({
    where: { ...scope(ctx), entity: "Document", entityId: id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, action: true, summary: true, createdAt: true, user: { select: { name: true } } },
  });
}

export async function documentFormOptions(ctx: TenantContext, cfg: DocTypeConfig) {
  const fbrLists = cfg.direction === "SALES" && cfg.priced;
  const [parties, items, taxRates, units, warehouses, org, accounts, fbrRefs] = await Promise.all([
    db.party.findMany({
      where: { ...scope(ctx), isActive: true, type: { in: cfg.direction === "SALES" ? ["CUSTOMER", "BOTH"] : ["SUPPLIER", "BOTH"] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, code: true, email: true, currency: true, paymentTerm: { select: { days: true } } },
    }),
    db.item.findMany({
      where: { ...scope(ctx), isActive: true, ...(cfg.itemsOnly ? { type: "INVENTORY" } : {}) },
      orderBy: { name: "asc" },
      select: { id: true, name: true, sku: true, type: true, salePrice: true, purchasePrice: true, salesTaxRateId: true, purchaseTaxRateId: true, unitId: true, description: true },
    }),
    db.taxRate.findMany({ where: { ...scope(ctx), isActive: true, kind: { not: "WITHHOLDING" } }, orderBy: { rate: "asc" }, select: { id: true, name: true, rate: true } }),
    db.unit.findMany({ where: { ...scope(ctx), isActive: true }, orderBy: { name: "asc" }, select: { id: true, symbol: true } }),
    db.warehouse.findMany({ where: { ...scope(ctx), isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.organization.findUnique({ where: { id: ctx.organizationId }, select: { defaultSalesTerms: true, defaultPurchaseTerms: true } }),
    cfg.priced && !cfg.itemsOnly
      ? db.ledgerAccount.findMany({ where: { ...scope(ctx), isActive: true, type: { in: lineAccountTypes(cfg) } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } })
      : Promise.resolve([]),
    fbrLists
      ? db.fbrReference.findMany({ where: { ...scope(ctx), kind: { in: ["PROVINCE", "UOM", "SALE_TYPE"] } }, orderBy: { description: "asc" }, select: { kind: true, description: true } })
      : Promise.resolve([]),
  ]);
  const refs = (kind: string) => fbrRefs.filter((r) => r.kind === kind).map((r) => r.description);
  return {
    parties: parties.map((p) => ({ id: p.id, name: p.name, code: p.code, email: p.email, currency: p.currency, termDays: p.paymentTerm?.days ?? null })),
    items: items.map((i) => ({
      id: i.id,
      name: i.name,
      sku: i.sku,
      stock: i.type === "INVENTORY",
      price: D(cfg.direction === "SALES" ? i.salePrice : i.purchasePrice).toString(),
      taxRateId: (cfg.direction === "SALES" ? i.salesTaxRateId : i.purchaseTaxRateId) ?? "",
      unitId: i.unitId ?? "",
      description: i.description ?? "",
    })),
    taxRates: taxRates.map((t) => ({ id: t.id, name: t.name, rate: D(t.rate).toString() })),
    units: units.map((u) => ({ id: u.id, symbol: u.symbol })),
    warehouses,
    accounts: accounts.map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` })),
    defaultTerms: (cfg.direction === "SALES" ? org?.defaultSalesTerms : org?.defaultPurchaseTerms) ?? "",
    /** Sales: customers can be typed in; with FBR on, lines without an item take FBR details (D43). */
    typedParty: fbrLists,
    fbr: {
      enabled: fbrLists && ctx.fbrEnabled,
      provinces: refs("PROVINCE").length > 0 ? refs("PROVINCE") : [...FBR_PROVINCES],
      uoms: refs("UOM"),
      saleTypes: refs("SALE_TYPE"),
    },
  };
}

/**
 * Prefill for "Convert to …": the source's lines with what is still open on
 * the counter this conversion consumes. Unpriced sources (delivery notes) take
 * their prices from the order they came from, else the item's price.
 */
export async function conversionSource(ctx: TenantContext, target: DocTypeConfig, fromId: string) {
  const src = await db.document.findFirst({
    where: { id: fromId, ...scope(ctx) },
    include: {
      lines: {
        orderBy: { lineNo: "asc" },
        include: {
          item: { select: { type: true, salePrice: true, purchasePrice: true, salesTaxRateId: true, purchaseTaxRateId: true } },
          linksTo: { take: 1, include: { fromLine: { select: { rate: true, discountType: true, discountValue: true, taxRateId: true } } } },
        },
      },
    },
  });
  if (!src) throw new NotFoundError("Source document");
  const mode = configFor(src.type).targets[target.type as DocumentType];
  const srcCarriesTax = configFor(src.type).tax;
  if (!mode) return null;
  const lines =
    mode === "header"
      ? []
      : src.lines
          // Delivery notes move stock, so only stock items carry over to them.
          .filter((l) => !target.itemsOnly || l.item?.type === "INVENTORY")
          .map((l) => {
            const qty = isMeasure(mode) ? remaining(l, mode) : D(l.quantity);
            const upstream = l.linksTo[0]?.fromLine;
            const unpriced = D(l.rate).isZero() && !D(l.lineTotal).greaterThan(0);
            const priceFrom = unpriced && upstream ? upstream : unpriced ? null : l;
            const itemPrice = target.direction === "SALES" ? l.item?.salePrice : l.item?.purchasePrice;
            const itemTax = target.direction === "SALES" ? l.item?.salesTaxRateId : l.item?.purchaseTaxRateId;
            return {
              fromLineId: l.id,
              itemId: l.itemId ?? "",
              accountId: l.ledgerAccountId ?? "",
              description: l.description,
              quantity: qty.toString(),
              unitId: l.unitId ?? "",
              rate: priceFrom ? D(priceFrom.rate).toString() : itemPrice ? D(itemPrice).toString() : "",
              discountType: priceFrom?.discountType ?? ("PERCENT" as const),
              discountValue: priceFrom && !D(priceFrom.discountValue).isZero() ? D(priceFrom.discountValue).toString() : "",
              taxRateId: carriedTaxRateId({ sourceCarriesTax: srcCarriesTax, source: l, upstream, itemTax }),
              hsCode: l.hsCode ?? "",
              fbrUom: l.fbrUom ?? "",
              fbrSaleType: l.fbrSaleType ?? "",
            };
          })
          .filter((l) => D(l.quantity).greaterThan(0));
  return { src, mode, lines };
}

/** The type of a document, for routes that pick a permission by direction. */
export async function documentTypeOf(ctx: TenantContext, id: string) {
  const d = await db.document.findFirst({ where: { id, ...scope(ctx) }, select: { type: true } });
  return d?.type ?? null;
}

/** Whether a party is a customer or supplier, for the statement route's permission. */
export async function partyTypeOf(ctx: TenantContext, id: string) {
  const p = await db.party.findFirst({ where: { id, ...scope(ctx) }, select: { type: true } });
  return p?.type ?? null;
}
