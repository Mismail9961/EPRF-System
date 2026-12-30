import "server-only";

import { db } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { type FbrEnvironmentName, isFbrDocumentType } from "@/lib/fbr/constants";
import { type FbrInvoiceInput, type FbrProblem, buildFbrInvoice, serializeFbrPayload } from "@/lib/fbr/payload";
import { D } from "@/lib/money";
import { toIsoDate } from "@/lib/validations/common";
import { formatAddress, readAddress } from "@/lib/validations/parties";
import type { FbrConfig } from "@/server/fbr/settings";
import { type TenantContext, scope } from "@/server/tenant";

/**
 * Reads a sales document and its customer, items and source invoice into the
 * payload builder. Province names are matched to the spelling PRAL's own
 * list uses, when the company has synced it.
 */
export async function buildForDocument(
  ctx: TenantContext,
  id: string,
  config: FbrConfig,
  environment: FbrEnvironmentName,
): Promise<{ ok: true; body: string } | { ok: false; problems: FbrProblem[] }> {
  const doc = await db.document.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      party: { select: { name: true, displayName: true, ntn: true, billingAddress: true, fbrProvince: true, fbrRegistrationType: true } },
      lines: {
        orderBy: { lineNo: "asc" },
        include: {
          item: { select: { hsCode: true, fbrUom: true, fbrSaleType: true, sroScheduleNo: true, sroItemSerialNo: true, fbrRetailPrice: true } },
          taxRate: { select: { rate: true } },
        },
      },
      linksTo: { include: { fromDocument: { select: { type: true, number: true, fbrInvoiceNumber: true, fbrStatus: true } } } },
    },
  });
  if (!doc) throw new NotFoundError("Document");
  if (!isFbrDocumentType(doc.type)) return { ok: false, problems: [{ item: "Invoice", message: "This kind of document is not reported to FBR." }] };

  const provinces = await db.fbrReference.findMany({ where: { ...scope(ctx), kind: "PROVINCE" }, select: { description: true } });
  const canonical = (p: string | null) => {
    if (!p) return null;
    return provinces.find((r) => r.description.toLowerCase() === p.trim().toLowerCase())?.description ?? p;
  };

  const original = doc.linksTo.map((l) => l.fromDocument).find((f) => f.type === "INVOICE" || f.type === "ARREARS_INVOICE");
  const problems: FbrProblem[] = [];
  if (doc.type === "REFUND_INVOICE" && original && !original.fbrInvoiceNumber) {
    problems.push({ item: "Invoice", message: `${original.number} has no FBR invoice number yet. It must be accepted by FBR before a credit note can be reported against it.` });
  }

  const input: FbrInvoiceInput = {
    type: doc.type,
    date: toIsoDate(doc.date),
    currency: doc.currency,
    environment,
    scenarioId: doc.fbrScenarioId ?? config.fbrDefaultScenarioId,
    refInvoiceNumber: original?.fbrInvoiceNumber ?? null,
    seller: {
      ntnCnic: config.ntn,
      name: config.legalName || config.name,
      province: canonical(config.fbrProvince),
      address: [config.addressLine1, config.addressLine2, config.city].filter(Boolean).join(", "),
    },
    buyer: {
      ntnCnic: doc.party.ntn,
      name: doc.party.displayName || doc.party.name,
      province: canonical(doc.party.fbrProvince),
      address: formatAddress(readAddress(doc.party.billingAddress)),
      registrationType: doc.party.fbrRegistrationType,
    },
    lines: doc.lines.map((l) => ({
      lineNo: l.lineNo,
      description: l.description,
      quantity: l.quantity,
      net: D(l.lineTotal).minus(D(l.taxAmount)),
      taxAmount: l.taxAmount,
      discountAmount: l.discountAmount,
      taxPercent: l.taxRate ? l.taxRate.rate : null,
      // A line with an item uses the item's FBR details; one without uses what was typed on it.
      hsCode: l.item ? l.item.hsCode : l.hsCode,
      uom: l.item ? l.item.fbrUom : l.fbrUom,
      saleType: l.item ? l.item.fbrSaleType : l.fbrSaleType,
      sroScheduleNo: l.item?.sroScheduleNo ?? null,
      sroItemSerialNo: l.item?.sroItemSerialNo ?? null,
      retailPrice: l.item?.fbrRetailPrice ?? null,
    })),
  };
  const built = buildFbrInvoice(input);
  if (!built.ok) return { ok: false, problems: [...problems, ...built.problems] };
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, body: serializeFbrPayload(built.payload) };
}

export function describeProblems(problems: FbrProblem[], max = 4): string {
  const shown = problems.slice(0, max).map((p) => `${p.item}: ${p.message}`).join(" ");
  return problems.length > max ? `${shown} (and ${problems.length - max} more; see the FBR panel on the document)` : shown;
}
