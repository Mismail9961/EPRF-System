import "server-only";

import { CURRENCY_CODES } from "@/lib/countries";
import { type DocTypeConfig, configFor } from "@/lib/documents/config";
import { D } from "@/lib/money";
import { toIsoDate } from "@/lib/validations/common";
import { type DocumentInput, EMPTY_LINE, EMPTY_TYPED_PARTY } from "@/lib/validations/documents";
import { conversionSource, type documentFormOptions, getDocument } from "@/server/services/documents/queries";
import type { TenantContext } from "@/server/tenant";

import type { DocumentFormOptions } from "./document-form";

type Raw = Awaited<ReturnType<typeof documentFormOptions>>;

export function toFormOptions(ctx: TenantContext, raw: Raw): DocumentFormOptions {
  return {
    ...raw,
    currencies: [ctx.baseCurrency, ...CURRENCY_CODES.filter((c) => c !== ctx.baseCurrency)],
    baseCurrency: ctx.baseCurrency,
    decimals: ctx.decimalPlaces,
  };
}

const today = (ctx: TenantContext) => new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
const plusDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const str = (v: { toString(): string } | null | undefined) => (v && !D(v.toString()).isZero() ? D(v.toString()).toString() : "");

function blank(ctx: TenantContext, cfg: DocTypeConfig, raw: Raw, partyId: string): DocumentInput {
  const date = today(ctx);
  const party = raw.parties.find((p) => p.id === partyId);
  return {
    id: "",
    type: cfg.type,
    fromDocumentId: "",
    partyMode: "EXISTING",
    partyId: party?.id ?? "",
    typedParty: { ...EMPTY_TYPED_PARTY },
    date,
    dueDate: cfg.dueDate && party?.termDays != null ? plusDays(date, party.termDays) : "",
    validUntil: cfg.validUntil ? plusDays(date, 15) : "",
    periodFrom: "",
    periodTo: "",
    reference: "",
    warehouseId: raw.warehouses[0]?.id ?? "",
    currency: party?.currency ?? ctx.baseCurrency,
    exchangeRate: "",
    notes: "",
    internalNotes: "",
    terms: cfg.priced ? raw.defaultTerms : "",
    lines: [{ ...EMPTY_LINE }],
    approve: false,
  };
}

/** Defaults for a new document: blank, converted from a source, or a duplicate. */
export async function newDocumentDefaults(ctx: TenantContext, cfg: DocTypeConfig, raw: Raw, sp: { from?: string; duplicate?: string; party?: string }) {
  if (sp.from) {
    const conv = await conversionSource(ctx, cfg, sp.from);
    if (conv) {
      const d = blank(ctx, cfg, raw, conv.src.partyId);
      const srcCfg = configFor(conv.src.type);
      return {
        defaults: {
          ...d,
          fromDocumentId: conv.src.id,
          currency: conv.src.currency,
          exchangeRate: conv.src.currency === ctx.baseCurrency ? "" : D(conv.src.exchangeRate).toString(),
          reference: conv.src.reference ?? "",
          warehouseId: conv.src.warehouseId ?? d.warehouseId,
          notes: conv.src.notes ?? "",
          terms: cfg.priced ? (conv.src.terms ?? d.terms) : "",
          periodFrom: cfg.period && conv.src.periodFrom ? toIsoDate(conv.src.periodFrom) : "",
          periodTo: cfg.period && conv.src.periodTo ? toIsoDate(conv.src.periodTo) : "",
          lines:
            conv.mode === "header"
              ? [{ ...EMPTY_LINE, description: `Advance against ${srcCfg.one.toLowerCase()} ${conv.src.number}`, rate: "" }]
              : conv.lines.map((l) => ({ ...l, ...(cfg.tax ? {} : { taxRateId: "" }) })),
        } satisfies DocumentInput,
        source: { number: conv.src.number, label: srcCfg.one, nothingOpen: conv.mode !== "header" && conv.lines.length === 0 },
      };
    }
  }
  if (sp.duplicate) {
    const doc = await getDocument(ctx, sp.duplicate).catch(() => null);
    if (doc && doc.type === cfg.type) {
      const d = blank(ctx, cfg, raw, doc.partyId);
      return {
        defaults: {
          ...d,
          currency: doc.currency,
          reference: doc.reference ?? "",
          notes: doc.notes ?? "",
          internalNotes: doc.internalNotes ?? "",
          terms: doc.terms ?? d.terms,
          warehouseId: doc.warehouseId ?? d.warehouseId,
          lines: doc.lines.map((l) => ({
            fromLineId: "",
            itemId: l.itemId ?? "",
            accountId: l.ledgerAccountId ?? "",
            description: l.description,
            quantity: D(l.quantity).toString(),
            unitId: l.unitId ?? "",
            rate: str(l.rate),
            discountType: l.discountType,
            discountValue: str(l.discountValue),
            taxRateId: l.taxRateId ?? "",
            hsCode: l.hsCode ?? "",
            fbrUom: l.fbrUom ?? "",
            fbrSaleType: l.fbrSaleType ?? "",
          })),
        } satisfies DocumentInput,
        source: null,
      };
    }
  }
  return { defaults: blank(ctx, cfg, raw, sp.party ?? ""), source: null };
}

/** Defaults for editing a draft. */
export function editDefaults(ctx: TenantContext, doc: Awaited<ReturnType<typeof getDocument>>): DocumentInput {
  return {
    id: doc.id,
    type: doc.type,
    fromDocumentId: doc.linksTo[0]?.fromDocumentId ?? "",
    partyMode: "EXISTING",
    partyId: doc.partyId,
    typedParty: { ...EMPTY_TYPED_PARTY },
    date: toIsoDate(doc.date),
    dueDate: toIsoDate(doc.dueDate),
    validUntil: toIsoDate(doc.validUntil),
    periodFrom: toIsoDate(doc.periodFrom),
    periodTo: toIsoDate(doc.periodTo),
    reference: doc.reference ?? "",
    warehouseId: doc.warehouseId ?? "",
    currency: doc.currency,
    exchangeRate: doc.currency === ctx.baseCurrency ? "" : D(doc.exchangeRate).toString(),
    notes: doc.notes ?? "",
    internalNotes: doc.internalNotes ?? "",
    terms: doc.terms ?? "",
    lines: doc.lines.map((l) => ({
      fromLineId: l.linksTo[0]?.fromLineId ?? "",
      itemId: l.itemId ?? "",
      accountId: l.ledgerAccountId ?? "",
      description: l.description,
      quantity: D(l.quantity).toString(),
      unitId: l.unitId ?? "",
      rate: str(l.rate),
      discountType: l.discountType,
      discountValue: str(l.discountValue),
      taxRateId: l.taxRateId ?? "",
      hsCode: l.hsCode ?? "",
      fbrUom: l.fbrUom ?? "",
      fbrSaleType: l.fbrSaleType ?? "",
    })),
    approve: false,
  };
}
