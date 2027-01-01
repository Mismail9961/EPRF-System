import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import type {
  CompanyProfileInput,
  ExchangeRateInput,
  FiscalYearInput,
  NumberSeriesInput,
  PdfSettingsInput,
  PeriodLockInput,
  PreferencesInput,
} from "@/lib/validations/settings";
import { decimalString, nullable, parseDate } from "@/lib/validations/common";
import { fbrTaxId, storedTaxId } from "@/lib/validations/tax-ids";
import { recordAudit } from "@/server/audit";
import { type TenantContext, scope } from "@/server/tenant";

export async function getOrganization(ctx: TenantContext) {
  // FBR tokens never leave src/server/fbr, even as ciphertext.
  const org = await db.organization.findUnique({ where: { id: ctx.organizationId }, omit: { fbrSandboxToken: true, fbrProductionToken: true } });
  if (!org) throw new NotFoundError("Company");
  return org;
}

/**
 * The seller details every FBR invoice carries. While Digital Invoicing is on,
 * or documents are still waiting to reach FBR, the NTN cannot change and the
 * address cannot be cleared: an invoice must never go out under a number the
 * company is not registered with. Switch FBR off first to correct them.
 */
async function assertSellerDetailsEditable(tx: Prisma.TransactionClient, ctx: TenantContext, before: { ntn: string | null; addressLine1: string | null; fbrEnabled: boolean }, input: CompanyProfileInput) {
  // Adding or removing the check digit is the same NTN to FBR, so it is not a change.
  const ntnChanged = fbrTaxId(before.ntn) !== fbrTaxId(input.ntn);
  const fieldErrors: Record<string, string[]> = {};
  if (ntnChanged) {
    if (before.fbrEnabled) fieldErrors.ntn = ["FBR Digital Invoicing is on. Switch it off in Settings → FBR Digital Invoicing before changing the NTN."];
    else {
      const waiting = await tx.document.count({ where: { ...scope(ctx), fbrStatus: { in: ["QUEUED", "OFFLINE"] }, status: { not: "VOID" } } });
      if (waiting > 0) fieldErrors.ntn = [`${waiting} document${waiting === 1 ? " is" : "s are"} still waiting to reach FBR under the current NTN. Send ${waiting === 1 ? "it" : "them"} first.`];
    }
  }
  if (before.fbrEnabled && !input.ntn.trim()) fieldErrors.ntn = ["FBR Digital Invoicing is on, so the company needs its NTN."];
  if (before.fbrEnabled && before.addressLine1 && !input.addressLine1.trim()) fieldErrors.addressLine1 = ["FBR Digital Invoicing is on, so the company needs its address."];
  if (Object.keys(fieldErrors).length > 0) throw new ValidationError("These details are printed on invoices reported to FBR.", fieldErrors);
}

export async function updateCompanyProfile(ctx: TenantContext, input: CompanyProfileInput) {
  return db.$transaction(async (tx) => {
    const before = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, omit: { fbrSandboxToken: true, fbrProductionToken: true } });
    await assertSellerDetailsEditable(tx, ctx, before, input);
    const after = await tx.organization.update({
      where: { id: ctx.organizationId },
      data: {
        name: input.name,
        legalName: nullable(input.legalName),
        ntn: storedTaxId(input.ntn),
        strn: storedTaxId(input.strn),
        addressLine1: nullable(input.addressLine1),
        addressLine2: nullable(input.addressLine2),
        city: nullable(input.city),
        state: nullable(input.state),
        postalCode: nullable(input.postalCode),
        phone: nullable(input.phone),
        email: nullable(input.email),
        website: nullable(input.website),
        logo: nullable(input.logo),
      },
      omit: { fbrSandboxToken: true, fbrProductionToken: true },
    });
    const ntnNote = fbrTaxId(before.ntn) !== fbrTaxId(after.ntn) ? `; NTN changed from ${before.ntn ?? "none"} to ${after.ntn ?? "none"}` : "";
    await recordAudit(ctx, { action: "UPDATE", entity: "Organization", entityId: ctx.organizationId, before, after, summary: `Updated company profile${ntnNote}` }, tx);
    return { id: after.id };
  });
}

export async function updatePreferences(ctx: TenantContext, input: PreferencesInput) {
  return db.$transaction(async (tx) => {
    const before = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId } });

    if (before.baseCurrency !== input.baseCurrency) {
      const posted = await tx.journalLine.count({ where: scope(ctx), take: 1 });
      if (posted > 0) {
        throw new ConflictError(
          "The base currency cannot change after transactions have been posted. Every ledger balance is held in it.",
        );
      }
    }

    const after = await tx.organization.update({
      where: { id: ctx.organizationId },
      data: {
        baseCurrency: input.baseCurrency,
        timezone: input.timezone,
        dateFormat: input.dateFormat,
        numberFormat: input.numberFormat,
        decimalPlaces: Number(input.decimalPlaces),
        fiscalYearStartMonth: Number(input.fiscalYearStartMonth),
      },
    });
    await recordAudit(ctx, { action: "UPDATE", entity: "Organization", entityId: ctx.organizationId, before, after, summary: "Updated preferences" }, tx);
    return { id: after.id };
  });
}

export async function updatePdfSettings(ctx: TenantContext, input: PdfSettingsInput) {
  return db.$transaction(async (tx) => {
    const before = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId } });
    const after = await tx.organization.update({
      where: { id: ctx.organizationId },
      data: {
        pdfAccentColor: input.pdfAccentColor.toLowerCase(),
        pdfFooter: nullable(input.pdfFooter),
        defaultSalesTerms: nullable(input.defaultSalesTerms),
        defaultPurchaseTerms: nullable(input.defaultPurchaseTerms),
      },
    });
    await recordAudit(ctx, { action: "UPDATE", entity: "Organization", entityId: ctx.organizationId, before, after, summary: "Updated PDF template" }, tx);
    return { id: after.id };
  });
}

// ---------------------------------------------------------------------------
// Exchange rates
// ---------------------------------------------------------------------------

export function listExchangeRates(ctx: TenantContext) {
  return db.exchangeRate.findMany({ where: scope(ctx), orderBy: [{ date: "desc" }, { fromCurrency: "asc" }], take: 200 });
}

export async function upsertExchangeRate(ctx: TenantContext, input: ExchangeRateInput) {
  return db.$transaction(async (tx) => {
    const date = parseDate(input.date);
    const key = {
      organizationId_fromCurrency_toCurrency_date: {
        organizationId: ctx.organizationId,
        fromCurrency: input.fromCurrency,
        toCurrency: input.toCurrency,
        date,
      },
    };
    const before = await tx.exchangeRate.findUnique({ where: key });
    const after = await tx.exchangeRate.upsert({
      where: key,
      create: { ...scope(ctx), fromCurrency: input.fromCurrency, toCurrency: input.toCurrency, rate: decimalString(input.rate), date },
      update: { rate: decimalString(input.rate) },
    });
    await recordAudit(ctx, { action: before ? "UPDATE" : "CREATE", entity: "ExchangeRate", entityId: after.id, before, after, summary: `Set 1 ${input.fromCurrency} = ${input.rate} ${input.toCurrency} from ${input.date}` }, tx);
    return { id: after.id };
  });
}

export async function deleteExchangeRate(ctx: TenantContext, id: string) {
  return db.$transaction(async (tx) => {
    const before = await tx.exchangeRate.findFirst({ where: { id, ...scope(ctx) } });
    if (!before) throw new NotFoundError("Exchange rate");
    await tx.exchangeRate.delete({ where: { id } });
    await recordAudit(ctx, { action: "DELETE", entity: "ExchangeRate", entityId: id, before, summary: `Deleted ${before.fromCurrency} rate of ${before.date.toISOString().slice(0, 10)}` }, tx);
    return { id };
  });
}

/** Latest rate on or before `date`; 1 for the base currency. */
export async function rateFor(ctx: TenantContext, currency: string, date: Date): Promise<string> {
  if (currency === ctx.baseCurrency) return "1";
  const rate = await db.exchangeRate.findFirst({
    where: { ...scope(ctx), fromCurrency: currency, toCurrency: ctx.baseCurrency, date: { lte: date } },
    orderBy: { date: "desc" },
    select: { rate: true },
  });
  return rate ? rate.rate.toString() : "1";
}

// ---------------------------------------------------------------------------
// Fiscal years and period lock
// ---------------------------------------------------------------------------

export async function listFiscalYears(ctx: TenantContext) {
  const [years, lock] = await Promise.all([
    db.fiscalYear.findMany({ where: scope(ctx), orderBy: { startDate: "desc" } }),
    db.periodLock.findFirst({
      where: scope(ctx),
      orderBy: { lockedThrough: "desc" },
      include: { lockedBy: { select: { name: true } } },
    }),
  ]);
  return { years, lock };
}

export async function createFiscalYear(ctx: TenantContext, input: FiscalYearInput) {
  return db.$transaction(async (tx) => {
    const startDate = parseDate(input.startDate);
    const endDate = parseDate(input.endDate);
    const overlap = await tx.fiscalYear.findFirst({
      where: { ...scope(ctx), startDate: { lte: endDate }, endDate: { gte: startDate } },
      select: { name: true },
    });
    if (overlap) throw new ConflictError(`These dates overlap fiscal year ${overlap.name}.`);
    const created = await tx.fiscalYear.create({ data: { ...scope(ctx), name: input.name, startDate, endDate } });
    await recordAudit(ctx, { action: "CREATE", entity: "FiscalYear", entityId: created.id, after: created, summary: `Added fiscal year ${created.name}` }, tx);
    return { id: created.id };
  });
}

export async function setFiscalYearStatus(ctx: TenantContext, id: string, status: "OPEN" | "CLOSED") {
  return db.$transaction(async (tx) => {
    const before = await tx.fiscalYear.findFirst({ where: { id, ...scope(ctx) } });
    if (!before) throw new NotFoundError("Fiscal year");
    const after = await tx.fiscalYear.update({
      where: { id },
      data: { status, closedAt: status === "CLOSED" ? new Date() : null },
    });
    await recordAudit(ctx, { action: "UPDATE", entity: "FiscalYear", entityId: id, before, after, summary: `${status === "CLOSED" ? "Closed" : "Reopened"} fiscal year ${after.name}` }, tx);
    return { id };
  });
}

export async function setPeriodLock(ctx: TenantContext, input: PeriodLockInput) {
  return db.$transaction(async (tx) => {
    const created = await tx.periodLock.create({
      data: { ...scope(ctx), lockedThrough: parseDate(input.lockedThrough), note: nullable(input.note), lockedById: ctx.userId },
    });
    await recordAudit(ctx, { action: "CREATE", entity: "PeriodLock", entityId: created.id, after: created, summary: `Locked books through ${input.lockedThrough}` }, tx);
    return { id: created.id };
  });
}

/** Unlocking removes every lock row; the history stays in the audit log. */
export async function clearPeriodLock(ctx: TenantContext) {
  return db.$transaction(async (tx) => {
    const before = await tx.periodLock.findMany({ where: scope(ctx) });
    await tx.periodLock.deleteMany({ where: scope(ctx) });
    await recordAudit(ctx, { action: "DELETE", entity: "PeriodLock", entityId: ctx.organizationId, before, summary: "Unlocked all periods" }, tx);
    return { removed: before.length };
  });
}

// ---------------------------------------------------------------------------
// Document numbering
// ---------------------------------------------------------------------------

/** Companies created while the Job Center existed still have its number series. */
const RETIRED_SERIES = "JOB";

export function listNumberSeries(ctx: TenantContext) {
  return db.numberSeries.findMany({ where: { ...scope(ctx), docType: { not: RETIRED_SERIES } }, orderBy: { docType: "asc" } });
}

export async function updateNumberSeries(ctx: TenantContext, input: NumberSeriesInput) {
  return db.$transaction(async (tx) => {
    const before = await tx.numberSeries.findFirst({ where: { id: input.id, ...scope(ctx) } });
    if (!before) throw new NotFoundError("Number series");
    const after = await tx.numberSeries.update({
      where: { id: input.id },
      data: {
        prefix: input.prefix,
        nextNumber: Number(input.nextNumber),
        padding: Number(input.padding),
        resetPolicy: input.resetPolicy,
      },
    });
    await recordAudit(ctx, { action: "UPDATE", entity: "NumberSeries", entityId: after.id, before, after, summary: `Changed ${after.docType} numbering` }, tx);
    return { id: after.id };
  });
}

export async function hasPostedTransactions(ctx: TenantContext): Promise<boolean> {
  const line = await db.journalLine.findFirst({ where: scope(ctx), select: { id: true } });
  return !!line;
}

/** The fiscal year containing `date` (default today), or a calendar year if none is set up. */
export async function fiscalYearFor(ctx: TenantContext, date = new Date()) {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const fy = await db.fiscalYear.findFirst({
    where: { ...scope(ctx), startDate: { lte: day }, endDate: { gte: day } },
    select: { name: true, startDate: true, endDate: true },
  });
  return fy ?? {
    name: String(day.getUTCFullYear()),
    startDate: new Date(Date.UTC(day.getUTCFullYear(), 0, 1)),
    endDate: new Date(Date.UTC(day.getUTCFullYear(), 11, 31)),
  };
}
