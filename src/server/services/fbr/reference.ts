import "server-only";

import type { FbrReferenceKind } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError } from "@/lib/errors";
import { FBR_REFERENCE_ENDPOINTS, FBR_REG_TYPE_URL, FBR_STATL_URL, type FbrReferenceKindName } from "@/lib/fbr/constants";
import { isNtnOrCnic, normaliseNtnCnic } from "@/lib/fbr/payload";
import { parseReferenceList, referenceValue } from "@/lib/fbr/rules";
import { recordAudit } from "@/server/audit";
import { fbrJson } from "@/server/fbr/client";
import { loadFbrConfig, logFbrCall } from "@/server/fbr/settings";
import { type TenantContext, scope } from "@/server/tenant";

/**
 * PRAL's reference lists, fetched with the company's own token (guide §5.4,
 * refreshed nightly by the cron route). A list that fails to load keeps the
 * rows from the last good refresh.
 */
export async function syncFbrReference(ctx: TenantContext) {
  const config = await loadFbrConfig(ctx.organizationId);
  const environment = config.fbrEnvironment;
  const token = config.token(environment);
  const report: { kind: FbrReferenceKindName; count: number; error: string | null }[] = [];

  for (const kind of Object.keys(FBR_REFERENCE_ENDPOINTS) as FbrReferenceKindName[]) {
    const url = FBR_REFERENCE_ENDPOINTS[kind];
    const r = await fbrJson({ method: "GET", url, token });
    await logFbrCall({ organizationId: ctx.organizationId, url, environment, http: r.http, error: r.error });
    if (r.error) {
      report.push({ kind, count: 0, error: r.error });
      continue;
    }
    const rows = parseReferenceList(kind, r.json);
    if (rows.length === 0) {
      report.push({ kind, count: 0, error: "FBR sent an empty list; the previous one is kept." });
      continue;
    }
    const refreshedAt = new Date();
    await db.$transaction(async (tx) => {
      await tx.fbrReference.deleteMany({ where: { ...scope(ctx), kind: kind as FbrReferenceKind } });
      await tx.fbrReference.createMany({ data: rows.map((row) => ({ ...scope(ctx), kind: kind as FbrReferenceKind, code: row.code, description: row.description, refreshedAt })), skipDuplicates: true });
    });
    report.push({ kind, count: rows.length, error: null });
  }

  const ok = report.some((r) => r.error === null);
  await db.$transaction(async (tx) => {
    if (ok) await tx.organization.update({ where: { id: ctx.organizationId }, data: { fbrReferenceSyncedAt: new Date() } });
    await recordAudit(ctx, { action: "IMPORT", entity: "FbrReference", entityId: ctx.organizationId, summary: `Refreshed FBR reference data: ${report.map((r) => `${r.kind} ${r.error ? "failed" : r.count}`).join(", ")}` }, tx);
  });
  return report;
}

/** The smaller lists, for dropdowns. HS codes are thousands long and are checked, not listed. */
export async function fbrOptions(ctx: TenantContext, kinds: Exclude<FbrReferenceKindName, "HS_CODE">[]) {
  const rows = await db.fbrReference.findMany({ where: { ...scope(ctx), kind: { in: kinds as FbrReferenceKind[] } }, orderBy: { description: "asc" }, select: { kind: true, code: true, description: true } });
  const out = Object.fromEntries(kinds.map((k) => [k, [] as string[]])) as Record<(typeof kinds)[number], string[]>;
  for (const r of rows) out[r.kind as (typeof kinds)[number]].push(referenceValue(r.kind as FbrReferenceKindName, r));
  return out;
}

/** The description FBR gives an HS code, or null when the company's list does not have it. Undefined: no list yet. */
export async function hsCodeDescription(ctx: TenantContext, code: string): Promise<string | null | undefined> {
  const [hit, any] = await Promise.all([
    db.fbrReference.findFirst({ where: { ...scope(ctx), kind: "HS_CODE", code }, select: { description: true } }),
    db.fbrReference.count({ where: { ...scope(ctx), kind: "HS_CODE" }, take: 1 }),
  ]);
  if (any === 0) return undefined;
  return hit?.description ?? null;
}

export async function searchHsCodes(ctx: TenantContext, q: string) {
  const term = q.trim();
  if (term.length < 2) return [];
  return db.fbrReference.findMany({
    where: { ...scope(ctx), kind: "HS_CODE", OR: [{ code: { startsWith: term } }, { description: { contains: term, mode: "insensitive" } }] },
    orderBy: { code: "asc" },
    take: 25,
    select: { code: true, description: true },
  });
}

const pickText = (o: unknown, pattern: RegExp): string | null => {
  if (typeof o !== "object" || o === null) return null;
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) if (pattern.test(k) && (typeof v === "string" || typeof v === "number")) return String(v).trim();
  return null;
};

/**
 * Ask FBR whether a customer is an active sales-tax payer (STATL) and how
 * they are registered, before invoicing them (guide §5.4). Saves the answer
 * on the customer.
 */
export async function checkBuyerWithFbr(ctx: TenantContext, partyId: string) {
  const party = await db.party.findFirst({ where: { id: partyId, ...scope(ctx) }, select: { id: true, name: true, ntn: true, fbrRegistrationType: true, fbrStatlStatus: true } });
  if (!party) throw new ConflictError("Customer not found.");
  const regno = normaliseNtnCnic(party.ntn);
  if (!isNtnOrCnic(regno)) throw new ConflictError(`${party.name} needs a 7-digit NTN or 13-digit CNIC before FBR can be asked about them.`);

  const config = await loadFbrConfig(ctx.organizationId);
  const environment = config.fbrEnvironment;
  const token = config.token(environment);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());

  const statl = await fbrJson({ method: "POST", url: FBR_STATL_URL, token, body: JSON.stringify({ regno, date: today }) });
  await logFbrCall({ organizationId: ctx.organizationId, url: FBR_STATL_URL, environment, http: statl.http, error: statl.error });
  if (statl.error) throw new ConflictError(statl.error);
  const regUrl = FBR_REG_TYPE_URL;
  const reg = await fbrJson({ method: "POST", url: regUrl, token, body: JSON.stringify({ Registration_No: regno }) });
  await logFbrCall({ organizationId: ctx.organizationId, url: regUrl, environment, http: reg.http, error: reg.error });

  const status = pickText(statl.json, /^status$/i) ?? "Unknown";
  const regType = reg.error ? null : pickText(reg.json, /registration_?type/i);
  const registration = regType ? (/^unregistered/i.test(regType) ? "UNREGISTERED" : /^registered/i.test(regType) ? "REGISTERED" : null) : null;

  await db.$transaction(async (tx) => {
    await tx.party.update({ where: { id: party.id }, data: { fbrStatlStatus: status, fbrStatlCheckedAt: new Date(), ...(registration ? { fbrRegistrationType: registration } : {}) } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Party", entityId: party.id, before: { fbrStatlStatus: party.fbrStatlStatus, fbrRegistrationType: party.fbrRegistrationType }, after: { fbrStatlStatus: status, fbrRegistrationType: registration ?? party.fbrRegistrationType }, summary: `Checked ${party.name} with FBR: ${status}${regType ? `, ${regType}` : ""}` }, tx);
  });
  return { status, registration: regType, note: reg.error ? `Registration type not checked: ${reg.error}` : null };
}
